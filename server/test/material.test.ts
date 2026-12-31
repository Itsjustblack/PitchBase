import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanUp } from "@/services/material/clean-up";
import { materialReady } from "@/services/material/material-ready";
import { queueRead } from "@/services/material/queue-read";
import { readMaterial } from "@/services/material/read-material";
import { sweepReads } from "@/services/material/sweep-reads";
import { startReadingFiles } from "@/workers/read-files";
import { testApp } from "./app";
import { docx, pdf } from "./documents";

type TestApp = Awaited<ReturnType<typeof testApp>>;
type User = Awaited<ReturnType<TestApp["addUser"]>>;

let t: TestApp;
let seller: User;
let id: string;
beforeAll(async () => (t = await testApp()));
afterAll(() => t.close());
beforeEach(async () => {
  vi.restoreAllMocks();
  await t.db.activityEntry.deleteMany();
  await t.db.material.deleteMany();
  await t.db.proposalVersion.deleteMany();
  await t.db.proposal.deleteMany();
  t.files.stored.clear();
  seller = await t.addUser("salesperson");
  id = await newProposal(seller);
});

async function newProposal(owner: User, over: object = {}) {
  const form = { clientName: "Ada", clientEmail: "ada@acme.example", company: "Acme", needs: "n", goals: "g", scope: "s", services: "s", timeline: "6 weeks", price: "$1" };
  const data = { ...form, ownerId: owner.id, requestKey: randomUUID(), callDate: new Date("2026-01-15"), ...over };
  return (await t.db.proposal.create({ data })).id;
}

const url = (proposalId = id) => `/api/proposals/${proposalId}/material`;
const paste = (user: User, over: object = {}, proposalId = id) =>
  request(t.app).post(`${url(proposalId)}/text`).set(user.header).send({ requestKey: randomUUID(), kind: "CLIENT_INFO", text: "They ship 40 orders a day.", ...over });
const list = async (user: User = seller) => (await request(t.app).get(url()).set(user.header)).body.items;
const remove = (user: User, itemId: string) => request(t.app).delete(`${url()}/${itemId}`).set(user.header);
const actions = async () => (await t.db.activityEntry.findMany({ orderBy: { at: "asc" } })).map((e) => e.action);

describe("pasted text", () => {
  it("is stored cleaned, counted, tagged and logged", async () => {
    const res = await paste(seller, { kind: "PAST_EXAMPLE", text: "  Hello\x00   there \r\n\r\n\r\n\r\n  Bye\t\t now  " });
    expect(res.status).toBe(201);
    expect(await list()).toEqual([
      { id: res.body.id, name: "Hello there", kind: "PAST_EXAMPLE", status: "ready", isFile: false, chars: 20, error: "" },
    ]);
    expect((await t.db.material.findFirstOrThrow()).text).toBe("Hello there\n\nBye now");
    expect(await actions()).toEqual(["material_added"]);
  });

  it("refuses blank text and an unknown tag", async () => {
    expect((await paste(seller, { text: " \n\t " })).status).toBe(400);
    expect((await paste(seller, { kind: "OTHER" })).status).toBe(400);
    expect(await list()).toEqual([]);
  });

  it("makes one item from a double click", async () => {
    const requestKey = randomUUID();
    const [a, b] = await Promise.all([paste(seller, { requestKey }), paste(seller, { requestKey })]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.id).toBe(b.body.id);
    expect(await list()).toHaveLength(1);
    expect(await actions()).toEqual(["material_added"]);
  });

  it("can be removed, and the removal is logged", async () => {
    const { body } = await paste(seller);
    expect((await remove(seller, body.id)).status).toBe(204);
    expect(await list()).toEqual([]);
    expect(await t.db.material.count()).toBe(0);
    expect(await actions()).toEqual(["material_added", "material_removed"]);
  });
});

describe("editing pasted text", () => {
  const editText = (user: User, itemId: string, text: string) => request(t.app).put(`${url()}/${itemId}/text`).set(user.header).send({ text });
  const getText = (user: User, itemId: string) => request(t.app).get(`${url()}/${itemId}/text`).set(user.header);

  it("replaces the text, recounts it, renames it and logs it", async () => {
    const { body } = await paste(seller, { text: "Old notes." });
    const res = await editText(seller, body.id, "New, longer notes about the client.");
    expect(res.status).toBe(204);
    expect(await list()).toMatchObject([{ id: body.id, name: "New, longer notes about the client.", chars: "New, longer notes about the client.".length }]);
    expect(await actions()).toEqual(["material_added", "material_edited"]);
  });

  it("is readable through the same address, for the edit dialog", async () => {
    const { body } = await paste(seller, { text: "Call notes here." });
    const res = await getText(seller, body.id);
    expect(res.status).toBe(200);
    expect(res.body.text).toBe("Call notes here.");
  });

  it("refuses blank text", async () => {
    const { body } = await paste(seller);
    expect((await editText(seller, body.id, "  \n ")).status).toBe(400);
  });

  it("refuses a file-backed item, on both the read and the write", async () => {
    const { start } = await upload(seller, note());
    expect((await editText(seller, start.body.id, "nope")).status).toBe(400);
    expect((await getText(seller, start.body.id)).status).toBe(400);
  });

  it("refuses to go over the 200,000 character limit, counting every other item but not itself", async () => {
    const a = await paste(seller, { text: "a".repeat(100) });
    await paste(seller, { text: "b".repeat(199_899) });
    const res = await editText(seller, a.body.id, "c".repeat(102));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/102 characters.*101 of 200,000/);
    // The item's own, unchanged length still fits, since it was excluded from the count.
    expect((await editText(seller, a.body.id, "c".repeat(101))).status).toBe(204);
  });

  it("refuses once the proposal has left Draft or is archived", async () => {
    const { body } = await paste(seller);
    await t.db.proposal.update({ where: { id }, data: { stage: "in_review" } });
    expect((await editText(seller, body.id, "nope")).status).toBe(409);
  });

  it("lets only the owner edit", async () => {
    const { body } = await paste(seller);
    const other = await t.addUser("salesperson");
    expect((await editText(other, body.id, "nope")).status).toBe(403);
  });
});

describe("who may add, remove and read", () => {
  it("lets only the owner add or remove", async () => {
    const { body } = await paste(seller);
    for (const role of ["salesperson", "admin"] as const) {
      const other = await t.addUser(role);
      expect((await paste(other)).status).toBe(403);
      expect((await remove(other, body.id)).status).toBe(403);
    }
    expect(await list()).toHaveLength(1);
  });

  it("shows the list to those who may open the proposal in full only", async () => {
    await paste(seller);
    expect(await list(await t.addUser("admin"))).toHaveLength(1);
    const colleague = await t.addUser("salesperson");
    expect((await request(t.app).get(url()).set(colleague.header)).status).toBe(403);
  });

  it.each([
    ["the proposal has left Draft", { stage: "in_review" as const }],
    ["the proposal is archived", { archivedAt: new Date() }],
  ])("refuses changes once %s", async (_name, change) => {
    const { body } = await paste(seller);
    await t.db.proposal.update({ where: { id }, data: change });
    expect((await paste(seller)).status).toBe(409);
    expect((await remove(seller, body.id)).status).toBe(409);
    expect(await list()).toHaveLength(1);
  });

  it("does not remove an item through another proposal's address", async () => {
    const { body } = await paste(seller);
    const second = await newProposal(seller);
    expect((await request(t.app).delete(`${url(second)}/${body.id}`).set(seller.header)).status).toBe(404);
    expect(await list()).toHaveLength(1);
  });
});

describe("whether Draft may go ahead", () => {
  const ready = () => materialReady(t.db, id);

  it("says yes with no material, and at exactly 200,000 characters", async () => {
    expect(await ready()).toEqual({ ready: true });
    await paste(seller, { text: "a".repeat(200_000) });
    expect(await ready()).toEqual({ ready: true });
  });

  it("waits while a file is still uploading", async () => {
    const data = { proposalId: id, requestKey: randomUUID(), addedById: seller.id, kind: "CLIENT_INFO" as const, status: "uploading" as const, name: "a.txt", fileType: "pending" };
    await t.db.material.create({ data });
    expect(await ready()).toMatchObject({ ready: false, reason: expect.stringContaining("still uploading") });
  });
});

describe("the 200,000 character limit", () => {
  it("refuses a paste that would go over, keeps nothing of it, and says why", async () => {
    await paste(seller, { text: "a".repeat(199_999) });
    const res = await paste(seller, { text: "abc" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/3 characters.*1 of 200,000/);
    expect((await paste(seller, { text: "a" })).status).toBe(201);
    expect(await list()).toHaveLength(2);
  });

  it("fails a file that would go over once its text is read, and keeps no file", async () => {
    await paste(seller, { text: "a".repeat(199_990) });
    const { item } = await upload(seller, note());
    expect(item).toMatchObject({ status: "failed", name: "notes.txt" });
    expect(item!.error).toContain("200,000");
    expect(t.files.stored.size).toBe(0);
    // The pasted text and the failed file; the failed one counts nothing towards the limit.
    expect(await list()).toHaveLength(2);
  });

  it("lets only one of two files read at once past the limit", async () => {
    await paste(seller, { text: "a".repeat(199_960) });
    const first = await upload(seller, note());
    const second = await upload(seller, note());
    expect([first.item!.status, second.item!.status].sort()).toEqual(["failed", "ready"]);
    expect(t.files.stored.size).toBe(1);
  });
});

/** Starts an upload; does not touch storage or finish it. */
const startUpload = (user: User, size: number, over: { name?: string; kind?: string; requestKey?: string } = {}) =>
  request(t.app)
    .post(`${url()}/file/start`)
    .set(user.header)
    .send({ requestKey: over.requestKey ?? randomUUID(), kind: over.kind ?? "CLIENT_INFO", name: over.name ?? "notes.txt", size });

describe("storage that will not open an upload", () => {
  it("says so plainly, leaves no half-made item, and is never reported as a bad request", async () => {
    // What Supabase throws when the bucket is missing: a 4xx of its own, which is nothing to do with the browser's request.
    t.files.urlFailsWith = Object.assign(new Error("The related resource does not exist"), { status: 400 });
    try {
      const res = await startUpload(seller, 2048);
      expect(res.status).toBe(502);
      expect(res.body.error).toContain("file storage did not answer");
      expect(res.body.error).not.toContain("could not be read");
      // A row left at "uploading" would block drafting until the sweep cleared it.
      expect(await list()).toHaveLength(0);
    } finally {
      delete t.files.urlFailsWith;
    }
  });
});

/** Stands in for the browser's direct PUT to storage. */
const putBytes = (itemId: string, data: Buffer, proposalId = id) => t.files.stored.set(`${proposalId}/${itemId}`, data);

const finishUpload = (user: User, itemId: string) => request(t.app).post(`${url()}/file/${itemId}/finish`).set(user.header).send();

/** The item as the database holds it now. */
const row = (itemId: string) => t.db.material.findUnique({ where: { id: itemId } });

/** Runs start → PUT → finish, then the read the worker would do. `item` is how it ended up. */
async function upload(user: User, data: Buffer, over: { name?: string; kind?: string; requestKey?: string } = {}) {
  const start = await startUpload(user, data.length, over);
  if (start.status >= 400 || start.body.status === "ready") return { start, finish: undefined, res: start, item: null };
  putBytes(start.body.id, data);
  const finish = await finishUpload(user, start.body.id);
  if (finish.status === 202) await readMaterial(t.deps, start.body.id);
  return { start, finish, res: finish, item: await row(start.body.id) };
}

const download = (user: User, itemId: string) => request(t.app).get(`${url()}/${itemId}/file`).set(user.header);
const note = () => Buffer.from("They ship 40 orders a day.");

describe("uploaded files", () => {
  it.each([
    ["a PDF", () => pdf(["Orders are typed twice", "Every single day"]), "Orders are typed twice\nEvery single day"],
    ["a Word file", () => docx(["Orders are typed twice", "Every single day"]), "Orders are typed twice\n\nEvery single day"],
    ["a text file", () => Buffer.from("﻿Orders  are typed twice\r\n"), "Orders are typed twice"],
    ["a UTF-16 text file", () => Buffer.from("﻿Orders are typed twice", "utf16le"), "Orders are typed twice"],
  ])("reads and counts %s, and keeps the file as uploaded", async (_name, make, text) => {
    const data = await make();
    const { res } = await upload(seller, data, { name: "call notes é.bin" });
    expect(res.status).toBe(202);
    expect(await list()).toMatchObject([{ status: "ready", name: "call notes é.bin", isFile: true, chars: text.length }]);
    expect((await t.db.material.findFirstOrThrow()).text).toBe(text);
    expect([...t.files.stored.values()]).toEqual([data]);
    expect(await actions()).toEqual(["material_added"]);
  });

  it.each([
    ["a scanned PDF", () => pdf([]), /no text.*scan/i],
    ["a password-protected PDF", () => pdf(["secret"], { locked: true }), /password/i],
    ["a broken PDF", () => Buffer.from("%PDF-1.4\nnot really"), /broken/i],
    ["a broken Word file", async () => (await docx(["hello"])).subarray(0, 300), /broken|not a Word/i],
    ["a zip that is not a Word file", () => docx([], { "word/document.xml": "<nope" }), /broken|not a Word/i],
    ["a Word file that unpacks to a huge size", () => docx(["hi"], { "word/styles.xml": " ".repeat(11 * 1024 * 1024) }), /too large/i],
    ["a text file of blank space", () => Buffer.from(" \n\n\t "), /no text/i],
  ])("marks %s failed once its text is read, with the reason, and keeps no file", async (_name, make, reason) => {
    const { item } = await upload(seller, await make());
    // The reply came back before the file was read, so the reason lives on the item.
    expect(item).toMatchObject({ status: "failed", name: "notes.txt" });
    expect(item!.error).toMatch(reason);
    expect(t.files.stored.size).toBe(0);
    expect(await actions()).toEqual(["material_refused"]);
    expect(await materialReady(t.db, id)).toMatchObject({ ready: false, reason: expect.stringContaining("could not be read") });
  });

  it.each([
    ["an image", Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex"), /PDF, Word or text/],
    ["an old .doc or locked Word file", Buffer.from("d0cf11e0a1b11ae1000000000000000000000000", "hex"), /\.docx/],
    ["rich text", Buffer.from("{\\rtf1 hello}"), /PDF, Word or text/],
  ])("marks %s named .pdf failed once its type is read, keeping no file", async (_name, data, reason) => {
    const { item } = await upload(seller, data, { name: "brief.pdf" });
    expect(item!.status).toBe("failed");
    expect(item!.error).toMatch(reason);
    expect(t.files.stored.size).toBe(0);
    expect(await list()).toMatchObject([{ status: "failed", error: item!.error }]);
  });

  it("refuses an empty file straightaway, before anything is stored", async () => {
    const res = await startUpload(seller, 0, { name: "brief.pdf" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/empty/i);
    expect(t.files.stored.size).toBe(0);
    expect(await list()).toEqual([]);
  });

  it("marks an empty file read back from storage failed, and clears what was stored", async () => {
    const start = await startUpload(seller, 1, { name: "brief.pdf" });
    putBytes(start.body.id, Buffer.alloc(0));
    expect((await finishUpload(seller, start.body.id)).status).toBe(202);
    await readMaterial(t.deps, start.body.id);
    expect(await row(start.body.id)).toMatchObject({ status: "failed", error: expect.stringMatching(/empty/i) });
    expect(t.files.stored.size).toBe(0);
  });

  it("takes a file of exactly 10 MB and refuses one byte more, by its reported size alone", async () => {
    const limit = 10 * 1024 * 1024;
    const full = Buffer.alloc(limit, " ");
    full.write("Orders");
    expect((await upload(seller, full)).item).toMatchObject({ status: "ready" });
    const big = await startUpload(seller, limit + 1);
    expect(big.status).toBe(413);
    expect(big.body.error).toContain("10 MB");
    expect(await list()).toHaveLength(1);
  });

  it("allows 5 files, not a 6th, and does not count pasted text", async () => {
    await paste(seller);
    for (let i = 0; i < 5; i++) expect((await upload(seller, note())).item).toMatchObject({ status: "ready" });
    const res = await startUpload(seller, note().length);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain("5 files");
    expect(await list()).toHaveLength(6);
    expect(t.files.stored.size).toBe(5);
  });

  it("does not let two starts at once past the file limit", async () => {
    for (let i = 0; i < 4; i++) await upload(seller, note());
    const results = await Promise.all([startUpload(seller, note().length), startUpload(seller, note().length)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    const started = results.find((r) => r.status === 201)!;
    putBytes(started.body.id, note());
    await finishUpload(seller, started.body.id);
    expect(t.files.stored.size).toBe(5);
  });

  it("makes one item from a double click, at both start and finish", async () => {
    const requestKey = randomUUID();
    const starts = await Promise.all([startUpload(seller, note().length, { requestKey }), startUpload(seller, note().length, { requestKey })]);
    expect(starts.filter((r) => r.status === 201)).toHaveLength(1);
    // The second click is told the file is already there or on its way, never an error of ours.
    expect(starts.filter((r) => r.status === 200)).toHaveLength(1);
    const itemId = starts[0]!.body.id;
    expect(starts[1]!.body.id).toBe(itemId);
    putBytes(itemId, note());
    // One hands the file over, the other is told it is already on its way; neither is an error of ours.
    const finishes = await Promise.all([finishUpload(seller, itemId), finishUpload(seller, itemId)]);
    expect(finishes.every((r) => [200, 202].includes(r.status))).toBe(true);
    // Two reads of the same item save it once.
    await readMaterial(t.deps, itemId);
    await readMaterial(t.deps, itemId);
    expect(await list()).toHaveLength(1);
    expect(t.files.stored.size).toBe(1);
    expect(await actions()).toEqual(["material_added"]);
  });

  it("answers the finish before the file is read, and only then holds its text", async () => {
    const start = await startUpload(seller, note().length);
    putBytes(start.body.id, note());
    const finish = await finishUpload(seller, start.body.id);
    expect(finish.status).toBe(202);
    expect(finish.body).toMatchObject({ status: "reading" });
    // Nothing has been read yet: the salesperson is not kept waiting for it.
    expect(await row(start.body.id)).toMatchObject({ status: "reading", text: "", chars: 0 });
    expect(await materialReady(t.db, id)).toMatchObject({ ready: false, reason: expect.stringContaining("being read") });
    expect(await actions()).toEqual([]);

    await readMaterial(t.deps, start.body.id);
    expect(await row(start.body.id)).toMatchObject({ status: "ready", text: "They ship 40 orders a day.", chars: 26 });
    expect(await materialReady(t.db, id)).toEqual({ ready: true });
  });

  it("holds a file being read against the five, and a failed one against none", async () => {
    for (let i = 0; i < 4; i++) await upload(seller, note());
    const fifth = await startUpload(seller, note().length);
    putBytes(fifth.body.id, note());
    await finishUpload(seller, fifth.body.id);
    // The fifth is only being read, but it is still one of the five.
    expect((await startUpload(seller, note().length)).status).toBe(400);
    await readMaterial(t.deps, fifth.body.id);
    await t.db.material.update({ where: { id: fifth.body.id }, data: { status: "failed", error: "it holds no text." } });
    // A failed one is on its way out, so it holds no place.
    expect((await startUpload(seller, note().length)).status).toBe(201);
  });

  it("can be removed while it is still uploading, so a stopped upload does not block drafting", async () => {
    const start = await startUpload(seller, note().length);
    expect(start.status).toBe(201);
    const itemId = start.body.id;
    // The browser never managed its PUT, so nothing is in storage and the row sits at "uploading".
    expect(await materialReady(t.db, id)).toMatchObject({ ready: false, reason: expect.stringContaining("still uploading") });
    expect((await remove(seller, itemId)).status).toBe(204);
    expect(await list()).toHaveLength(0);
    expect(await materialReady(t.db, id)).toEqual({ ready: true });
  });

  it("saves nothing when a finish arrives after the item was removed", async () => {
    const start = await startUpload(seller, note().length);
    const itemId = start.body.id;
    putBytes(itemId, note());
    expect((await remove(seller, itemId)).status).toBe(204);
    // The PUT landed after all, and the browser went on to finish; the row it names is gone.
    expect((await finishUpload(seller, itemId)).status).toBe(404);
    expect(await t.db.material.count()).toBe(0);
    expect(await actions()).not.toContain("material_added");
  });

  it("is removed from storage too", async () => {
    const { start } = await upload(seller, note());
    expect((await remove(seller, start.body.id)).status).toBe(204);
    expect(t.files.stored.size).toBe(0);
    expect(await t.db.material.count()).toBe(0);
  });

  it("may be downloaded only by those who may open the proposal in full", async () => {
    const { start } = await upload(seller, note());
    for (const user of [seller, await t.addUser("admin")]) {
      const res = await download(user, start.body.id);
      expect(res.status).toBe(200);
      expect(res.text).toBe(note().toString());
      expect(res.headers["content-disposition"]).toContain("attachment");
    }
    expect((await download(await t.addUser("salesperson"), start.body.id)).status).toBe(403);
  });

  it("is refused to anyone but the owner, or once archived, and nothing is stored", async () => {
    expect((await startUpload(await t.addUser("admin"), note().length)).status).toBe(403);
    await t.db.proposal.update({ where: { id }, data: { archivedAt: new Date() } });
    const archived = await startUpload(seller, note().length);
    expect(archived.status).toBe(409);
    expect(archived.body.error).toContain("Restore");
    expect(t.files.stored.size).toBe(0);
  });
});

/** Asks again every 50 ms until the check gives something back, or the time is up. */
async function waitFor<T>(check: () => Promise<T | null>, withinMs = 10_000) {
  const until = Date.now() + withinMs;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (Date.now() > until) throw new Error("it never happened");
    await new Promise((wake) => setTimeout(wake, 50));
  }
}

describe("when something breaks", () => {

  it("keeps a file whose storage was down, so the next try can read it", async () => {
    const start = await startUpload(seller, note().length);
    putBytes(start.body.id, note());
    expect((await finishUpload(seller, start.body.id)).status).toBe(202);
    vi.spyOn(t.files, "download").mockRejectedValueOnce(new Error("storage down"));
    // Thrown, not swallowed: that is what makes BullMQ try again.
    await expect(readMaterial(t.deps, start.body.id)).rejects.toThrow("storage down");
    expect(await row(start.body.id)).toMatchObject({ status: "reading", text: "" });
    expect(t.files.stored.size).toBe(1);
    // The next try finds the same bytes and reads them.
    await readMaterial(t.deps, start.body.id);
    expect(await row(start.body.id)).toMatchObject({ status: "ready", text: "They ship 40 orders a day." });
    expect(await actions()).toEqual(["material_added"]);
  });

  it("keeps a file whose record could not be saved, so the next try can save it", async () => {
    const start = await startUpload(seller, note().length);
    putBytes(start.body.id, note());
    await finishUpload(seller, start.body.id);
    vi.spyOn(t.db, "$transaction").mockImplementationOnce(() => Promise.reject(new Error("database down")));
    await expect(readMaterial(t.deps, start.body.id)).rejects.toThrow("database down");
    expect(await row(start.body.id)).toMatchObject({ status: "reading" });
    await readMaterial(t.deps, start.body.id);
    expect(await row(start.body.id)).toMatchObject({ status: "ready" });
  });

  it("re-queues a file left being read with no job behind it", async () => {
    const start = await startUpload(seller, note().length);
    putBytes(start.body.id, note());
    await finishUpload(seller, start.body.id);
    // What a restart leaves: the row says reading, and Redis has lost the job.
    await (await t.queues.queue("material").getJob(start.body.id))!.remove();
    expect(await t.queues.queue("material").getJob(start.body.id)).toBeUndefined();
    await sweepReads(t.deps);
    expect(await t.queues.queue("material").getJob(start.body.id)).toBeDefined();
  });

  it("gives up after three tries and says so on the item", async () => {
    // Its own server, so the worker here cannot touch the other tests' items.
    const own = await testApp();
    try {
      const owner = await own.addUser("salesperson");
      const proposalId = (
        await own.db.proposal.create({
          data: {
            ownerId: owner.id,
            requestKey: randomUUID(),
            clientName: "Ada",
            clientEmail: "ada@acme.example",
            company: "Acme",
            callDate: new Date("2026-01-15"),
            needs: "n",
            goals: "g",
            scope: "s",
            services: "s",
            timeline: "6 weeks",
            price: "$1",
          },
        })
      ).id;
      const started = await request(own.app)
        .post(`/api/proposals/${proposalId}/material/file/start`)
        .set(owner.header)
        .send({ requestKey: randomUUID(), kind: "CLIENT_INFO", name: "notes.txt", size: 26 });
      own.files.stored.set(`${proposalId}/${started.body.id}`, note());
      await request(own.app).post(`/api/proposals/${proposalId}/material/file/${started.body.id}/finish`).set(owner.header).send();
      // Storage never answers, however many times it is asked.
      vi.spyOn(own.files, "download").mockRejectedValue(new Error("storage down"));
      // The finish queued a job that waits five seconds between tries; swap it for one that does not, or this test
      // would spend half a minute proving a wait we already chose.
      await (await own.queues.queue("material").getJob(started.body.id))!.remove();
      const stop = startReadingFiles(own.deps, { sweepMs: 60_000 });
      await queueRead(own.queues, started.body.id, 10);
      const failed = await waitFor(async () => {
        const item = await own.db.material.findUnique({ where: { id: started.body.id } });
        return item?.status === "failed" ? item : null;
      });
      expect(failed.error).toContain("Upload it again");
      stop();
    } finally {
      await own.close();
    }
  }, 20_000);

  it("clears an upload that stopped half-way, once it is old, including an orphaned storage object", async () => {
    const data = { proposalId: id, requestKey: randomUUID(), addedById: seller.id, kind: "CLIENT_INFO" as const, status: "uploading" as const, name: "a.txt", fileType: "pending" };
    const fresh = await t.db.material.create({ data });
    const old = await t.db.material.create({ data: { ...data, requestKey: randomUUID(), createdAt: new Date(Date.now() - 11 * 60_000) } });
    // The browser PUT the bytes straight to storage, but nothing ever called finish.
    putBytes(old.id, note());
    await cleanUp(t.deps);
    expect((await t.db.material.findMany()).map((m) => m.id)).toEqual([fresh.id]);
    expect(t.files.stored.size).toBe(0);
  });

  it("finishes a removal later if storage was down", async () => {
    const { start } = await upload(seller, note());
    vi.spyOn(t.files, "remove").mockRejectedValueOnce(new Error("storage down"));
    expect((await remove(seller, start.body.id)).status).toBe(204);
    expect(await list()).toEqual([]);
    expect(t.files.stored.size).toBe(1);
    await cleanUp(t.deps);
    expect(t.files.stored.size).toBe(0);
    expect(await t.db.material.count()).toBe(0);
  });
});
