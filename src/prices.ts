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

/** The cheapest time of this length without a break. It begins at once or at a quarter, and of two that cost the same it's the earlier. */
export function cheapestRow(prices: Prices, ms: number, { from, to }: Span): Priced | undefined {
  let best: Priced | undefined;
  for (const start of new Set([from, ...quartersIn({ from, to })])) {
    if (start + ms > to) break;
    const price = average(prices, { from: start, to: start + ms });
    if (price !== undefined && (!best || price < best.price - SAME)) best = { from: start, to: start + ms, price };
  }
  return best;
}

/** So many of the cheapest whole quarters, in the order they come. Undefined when there aren't so many. */
export function cheapestPieces(prices: Prices, many: number, { from, to }: Span): { spans: Span[]; price: number } | undefined {
  const known = quartersIn({ from, to }).flatMap((at) => (prices.has(at) && at + QUARTER <= to ? [{ at, price: prices.get(at)! }] : []));
  if (known.length < many) return undefined;
  const cheapest = known.sort((a, b) => a.price - b.price || a.at - b.at).slice(0, many);
  return { spans: joined(cheapest.map(({ at }) => at)), price: mean(cheapest.map(({ price }) => price)) };
}

/** These quarters, or hours, as times without a break */
export function joined(starts: number[], ms = QUARTER): Span[] {
  const spans: Span[] = [];
  for (const from of starts.toSorted((a, b) => a - b)) {
    const last = spans.at(-1);
    if (last?.to === from) last.to = from + ms;
    else spans.push({ from, to: from + ms });
  }
  return spans;
}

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
/**
 * The cheap and the dear part of a day: the hours that are nearer to the lowest than
 * to the average, and those nearer to the highest. So one hour of a very high price
 * doesn't make all others cheap.
 */
export function parts(hours: Hour[]): { cheap: Part; dear: Part; apart: number } | undefined {
  const known = hours.flatMap(({ at, price }) => (price === undefined ? [] : [{ at, price }]));
  if (!known.length) return undefined;
  const all = known.map(({ price }) => price);
  const [low, middle, high] = [Math.min(...all), mean(all), Math.max(...all)];
  const part = (isIn: (price: number) => boolean): Part => {
    const of = known.filter(({ price }) => isIn(price));
    return { spans: joined(of.map(({ at }) => at), HOUR), price: mean(of.map(({ price }) => price)) };
  };
  return { cheap: part((p) => p <= (low + middle) / 2), dear: part((p) => p >= (middle + high) / 2), apart: high - low };
}
