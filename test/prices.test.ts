/** The calculations, on made-up days. */
import { describe, expect, test } from "vitest";
import { average, cheapestPieces, cheapestRow, hoursOf, joined, parts, type Prices } from "../src/prices.ts";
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
  test("can end at a quarter, or at the deadline, when that costs less than any start at a quarter", () => {
    const prices = day((q) => (q === 40 ? 1 : q === 39 ? 3 : 9));
    expect(cheapestRow(prices, 20 * MINUTE, { from: at("00:00"), to: at("24:00") })).toEqual({ from: at("09:55"), to: at("10:15"), price: 1.5 });
    expect(cheapestRow(day((q) => 100 - q), 50 * MINUTE, { from: at("06:00"), to: at("09:10") })).toMatchObject({ from: at("08:20"), to: at("09:10") });
  });
  test("is now, in the middle of a quarter, when that costs least", () => {
    const prices = day((q) => q);
    expect(cheapestRow(prices, HOUR, { from: at("10:07"), to: at("24:00") })).toMatchObject({ from: at("10:07"), to: at("11:07") });
  });
  test("is the earliest of those that cost the same, whatever the sums' last digits are", () => {
    expect(cheapestRow(day(() => 0.1), HOUR, { from: at("10:07"), to: at("24:00") })!.from).toBe(at("10:07"));
    // 1.1 + 2.2 + 0.3 isn't 0.3 + 2.2 + 1.1 for a computer
    const prices = day((q) => ([40, 41, 42].includes(q) ? [1.1, 2.2, 0.3][q - 40]! : [60, 61, 62].includes(q) ? [0.3, 2.2, 1.1][q - 60]! : 9));
    expect(cheapestRow(prices, 3 * QUARTER, { from: at("00:00"), to: at("24:00") })!.from).toBe(at("10:00"));
    const other = day((q) => ([40, 41, 42].includes(q) ? [0.3, 2.2, 1.1][q - 40]! : [60, 61, 62].includes(q) ? [1.1, 2.2, 0.3][q - 60]! : 9));
    expect(cheapestRow(other, 3 * QUARTER, { from: at("00:00"), to: at("24:00") })!.from).toBe(at("10:00"));
  });
  test("never goes over a quarter that isn't known, though what's around it is cheapest", () => {
    const prices = day((q) => (q === 42 ? null : q >= 40 && q < 46 ? -3 : 7));
    expect(cheapestRow(prices, HOUR, { from: at("00:00"), to: at("24:00") })).toEqual({ from: at("10:45"), to: at("11:45"), price: (-3 * 3 + 7) / 4 });
  });
  test("ends in time, and isn't there when nothing fits", () => {
    const prices = day((q) => 100 - q);
    expect(cheapestRow(prices, 2 * HOUR, { from: at("06:00"), to: at("09:10") })).toMatchObject({ from: at("07:10"), to: at("09:10") });
    expect(cheapestRow(prices, 70 * MINUTE, { from: at("07:00"), to: at("08:10") })).toMatchObject({ from: at("07:00"), to: at("08:10") });
    expect(cheapestRow(prices, 71 * MINUTE, { from: at("07:00"), to: at("08:10") })).toBeUndefined();
    expect(cheapestRow(new Map(), HOUR, { from: at("07:00"), to: at("08:10") })).toBeUndefined();
  });
});

describe("the cheapest time in pieces", () => {
  const spans = (...all: [string, string][]) => all.map(([a, b]) => ({ from: at(a), to: at(b) }));

  test("has the cheapest quarters in the order they come, the earlier ones of those that cost the same", () => {
    const prices = day((q) => (q === 10 ? -2 : [30, 31, 50, 70].includes(q) ? 0 : 4));
    expect(cheapestPieces(prices, HOUR, wholeDay(DAY))).toEqual({ spans: spans(["02:30", "02:45"], ["07:30", "08:00"], ["12:30", "12:45"]), price: -0.5 });
  });
  test("the rest of this quarter, and the beginning of the last one, count for as long as they are", () => {
    const prices = day((q) => ([40, 44].includes(q) ? 1 : 5));
    expect(cheapestPieces(prices, 20 * MINUTE, { from: at("10:05"), to: at("11:10") })).toEqual({ spans: spans(["10:05", "10:15"], ["11:00", "11:10"]), price: 1 });
    // All of the time there is
    expect(cheapestPieces(prices, 65 * MINUTE, { from: at("10:05"), to: at("11:10") })!.spans).toEqual(spans(["10:05", "11:10"]));
    expect(cheapestPieces(prices, 66 * MINUTE, { from: at("10:05"), to: at("11:10") })).toBeUndefined();
  });
  test("the dearest one is cut to the length that's left, on the side where it goes on", () => {
    const one = (dear: number) => day((q) => (q === dear ? 2 : [40, 41].includes(q) ? 1 : 9));
    expect(cheapestPieces(one(42), 40 * MINUTE, wholeDay(DAY))!.spans).toEqual(spans(["10:00", "10:40"]));
    expect(cheapestPieces(one(39), 40 * MINUTE, wholeDay(DAY))!.spans).toEqual(spans(["09:50", "10:30"]));
    expect(cheapestPieces(one(60), 40 * MINUTE, wholeDay(DAY))).toEqual({ spans: spans(["10:00", "10:30"], ["15:00", "15:10"]), price: 1.25 });
  });
  test("a quarter that isn't known is no piece", () => {
    const prices = day((q) => (q === 41 ? null : 1));
    expect(cheapestPieces(prices, 30 * MINUTE, { from: at("10:05"), to: at("11:05") })!.spans).toEqual(spans(["10:05", "10:15"], ["10:30", "10:50"]));
    expect(cheapestPieces(prices, 46 * MINUTE, { from: at("10:05"), to: at("11:05") })).toBeUndefined();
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

  test("in pieces, by the cheapest minutes, on 5,000 pairs of days, and never dearer than in a row or at once", () => {
    let [found, cheaper, rows] = [0, 0, 0];
    for (let i = 0; i < 5_000; i++) {
      const { prices, span } = made(i);
      const minutes = 1 + random(i % 5 ? 300 : 1_300);
      const all: number[] = [];
      for (let m = span.from; m < span.to; m += MINUTE) all.push(prices.get(m - (m % QUARTER)) ?? NaN);
      const known = all.filter((price) => !Number.isNaN(price)).sort((a, b) => a - b);
      const best = known.length < minutes ? undefined : known.slice(0, minutes).reduce((a, b) => a + b, 0);
      const quick = cheapestPieces(prices, minutes * MINUTE, span);
      expect([i, quick === undefined]).toEqual([i, best === undefined]);
      const row = cheapestRow(prices, minutes * MINUTE, span);
      if (!quick) {
        expect(row).toBeUndefined();
        continue;
      }
      found++;
      expect(quick.price * minutes).toBeCloseTo(best!, 6);
      // What it says is as long and as dear as it says, inside the time, and in order
      expect(quick.spans.reduce((n, s) => n + s.to - s.from, 0)).toBe(minutes * MINUTE);
      expect(quick.spans.reduce((n, s) => n + (average(prices, s)! * (s.to - s.from)) / MINUTE, 0)).toBeCloseTo(best!, 6);
      quick.spans.forEach((s, n) => expect(s.from >= (n ? quick.spans[n - 1]!.to + 1 : span.from) && s.to <= span.to && s.to > s.from).toBe(true));
      const atOnce = average(prices, { from: span.from, to: span.from + minutes * MINUTE });
      if (!row) continue;
      rows++;
      expect(quick.price).toBeLessThanOrEqual(row.price + 1e-9);
      if (atOnce !== undefined && span.from + minutes * MINUTE <= span.to) expect(row.price).toBeLessThanOrEqual(atOnce + 1e-9);
      if (quick.price < row.price - 1e-9) cheaper++;
    }
    expect(found).toBeGreaterThan(2_500);
    expect(rows).toBeGreaterThan(2_000);
    expect(cheaper).toBeGreaterThan(1_000);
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

  const said = (all: (number | undefined)[]) => {
    const { cheap, dear, others } = parts(hours(all), 1)!;
    return { cheap: cheap && [times(cheap.spans), cheap.price], dear: dear && [times(dear.spans), dear.price], others };
  };
  const many = (n: number, price: number) => Array.from({ length: n }, () => price);

  test("are the hours nearer to the lowest and to the highest than to the middle one", () => {
    expect(said([2, 2, 6, 6, 12, 12, 6, 2])).toEqual({ cheap: [[[0, 2], [7, 8]], 2], dear: [[[4, 6]], 12], others: { low: 6, high: 6 } });
    expect(said([0, 4, 8, 12])).toEqual({ cheap: [[[0, 1]], 0], dear: [[[3, 4]], 12], others: { low: 4, high: 8 } });
  });
  test("a very dear evening doesn't make all the others cheap", () => {
    expect(said([...many(8, 6), ...many(8, 12), 9, 100, 100, 100, 9, 9, 9, 5])).toEqual({ cheap: [[[0, 8], [23, 24]], (8 * 6 + 5) / 9], dear: [[[17, 20]], 100], others: { low: 9, high: 12 } });
    expect(said([...many(17, 6), 100, ...many(6, 6)])).toEqual({ cheap: undefined, dear: [[[17, 18]], 100], others: { low: 6, high: 6 } });
  });
  test("one cheap hour doesn't make all the others dear", () => {
    expect(said([...many(3, 6.28), 1.25, ...many(20, 6.28)])).toEqual({ cheap: [[[3, 4]], 1.25], dear: undefined, others: { low: 6.28, high: 6.28 } });
  });
  test("a side has to be as far from the middle as is asked, by the numbers that are shown", () => {
    expect(said([...many(9, 6), 5.01, 7])).toMatchObject({ cheap: undefined, dear: [[[10, 11]], 7] });
    expect(said([...many(9, 6), 5, 6.99])).toMatchObject({ cheap: [[[9, 10]], 5], dear: undefined });
    // For a computer 1.13 - 0.13 is less than 1
    expect(said([...many(9, 1.13), 0.13])).toMatchObject({ cheap: [[[9, 10]], 0.13] });
    expect(said([...many(9, 0.7), -0.3])).toMatchObject({ cheap: [[[9, 10]], -0.3] });
    expect(said([5.1, 6, 6, 6.9])).toEqual({ cheap: undefined, dear: undefined, others: { low: 5.1, high: 6.9 } });
  });
  test("work with prices below zero, and without hours that aren't known", () => {
    expect(said([-5, -5, undefined, 0, 1, 1])).toEqual({ cheap: [[[0, 2]], -5], dear: [[[4, 6]], 1], others: { low: 0, high: 0 } });
    expect(parts(hours([undefined]), 1)).toBeUndefined();
  });
});
