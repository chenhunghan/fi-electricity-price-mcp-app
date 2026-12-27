/** What the two tools say. What matters comes first, and what isn't known is told as such: never as 0, as none, or by another day's prices. */
import { dayOf, momentOf, startOfWork, type Work, workOf } from "./asked.ts";
import type { Gate } from "./data/gate.ts";
import { ANEW, BACK, HERE, isOut, type Known, SOURCE, USUAL, Volton } from "./data/volton.ts";
import { average, cheapestPieces, cheapestRow, hoursOf, joined, mean, parts, type Prices, quartersIn } from "./prices.ts";
import { Tell } from "./tell.ts";
import { percentOn, centsOf } from "./vat.ts";
import { addDays, clock, dateOf, type Day, HOUR, momentAt, QUARTER, sayChange, sayClock, sayDay, sayDays, sayLength, sayMoment, sayTimes, type Span, wholeDay } from "./when.ts";

const MINUTE = 60_000;
/** When all hours are within this many c/kWh, none is worth waiting for: for 10 kWh it's 10 cents at most */
const EVEN = 1;
/** A smaller difference between two averages isn't worth a word */
const ALIKE = 0.1;
/** After so long without a new feed it may have stopped */
const STOPPED = 3 * ANEW;
/** So many times of the lowest or the highest price are told */
const MOST_TIMES = 3;

type Line = string | false | "" | null | undefined;
const lines = (...all: Line[]): string => all.filter(Boolean).join("\n");

/** Rounded once, so that everything in an answer goes by the numbers it shows */
const round = (cents: number): number => Math.round(cents * 100) / 100;
const say = (cents: number): string => round(cents).toFixed(2);

/** What's known at the moment of the answer, in c/kWh with VAT */
interface Market {
  now: number;
  today: Day;
  known: Known;
  prices: Prices;
  /** The end of the newest price */
  until: number;
}

function marketOf(known: Known, now: number): Market {
  const today = dateOf(now);
  const prices = new Map<number, number>();
  for (let n = -BACK; n < 3; n++) {
    const day = addDays(today, n);
    const percent = percentOn(day);
    for (const at of quartersIn(wholeDay(day))) {
      const price = known.prices.get(at);
      if (price !== undefined) prices.set(at, centsOf(price, percent));
    }
  }
  return { now, today, known, prices, until: Math.max(...prices.keys()) + QUARTER };
}

export interface AskedPrices {
  day?: string | null | undefined;
  quarters?: boolean | "" | null | undefined;
}
export interface AskedCheapest extends Work {
  from?: string | null | undefined;
  ready_by?: string | null | undefined;
  in_pieces?: boolean | "" | null | undefined;
}

export class Answers {
  private volton: Volton;
  private now: () => number;

  constructor(gate: Gate) {
    this.volton = new Volton(gate);
    this.now = gate.now;
  }
  /** The clock is looked at after the feed was read: midnight can pass meanwhile */
  private market = async (): Promise<Market> => marketOf(await this.volton.known(), this.now());

  async prices({ day, quarters }: AskedPrices): Promise<string> {
    const market = await this.market();
    const { now, today, prices } = market;
    const date = dayOf(day, today);
    if (!isOut(prices, date)) {
      if (date > today) return lines(sayNotOut(date, market), sayFirstHour(date, prices), aboutPrices([date]), SOURCE);
      throw new Tell(date === today ? sayUnknown(market) : `No prices are known here for ${date}. ${sayDaysKnown(market)}`);
    }
    const whole = wholeDay(date);
    const own = quartersIn(whole);
    const missing = own.filter((at) => !prices.has(at));
    const all = own.flatMap((at) => (prices.has(at) ? [{ at, price: round(prices.get(at)!) }] : []));
    const isToday = date === today;
    const tomorrow = addDays(today, 1);
    const name = isToday ? "Today, " : date === tomorrow ? "Tomorrow, " : date === addDays(today, -1) ? "Yesterday, " : "";
    const unit = isToday ? "" : " c/kWh with VAT";
    const below = all.filter(({ price }) => price < 0);
    return lines(
      isToday && sayNow(market),
      missing.length > 0 && `NOT ALL: no price is known for ${joined(missing).map(sayTimes).join(", ")}. What's said of the day is without that.`,
      `${name}${sayDay(date)}: average ${say(averageOf(all))}${unit}, lowest ${sayExtreme(all, Math.min)}, highest ${sayExtreme(all, Math.max)}.`,
      sayParts(prices, whole, isToday ? now : undefined),
      below.length > 0 && `Below zero: ${sayOver(joined(below.map(({ at }) => at)), isToday ? now : undefined)}.`,
      sayChange(whole),
      sayBefore(prices, date, averageOf(all)),
      isToday && (isOut(prices, tomorrow) ? sayTomorrow(prices, tomorrow) : sayNotOut(tomorrow, market)),
      quarters ? `By the quarter, four for each hour: ${sayQuarters(prices, whole)}.` : `By the hour (each the average of four quarters; the contract says which is billed): ${hoursOf(prices, whole).map(({ at, price }) => `${sayHour(at)}: ${price === undefined ? "?" : say(price)}`).join(", ")}.`,
      aboutPrices([date], below.length > 0),
      SOURCE,
    );
  }

  async cheapest({ from, ready_by, in_pieces, ...work }: AskedCheapest): Promise<string> {
    const { ms, kwh } = workOf(work);
    const market = await this.market();
    const { now, today, prices, until } = market;
    if (!isOut(prices, today)) throw new Tell(sayUnknown(market));
    const start = startOfWork(from, now);
    const end = momentOf("ready_by", ready_by, now, start, true);
    if (end !== undefined && start + ms > end) throw new Tell(end <= now ? `ready_by, ${sayMoment(end)}, is over.` : `${sayLength(ms)} doesn't fit between ${sayMoment(start)} and ${sayMoment(end)}.`);

    // What isn't out yet can't be compared
    const tomorrow = addDays(today, 1);
    const isKnown = isOut(prices, tomorrow);
    // A day that's out in part has a gap at its end
    const out = Math.max(until, wholeDay(isKnown ? tomorrow : today).to);
    const isShort = end === undefined ? !isKnown || start + ms > out : end > out;
    const more = isShort && sayNotOut(isKnown ? addDays(tomorrow, 1) : tomorrow, market);
    const to = Math.min(end ?? out, out);
    if (start + ms > to) return lines(`${sayLength(ms)} from ${sayMoment(start)} on can't be compared yet: prices are known until ${sayMoment(until)}.`, more, SOURCE);

    const looked = { from: start, to };
    const row = cheapestRow(prices, ms, looked);
    const many = Math.ceil(ms / QUARTER);
    const pieces = in_pieces ? cheapestPieces(prices, many, looked) : undefined;
    const best = in_pieces ? pieces : row && { spans: [row], price: row.price };
    const missing = quartersIn(looked).filter((at) => !prices.has(at));
    const gap = missing.length > 0 && `NOT ALL: no price is known for ${sayDays(joined(missing))}, so that time was left out.`;
    if (!best) throw new Tell(lines(`No ${sayLength(ms)} with known prices were found from ${sayMoment(start)} to ${sayMoment(to)}.`, gap));

    const isNow = start === now;
    const atOnce = average(prices, { from: start, to: start + ms });
    const cost = (price: number): string => (kwh ? `, about ${sayMoney(kwh * price)}` : "");
    return lines(
      `Cheapest ${sayLength(in_pieces ? many * QUARTER : ms)} ${in_pieces ? "in pieces" : "in a row"}: ${row?.from === now && !in_pieces ? "now, " : ""}${sayDays(best.spans)}. On average ${say(best.price)} c/kWh with VAT${cost(best.price)}${kwh ? ` for ${Number(kwh.toFixed(2))} kWh` : ""}.`,
      gap,
      in_pieces && row && `In a row: ${sayDays([row])}, ${say(row.price)} c/kWh${cost(row.price)}.`,
      atOnce === undefined
        ? `What it costs ${isNow ? "now" : "at once"} isn't known.`
        : !in_pieces && row?.from === start
          ? "No later start is cheaper."
          : `Starting ${isNow ? "now" : "at once"}, ${sayDays([{ from: start, to: start + ms }])}: ${say(atOnce)} c/kWh${cost(atOnce)}. ${saySaving(atOnce, best.price, kwh)}`,
      `Looked at: ${sayDays([looked])}${isShort ? ", all that's out" : ""}.`,
      sayChange(looked),
      more,
      aboutPrices([dateOf(start), dateOf(to - 1)], best.price < 0),
      SOURCE,
    );
  }
}

const averageOf = (all: { price: number }[]): number => mean(all.map(({ price }) => price));
/** "03", and in the night when an hour comes twice "03 (first)" */
const sayHour = (at: number): string => sayClock(at).replace(":00", "");

function sayNow({ now, prices }: Market): string {
  const at = now - (now % QUARTER);
  const hour = now - (now % HOUR);
  const [price, inHour] = [prices.get(at), average(prices, { from: hour, to: hour + HOUR })];
  const said = inHour === undefined ? "" : ` The hour from ${sayClock(hour)}: ${say(inHour)}.`;
  return price === undefined ? `Now, at ${sayClock(now)}: no price is known.${said}` : `Now, ${sayTimes({ from: at, to: at + QUARTER })}: ${say(price)} c/kWh with VAT.${said}`;
}

/** The price, and all the times that have it */
function sayExtreme(all: { at: number; price: number }[], pick: (...prices: number[]) => number): string {
  const price = pick(...all.map((one) => one.price));
  const spans = joined(all.filter((one) => one.price === price).map(({ at }) => at));
  const rest = spans.length - MOST_TIMES;
  return `${say(price)} (${spans.slice(0, MOST_TIMES).map(sayTimes).join(", ")}${rest > 0 ? ` and ${rest} other times` : ""})`;
}

/** Each time, and today also whether it's over */
const sayOver = (spans: Span[], now = -Infinity): string => spans.map((span) => `${sayTimes(span)}${span.to <= now ? " (over)" : ""}`).join(", ");

function sayParts(prices: Prices, day: Span, now: number | undefined): string | undefined {
  const found = parts(hoursOf(prices, day));
  if (!found) return undefined;
  const { cheap, dear, apart } = found;
  if (round(apart) < EVEN) return `The price hardly changes: all hours are within ${say(apart)} of each other.`;
  return `Cheap: ${sayOver(cheap.spans, now)}, on average ${say(cheap.price)}. Dear: ${sayOver(dear.spans, now)}, on average ${say(dear.price)}.`;
}

/** Against the whole days before it, as many as are known */
function sayBefore(prices: Prices, date: Day, own: number): string | undefined {
  const days = Array.from({ length: BACK }, (_, i) => quartersIn(wholeDay(addDays(date, -1 - i)))).filter((day) => day.every((at) => prices.has(at)));
  if (!days.length) return undefined;
  const before = mean(days.flat().map((at) => prices.get(at)!));
  const less = round(round(before) - round(own));
  const said = Math.abs(less) < ALIKE ? "about the same" : `${say(Math.abs(less))} ${less > 0 ? "lower" : "higher"}`;
  return `The ${days.length === 1 ? "day" : `${days.length} days`} before had ${say(before)} on average: this day is ${said}.`;
}

function sayTomorrow(prices: Prices, tomorrow: Day): string {
  const own = quartersIn(wholeDay(tomorrow));
  const all = own.flatMap((at) => (prices.has(at) ? [{ at, price: round(prices.get(at)!) }] : []));
  const below = all.some(({ price }) => price < 0);
  return `Tomorrow is out${all.length < own.length ? ", but NOT ALL of it. What's known" : " too"}: average ${say(averageOf(all))}, highest ${sayExtreme(all, Math.max)}${below ? ", and below zero at times" : ""}.`;
}

const sayQuarters = (prices: Prices, day: Span): string =>
  hoursOf(prices, day)
    .map(({ at }) => `${sayHour(at)}: ${quartersIn({ from: at, to: at + HOUR }).map((q) => (prices.has(q) ? say(prices.get(q)!) : "?")).join(" ")}`)
    .join("; ");

/** Why a day that's to come has no prices, and when to ask again. That's never "none". */
function sayNotOut(date: Day, { now, today, known: { made, why } }: Market): string {
  const comes = addDays(date, -1);
  const whose = date === addDays(today, 1) ? `Tomorrow's prices (${sayDay(date)})` : `The prices of ${sayDay(date)}`;
  if (comes > today) return `${whose} come on ${sayDay(comes)} at about ${USUAL}, and are here by about ${HERE}.`;
  if (now < momentAt(comes, HERE)) return `${whose} aren't ${now < momentAt(comes, USUAL) ? "out" : "here"} yet. They usually come at about ${USUAL}, and are here by about ${HERE}: ask again then.`;
  if (why) return `${whose} aren't known: ${why}`;
  if (made === undefined || now - made > STOPPED) return `${whose} aren't known. ${sayMade(made)}`;
  // A few minutes for making it, and never in the past
  const next = Math.max(made + ANEW + 5 * MINUTE, now + 10 * MINUTE);
  return `${whose} are late: Volton's feed of ${clock(made)} didn't have them. It's made anew each hour, so ask again after ${clock(next)}.`;
}
const sayMade = (made: number | undefined): string => `Volton's feed ${made === undefined ? "doesn't say when it was made" : `was last made on ${sayMoment(made)}`}, so it may have stopped. Ask again in an hour.`;

/** Finland's day begins an hour before the market's, so its first hour is out a day earlier */
function sayFirstHour(date: Day, prices: Prices): string {
  const { from } = wholeDay(date);
  const price = average(prices, { from, to: from + HOUR });
  return price === undefined ? "" : `Only its first hour is known, 00:00–01:00: ${say(price)} c/kWh with VAT.`;
}

/** Nothing is known of today, so nothing is said about it. The last days are still there */
function sayUnknown(market: Market): string {
  const { known, now, today, prices } = market;
  const first = now < wholeDay(today).from + HOUR ? sayFirstHour(today, prices) : "";
  return `Today's prices aren't known${first ? `. ${first}` : ", so it can't be said what electricity costs now."} The newest that are known end on ${sayMoment(known.until)}. ${known.why ?? sayMade(known.made)} ${sayDaysKnown(market)}`;
}
function sayDaysKnown({ today, prices }: Market): string {
  const days = Array.from({ length: BACK + 2 }, (_, i) => addDays(today, i - BACK)).filter((day) => isOut(prices, day));
  return days.length ? `There are prices for ${days[0]} to ${days.at(-1)}.` : "";
}

/** "85 cents", "€1.42", "0.4 cents" */
const roundMoney = (cents: number): number => (Math.abs(cents) < 10 ? Math.round(cents * 10) / 10 : Math.round(cents));
const sayMoney = (cents: number): string => {
  const rounded = roundMoney(cents);
  return Math.abs(rounded) < 100 ? `${rounded} cents` : `${rounded < 0 ? "-" : ""}€${(Math.abs(rounded) / 100).toFixed(2)}`;
};
/** The difference of the numbers that are shown */
function saySaving(now: number, best: number, kwh: number | undefined): string {
  const less = kwh ? roundMoney(kwh * now) - roundMoney(kwh * best) : round(round(now) - round(best));
  if (less < 0.005) return "No need to wait: the difference is too small to show.";
  return `Waiting saves ${kwh ? `about ${sayMoney(less)}` : `${say(less)} c/kWh`}.`;
}

/** What the numbers are, and what they aren't */
function aboutPrices(days: Day[], isBelow = false): string {
  const percent = [...new Set(days.map((day) => percentOn(day)))].join(" % and ");
  return `These are exchange prices in c/kWh with VAT (${percent} %${isBelow ? ", and none on a price below zero" : ""}). The seller's margin, transfer and electricity tax come on top. With a fixed price, waiting saves nothing.`;
}
