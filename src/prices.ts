/** The calculations. A price that isn't known is missing in the map, and never 0. */
import { HOUR, QUARTER, type Span } from "./when.ts";

/** By the moment when each quarter hour begins */
export type Prices = ReadonlyMap<number, number>;
export interface Priced extends Span {
  price: number;
}

/** Sums of the same numbers in another order differ by less than this */
const SAME = 1e-9;
const quarterOf = (at: number): number => Math.floor(at / QUARTER) * QUARTER;
/** The quarters that begin in this time */
export const quartersIn = ({ from, to }: Span): number[] => {
  const first = Math.ceil(from / QUARTER) * QUARTER;
  return Array.from({ length: Math.max(0, Math.ceil((to - first) / QUARTER)) }, (_, i) => first + i * QUARTER);
};

/** The mean price in this time, in which each quarter counts for as long as it's in it. Undefined when one of them isn't known. */
export function average(prices: Prices, { from, to }: Span): number | undefined {
  let sum = 0;
  for (let at = quarterOf(from); at < to; at += QUARTER) {
    const price = prices.get(at);
    if (price === undefined) return undefined;
    sum += price * (Math.min(at + QUARTER, to) - Math.max(at, from));
  }
  return sum / (to - from);
}
export const mean = (all: number[]): number => all.reduce((a, b) => a + b, 0) / all.length;

/**
 * The cheapest time of this length without a break, and of two that cost the same the
 * earlier. The price changes only at a quarter, so the best one begins at once or at a
 * quarter, or ends at a quarter or at the deadline.
 */
export function cheapestRow(prices: Prices, ms: number, { from, to }: Span): Priced | undefined {
  let best: Priced | undefined;
  const quarters = quartersIn({ from, to });
  const starts = [from, ...quarters, ...quarters.map((at) => at - ms), to - ms].filter((at) => at >= from && at + ms <= to);
  for (const start of new Set(starts.sort((a, b) => a - b))) {
    const price = average(prices, { from: start, to: start + ms });
    if (price !== undefined && (!best || price < best.price - SAME)) best = { from: start, to: start + ms, price };
  }
  return best;
}

/**
 * The cheapest quarters that make up this length, in the order they come. The first and
 * the last one of the time count for as long as they're in it, and the dearest that's
 * taken is cut to what's still needed. Undefined when there isn't so much.
 */
export function cheapestPieces(prices: Prices, ms: number, { from, to }: Span): { spans: Span[]; price: number } | undefined {
  const known = quartersIn({ from: quarterOf(from), to }).flatMap((at) => (prices.has(at) ? [{ from: Math.max(at, from), to: Math.min(at + QUARTER, to), price: prices.get(at)! }] : []));
  const taken: Priced[] = [];
  let [left, sum] = [ms, 0];
  for (const piece of known.sort((a, b) => a.price - b.price || a.from - b.from)) {
    if (left <= 0) break;
    const long = Math.min(piece.to - piece.from, left);
    // Cut on the side where nothing goes on
    const isEnd = taken.some((one) => one.from === piece.to) && !taken.some((one) => one.to === piece.from);
    taken.push(isEnd ? { ...piece, from: piece.to - long } : { ...piece, to: piece.from + long });
    sum += piece.price * long;
    left -= long;
  }
  return left > 0 ? undefined : { spans: together(taken), price: sum / ms };
}

/** Times beside each other become one */
function together(all: Span[]): Span[] {
  const spans: Span[] = [];
  for (const { from, to } of all.toSorted((a, b) => a.from - b.from)) {
    const last = spans.at(-1);
    if (last?.to === from) last.to = to;
    else spans.push({ from, to });
  }
  return spans;
}
/** These quarters, or hours, as times without a break */
export const joined = (starts: number[], ms = QUARTER): Span[] => together(starts.map((from) => ({ from, to: from + ms })));

/** A clock hour, and its price when all of its quarters are known */
export interface Hour {
  at: number;
  price: number | undefined;
}
/** A day begins and ends at a full hour, also when the clocks change */
export const hoursOf = (prices: Prices, { from, to }: Span): Hour[] => Array.from({ length: (to - from) / HOUR }, (_, i) => from + i * HOUR).map((at) => ({ at, price: average(prices, { from: at, to: at + HOUR }) }));

export interface Part {
  spans: Span[];
  /** Of all of its hours */
  price: number;
}
const medianOf = (all: number[]): number => {
  const sorted = all.toSorted((a, b) => a - b);
  return mean([sorted[Math.floor((all.length - 1) / 2)]!, sorted[Math.floor(all.length / 2)]!]);
};
/** Prices are shown in hundredths of a cent, and compared as they're shown */
export const round = (cents: number): number => Math.round(cents * 100) / 100;

/**
 * The cheap and the dear part of a day: the hours that are nearer to the lowest than to
 * the median, and those nearer to the highest. The median, because a few very dear hours
 * mustn't make all others cheap. A side is there only when its end is at least `least`
 * away from the median. `others` are the hours in neither.
 */
export function parts(hours: Hour[], least: number): { cheap: Part | undefined; dear: Part | undefined; others: { low: number; high: number } | undefined } | undefined {
  const known = hours.flatMap(({ at, price }) => (price === undefined ? [] : [{ at, price }]));
  if (!known.length) return undefined;
  const all = known.map(({ price }) => price);
  const [low, middle, high] = [Math.min(...all), medianOf(all), Math.max(...all)];
  const isCheap = (p: number): boolean => round(middle - low) >= least && p <= (low + middle) / 2;
  const isDear = (p: number): boolean => round(high - middle) >= least && p >= (middle + high) / 2;
  const part = (isIn: (price: number) => boolean): Part | undefined => {
    const of = known.filter(({ price }) => isIn(price));
    return of.length ? { spans: joined(of.map(({ at }) => at), HOUR), price: mean(of.map(({ price }) => price)) } : undefined;
  };
  const rest = all.filter((p) => !isCheap(p) && !isDear(p));
  return { cheap: part(isCheap), dear: part(isDear), others: rest.length ? { low: Math.min(...rest), high: Math.max(...rest) } : undefined };
}
