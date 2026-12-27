/** What's only this project's in its public server: the same tools and answers as a person's own, and nothing kept of what somebody asked. */
import { readFileSync } from "node:fs";
import type { Client } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";
import about from "../../../public.json" with { type: "json" };
import { Gate } from "../../../src/data/gate.ts";
import { send } from "../../../src/data/send.ts";
import { Volton } from "../../../src/data/volton.ts";
import { KEPT, SOURCES } from "../../../src/public/own.ts";
import { page } from "../../../src/public/pages.ts";
import { askingFor, SharedKept, turns } from "../../../src/public/sharing.ts";
import { VOLTON } from "../../emulator/hosts.ts";
import { call, computer } from "../../support/computer.ts";
import { publicServer } from "../../support/public.ts";
import { onDisk, program } from "../../support/setup.ts";

const QUESTIONS: [string, Record<string, unknown>][] = [
  ["prices", {}],
  ["prices", { day: "tomorrow" }],
  ["prices", { day: "yesterday", quarters: true }],
  ["prices", { day: "2019-08-07" }],
  ["cheapest_time", { hours: 1, from: "tomorrow 00:00", ready_by: "tomorrow 01:00", kw: 2 }],
  ["cheapest_time", {}],
];

test("has the same tools as a person's own server, and gives the same answers", async () => {
  const [here, at] = [await computer(), await publicServer()];
  const [mine, theirs] = [await here.assistant(), await at.assistant()];
  expect((await theirs.listTools()).tools).toEqual((await mine.listTools()).tools);
  expect(theirs.getInstructions()).toBe(mine.getInstructions());
  const answers = async (client: Client) => {
    const all: string[] = [];
    // A quarter can begin in between
    for (const [name, args] of QUESTIONS) all.push((await call(client, name, args)).replace(/^Now.*\n/, "").replaceAll(" (over)", ""));
    return all;
  };
  const all = await answers(theirs);
  expect(all).toEqual(await answers(mine));
  expect(all[0]).toMatch(/^Today, .*: average /);
  expect(at.hosts.asked).toEqual(["feed"]);
  // The words on its page are the server's too
  expect(theirs.getServerVersion()!.title).toBe(about.title.en);
});

describe("everybody has the same prices", () => {
  test("from one reading, whoever asks, also at once and after the server has ended", async () => {
    const at = await publicServer();
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => at.assistant(`192.0.2.${i}`)));
    for (const said of await Promise.all(all.map((client) => call(client, "prices")))) expect(said).toContain("\nToday, ");
    await at.evict();
    expect(await call(await at.assistant("198.51.100.7"), "prices")).toContain("\nToday, ");
    expect(at.hosts.asked).toEqual(["feed"]);
  });

  test("on the worst day too the feed is asked no more often for many than for one, and fits into its hour", async () => {
    const at = await program("2027-02-10T13:00:00+02:00");
    // It stopped in the morning, so from 13:45 on something is missing all day
    at.hosts.stopped = Date.parse("2027-02-10T09:00:00+02:00");
    const volton = new Volton(new Gate(new SharedKept(at.database, undefined, () => at.clock.at), send, turns()));
    for (let minute = 0; minute < 180; minute++) {
      await askingFor(`192.0.2.${minute}`, () => volton.known());
      at.clock.at += 60_000;
    }
    const [source] = SOURCES;
    expect(at.hosts.heard).toHaveLength(1 + 14);
    expect(source).toMatchObject({ id: VOLTON, alike: true });
    expect(source!.most).toBeGreaterThan(6);
  });
});

test("nothing is written down of who asked, or what, as its page and SECURITY.md say", async () => {
  const at = await publicServer({ tells: true });
  const client = await at.assistant("192.0.2.1");
  await call(client, "prices");
  await at.told();
  for (const args of [{ hours: 1.75, kw: 7.77 }, { hours: 2, from: "tomorrow 04:56" }]) await call(client, "cheapest_time", args);
  await call(client, "prices", { day: "2019-08-07" });
  // Not a row: the free plan counts them
  expect((await at.told()).written).toBe(0);
  await at.mf.dispose();
  const saved = onDisk(at.folder);
  expect(saved).toContain(`times asked ${VOLTON}`);
  for (const asked of ["7.77", "1.75", "04:56", "2019-08-07", "192.0.2.1", ` by `]) expect(saved, asked).not.toContain(asked);
  const text = await page(new Request("https://some.example.com/", { headers: { Accept: "text/markdown" } })).text();
  expect(text).toContain(KEPT.en);
  expect([KEPT.en, KEPT.fi]).toEqual([expect.stringMatching(/so it never notes a group\..*What you ask isn't kept\.$/), expect.stringMatching(/ei koskaan merkitä muistiin\..*Kysymyksiäsi se ei säilytä\.$/)]);
  expect(readFileSync("SECURITY.md", "utf8")).toContain("**It keeps nothing of what somebody asks,");
});
