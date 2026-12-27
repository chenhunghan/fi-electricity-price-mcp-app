/**
 * The exchange prices for Finland, from Volton's open feed: about eight days, up to
 * the end of what's published. What was seen of it: docs/sources.md.
 */
import { Tell } from "../tell.ts";
import { addDays, dateOf, HOUR, momentAt, QUARTER, type Span, startOf, wholeDay } from "../when.ts";
import { quartersIn } from "../prices.ts";
import type { Gate, Host } from "./gate.ts";

export const HOST: Host = { id: "public-data.volton.energy", name: "Volton's price feed", most: 10 };
const FEED = `https://${HOST.id}/v1/day-ahead-spot-fi/latest.json`;
/** The words that Volton asks for, and what was changed */
export const SOURCE = `Source: Volton Technology OÜ (https://${HOST.id}), CC BY 4.0, based on Elering / Baltic Transparency Dashboard / ENTSO-E public data. VAT and averages were added here.`;

/** After a reading, so long nothing newer is looked for */
export const AGAIN = 600_000;
/** Volton makes its feed anew each hour, so before that there's nothing newer to look for */
export const ANEW = HOUR;
/** From then on, tomorrow's prices could be out. They usually come at about 14:00 */
export const EARLIEST = "13:45";
export const USUAL = "14:00";
/** By then, a usual day's prices are in Volton's feed too, which is made anew each hour */
export const HERE = "14:30";
/** Clocks differ a little. A feed from further ahead doesn't say when it was made */
const AHEAD = 5 * 60_000;
/** The market's day is that of Central Europe, so it begins and ends an hour after Finland's */
const LATER = HOUR;
/** So many days before today are kept, which is what the feed has */
export const BACK = 7;
/** As good as forever: old prices are never told as today's */
const LASTS = 30 * 24 * HOUR;

interface Row {
  at: number;
  /** €/MWh without VAT, and null when the feed has none */
  price: number | null;
}
interface Feed {
  /** When Volton made it, if it says so */
  made: number | undefined;
  rows: Row[];
}
/** In the storage: a price for each quarter from `from` on, and null where none is known */
interface Saved {
  /** When it was last asked for */
  at: number;
  tag?: string | undefined;
  made?: number | undefined;
  /** The end of the newest price that the feed had */
  until: number;
  from: number;
  prices: (number | null)[];
}
export interface Known {
  /** €/MWh without VAT, by the start of the quarter. One that isn't known isn't there */
  prices: Map<number, number>;
  made: number | undefined;
  until: number;
  /** Why it couldn't be looked up again, though something newer could be out */
  why?: string;
}

const TIME = /^\d{4}-\d\d-\d\dT\d\d:(00|15|30|45):00(\.0+)?(Z|\+00:00)$/;

/** Throws at a unit or a length that it doesn't know. A row that can't be read is no price, so the day it's in will have a gap. */
export function feedFrom(body: Uint8Array): Feed {
  const { generated_at, meta, rows } = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)) as { generated_at?: unknown; meta: { unit: unknown; resolution_minutes: unknown }; rows: unknown[] };
  if (meta.unit !== "EUR/MWh" || meta.resolution_minutes !== 15) throw new Error("Another unit");
  const seen = new Map<number, number | null>();
  for (const row of rows as ({ mtu_start?: unknown; price_eur_mwh?: unknown } | null)[]) {
    const [time, price] = [row?.mtu_start, row?.price_eur_mwh];
    if (typeof time !== "string" || !TIME.test(time) || Number.isNaN(Date.parse(time))) continue;
    const at = Date.parse(time);
    const known = typeof price === "number" && Number.isFinite(price) ? price : null;
    // Of two that say something else, nobody knows which is right
    seen.set(at, seen.has(at) && seen.get(at) !== known ? null : known);
  }
  if (![...seen.values()].some((price) => price !== null)) throw new Error("No prices");
  const made = typeof generated_at === "string" ? Date.parse(generated_at) : NaN;
  return { made: Number.isNaN(made) ? undefined : made, rows: [...seen].map(([at, price]) => ({ at, price })) };
}

/** All that's kept, and all that a feed can bring: a wrong year in it mustn't fill the storage */
const around = (now: number): Span => ({ from: startOf(addDays(dateOf(now), -BACK)), to: startOf(addDays(dateOf(now), 3)) });
const pricesOf = ({ from, prices }: Saved): Map<number, number> => new Map(prices.flatMap((price, i) => (price === null ? [] : [[from + i * QUARTER, price]])));

/** The new feed over what was known: a price stays once it's out, so what the new one lacks isn't lost. */
function saved(now: number, tag: string | undefined, { made, rows }: Feed, before: Saved | undefined): Saved {
  const known = before ? pricesOf(before) : new Map<number, number>();
  for (const { at, price } of rows) if (price !== null) known.set(at, price);
  const span = around(now);
  const until = Math.max(...[...known.keys()].filter((at) => at < span.to)) + QUARTER;
  const quarters = quartersIn(span);
  return { at: now, tag, made, until: Math.max(until, before?.until ?? 0), from: quarters[0]!, prices: quarters.map((at) => known.get(at) ?? null) };
}

/** Until when prices could be out by now: to the end of the market's today or tomorrow */
export function couldBeOut(now: number): number {
  const today = dateOf(now);
  return startOf(addDays(today, now >= momentAt(today, EARLIEST) ? 2 : 1)) + LATER;
}
/** Whether the exchange has published this day: its first hour comes with the day before */
export const isOut = (prices: ReadonlyMap<number, unknown>, day: string): boolean => {
  const { from, to } = wholeDay(day);
  return quartersIn({ from: from + LATER, to }).some((at) => prices.has(at));
};

export class Volton {
  private gate: Gate;

  constructor(gate: Gate) {
    this.gate = gate;
  }

  private saved = (): Saved | undefined => this.gate.kept.get<Saved>("feed");

  /** Nothing newer can be out or in the feed, or it was looked for just now */
  private isFresh(feed: Saved): boolean {
    const now = this.gate.now();
    const age = now - (feed.made ?? -Infinity);
    if (now - feed.at < AGAIN || (age >= 0 && age < ANEW)) return true;
    const prices = pricesOf(feed);
    return quartersIn({ from: startOf(dateOf(now)), to: couldBeOut(now) }).every((at) => prices.has(at));
  }

  /** All the prices that are known. Whoever asks while they're being read waits for the same reading. */
  async known(): Promise<Known> {
    let feed = this.saved();
    let why: string | undefined;
    if (!feed || !this.isFresh(feed)) {
      try {
        feed = await this.gate.alone(HOST.id, () => this.read());
      } catch (err) {
        if (!(err instanceof Tell)) throw err;
        // Another one may have read it just before
        feed = this.saved();
        if (!feed) throw err;
        why = err.message;
      }
    }
    const made = feed.made !== undefined && feed.made <= this.gate.now() + AHEAD ? feed.made : undefined;
    return { prices: pricesOf(feed), made, until: feed.until, ...(why && { why }) };
  }

  private async read(): Promise<Saved> {
    const before = this.saved();
    if (before && this.isFresh(before)) return before;
    const now = this.gate.now();
    const feed = (await this.gate.ask(HOST, FEED, (body, tag) => saved(now, tag, feedFrom(body), before), before?.tag)) ?? { ...before!, at: now };
    this.gate.kept.put("feed", feed, LASTS);
    return feed;
  }
}
