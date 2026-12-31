import { ROLES } from "@/contracts/account";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requireRole, requireUser } from "@/middlewares/auth";
import { CLIENT_URL, testApp } from "./app";

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => (t = await testApp()));
afterAll(() => t.close());

describe("sign-in", () => {
  it.each(ROLES)("tells a joined %s who they are", async (role) => {
    const user = await t.addUser(role);
    const res = await request(t.app).get("/api/me").set(user.header);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: user.id, email: user.email, name: `Test ${role}`, role });
  });

  it.each([
    ["no login", {}],
    ["a bad token", { Authorization: "Bearer nonsense" }],
    ["a token without Bearer", { Authorization: "token-abc" }],
  ])("refuses %s", async (_, header) => {
    const res = await request(t.app).get("/api/me").set(header as Record<string, string>);
    expect(res.status).toBe(401);
    expect(res.body.error).toBeTruthy();
  });

  it("asks for a login on every /api address, even one that does not exist", async () => {
    expect((await request(t.app).post("/api/nothing-here")).status).toBe(401);
    const user = await t.addUser("admin");
    expect((await request(t.app).post("/api/nothing-here").set(user.header)).status).toBe(404);
  });

  it("refuses a login that has no user record", async () => {
    const res = await request(t.app).get("/api/me").set({ Authorization: "Bearer token-00000000-0000-4000-8000-000000000000" });
    expect(res.status).toBe(403);
  });

  it.each(["invited", "revoked"] as const)("refuses a user who is %s", async (status) => {
    const user = await t.addUser("salesperson", status);
    expect((await request(t.app).get("/api/me").set(user.header)).status).toBe(403);
  });

  it("reads role and status afresh on every request", async () => {
    const user = await t.addUser("salesperson");
    const me = () => request(t.app).get("/api/me").set(user.header);
    expect((await me()).body.role).toBe("salesperson");
    await t.db.user.update({ where: { id: user.id }, data: { role: "admin" } });
    expect((await me()).body.role).toBe("admin");
    await t.db.user.update({ where: { id: user.id }, data: { status: "revoked" } });
    expect((await me()).status).toBe(403);
  });

  it("refuses the wrong role", async () => {
    const app = express();
    app.get("/admin-only", requireUser(t.deps), requireRole("admin"), (_req, res) => res.json({ ok: true }));
    const as = async (role: "admin" | "salesperson") => (await request(app).get("/admin-only").set((await t.addUser(role)).header)).status;
    expect(await as("admin")).toBe(200);
    expect(await as("salesperson")).toBe(403);
  });
});

describe("the server's outer edge", () => {
  it("allows the browser from our own site only", async () => {
    const ours = await request(t.app).options("/api/me").set("Origin", CLIENT_URL).set("Access-Control-Request-Method", "GET");
    expect(ours.headers["access-control-allow-origin"]).toBe(CLIENT_URL);
    const theirs = await request(t.app).get("/api/me").set("Origin", "https://evil.example");
    expect(theirs.headers["access-control-allow-origin"]).not.toBe("https://evil.example");
  });

  it("answers broken JSON with a plain 400", async () => {
    const user = await t.addUser("admin");
    const res = await request(t.app).post("/api/me").set(user.header).set("Content-Type", "application/json").send("{bad");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "The request could not be read." });
  });

  it("says the database is unreachable on a database failure, leaking nothing", async () => {
    const broken = await testApp();
    const user = await broken.addUser("admin");
    await broken.close();
    const res = await request(broken.app).get("/api/me").set(user.header);
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: "The database can't be reached. Try again in a few minutes." });
  });
});
