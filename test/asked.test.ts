/** What an assistant may write for a day, a time and an amount. */
import { describe, expect, test } from "vitest";
import { dayOf, momentOf, startOfWork, workOf } from "../src/asked.ts";
import { sayMoment } from "../src/when.ts";

const NOW = Date.parse("2027-02-10T18:20:00+02:00");
const moment = (text: string | null | undefined, after = NOW) => {
  const at = momentOf("ready_by", text, NOW, after);
  return at === undefined ? undefined : sayMoment(at);
};

test("a day is today unless another one is said", () => {
  for (const [text, day] of [[undefined, "2027-02-10"], [null, "2027-02-10"], ["", "2027-02-10"], [" Today ", "2027-02-10"], ["tomorrow", "2027-02-11"], ["YESTERDAY", "2027-02-09"], ["2027-02-05", "2027-02-05"]] as const) expect(dayOf(text, "2027-02-10"), String(text)).toBe(day);
  for (const text of ["2027-02-30", "Friday", "10.2.2027", "constructor"]) expect(() => dayOf(text, "2027-02-10"), text).toThrow("That isn't a day this understands");
});

describe("a time", () => {
  test.each([
    ["now", "Wed 10 February 18:20"],
    ["19:00", "Wed 10 February 19:00"],
    ["07:00", "Thu 11 February 07:00"],
    ["7", "Thu 11 February 07:00"],
    ["7.30", "Thu 11 February 07:30"],
    ["18:20", "Thu 11 February 18:20"],
    ["24:00", "Thu 11 February 00:00"],
    ["00:00", "Thu 11 February 00:00"],
    ["today 7:00", "Wed 10 February 07:00"],
    ["Tomorrow 07:00", "Thu 11 February 07:00"],
    ["2027-02-11 07:00", "Thu 11 February 07:00"],
    ["2027-02-11T07:00", "Thu 11 February 07:00"],
    ["2027-02-11T07:00:00", "Thu 11 February 07:00"],
    ["2027-02-11T07:00:00+02:00", "Thu 11 February 07:00"],
    ["2027-02-11T05:00:00Z", "Thu 11 February 07:00"],
  ])("%s is %s", (text, said) => expect(moment(text)).toBe(said));

  test.each(["", " ", null, undefined])("%o is none", (text) => expect(moment(text)).toBeUndefined());

  test.each(["25:00", "24:30", "07:60", "soon", "2027-02-30 07:00", "Friday 07:00", "2027-02-11", "yesterday 07:00", "2027-02-30T07:00:00Z"])("%s isn't understood, and isn't repeated", (text) => {
    expect(() => moment(text)).toThrow(/^ready_by isn't a time that this understands\. Write it as 07:00, tomorrow 07:00 or 2026-12-28 07:00, in Finnish time\.$/);
  });

  test("in the hour that comes twice is the first one that's still to come", () => {
    const evening = Date.parse("2026-10-24T20:00:00+03:00");
    const between = Date.parse("2026-10-25T03:40:00+03:00");
    const later = Date.parse("2026-10-25T03:40:00+02:00");
    for (const what of ["from", "ready_by"]) for (const text of ["03:30", "2026-10-25 03:30"]) {
      expect(sayMoment(momentOf(what, text, evening, evening)!)).toBe("Sun 25 October 03:30 (first)");
      expect(sayMoment(momentOf(what, text, between, between)!)).toBe("Sun 25 October 03:30 (second)");
    }
    expect(sayMoment(momentOf("ready_by", "03:30", later, later)!)).toBe("Mon 26 October 03:30");
    expect(sayMoment(momentOf("ready_by", "today 03:30", later, later)!)).toBe("Sun 25 October 03:30 (second)");
  });

  test("to start that has just passed is now, and one from this morning is tomorrow's", () => {
    expect([undefined, "", "now", "18:00", "17:21", "today 07:00", "19:00", "17:20", "07:00"].map((text) => sayMoment(startOfWork(text, NOW)).slice(4))).toEqual([...Array(6).fill("10 February 18:20"), "10 February 19:00", "11 February 17:20", "11 February 07:00"]);
  });
});

test("to start at a time of the hour that comes twice, asked in its second one, is still to come", () => {
  const start = (text: string, now: string) => sayMoment(startOfWork(text, Date.parse(now)));
  for (const text of ["03:30", "today 03:30"]) expect(start(text, "2026-10-25T03:10:00+02:00")).toBe("Sun 25 October 03:30 (second)");
  // In the first one it has just passed, so it's now
  expect(start("03:05", "2026-10-25T03:10:00+03:00")).toBe("Sun 25 October 03:10 (first)");
  expect(start("03:05", "2026-10-25T03:10:00+02:00")).toBe("Sun 25 October 03:10 (second)");
  expect(start("2026-10-25T03:30:00+03:00", "2026-10-25T03:10:00+02:00")).toBe("Sun 25 October 03:10 (second)");
  expect(start("02:50", "2026-10-25T03:10:00+02:00")).toBe("Mon 26 October 02:50");
});

describe("the work", () => {
  const MINUTE = 60_000;
  test.each([
    [{ hours: 0.5 }, 30, undefined],
    [{ hours: 1.25, kw: 2 }, 75, 2.5],
    [{ hours: 3, kwh: 12 }, 180, 12],
    [{ kwh: 22, kw: 11 }, 120, 22],
    [{ hours: "" as const, kwh: 22, kw: 11 }, 120, 22],
    [{ hours: 0, kwh: 22, kw: 11 }, 120, 22],
    [{ hours: 2, kwh: 0, kw: null }, 120, undefined],
    [{ hours: 2, kwh: 21, kw: 11 }, 120, 21],
    [{ hours: 0.001 }, 1, undefined],
  ])("%o takes %i minutes and %s kWh", (work, minutes, kwh) => expect(workOf(work)).toEqual({ ms: minutes * MINUTE, kwh }));

  test("needs a length, or what says it", () => {
    for (const work of [{}, { hours: 0 }, { kw: 11 }, { kwh: 22 }, { kwh: 22, kw: 0 }]) expect(() => workOf(work)).toThrow("Say how many hours it takes");
    expect(() => workOf({ hours: 5, kw: 11, kwh: 22 })).toThrow("11 kW for 5 hours is 55 kWh, and not 22");
    // A tenth more or less is somebody's rounding
    expect(workOf({ hours: 1, kw: 11, kwh: 10 }).kwh).toBe(10);
    expect(workOf({ hours: 1, kw: 9, kwh: 10 }).kwh).toBe(10);
    for (const kw of [11.1, 8.9]) expect(() => workOf({ hours: 1, kw, kwh: 10 })).toThrow("and not 10");
  });
});
