import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The browser and the server each keep their own copy of the wire types and the form rules.
 * Nothing makes them agree at build time, so this test does: edit one copy and it names the file.
 */
const HERE = new URL("..", import.meta.url).pathname;
const SERVER = join(HERE, "src/contracts");
const CLIENT = join(HERE, "../client/lib/contracts");

const names = (dir: string) => readdirSync(dir).filter((name) => name.endsWith(".ts")).sort();

describe("the contracts both sides share", () => {
  it("holds the same files on each side", () => {
    expect(names(CLIENT)).toEqual(names(SERVER));
  });

  it.each(names(SERVER))("%s is identical on both sides", (name) => {
    const server = readFileSync(join(SERVER, name), "utf8");
    const client = readFileSync(join(CLIENT, name), "utf8");
    // A difference here means the two sides can disagree about what a valid proposal is.
    expect(client, `client/lib/contracts/${name} has drifted from server/src/contracts/${name}`).toBe(server);
  });

  it("never reaches into the server from a contract", () => {
    for (const name of names(SERVER)) {
      const text = readFileSync(join(SERVER, name), "utf8");
      // A contract the browser also runs cannot import Prisma, Express or anything else server-side.
      expect(text, `${name} imports something the browser cannot run`).not.toMatch(/from "@\/(db|generated|services|repositories|integrations|middleware|config|controllers|utils|validation)/);
    }
  });
});
