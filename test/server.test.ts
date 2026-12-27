/** What an assistant is told about the tools, what it may send them, and what it hears when this program has a fault. */
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";
import type { Answers } from "../src/answers.ts";
import { createServer } from "../src/server.ts";
import { Tell } from "../src/tell.ts";
import { later, program } from "./support/setup.ts";

async function connected(answers: Partial<Answers> = {}): Promise<Client> {
  const [here, there] = InMemoryTransport.createLinkedPair();
  await createServer(answers as Answers).connect(there);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(here);
  later(() => client.close());
  return client;
}

describe("the tools", () => {
  test("are two, which only read, and say what they're for", async () => {
    const client = await connected();
    expect(client.getServerVersion()).toMatchObject({ name: "fi-electricity-price-mcp-app", title: "Electricity price in Finland (unofficial)" });
    const { tools } = await client.listTools();
    expect(tools.map((t) => [t.name, t.title, t.annotations])).toEqual([
      ["electricity_prices", "Electricity prices of a day", { readOnlyHint: true, openWorldHint: true }],
      ["electricity_cheapest_time", "Cheapest time for something", { readOnlyHint: true, openWorldHint: true }],
    ]);
    const said = Object.fromEntries(tools.map((t) => [t.name, `${t.description} ${JSON.stringify(t.inputSchema)}`]));
    expect(said["electricity_prices"]).toMatch(/In cents per kWh with VAT\..*tomorrow, yesterday, or one of the last 7 days/);
    expect(said["electricity_cheapest_time"]).toMatch(/Give hours, or kwh and kw together\..*such as a car's charging/);
  });

  test("the instructions tell an assistant to be proactive, and what the prices aren't", async () => {
    const said = (await connected()).getInstructions()!;
    for (const words of ["on your own initiative, without asking first", "Offer a routine", "One look after 14:30 has all that's new for the day".toLowerCase(), "margin, transfer and electricity tax come on top", '"Not out yet" and "not known" never mean that there\'s no price', "All times are Finnish"]) expect(said.toLowerCase()).toContain(words.toLowerCase());
  });

  test("what an assistant doesn't use may be empty, null or 0", async () => {
    const client = await connected((await program("2027-02-10T18:20:00+02:00")).answers);
    const ask = async (name: string, args: object) => ((await client.callTool({ name, arguments: { ...args } })) as { content: { text: string }[]; isError?: boolean }).content[0]!.text;
    for (const args of [{}, { day: "", quarters: "" }, { day: null, quarters: null }]) expect(await ask("electricity_prices", args)).toMatch(/^Now, 18:15–18:30/);
    for (const args of [{ hours: 1 }, { hours: 1, from: "", ready_by: "", in_pieces: "", kw: "", kwh: "" }, { hours: 1, from: null, ready_by: null, in_pieces: null, kw: 0, kwh: 0 }]) expect(await ask("electricity_cheapest_time", args)).toMatch(/^Cheapest 1 h in a row: Thu 11 February 03:00–04:00/);
    for (const args of [{ hours: -1 }, { hours: 49 }, { hours: 1, kw: 1_001 }, { hours: 1, from: "x".repeat(41) }]) expect(await client.callTool({ name: "electricity_cheapest_time", arguments: args })).toMatchObject({ isError: true });
  });

  test("a fault of this program is one, and its words stay here: they could hold what was asked", async () => {
    const failing = (err: Error) => connected({ prices: () => Promise.reject(err) }).then((client) => client.callTool({ name: "electricity_prices", arguments: { day: "today" } }));
    expect(await failing(new TypeError("today is undefined"))).toMatchObject({ isError: true, content: [{ type: "text", text: "Something in this program went wrong." }] });
    expect(await failing(new Tell("Try again."))).toMatchObject({ isError: true, content: [{ type: "text", text: "Try again." }] });
  });
});
