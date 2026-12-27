import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { clear, FILE, LOCK, locked, openKept } from "../src/local/files.ts";
import { call, computer } from "./support/computer.ts";
import { later, onDisk, temporaryFolder, until } from "./support/setup.ts";

const ended = (child: { once(event: "exit", fn: (code: number | null) => void): unknown }) => new Promise<number | null>((done) => child.once("exit", done));
const FOUND = "\nToday, ";
const HELLO = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } };

describe("the command", () => {
  test("answers an assistant, and what it read is there the next time, in a folder that only this person can read", async () => {
    const pc = await computer();
    const first = await pc.assistant();
    expect(await call(first, "prices")).toContain(FOUND);
    await first.close();
    expect(await call(await pc.assistant(), "prices")).toContain(FOUND);
    expect(pc.hosts.asked).toEqual(["feed"]);
    if (process.platform !== "win32") {
      expect(statSync(pc.folder).mode & 0o777).toBe(0o700);
      for (const file of readdirSync(pc.folder)) expect(statSync(join(pc.folder, file)).mode & 0o077, file).toBe(0);
    }
  });

  test("two assistants at once: the source is asked once", async () => {
    const pc = await computer();
    const [one, two] = await Promise.all([pc.assistant(), pc.assistant()]);
    for (const text of await Promise.all([one, two, one, two].map((c) => call(c, "prices")))) expect(text).toContain(FOUND);
    expect(pc.hosts.asked).toEqual(["feed"]);
  });

  test("ends with its assistant, also while a service hasn't answered", async () => {
    const pc = await computer();
    let answer = (): void => undefined;
    pc.hosts.instead = () => new Promise((done) => (answer = () => done(undefined)));
    const child = pc.start();
    const end = ended(child);
    const say = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    say(HELLO);
    say({ method: "notifications/initialized" });
    say({ id: 2, method: "tools/call", params: { name: "electricity_prices", arguments: {} } });
    await until("the service to be asked", () => pc.hosts.heard.length === 1);
    const left = Date.now();
    child.stdin.end();
    expect(await end).toBe(0);
    // Not only once the service has been given up
    expect(Date.now() - left).toBeLessThan(10_000);
    answer();
  });

  test("ends at once and without a word when nobody reads its answers any more, also while a service hasn't answered", async () => {
    const pc = await computer();
    pc.hosts.instead = () => new Promise(() => undefined);
    const child = pc.start();
    const end = ended(child);
    let [answers, faults] = ["", ""];
    child.stdout.on("data", (d) => (answers += d));
    child.stderr.on("data", (d) => (faults += d));
    const say = (message: object) => child.stdin.on("error", () => undefined).write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    say(HELLO);
    await until("the first answer", () => answers.includes("\n"));
    say({ method: "notifications/initialized" });
    say({ id: 2, method: "tools/call", params: { name: "electricity_prices", arguments: {} } });
    await until("the service to be asked", () => pc.hosts.heard.length === 1);
    const left = Date.now();
    child.stdout.destroy();
    say({ id: 3, method: "ping" });
    expect([await end, faults]).toEqual([0, ""]);
    expect(Date.now() - left).toBeLessThan(10_000);
  });

  test.runIf(process.platform !== "win32")("only the protocol is on standard output, and nothing is logged, whatever a library says", async () => {
    const child = (await computer()).start([], "process.on('SIGUSR2', () => { for (const way of ['log', 'info', 'debug', 'warn', 'error']) console[way](way + ' secret'); process.stderr.write('.'); })");
    let [answers, others] = ["", ""];
    child.stdout.on("data", (d) => (answers += d));
    child.stderr.on("data", (d) => (others += d));
    child.stdin.write(`${JSON.stringify(HELLO)}\n`);
    await until("the first answer", () => answers.includes("\n"));
    child.kill("SIGUSR2");
    await until("the library to have spoken", () => others.includes("."));
    expect(others).toBe(".");
    expect(answers).not.toContain("secret");
  });

  test.runIf(process.platform !== "win32" && process.getuid?.() !== 0)("a fault of its own is told without its text", async () => {
    const pc = await computer();
    mkdirSync(pc.folder);
    writeFileSync(join(pc.folder, FILE), "", { mode: 0o400 });
    for (const args of [[], ["reset"]]) expect(await pc.run(args)).toEqual({ code: 1, stdout: "", stderr: "Something in this program went wrong.\n" });
    expect(existsSync(join(pc.folder, FILE))).toBe(true);
  });

  test("nothing about what was asked is on the disk", async () => {
    const pc = await computer();
    const client = await pc.assistant();
    expect(await call(client, "cheapest_time", { hours: 1.75, kw: 7.77, from: "now" })).toContain("Cheapest 1 h 45 min");
    const { database, close } = openKept(join(pc.folder, FILE));
    later(close);
    expect(database.all("SELECT name FROM kept").map((r) => r["name"])).toEqual(["feed", "times asked public-data.volton.energy"]);
  });

  test("reset deletes everything, also a damaged file", async () => {
    const pc = await computer();
    await call(await pc.assistant(), "prices");
    expect(onDisk(pc.folder)).toContain("times asked");
    expect(await pc.run(["reset"])).toMatchObject({ code: 0, stdout: expect.stringContaining("Everything it kept is deleted") });
    expect(onDisk(pc.folder)).not.toContain("times asked");
    const { database, close } = openKept(join(pc.folder, FILE));
    expect(database.all("SELECT * FROM kept")).toEqual([]);
    close();
    writeFileSync(join(pc.folder, FILE), "x".repeat(8192));
    expect(await pc.run([])).toMatchObject({ code: 1, stderr: expect.stringContaining("is damaged. Delete it with the command reset") });
    expect(await pc.run(["reset"])).toMatchObject({ code: 0 });
    expect(existsSync(join(pc.folder, FILE))).toBe(false);
  });

  test("after a reset, an assistant that's open goes on: it asks again", async () => {
    const pc = await computer();
    const open = await pc.assistant();
    await call(open, "prices");
    expect(await pc.run(["reset"])).toMatchObject({ code: 0 });
    expect(await call(open, "prices")).toContain(FOUND);
    // And it shares what it has with the next one
    await call(await pc.assistant(), "prices");
    expect(pc.hosts.asked).toEqual(["feed", "feed"]);
  });

  test("reset waits while the source is being asked, so nothing is written down after it", async () => {
    const folder = temporaryFolder();
    const { kept, close } = openKept(join(folder, FILE));
    later(close);
    let answer = (): void => undefined;
    const asking = locked(join(folder, LOCK), () => new Promise<void>((done) => (answer = () => done(kept.put("something", 1)))));
    const reset = clear(folder);
    answer();
    expect(kept.get("something")).toBe(1);
    await Promise.all([asking, reset]);
    expect(kept.get("something")).toBeUndefined();
  });

  test("an unknown word explains what there is, and touches nothing", async () => {
    const pc = await computer();
    expect(await pc.run(["setup"])).toMatchObject({ code: 1, stdout: expect.stringContaining("reset     delete the prices that were kept") });
    for (const word of ["--help", "help", "-h", "--version", "-v"]) expect(await pc.run([word]), word).toMatchObject({ code: 0, stdout: expect.stringMatching(/^fi-electricity-price-mcp-app \d+\.\d+\.\d+/) });
    expect(existsSync(pc.folder)).toBe(false);
  });
});
