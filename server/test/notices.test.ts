import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { log } from "@/core/logger";
import { notify } from "@/services/notice/notify";
import type { Mailer } from "@/core/integrations/mail";
import { CLIENT_URL, testApp } from "./app";

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => (t = await testApp()));
afterAll(() => t.close());
beforeEach(() => void (t.mail.sent.length = 0));

type User = Awaited<ReturnType<typeof t.addUser>>;
const bell = async (user: User) => (await request(t.app).get("/api/notices").set(user.header)).body;
const tagged = { eventKey: "tagged:p1:1", message: "You were tagged to review Acme", path: "/proposals/p1" } as const;

describe("notices", () => {
  it("shows in the person's bell and is emailed with a link", async () => {
    const user = await t.addUser("salesperson");
    await notify(t.deps, [user.id], tagged);

    expect(await bell(user)).toMatchObject({ unread: 1, notices: [{ message: tagged.message, path: "/proposals/p1", readAt: null }] });
    expect(t.mail.sent).toHaveLength(1);
    expect(t.mail.sent[0]).toMatchObject({ to: user.email, subject: tagged.message });
    expect(t.mail.sent[0]!.html).toContain(`href="${CLIENT_URL}/proposals/p1"`);
  });

  it("notifies several people", async () => {
    const [a, b] = [await t.addUser("salesperson"), await t.addUser("admin")];
    await notify(t.deps, [a.id, b.id], { ...tagged, eventKey: "several" });
    expect((await bell(a)).unread).toBe(1);
    expect((await bell(b)).unread).toBe(1);
    expect(t.mail.sent.map((email) => email.to).sort()).toEqual([a.email, b.email].sort());
  });

  it("tells a person once however often the same event runs", async () => {
    const [a, b] = [await t.addUser("salesperson"), await t.addUser("salesperson")];
    const event = { ...tagged, eventKey: "repeat" };
    await notify(t.deps, [a.id], event);
    await notify(t.deps, [a.id, b.id, b.id], event);
    expect((await bell(a)).unread).toBe(1);
    expect((await bell(b)).unread).toBe(1);
    expect(t.mail.sent.map((email) => email.to)).toEqual([a.email, b.email]);

    await notify(t.deps, [a.id], { ...tagged, eventKey: "another" });
    expect((await bell(a)).unread).toBe(2);
  });

  it.each(["revoked", "invited"] as const)("gives a person who is %s nothing", async (status) => {
    const user = await t.addUser("salesperson", status);
    await notify(t.deps, [user.id], { ...tagged, eventKey: status });
    expect(t.mail.sent).toHaveLength(0);
    expect(await t.db.notice.count({ where: { userId: user.id } })).toBe(0);
  });

  describe("when the email fails", () => {
    const refusal = { name: "validation_error", message: "Invalid to address: client@acme.example", statusCode: 422 } as const;
    afterEach(() => {
      t.mail.failWith = null;
      vi.restoreAllMocks();
    });

    const broken: [string, () => Mailer][] = [
      ["Resend refuses", () => ((t.mail.failWith = refusal), t.mail.mail)],
      [
        "Resend throws",
        () => async () => {
          throw new Error("socket closed for client@acme.example");
        },
      ],
      ["Resend never answers", () => () => new Promise<never>(() => {})],
    ];

    it.each(broken)("still shows the bell notice and logs no details when %s", async (name, mail) => {
      const logged = vi.spyOn(log, "error");
      const user = await t.addUser("salesperson");
      await notify({ ...t.deps, mail: mail() }, [user.id], { ...tagged, eventKey: name });

      expect((await bell(user)).unread).toBe(1);
      expect(logged).toHaveBeenCalledOnce();
      const line = JSON.stringify(logged.mock.calls);
      for (const secret of ["acme.example", "Acme", user.email]) expect(line).not.toContain(secret);
    });
  });

  it("escapes text from users in the email", async () => {
    const user = await t.addUser("salesperson");
    const message = `<img src=x onerror="alert(1)">\n& 'Co' asked for changes`;
    await notify(t.deps, [user.id], { eventKey: "escape", message, path: `/proposals/a"b` });

    const email = t.mail.sent[0]!;
    expect(email.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;Co&#39; asked for changes");
    expect(email.html).not.toContain("<img");
    expect(email.html).not.toContain(`a"b`);
    expect(email.subject).not.toContain("\n");
  });

  it("lets people see and mark read only their own notices", async () => {
    const [owner, other] = [await t.addUser("salesperson"), await t.addUser("admin")];
    await notify(t.deps, [owner.id], { ...tagged, eventKey: "private" });
    const { id } = (await bell(owner)).notices[0];
    const read = (user: User, noticeId = id) => request(t.app).post(`/api/notices/${noticeId}/read`).set(user.header);

    expect(await bell(other)).toEqual({ unread: 0, notices: [] });
    expect((await read(other)).status).toBe(404);
    expect((await read(owner, "not-an-id")).status).toBe(404);
    expect((await bell(owner)).unread).toBe(1);

    expect((await read(owner)).status).toBe(204);
    expect((await read(owner)).status).toBe(204);
    const after = await bell(owner);
    expect(after.unread).toBe(0);
    expect(after.notices[0].readAt).toEqual(expect.any(String));
  });

  it("needs a login, and a revoked person loses the bell", async () => {
    expect((await request(t.app).get("/api/notices")).status).toBe(401);
    const user = await t.addUser("salesperson", "revoked");
    expect((await request(t.app).get("/api/notices").set(user.header)).status).toBe(403);
  });
});
