/** public.json: how the public server describes itself, to its own pages and to whoever lists it. */
import { readFileSync } from "node:fs";
import { Ajv } from "@modelcontextprotocol/server/validators/ajv";
import { describe, expect, test } from "vitest";
import about from "../public.json" with { type: "json" };
import schema from "../public.schema.json" with { type: "json" };
import { BACK, HERE, HOST, USUAL } from "../src/data/volton.ts";
import { type FakeHosts, type Instead } from "./emulator/hosts.ts";
import { program } from "./support/setup.ts";

const valid = new Ajv({ strict: false }).compile(schema);

test("is as its schema says, which misses nothing", () => {
  expect(valid(about), JSON.stringify(valid.errors)).toBe(true);
  for (const field of schema.required) expect(valid({ ...about, [field]: undefined }), field).toBe(false);
  for (const wrong of [
    { description: { ...about.description, fi: "x".repeat(101) } },
    { description: { en: "Only one language" } },
    { subdomain: "electricity" },
    { examples: { ...about.examples, en: about.examples.en.slice(0, 1) } },
    { sources: [{ ...about.sources[0], licence: undefined }] },
    { check: { ...about.check, expect: [] } },
  ]) expect(valid({ ...about, ...wrong }), JSON.stringify(wrong)).toBe(false);
});

test("knows nothing of where it's listed, and says what the source allows", () => {
  const text = JSON.stringify(about);
  const hosts = new Set((text.match(/https?:\/\/[^\s")]+/g) ?? []).map((url) => new URL(url).host));
  expect(hosts).toEqual(new Set([HOST.id, "creativecommons.org"]));
  expect(about.sources).toHaveLength(1);
  const { licence } = about.sources[0]!;
  for (const said of [licence.en, licence.fi]) expect(said).toMatch(/^CC BY 4\.0 \(.*Elering.*Baltic Transparency Dashboard.*ENTSO-E/);
  expect([licence.en, licence.fi]).toEqual([expect.stringContaining("it isn't settled whether everybody may pass them on"), expect.stringContaining("eikä ole varmaa, saako niitä jakaa vapaasti eteenpäin")]);
  expect(readFileSync("docs/sources.md", "utf8")).toContain("CC BY 4.0");
  expect(about.sources[0]!.covers.fi).toBe("Suomen pörssisähkön hinnat vartin tarkkuudella. Hinnat julkaistaan edellisenä päivänä. Arvonlisävero ja keskiarvot on laskettu tällä palvelimella");
  // One price for the whole of Finland
  expect(about.places).toEqual([]);
});

test("says in both languages what the prices are, and when they come", () => {
  const { en, fi } = { en: JSON.stringify([about.about.en, about.questions.en, about.cannot.en]), fi: JSON.stringify([about.about.fi, about.questions.fi, about.cannot.fi]) };
  for (const said of ["cents per kWh with VAT", "without VAT when they're below zero", "margin, transfer and electricity tax", "With a fixed price", `at about ${USUAL}`, `by about ${HERE}`, `the last ${BACK} days`, `more than ${BACK} days ago`]) expect(en).toContain(said);
  for (const said of ["sentteinä kilowattitunnilta", "vartin tarkkuudella", "sisältävät arvonlisäveron. Miinushintoihin veroa ei ole lisätty.", "marginaali, sähkönsiirto ja sähkövero", "kiinteähintaista", `noin kello ${USUAL.slice(0, 2)}`, `noin kello ${HERE.replace(":", ".")}`, "seitsemän viime päivän"]) expect(fi).toContain(said);
  expect(BACK).toBe(7);
});

describe("the question that shows whether it works", () => {
  const { check } = about;
  /** In a program that has asked nothing yet */
  async function answered(now: string, change: (hosts: FakeHosts) => void = () => undefined): Promise<boolean> {
    const { hosts, answers } = await program(now);
    change(hosts);
    const text = await answers.prices(check.arguments).catch((err: Error) => err.message);
    return check.expect.every((said) => text.includes(said));
  }

  test("is one that a tool answers", () => expect(check).toMatchObject({ tool: "electricity_prices", arguments: {} }));

  test.each(["2026-12-24T18:00:00+02:00", "2027-01-01T00:00:00+02:00", "2027-03-28T04:00:00+03:00", "2027-06-25T13:59:00+03:00", "2027-10-31T03:30:00+03:00", "2027-10-31T03:30:00+02:00", "2027-07-01T23:59:00+03:00"])("is answered at %s, also when tomorrow is late or the prices are 0 and below", async (now) => {
    expect(await answered(now)).toBe(true);
    expect(await answered(now, (hosts) => (hosts.out = "23:20"))).toBe(true);
    for (const price of [0, -10]) expect(await answered(now, (hosts) => (hosts.price = () => price))).toBe(true);
  });

  test("isn't, when the feed has stopped", async () => {
    expect(await answered("2027-02-11T09:00:00+02:00", (hosts) => (hosts.stopped = Date.parse("2027-02-10T09:00:00+02:00")))).toBe(false);
  });

  test.each<[string, Instead | "hang up"]>([
    ["nothing", "hang up"],
    ["a refusal", { status: 403 }],
    ["too many questions", { status: 429 }],
    ["an error", { status: 500 }],
    ["no such page", { status: 404 }],
    ["a web page", { body: "<html>Maintenance</html>" }],
    ["another form", { body: '{"rows":[]}' }],
  ])("isn't, when Volton answers with %s", async (_, instead) => {
    expect(await answered("2027-05-10T08:00:00+03:00", (hosts) => (hosts.instead = () => instead))).toBe(false);
  });
});
