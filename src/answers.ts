/** What the two tools say. What matters comes first, and what isn't known is told as such: never as 0, as none, or by another day's prices. */
import { dayOf, fullMinute, momentOf, startOfWork, type Work, workOf } from "./asked.ts";
import type { Gate } from "./data/gate.ts";
import { ANEW, BACK, HERE, isOut, type Known, SOURCE, USUAL, Volton } from "./data/volton.ts";
import { average, cheapestPieces, cheapestRow, hoursOf, joined, mean, parts, type Prices, quartersIn, round } from "./prices.ts";
import { Tell } from "./tell.ts";
import { percentOn, centsOf } from "./vat.ts";
import { addDays, clock, dateOf, type Day, HOUR, momentAt, QUARTER, sayChange, sayClock, sayDay, sayDays, sayLength, sayMoment, sayTimes, type Span, wholeDay } from "./when.ts";

const MINUTE = 60_000;
/** An hour is cheap or dear only from so many c/kWh away from the middle one on: for 10 kWh it's 10 cents */
const EVEN = 1;
/** A smaller difference between two averages isn't worth a word */
const ALIKE = 0.1;
/** After so long without a new feed it may have stopped */
const STOPPED = 3 * ANEW;
/** So many times of the lowest or the highest price are told */
const MOST_TIMES = 3;

type Line = string | false | "" | null | undefined;
const lines = (...all: Line[]): string => all.filter(Boolean).join("\n");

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
    const over = isToday ? now : undefined;
    const below = all.filter(({ price }) => price < 0);
    return lines(
      isToday && sayNow(market),
      missing.length > 0 && `NOT ALL: no price is known for ${joined(missing).map(sayTimes).join(", ")}. What's said of the day is without that.${date < today ? "" : ` ${sayAgain(market)}`}`,
      `${name}${sayDay(date)}: average ${say(averageOf(all))}${unit}, lowest ${sayExtreme(all, Math.min, over)}, highest ${sayExtreme(all, Math.max, over)}.`,
      sayParts(prices, whole, all, over),
      below.length > 0 && `Below zero: ${sayOver(joined(below.map(({ at }) => at)), over)}.`,
      sayChange(whole),
      // A part of a day isn't compared with whole ones
      missing.length === 0 && sayBefore(prices, date, averageOf(all)),
      isToday && (isOut(prices, tomorrow) ? sayTomorrow(market) : sayNotOut(tomorrow, market)),
      quarters ? `By the quarter, four for each hour: ${sayQuarters(prices, whole)}.` : `By the hour (each the average of four quarters; the contract says which is billed): ${hoursOf(prices, whole).map(({ at, price }) => `${sayHour(at)}: ${price === undefined ? "?" : say(price)}`).join(", ")}.`,
      aboutPrices([date], below.length > 0),
      SOURCE,
    );
  }

  async cheapest({ from, ready_by, in_pieces, ...work }: AskedCheapest): Promise<string> {
    const { ms, kwh } = workOf(work);
    const market = await this.market();
    const { today, prices, until } = market;
    const now = fullMinute(market.now);
    if (!isOut(prices, today)) throw new Tell(sayUnknown(market));
    const start = startOfWork(from, now);
    const end = momentOf("ready_by", ready_by, now, start);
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
    const pieces = in_pieces ? cheapestPieces(prices, ms, looked) : undefined;
    const best = in_pieces ? pieces : row && { spans: [row], price: row.price };
    const missing = quartersIn(looked).filter((at) => !prices.has(at));
    const gap = missing.length > 0 && `NOT ALL: no price is known for ${sayDays(joined(missing))}, so that time was left out. ${sayAgain(market)}`;
    if (!best) throw new Tell(lines(`No ${sayLength(ms)} with known prices were found from ${sayMoment(start)} to ${sayMoment(to)}.`, gap));

    const isNow = start === now;
    const atOnce = average(prices, { from: start, to: start + ms });
    const cost = (price: number): string => (kwh ? `, about ${sayMoney(kwh * price)}` : "");
    const isAtOnce = best.spans.length === 1 && best.spans[0]!.from === start;
    // What isn't known could be cheaper
    const last = sayMoment(Math.min(to, until));
    const among = isShort ? ` among the prices known until ${last}` : gap ? " among the prices that are known" : "";
    const noNeed = (why: string): string => `${among ? `Of the prices that are known, ${why}` : `${why[0]!.toUpperCase()}${why.slice(1)}`}.${isShort ? ` Prices after ${last} aren't known yet.` : ""}`;
    return lines(
      `Cheapest ${sayLength(ms)} ${in_pieces ? "in pieces" : "in a row"}${among}: ${isAtOnce && isNow ? "now, " : ""}${sayDays(best.spans)}. On average ${say(best.price)} c/kWh with VAT${cost(best.price)}${kwh ? ` for ${Number(kwh.toFixed(2))} kWh` : ""}.`,
      gap,
      in_pieces && !isAtOnce && row && `In a row: ${sayDays([row])}, ${say(row.price)} c/kWh${cost(row.price)}.`,
      atOnce === undefined
        ? `What it costs ${isNow ? "now" : "at once"} isn't known.`
        : isAtOnce
          ? noNeed("no later start is cheaper")
          : `Starting ${isNow ? "now" : "at once"}, ${sayDays([{ from: start, to: start + ms }])}: ${say(atOnce)} c/kWh${cost(atOnce)}. ${saySaving(atOnce, best.price, kwh, noNeed)}`,
      `Looked at: ${sayDays([looked])}.`,
      end !== undefined && sayClock(end).endsWith("(first)") && `${clock(end)} comes twice in that night: it's ready by the first one.`,
      sayChange(looked),
      more,
      aboutPrices([dateOf(start), dateOf(to - 1)], best.price < 0, true),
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

interface At {
  at: number;
  price: number;
}
/** The price, and the times that have it */
function sayExtreme(all: At[], pick: (...prices: number[]) => number, now?: number): string {
  const price = pick(...all.map((one) => one.price));
  return `${say(price)} (${sayFew(joined(all.filter((one) => one.price === price).map(({ at }) => at)), now)})`;
}
/** A few of these times: those that are still to come before those that are over */
function sayFew(spans: Span[], now?: number): string {
  const rest = spans.length - MOST_TIMES;
  const isOver = (span: Span): boolean => now !== undefined && span.to <= now;
  const told = spans.toSorted((a, b) => Number(isOver(a)) - Number(isOver(b)) || a.from - b.from).slice(0, MOST_TIMES).sort((a, b) => a.from - b.from);
  return `${sayOver(told, now)}${rest > 0 ? ` and ${rest} other times` : ""}`;
}

/** Each time, and today also whether it's over */
const sayOver = (spans: Span[], now = -Infinity): string => spans.map((span) => `${sayTimes(span)}${span.to <= now ? " (over)" : ""}`).join(", ");

function sayParts(prices: Prices, day: Span, all: At[], now: number | undefined): string | undefined {
  const hours = hoursOf(prices, day);
  const found = parts(hours, EVEN);
  if (!found) return undefined;
  const { cheap, dear, others, middle } = found;
  // A second peak beside a higher one isn't dear by its name, but nobody should walk into it
  const peaks = others && round(others.high - middle) >= EVEN ? joined(hours.flatMap(({ at, price }) => (price !== undefined && round(price) === round(others.high) ? [at] : [])), HOUR) : [];
  const most = Math.max(...all.map(({ price }) => price));
  const left = hours.flatMap(({ at, price }) => {
    const own = all.filter((one) => one.at >= at && one.at < at + HOUR);
    if (price !== undefined || !own.length) return [];
    return `${sayTimes({ from: at, to: at + HOUR })}${own.some((one) => one.price === most) ? ` (${sayQuartersOf(prices, at)})` : ""}`;
  });
  return [
    cheap && `Cheap: ${sayOver(cheap.spans, now)}, on average ${say(cheap.price)}.`,
    dear && `Dear: ${sayOver(dear.spans, now)}, on average ${say(dear.price)}.`,
    others && (cheap || dear ? `The other hours: ${say(others.low)}${say(others.low) === say(others.high) ? "" : ` to ${say(others.high)}`}${peaks.length ? ` (${sayFew(peaks, now)})` : ""}.` : `The price hardly changes: all hours are within ${say(others.high - others.low)} of each other.`),
    left.length > 0 && `Not among these, as not all quarters of each are known: ${left.join(", ")}.`,
  ]
    .filter(Boolean)
    .join(" ");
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

function sayTomorrow(market: Market): string {
  const { today, prices } = market;
  const own = quartersIn(wholeDay(addDays(today, 1)));
  const all = own.flatMap((at) => (prices.has(at) ? [{ at, price: round(prices.get(at)!) }] : []));
  const isPart = all.length < own.length;
  const below = all.some(({ price }) => price < 0);
  return `Tomorrow is out${isPart ? ", but NOT ALL of it. What's known" : " too"}: average ${say(averageOf(all))}, highest ${sayExtreme(all, Math.max)}${below ? ", and below zero at times" : ""}.${isPart ? ` ${sayAgain(market)}` : ""}`;
}

const sayQuartersOf = (prices: Prices, hour: number): string => quartersIn({ from: hour, to: hour + HOUR }).map((at) => (prices.has(at) ? say(prices.get(at)!) : "?")).join(" ");
const sayQuarters = (prices: Prices, day: Span): string => hoursOf(prices, day).map(({ at }) => `${sayHour(at)}: ${sayQuartersOf(prices, at)}`).join("; ");

const isOld = (made: number, now: number): boolean => now - made > STOPPED;
const sayMade = (made: number | undefined): string => `Volton's feed ${made === undefined ? "doesn't say when it was made" : `was last made on ${sayMoment(made)}, so it may have stopped`}. Ask again in an hour.`;
/** A few minutes after the next feed is made, and never in the past */
const sayNext = (made: number, now: number): string => `made anew each hour, so ask again after ${clock(Math.max(made + ANEW + 5 * MINUTE, now + 10 * MINUTE))}.`;
/** When something of a day is missing that's out */
function sayAgain({ now, known: { made, why } }: Market): string {
  if (why) return why;
  return made === undefined || isOld(made, now) ? sayMade(made) : `Volton's feed is ${sayNext(made, now)}`;
}

/** Why a day that's to come has no prices, and when to ask again. That's never "none". */
function sayNotOut(date: Day, { now, today, known: { made, why } }: Market): string {
  const comes = addDays(date, -1);
  const whose = date === addDays(today, 1) ? `Tomorrow's prices (${sayDay(date)})` : `The prices of ${sayDay(date)}`;
  if (comes > today) return `${whose} come on ${sayDay(comes)} at about ${USUAL}, and are here by about ${HERE}.`;
  if (now < momentAt(comes, HERE)) return `${whose} aren't ${now < momentAt(comes, USUAL) ? "out" : "here"} yet. They usually come at about ${USUAL}, and are here by about ${HERE}: ask again then.`;
  if (why) return `${whose} aren't known: ${why}`;
  if (made === undefined || isOld(made, now)) return `${whose} aren't known. ${sayMade(made)}`;
  return `${whose} are late: Volton's feed of ${clock(made)} didn't have them. It's ${sayNext(made, now)}`;
}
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
  return `Today's prices aren't known${first ? `. ${first}` : ", so it can't be said what electricity costs now."} The newest that are known end on ${sayMoment(known.until)}. ${known.why ?? (known.made === undefined || isOld(known.made, now) ? sayMade(known.made) : `Volton's feed of ${clock(known.made)} doesn't have them. It's ${sayNext(known.made, now)}`)} ${sayDaysKnown(market)}`;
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
function saySaving(now: number, best: number, kwh: number | undefined, noNeed: (why: string) => string): string {
  const inPrice = round(round(now) - round(best));
  const less = kwh ? roundMoney(kwh * now) - roundMoney(kwh * best) : inPrice;
  if (less > 0) return `Waiting saves ${kwh ? `about ${sayMoney(less)}` : `${say(less)} c/kWh`}.`;
  return noNeed(`there's no need to wait: ${inPrice > 0 ? "it saves less than a cent" : "the difference is too small to show"}`);
}

/** What the numbers are, and what they aren't. For a start at a quarter also who isn't billed by it */
function aboutPrices(days: Day[], isBelow = false, isStart = false): string {
  const percent = [...new Set(days.map((day) => percentOn(day)))].join(" % and ");
  return `These are exchange prices in c/kWh with VAT (${percent} %${isBelow ? ", and none on a price below zero" : ""}). The seller's margin, transfer and electricity tax come on top.${isStart ? " A contract billed by the hour goes by the hour's average, so there the best start can differ." : ""} With a fixed price, waiting saves nothing.`;
}
