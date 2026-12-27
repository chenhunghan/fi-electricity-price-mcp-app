/** Days in Finland have 23, 24 or 25 hours. */
import { describe, expect, test } from "vitest";
import { addDays, clock, dateOf, HOUR, isDay, momentAt, QUARTER, sayChange, sayClock, sayDay, sayDays, sayLength, sayMoment, sayTimes, startOf, wholeDay } from "../src/when.ts";

const at = (iso: string) => Date.parse(iso);
const SPRING = "2027-03-28";
const AUTUMN = "2027-10-31";

test("a moment has Finland's day and clock, also around midnight and New Year", () => {
  expect([dateOf(at("2026-12-31T21:59:00Z")), clock(at("2026-12-31T21:59:00Z"))]).toEqual(["2026-12-31", "23:59"]);
  expect([dateOf(at("2026-12-31T22:00:00Z")), clock(at("2026-12-31T22:00:00Z"))]).toEqual(["2027-01-01", "00:00"]);
  expect([dateOf(at("2027-06-30T21:00:00Z")), clock(at("2027-06-30T21:00:00Z"))]).toEqual(["2027-07-01", "00:00"]);
});

test("days are counted over the ends of months and years, and a day that doesn't exist isn't one", () => {
  expect([addDays("2026-12-31", 1), addDays("2027-03-01", -1), addDays("2028-02-28", 1)]).toEqual(["2027-01-01", "2027-02-28", "2028-02-29"]);
  expect(["2026-12-31", "2027-02-29", "2027-13-01", "2027-1-1", "tomorrow", "", "+002027-01-01"].map(isDay)).toEqual([true, false, false, false, false, false, false]);
});

describe("a whole day", () => {
  test.each([
    ["2026-12-27", "2026-12-26T22:00:00Z", 96],
    ["2027-01-01", "2026-12-31T22:00:00Z", 96],
    ["2027-06-24", "2027-06-23T21:00:00Z", 96],
    [addDays(SPRING, -1), "2027-03-26T22:00:00Z", 96],
    [SPRING, "2027-03-27T22:00:00Z", 92],
    [addDays(SPRING, 1), "2027-03-28T21:00:00Z", 96],
    [AUTUMN, "2027-10-30T21:00:00Z", 100],
    [addDays(AUTUMN, 1), "2027-10-31T22:00:00Z", 96],
  ])("%s begins at %s and has %i quarters", (day, begins, quarters) => {
    const { from, to } = wholeDay(day);
    expect([new Date(from).toISOString(), (to - from) / QUARTER]).toEqual([begins.replace("Z", ".000Z"), quarters]);
    expect(startOf(day)).toBe(from);
  });

  test("every quarter of a year belongs to the day it's in", () => {
    let quarters = 0;
    for (let day = "2027-01-01"; day < "2028-01-01"; day = addDays(day, 1)) {
      const { from, to } = wholeDay(day);
      quarters += (to - from) / QUARTER;
      expect([clock(from), dateOf(from), dateOf(to - 1)]).toEqual(["00:00", day, day]);
    }
    expect(quarters).toBe(365 * 96);
  });
});

describe("a clock's time on a day", () => {
  test.each([
    ["2026-12-27", "00:00", "2026-12-26T22:00:00Z"],
    ["2026-12-27", "18:37", "2026-12-27T16:37:00Z"],
    ["2026-12-27", "24:00", "2026-12-27T22:00:00Z"],
    ["2027-06-24", "07:15", "2027-06-24T04:15:00Z"],
    // The clocks go from 03:00 to 04:00
    [SPRING, "02:45", "2027-03-28T00:45:00Z"],
    [SPRING, "03:00", "2027-03-28T01:00:00Z"],
    [SPRING, "03:30", "2027-03-28T01:00:00Z"],
    [SPRING, "04:00", "2027-03-28T01:00:00Z"],
    [SPRING, "23:59", "2027-03-28T20:59:00Z"],
    // … and from 04:00 back to 03:00
    [AUTUMN, "02:59", "2027-10-30T23:59:00Z"],
    [AUTUMN, "03:30", "2027-10-31T00:30:00Z"],
    [AUTUMN, "04:00", "2027-10-31T02:00:00Z"],
    [AUTUMN, "23:59", "2027-10-31T21:59:00Z"],
    [AUTUMN, "24:00", "2027-10-31T22:00:00Z"],
  ])("%s %s is %s", (day, time, expected) => {
    expect(new Date(momentAt(day, time)).toISOString()).toBe(expected.replace("Z", ".000Z"));
    if (!(day === AUTUMN && time === "03:30")) expect(momentAt(day, time, true)).toBe(momentAt(day, time));
  });

  test("the hour that comes twice has a first and a second time", () => {
    const [first, second] = [momentAt(AUTUMN, "03:30"), momentAt(AUTUMN, "03:30", true)];
    expect(second - first).toBe(HOUR);
    expect([sayClock(first), sayClock(second)]).toEqual(["03:30 (first)", "03:30 (second)"]);
    expect([sayClock(momentAt(AUTUMN, "02:45")), sayClock(momentAt(AUTUMN, "04:00"))]).toEqual(["02:45", "04:00"]);
    expect([sayClock(momentAt(SPRING, "02:45")), sayClock(momentAt(SPRING, "04:00"))]).toEqual(["02:45", "04:00"]);
  });
});

describe("in words", () => {
  const span = (from: string, to: string) => ({ from: at(from), to: at(to) });

  test("a change of the clocks is told only when it's within the time, not at its edge", () => {
    const spring = "On Sun 28 March the clocks go from 03:00 to 04:00.";
    const autumn = "On Sun 31 October the clocks go from 04:00 back to 03:00, so that hour comes twice.";
    expect(sayChange(span("2027-03-28T00:45:00Z", "2027-03-28T01:15:00Z"))).toBe(spring);
    expect(sayChange(span("2027-03-27T12:00:00Z", "2027-03-29T12:00:00Z"))).toBe(spring);
    expect(sayChange(span("2027-03-28T00:00:00Z", "2027-03-28T01:00:00Z"))).toBeUndefined();
    expect(sayChange(span("2027-03-28T01:00:00Z", "2027-03-28T02:00:00Z"))).toBeUndefined();
    expect(sayChange(span("2027-10-31T00:45:00Z", "2027-10-31T01:15:00Z"))).toBe(autumn);
    expect(sayChange(span("2027-10-30T23:00:00Z", "2027-10-31T01:00:00Z"))).toBeUndefined();
    expect(sayChange(span("2027-10-31T01:00:00Z", "2027-10-31T03:00:00Z"))).toBeUndefined();
    expect(sayChange(span("2027-06-24T00:00:00Z", "2027-06-26T00:00:00Z"))).toBeUndefined();
  });

  test("a day, a moment and a length", () => {
    expect([sayDay("2026-12-28"), sayDay("2027-01-01"), sayDay("2027-02-28")]).toEqual(["Monday 28 December", "Friday 1 January", "Sunday 28 February"]);
    expect(sayMoment(at("2026-12-31T22:00:00Z"))).toBe("Fri 1 January 00:00");
    expect([2 * HOUR, HOUR / 2, 1.25 * HOUR, 60_000, 3_599_999].map(sayLength)).toEqual(["2 h", "30 min", "1 h 15 min", "1 min", "1 h"]);
  });

  test("midnight ends a day as 24:00 and begins one as 00:00", () => {
    expect(sayTimes(span("2026-12-27T20:00:00Z", "2026-12-27T22:00:00Z"))).toBe("22:00–24:00");
    expect(sayTimes(span("2026-12-27T22:00:00Z", "2026-12-27T23:15:00Z"))).toBe("00:00–01:15");
  });

  test("times on several days have each day once, and one over midnight has both", () => {
    expect(sayDays([span("2026-12-27T21:30:00Z", "2026-12-27T22:00:00Z"), span("2026-12-28T00:00:00Z", "2026-12-28T01:00:00Z"), span("2026-12-28T02:00:00Z", "2026-12-28T02:15:00Z")])).toBe("Sun 27 December 23:30–24:00, Mon 28 December 02:00–03:00, 04:00–04:15");
    expect(sayDays([span("2026-12-27T21:30:00Z", "2026-12-27T22:30:00Z"), span("2026-12-28T00:00:00Z", "2026-12-28T01:00:00Z")])).toBe("Sun 27 December 23:30 – Mon 28 December 00:30, 02:00–03:00");
  });

  test("in the hour that comes twice, both ends say which one", () => {
    expect(sayTimes(span("2027-10-31T00:45:00Z", "2027-10-31T01:15:00Z"))).toBe("03:45 (first)–03:15 (second)");
  });
});
