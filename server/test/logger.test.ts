import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

/** Runs the real log in a process of its own, twice, with a stand-in for Sentry. */
async function run(mode: "development" | "production") {
  const sentry: string[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      sentry.push(body);
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const folder = mkdtempSync(join(tmpdir(), "pitchbase-log-"));
  const script = `
    const { startSentry, flushReports } = await import("./src/core/monitoring.ts");
    const { log, safeError } = await import("./src/core/logger.ts");
    startSentry("http://key@127.0.0.1:${port}/1", "test");
    log.info("normal line");
    log.error({ proposalId: "p1", error: safeError(new Error("made-up fault")) }, "failed line");
    await flushReports();
    process.exit(0);`;
  // The log opens its file as it loads, so the folder is changed first.
  const code = `process.chdir(${JSON.stringify(folder)});${script.replaceAll("./src/", new URL("../src/", import.meta.url).href)}`;
  const start = () => promisify(execFile)(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { cwd: new URL("..", import.meta.url), env: { PATH: process.env.PATH, NODE_ENV: mode } });
  await start();
  const { stdout } = await start();
  server.close();
  const path = join(folder, "logs/app.log");
  return { stdout, sentry: sentry.join(), file: existsSync(path) ? readFileSync(path, "utf8") : undefined };
}

describe("where the log goes", () => {
  it("writes a local run to the terminal, logs/app.log and Sentry, and keeps earlier runs", async () => {
    const { stdout, sentry, file } = await run("development");
    for (const place of [stdout, sentry, file]) for (const line of ["normal line", "failed line"]) expect(place).toContain(line);
    expect(file?.match(/normal line/g)).toHaveLength(2);
    expect(file).toMatch(/^\[\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC\] INFO: normal line$/m);
    expect(file).toContain("made-up fault");
  }, 30_000);

  it("writes a live run as one JSON object a line and to Sentry, with no file", async () => {
    const { stdout, sentry, file } = await run("production");
    const lines = stdout.trim().split("\n").map((line) => JSON.parse(line) as object);
    expect(lines).toMatchObject([
      { level: "info", service: "pitchbase-server", msg: "normal line" },
      { level: "error", service: "pitchbase-server", msg: "failed line", proposalId: "p1", error: { message: "made-up fault" } },
    ]);
    expect(sentry).toContain("normal line");
    expect(sentry).toContain("failed line");
    expect(file).toBeUndefined();
  }, 30_000);
});
