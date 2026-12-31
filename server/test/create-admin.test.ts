import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAdmin } from "@/services/team/create-admin";
import { testApp } from "./app";

let t: Awaited<ReturnType<typeof testApp>>;
beforeEach(async () => (t = await testApp()));
afterEach(() => t.close());

const boss = { email: "Boss@Example.com", name: "Ada Boss", password: "long-enough-pw" };
const me = (id: string) => request(t.app).get("/api/me").set("Authorization", `Bearer token-${id}`);

describe("first admin script", () => {
  it("makes an admin who can sign in", async () => {
    const { id } = await createAdmin(t.db, t.auth, boss);
    expect((await me(id)).body).toMatchObject({ role: "admin", email: "boss@example.com", name: "Ada Boss" });
  });

  it("changes nothing when run again", async () => {
    const first = await createAdmin(t.db, t.auth, boss);
    const again = await createAdmin(t.db, t.auth, { ...boss, name: "Other", password: "another-password" });
    expect(again).toEqual({ id: first.id, created: false });
    expect((await me(first.id)).body.name).toBe("Ada Boss");
  });

  it("finishes the job if an earlier run made the login but no record", async () => {
    const login = await t.auth.findOrCreateUser("boss@example.com", "old-password");
    expect((await createAdmin(t.db, t.auth, boss)).id).toBe(login.id);
    expect((await me(login.id)).status).toBe(200);
  });

  it("refuses a second admin", async () => {
    await createAdmin(t.db, t.auth, boss);
    await expect(createAdmin(t.db, t.auth, { ...boss, email: "two@example.com" })).rejects.toThrow(/already/);
    expect(t.auth.logins.has("two@example.com")).toBe(false);
  });

  it("does not promote a user who is not an admin", async () => {
    const seller = await t.addUser("salesperson");
    await expect(createAdmin(t.db, t.auth, { ...boss, email: seller.email })).rejects.toThrow(/salesperson/);
  });

  it("refuses a short password or a blank name", async () => {
    await expect(createAdmin(t.db, t.auth, { ...boss, password: "short" })).rejects.toThrow(/8 characters/);
    await expect(createAdmin(t.db, t.auth, { ...boss, name: "  " })).rejects.toThrow(/name/i);
    expect(t.auth.logins.size).toBe(0);
  });
});
