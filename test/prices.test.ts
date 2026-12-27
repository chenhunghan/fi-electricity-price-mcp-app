/** The calculations, on made-up days. */
import { describe, expect, test } from "vitest";
import { average, cheapestPieces, cheapestRow, hoursOf, joined, parts, type Prices, quartersIn } from "../src/prices.ts";
import { HOUR, momentAt, QUARTER, type Span, startOf, wholeDay } from "../src/when.ts";

const MINUTE = 60_000;
const DAY = "2027-05-04";
const at = (time: string, day = DAY) => momentAt(day, time);
/** Prices from the start of this day on. A null isn't known */
const from = (start: number, all: (number | null)[]): Prices => new Map(all.flatMap((price, i) => (price === null ? [] : [[start + i * QUARTER, price]])));
const day = (price: (quarter: number) => number | null, date = DAY, days = 1): Prices => {
  const { from: start } = wholeDay(date);
  return from(start, Array.from({ length: days * 96 }, (_, i) => price(i)));
};

describe("the average", () => {
  test("counts each quarter for as long as it lasts in that time", () => {
    const prices = from(at("10:00"), [1, 2, 3, 4]);
    expect(average(prices, { from: at("10:00"), to: at("11:00") })).toBe(2.5);
    expect(average(prices, { from: at("10:10"), to: at("10:20") })).toBe(1.5);
    expect(average(prices, { from: at("10:16"), to: at("10:17") })).toBe(2);
  });
  test("isn't known when a quarter in it isn't, and 0 is a price", () => {
    const prices = from(at("10:00"), [1, null, 0, 0]);
    expect(average(prices, { from: at("10:00"), to: at("11:00") })).toBeUndefined();
    expect(average(prices, { from: at("10:30"), to: at("11:00") })).toBe(0);
    expect(average(prices, { from: at("10:45"), to: at("11:01") })).toBeUndefined();
  });
});

describe("the cheapest time in a row", () => {
  test("can begin at a quarter past, and go over midnight", () => {
    const prices = day((q) => (q >= 95 && q < 99 ? 1 : 5), DAY, 2);
    expect(cheapestRow(prices, HOUR, { from: at("18:00"), to: at("24:00") + 6 * HOUR })).toEqual({ from: at("23:45"), to: at("24:00") + 45 * MINUTE, price: 1 });
  });
  test("is now, in the middle of a quarter, when that costs least", () => {
    const prices = day((q) => q);
    expect(cheapestRow(prices, HOUR, { from: at("10:07"), to: at("24:00") })).toMatchObject({ from: at("10:07"), to: at("11:07") });
  });
  test("is the earliest of those that cost the same, whatever the sums' last digits are", () => {
    expect(cheapestRow(day(() => 0.1), HOUR, { from: at("10:07"), to: at("24:00") })!.from).toBe(at("10:07"));
    // 0.1 + 0.2 + 0.3 isn't 0.3 + 0.2 + 0.1 for a computer
    const prices = day((q) => ([40, 41, 42].includes(q) ? [0.1, 0.2, 0.3][q - 40]! : [60, 61, 62].includes(q) ? [0.3, 0.2, 0.1][q - 60]! : 9));
    expect(cheapestRow(prices, 3 * QUARTER, { from: at("00:00"), to: at("24:00") })!.from).toBe(at("10:00"));
    const other = day((q) => ([40, 41, 42].includes(q) ? [0.3, 0.2, 0.1][q - 40]! : [60, 61, 62].includes(q) ? [0.1, 0.2, 0.3][q - 60]! : 9));
    expect(cheapestRow(other, 3 * QUARTER, { from: at("00:00"), to: at("24:00") })!.from).toBe(at("10:00"));
  });
  test("never goes over a quarter that isn't known, though what's around it is cheapest", () => {
    const prices = day((q) => (q === 42 ? null : q >= 40 && q < 46 ? -3 : 7));
    expect(cheapestRow(prices, HOUR, { from: at("00:00"), to: at("24:00") })).toEqual({ from: at("10:45"), to: at("11:45"), price: (-3 * 3 + 7) / 4 });
  });
  test("ends in time, and isn't there when nothing fits", () => {
    const prices = day((q) => 100 - q);
    expect(cheapestRow(prices, 2 * HOUR, { from: at("06:00"), to: at("09:10") })).toMatchObject({ from: at("07:00"), to: at("09:00") });
    expect(cheapestRow(prices, 70 * MINUTE, { from: at("07:00"), to: at("08:10") })).toMatchObject({ from: at("07:00"), to: at("08:10") });
    expect(cheapestRow(prices, 71 * MINUTE, { from: at("07:00"), to: at("08:10") })).toBeUndefined();
    expect(cheapestRow(new Map(), HOUR, { from: at("07:00"), to: at("08:10") })).toBeUndefined();
  });
});

describe("the cheapest time in pieces", () => {
  test("has the cheapest quarters in the order they come, the earlier ones of those that cost the same", () => {
    const prices = day((q) => (q === 10 ? -2 : [30, 31, 50, 70].includes(q) ? 0 : 4));
    expect(cheapestPieces(prices, 4, wholeDay(DAY))).toEqual({ spans: [{ from: at("02:30"), to: at("02:45") }, { from: at("07:30"), to: at("08:00") }, { from: at("12:30"), to: at("12:45") }], price: -0.5 });
  });
  test("takes whole quarters that are known, and only so many as there are", () => {
    const prices = day((q) => (q === 41 ? null : 1));
    expect(cheapestPieces(prices, 2, { from: at("10:05"), to: at("11:05") })!.spans).toEqual([{ from: at("10:30"), to: at("11:00") }]);
    expect(cheapestPieces(prices, 3, { from: at("10:05"), to: at("11:05") })).toBeUndefined();
  });
});

describe("a slow and simple way finds the same", () => {
  let seed = 11;
  const random = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
  /** Two days with holes, prices below zero and many that are the same. Every fourth is without holes */
  const made = (i: number) => {
    const start = startOf(["2027-05-04", "2027-03-27", "2027-10-30"][i % 3]!);
    const span: Span = { from: start + random(20 * 60) * MINUTE, to: 0 };
    span.to = span.from + random(28 * 60) * MINUTE;
    const [low, wide] = [-random(5), 1 + random(12)];
    const all = Array.from({ length: 200 }, () => (i % 4 && random(40) === 0 ? null : low + random(wide) / (i % 2 ? 1 : 8)));
    return { prices: from(start, all), span };
  };

  test("in a row, minute by minute, on 3,000 pairs of days", () => {
    let found = 0;
    for (let i = 0; i < 3_000; i++) {
      const { prices, span } = made(i);
      const minutes = 1 + random(i % 5 ? 300 : 1_300);
      let best: { from: number; sum: number } | undefined;
      for (let start = span.from; start + minutes * MINUTE <= span.to; start += MINUTE) {
        if (start !== span.from && start % QUARTER) continue;
        let sum: number | undefined = 0;
        for (let m = start; m < start + minutes * MINUTE && sum !== undefined; m += MINUTE) {
          const price = prices.get(m - (m % QUARTER));
          sum = price === undefined ? undefined : sum + price;
        }
        if (sum !== undefined && (!best || sum < best.sum - 1e-6)) best = { from: start, sum };
      }
      const quick = cheapestRow(prices, minutes * MINUTE, span);
      expect([i, quick?.from, quick?.to]).toEqual([i, best?.from, best && best.from + minutes * MINUTE]);
      if (best) expect(quick!.price).toBeCloseTo(best.sum / minutes, 8);
      found += best ? 1 : 0;
    }
    expect(found).toBeGreaterThan(1_500);
    expect(found).toBeLessThan(2_900);
  });

  test("in pieces, by trying every choice, on 2,000 short times", () => {
    let found = 0;
    for (let i = 0; i < 2_000; i++) {
      const { prices, span } = made(i);
      span.to = Math.min(span.to, span.from + 11 * QUARTER);
      const many = 1 + random(6);
      const known = quartersIn(span).filter((q) => prices.has(q) && q + QUARTER <= span.to);
      let best: number | undefined;
      for (let choice = 0; choice < 2 ** known.length; choice++) {
        const chosen = known.filter((_, n) => choice & (1 << n));
        if (chosen.length !== many) continue;
        const sum = chosen.reduce((n, q) => n + prices.get(q)!, 0);
        if (best === undefined || sum < best) best = sum;
      }
      const quick = cheapestPieces(prices, many, span);
      expect([i, quick === undefined]).toEqual([i, best === undefined]);
      if (!quick) continue;
      found++;
      expect(quick.price * many).toBeCloseTo(best!, 8);
      const taken = quick.spans.flatMap(quartersIn);
      expect(taken).toHaveLength(many);
      expect(taken.every((q) => known.includes(q))).toBe(true);
      expect(taken.reduce((n, q) => n + prices.get(q)!, 0)).toBeCloseTo(best!, 8);
    }
    expect(found).toBeGreaterThan(800);
  });
});

describe("the hours of a day", () => {
  test.each([
    ["2027-03-28", 23],
    [DAY, 24],
    ["2027-10-31", 25],
  ])("%s has %i, each the average of its quarters", (date, many) => {
    const { from: start } = wholeDay(date);
    const hours = hoursOf(from(start, Array.from({ length: 100 }, (_, i) => i)), wholeDay(date));
    expect(hours).toHaveLength(many);
    expect(hours.map(({ price }) => price)).toEqual(hours.map((_, i) => 4 * i + 1.5));
  });
  test("one with a quarter that isn't known isn't known", () => {
    expect(hoursOf(day((q) => (q === 5 ? null : 0)), wholeDay(DAY)).map(({ price }) => price).slice(0, 3)).toEqual([0, undefined, 0]);
  });
});

test("quarters beside each other are one time", () => {
  expect(joined([at("10:15"), at("10:00"), at("12:00")])).toEqual([{ from: at("10:00"), to: at("10:30") }, { from: at("12:00"), to: at("12:15") }]);
  expect(joined([])).toEqual([]);
});

describe("the cheap and the dear part of a day", () => {
  const hours = (all: (number | undefined)[]) => all.map((price, i) => ({ at: startOf(DAY) + i * HOUR, price }));
  const times = (spans: Span[]) => spans.map((span) => [(span.from - startOf(DAY)) / HOUR, (span.to - startOf(DAY)) / HOUR]);

  test("are the hours nearer to the lowest and to the highest than to the average", () => {
    const { cheap, dear, apart } = parts(hours([2, 2, 6, 6, 12, 12, 6, 2]))!;
    expect([times(cheap.spans), cheap.price, times(dear.spans), dear.price, apart]).toEqual([[[0, 2], [7, 8]], 2, [[4, 6]], 12, 10]);
  });
  test("one very dear hour doesn't make all the others cheap", () => {
    const { cheap, dear } = parts(hours([2, 3, 10, 11, 60, 11, 10, 3]))!;
    expect([times(cheap.spans), times(dear.spans)]).toEqual([[[0, 2], [7, 8]], [[4, 5]]]);
  });
  test("work with prices below zero, and without hours that aren't known", () => {
    const { cheap, dear } = parts(hours([-5, -5, undefined, 0, 1]))!;
    expect([times(cheap.spans), cheap.price, times(dear.spans)]).toEqual([[[0, 2]], -5, [[3, 5]]]);
    expect(parts(hours([undefined]))).toBeUndefined();
  });
});
