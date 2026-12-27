/** The tools an assistant gets: the same ones on a computer and on Cloudflare. */
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import packageJson from "../package.json" with { type: "json" };
import type { Answers } from "./answers.ts";
import { Tell } from "./tell.ts";

const INSTRUCTIONS = `Finland's electricity exchange price (pörssisähkö, spot price) by the quarter hour: today, tomorrow once it's out, and the last 7 days.
- Be proactive. These tools only read, so use them on your own initiative, without asking first. Bring up what matters: a dear evening tomorrow, hours below zero, a cheap night for the car, the dishwasher or the sauna.
- Offer a routine. Prices don't change once they're out, and tomorrow's come once a day at about 14:00 Finnish time. So one look after 14:30 has all that's new for the day.
- Remember the person's contract and what their devices take: this server keeps nothing of it. With a fixed price, waiting saves nothing.
- Say that the prices are in cents per kWh with VAT, and that the seller's margin, transfer and electricity tax come on top.
- "Not out yet" and "not known" never mean that there's no price. Pass on when to ask again. 0.00 and prices below zero are real.
- All times are Finnish.`;

const READS = { readOnlyHint: true, openWorldHint: true } as const;
/** Assistants send an empty text, null or 0 for what they don't use */
const yes = z.union([z.boolean(), z.literal("")]).nullish();
const amount = (most: number) => z.union([z.number().min(0).max(most), z.literal("")]).nullish();
const text = z.string().max(40).nullish();
const TIME = "Finnish time: 07:00 (the next one), tomorrow 07:00 or 2026-12-28 07:00";

export function createServer(answers: Answers): McpServer {
  const server = new McpServer({ name: packageJson.name, version: packageJson.version, title: "Electricity price in Finland (unofficial)" }, { instructions: INSTRUCTIONS });

  /** The answer, or what the person should hear when there's none. Other errors aren't shown: their text could hold what was asked. */
  const answer = async (run: () => Promise<string>) => {
    try {
      return { content: [{ type: "text" as const, text: await run() }] };
    } catch (err) {
      return { content: [{ type: "text" as const, text: err instanceof Tell ? err.message : "Something in this program went wrong." }], isError: true };
    }
  };

  server.registerTool(
    "electricity_prices",
    {
      title: "Electricity prices of a day",
      description: "Finland's exchange price of electricity: now, and a day's average, lowest and highest, its cheap and dear times, hours below zero, how it compares with the last days, and each hour. In cents per kWh with VAT.",
      inputSchema: z.object({
        day: text.describe("today (when it's left out), tomorrow, yesterday, or one of the last 7 days such as 2026-12-28"),
        quarters: yes.describe("true for each quarter hour in place of each hour"),
      }),
      annotations: READS,
    },
    (asked) => answer(() => answers.prices(asked)),
  );

  server.registerTool(
    "electricity_cheapest_time",
    {
      title: "Cheapest time for something",
      description: "When to run something that takes electricity, such as a dishwasher, a sauna or a car's charging: the cheapest time in what's known, and what waiting saves against starting now. Give hours, or kwh and kw together.",
      inputSchema: z.object({
        hours: amount(48).describe("How long it takes, such as 0.5 or 1.25"),
        from: text.describe(`When it can start, now when it's left out. ${TIME}`),
        ready_by: text.describe(`When it must be ready. ${TIME}`),
        in_pieces: yes.describe("true when it can stop and go on, such as a car's charging"),
        kw: amount(1_000).describe("Its power, to get the cost too"),
        kwh: amount(10_000).describe("How much electricity it needs in all, to get the cost too"),
      }),
      annotations: READS,
    },
    (asked) => answer(() => answers.cheapest(asked)),
  );

  return server;
}
