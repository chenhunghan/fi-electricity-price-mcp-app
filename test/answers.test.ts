/** What the two tools say, read as whole answers: a usual day, and each kind of day that isn't one. */
import { describe, expect, test } from "vitest";
import { cheapestRow } from "../src/prices.ts";
import { HOUR, momentAt, QUARTER, startOf } from "../src/when.ts";
import { usual, VOLTON } from "./emulator/hosts.ts";
import { program } from "./support/setup.ts";

const SOURCE = "Source: Volton Technology OÜ (https://public-data.volton.energy), CC BY 4.0, based on Elering / Baltic Transparency Dashboard / ENTSO-E public data. VAT and averages were added here.";
const ABOUT = "These are exchange prices in c/kWh with VAT (25.5 %). The seller's margin, transfer and electricity tax come on top. With a fixed price, waiting saves nothing.";
const BELOW = ABOUT.replace("25.5 %", "25.5 %, and none on a price below zero");
const NOT_OUT = "Tomorrow's prices (Thursday 11 February) aren't out yet. They usually come at about 14:00, and are here by about 14:30: ask again then.";
const HOURS = "00: 2.70, 01: 2.20, 02: 1.69, 03: 1.44, 04: 1.44, 05: 2.70, 06: 7.72, 07: 12.74, 08: 15.25, 09: 11.48, 10: 8.97, 11: 7.72, 12: 6.46, 13: 6.46, 14: 7.72, 15: 10.23, 16: 13.99, 17: 20.27, 18: 22.78, 19: 17.76, 20: 12.74, 21: 8.97, 22: 6.46, 23: 3.95";
const BY_HOUR = "By the hour (each the average of four quarters; the contract says which is billed): ";

const on = (day: string, time: string) => program(new Date(momentAt(day, time)).toISOString());
/** A usual Wednesday in winter, when tomorrow is out */
const EVENING = ["2027-02-10", "18:20"] as const;
const NOON = ["2027-02-10", "13:00"] as const;

describe("the prices of a day", () => {
  test("today, once tomorrow is out: the whole answer", async () => {
    const at = await on(...EVENING);
    const said = await at.answers.prices({});
    expect(said.split("\n")).toEqual([
      "Now, 18:15–18:30: 22.72 c/kWh with VAT. The hour from 18:00: 22.78.",
      "Today, Wednesday 10 February: average 8.91, lowest 1.25 (03:00–03:15, 04:00–04:15), highest 22.97 (18:45–19:00).",
      "Cheap: 00:00–06:00 (over), 23:00–24:00, on average 2.30. Dear: 17:00–20:00, on average 20.27.",
      "The 7 days before had 8.91 on average: this day is about the same.",
      "Tomorrow is out too: average 8.91, highest 22.97 (18:45–19:00).",
      `${BY_HOUR}${HOURS}.`,
      ABOUT,
      SOURCE,
    ]);
    // Small enough to be asked for every day
    expect(said.length).toBeLessThan(1_100);
    expect(await at.answers.prices({ day: "", quarters: "" })).toBe(said);
  });

  test("tomorrow, and by the quarter only when that's asked", async () => {
    const at = await on(...EVENING);
    const said = await at.answers.prices({ day: "tomorrow" });
    expect(said).toMatch(/^Tomorrow, Thursday 11 February: average 8\.91 c\/kWh with VAT, lowest 1\.25 /);
    expect(said).toContain("Cheap: 00:00–06:00, 23:00–24:00,");
    expect(said).not.toMatch(/Now|over\)|is out/);
    const quarters = await at.answers.prices({ day: "2027-02-11", quarters: true });
    expect(quarters).toContain("By the quarter, four for each hour: 00: 2.51 2.64 2.76 2.89; 01: 2.01 2.13 2.26 2.38;");
    expect(quarters).not.toContain("By the hour");
  });

  test("tomorrow before it's out isn't out, never none. Its first hour is known, and isn't the day", async () => {
    const at = await on(...NOON);
    expect(await at.answers.prices({ day: "tomorrow" })).toBe([NOT_OUT, "Only its first hour is known, 00:00–01:00: 2.70 c/kWh with VAT.", ABOUT, SOURCE].join("\n"));
    expect(await at.answers.prices({})).toContain(`\n${NOT_OUT}\n`);
    at.go("14:10");
    expect(await at.answers.prices({ day: "tomorrow" })).toMatch(/^Tomorrow's prices \(Thursday 11 February\) aren't here yet\. /);
    expect(await at.answers.prices({ day: "2027-02-12" })).toMatch(/^The prices of Friday 12 February come on Thursday 11 February at about 14:00, and are here by about 14:30\.\n/);
  });

  test("tomorrow that's late is told as late, with the next time it can be there", async () => {
    const at = await on(...NOON);
    at.hosts.out = "15:10";
    await at.answers.prices({});
    at.go("14:45");
    expect(await at.answers.prices({ day: "tomorrow" })).toMatch(/^Tomorrow's prices \(Thursday 11 February\) are late: Volton's feed of 14:26 didn't have them\. It's made anew each hour, so ask again after 15:31\.\n/);
    at.go("15:27");
    expect(await at.answers.prices({ day: "tomorrow" })).toMatch(/^Tomorrow, Thursday 11 February: average 8\.91/);
  });

  test("tomorrow when the feed can't be read isn't called late, but not known, and why", async () => {
    const at = await on(...NOON);
    await at.answers.prices({});
    at.go("15:00");
    at.hosts.instead = () => ({ status: 500 });
    const said = await at.answers.prices({});
    expect(said).toContain("Tomorrow's prices (Thursday 11 February) aren't known: Volton's price feed answered with an error (500). It's asked again after 15:02.");
    expect(said).toContain("Now, 15:00–15:15: 10.04");
  });

  test("a day before, against the whole days before it that are known", async () => {
    const at = await on(...EVENING);
    at.hosts.price = (t) => usual(t) + (t < startOf("2027-02-08") ? 100 : 0);
    expect(await at.answers.prices({ day: "2027-02-08" })).toMatch(/^Monday 8 February: average 8\.91 c\/kWh with VAT.*\n.*\nThe 5 days before had 21\.46 on average: this day is 12\.55 lower\.\n/);
    expect(await at.answers.prices({ day: "yesterday" })).toContain("The 6 days before had 19.37 on average: this day is 10.46 lower.");
    // All of it is over, so that isn't worth a word
    expect(await at.answers.prices({ day: "yesterday" })).not.toMatch(/over\)|Now/);
    // The oldest one has none before it
    expect(await at.answers.prices({ day: "2027-02-03" })).toMatch(/^Wednesday 3 February: average 21\.46 [^]*Dear[^\n]*\nBy the hour/);
    const other = await on(...EVENING);
    other.hosts.price = (t) => (t === momentAt("2027-02-09", "12:00") ? null : usual(t) - 5);
    expect(await other.answers.prices({})).toContain("The 6 days before had 8.28 on average: this day is about the same.");
  });

  test("a day that isn't here is said to be so, with the days that are", async () => {
    const at = await on(...EVENING);
    await expect(at.answers.prices({ day: "2027-01-31" })).rejects.toThrow("No prices are known here for 2027-01-31. There are prices for 2027-02-03 to 2027-02-11.");
  });

  test("prices of 0 and below are real: without VAT below zero, never -0.00", async () => {
    const at = await on(...NOON);
    const prices: Record<string, number> = { "10:00": 0, "10:15": -0.04, "10:30": 0.04, "10:45": -10, "11:00": -10, "11:15": 10 };
    at.hosts.price = (t) => Object.entries(prices).find(([time]) => momentAt("2027-02-10", time) === t)?.[1] ?? usual(t);
    const said = await at.answers.prices({ quarters: true });
    expect(said).toContain("; 10: 0.00 0.00 0.01 -1.00; 11: -1.00 1.25 ");
    expect(said).toContain("lowest -1.00 (10:45–11:15), highest");
    expect(said).toContain("\nBelow zero: 10:45–11:15 (over).\n");
    expect(said).toContain(BELOW);
    expect(said).not.toContain("-0.00");
    at.hosts.price = (t) => usual(t) - (t >= startOf("2027-02-11") ? 60 : 0);
    at.go("14:30");
    expect(await at.answers.prices({})).toMatch(/\nTomorrow is out too: average 1\.72, highest 15\.44 \(18:45–19:00\), and below zero at times\.\n/);
  });

  test("a day that's nearly even has no cheap and dear parts", async () => {
    const at = await on(...EVENING);
    at.hosts.price = (t) => 10 + usual(t) / 100;
    const said = await at.answers.prices({});
    expect(said).toContain("The price hardly changes: all hours are within 0.21 of each other.");
    expect(said).not.toMatch(/Cheap|Dear/);
    const other = await on(...EVENING);
    other.hosts.price = () => 0;
    expect(await other.answers.prices({})).toMatch(/average 0\.00, lowest 0\.00 \(00:00–24:00\), highest 0\.00 \(00:00–24:00\)\.\nThe price hardly changes: all hours are within 0\.00/);
  });

  test("the lowest price that comes often is told with three of its times", async () => {
    const at = await on(...EVENING);
    at.hosts.price = (t) => ((t / HOUR) % 2 === 0 ? 1 : 50);
    expect(await at.answers.prices({})).toContain("lowest 0.13 (00:00–00:15, 02:00–02:15, 04:00–04:15 and 9 other times)");
  });

  test("a day with a gap says so first, and nothing is made up for it", async () => {
    const at = await on("2027-02-10", "12:05");
    at.hosts.price = (t) => (t >= momentAt("2027-02-10", "12:00") && t < momentAt("2027-02-10", "12:30") ? null : usual(t));
    const said = await at.answers.prices({});
    expect(said).toMatch(/^Now, at 12:05: no price is known\.\nNOT ALL: no price is known for 12:00–12:30\. What's said of the day is without that\.\nToday/);
    expect(said).toContain(", 12: ?, 13: 6.46,");
    at.go("12:35");
    expect(await at.answers.prices({ quarters: true })).toMatch(/^Now, 12:30–12:45: 6\.53 c\/kWh with VAT\.\nNOT ALL[^]*; 12: \? \? 6\.53 6\.65; /);
  });

  test("tomorrow that's there in part says so, wherever it's told", async () => {
    const at = await on(...EVENING);
    const noon = momentAt("2027-02-11", "12:00");
    at.hosts.price = (t) => (t < noon ? usual(t) : undefined);
    expect(await at.answers.prices({ day: "tomorrow" })).toMatch(/^NOT ALL: no price is known for 12:00–24:00\. What's said of the day is without that\.\nTomorrow, .*highest 15\.44/);
    expect(await at.answers.prices({})).toContain("\nTomorrow is out, but NOT ALL of it. What's known: average 6.34, highest 15.44");
    for (const ready_by of [undefined, "tomorrow 22:00"]) expect(await at.answers.cheapest({ hours: 1, ready_by })).toContain(`\nNOT ALL: no price is known for Thu 11 February 12:00–${ready_by ? "22:00" : "24:00"}, so that time was left out.\n`);
    expect(await at.answers.cheapest({ hours: 1, ready_by: "11:00" })).not.toContain("NOT ALL");
  });

  test("the day of 23 hours has no 03, and the one of 25 has it twice", async () => {
    const spring = await on("2027-03-28", "12:00");
    const said = await spring.answers.prices({ quarters: true });
    expect(said).toContain("; 02: 1.51 1.63 1.76 1.88; 04: 1.25 ");
    expect(said).toContain("lowest 1.25 (04:00–04:15, 05:00–05:15)");
    expect(said).not.toContain("NOT ALL");
    expect(said).toContain("\nOn Sun 28 March the clocks go from 03:00 to 04:00.\n");
    const autumn = await on("2026-10-25", "12:00");
    expect(await autumn.answers.prices({})).toContain("\nOn Sun 25 October the clocks go from 04:00 back to 03:00, so that hour comes twice.\n");
    expect(await autumn.answers.prices({ day: "yesterday" })).not.toContain("clocks");
    expect(await autumn.answers.prices({})).toContain(", 02: 1.69, 03 (first): 1.44, 03 (second): 1.44, 04: 2.70,");
    autumn.go("2026-10-25 03:10");
    autumn.clock.at += HOUR;
    expect(await autumn.answers.prices({})).toMatch(/^Now, 03:00 \(second\)–03:15 \(second\): 1\.25 c\/kWh with VAT\. The hour from 03:00 \(second\): 1\.44\./);
  });

  test("a feed that stopped yesterday never gives yesterday's prices as today's", async () => {
    const at = await on("2027-02-11", "09:00");
    at.hosts.stopped = momentAt("2027-02-10", "12:00");
    const why = "Volton's feed was last made on Wed 10 February 11:26, so it may have stopped. Ask again in an hour. There are prices for 2027-02-04 to 2027-02-10.";
    const unknown = `Today's prices aren't known, so it can't be said what electricity costs now. The newest that are known end on Thu 11 February 01:00. ${why}`;
    await expect(at.answers.prices({})).rejects.toThrow(unknown);
    await expect(at.answers.cheapest({ hours: 1 })).rejects.toThrow(unknown);
    expect(await at.answers.prices({ day: "yesterday" })).toMatch(/^Yesterday, Wednesday 10 February: average 8\.91/);
    at.go("15:00");
    expect(await at.answers.prices({ day: "tomorrow" })).toMatch(/^Tomorrow's prices \(Friday 12 February\) aren't known\. Volton's feed was last made on Wed 10 February 11:26, so it may have stopped\./);
    // Finland's day begins an hour before the market's
    const night = await on("2027-02-11", "00:20");
    night.hosts.stopped = momentAt("2027-02-10", "12:00");
    await expect(night.answers.prices({})).rejects.toThrow("Today's prices aren't known. Only its first hour is known, 00:00–01:00: 2.70 c/kWh with VAT. The newest");
    await expect(night.answers.cheapest({ hours: 0.25 })).rejects.toThrow("Today's prices aren't known. Only its first hour is known");
  });

  test("prices that nobody has asked for since last week aren't told either", async () => {
    const at = await on(...EVENING);
    await at.answers.prices({});
    at.go("2027-02-20 12:00");
    at.hosts.instead = () => "hang up";
    await expect(at.answers.prices({})).rejects.toThrow(/^Today's prices aren't known, .* end on Fri 12 February 01:00\. Volton's price feed didn't answer\. It's asked again after 12:02\. $/);
  });

  test("midnight can pass while the feed is read", async () => {
    const at = await on("2027-02-10", "23:59");
    at.hosts.instead = () => void (at.clock.at += 2 * 60_000);
    expect(await at.answers.prices({})).toMatch(/^Now, 00:00–00:15: .*\nToday, Thursday 11 February:/);
  });
});

describe("the cheapest time", () => {
  test("in a row, with what it costs and what waiting saves: the whole answer", async () => {
    const at = await on(...EVENING);
    expect((await at.answers.cheapest({ hours: 1.25, kw: 2, ready_by: "07:00" })).split("\n")).toEqual([
      "Cheapest 1 h 15 min in a row: Thu 11 February 03:00–04:15. On average 1.41 c/kWh with VAT, about 3.5 cents for 2.5 kWh.",
      "Starting now, Wed 10 February 18:20–19:35: 20.43 c/kWh, about 51 cents. Waiting saves about 48 cents.",
      "Looked at: Wed 10 February 18:20 – Thu 11 February 07:00.",
      ABOUT,
      SOURCE,
    ]);
  });

  test("over midnight, and without power only by the kWh", async () => {
    const at = await on("2027-02-10", "20:00");
    at.hosts.price = (t) => usual(t) + (t >= momentAt("2027-02-11", "01:00") ? 100 : 0);
    const said = await at.answers.cheapest({ hours: 2 });
    expect(said).toMatch(/^Cheapest 2 h in a row: Wed 10 February 23:00 – Thu 11 February 01:00\. On average 3\.33 c\/kWh with VAT\.\nStarting now, Wed 10 February 20:00–22:00: 10\.86 c\/kWh\. Waiting saves 7\.53 c\/kWh\.\n/);
    expect(said).not.toMatch(/cents|€/);
  });

  test("a quarter past is the best start when it is", async () => {
    const at = await on(...EVENING);
    at.hosts.price = (t) => (t >= momentAt("2027-02-11", "02:15") && t < momentAt("2027-02-11", "03:15") ? 1 : 50);
    expect(await at.answers.cheapest({ hours: 1 })).toMatch(/^Cheapest 1 h in a row: Thu 11 February 02:15–03:15\. On average 0\.13/);
  });

  test("in pieces, with one row to compare with", async () => {
    const at = await on(...EVENING);
    const said = await at.answers.cheapest({ kwh: 30, kw: 11, ready_by: "tomorrow 07:00", in_pieces: true });
    expect(said).toMatch(/^Cheapest 2 h 45 min in pieces: Thu 11 February 02:00–02:45, 03:00–05:00\. On average 1\.49 c\/kWh with VAT, about 45 cents for 30 kWh\.\nIn a row: Thu 11 February 02:00–04:44, 1\.52 c\/kWh, about 46 cents\.\nStarting now, .* about €5\.08\. Waiting saves about €4\.63\.\n/);
  });

  test("when it's now, that's said, and waiting isn't", async () => {
    const at = await on("2027-02-10", "03:00");
    expect(await at.answers.cheapest({ hours: 1 })).toMatch(/^Cheapest 1 h in a row: now, Wed 10 February 03:00–04:00\. On average 1\.44 c\/kWh with VAT\.\nNo later start is cheaper\.\n/);
    expect(await at.answers.cheapest({ hours: 1, from: "04:00" })).toMatch(/^Cheapest 1 h in a row: Wed 10 February 04:00–05:00\. .*\nNo later start is cheaper\.\n/);
    expect(await at.answers.cheapest({ hours: 1, from: "05:00", ready_by: "23:00" })).toMatch(/^Cheapest 1 h in a row: Wed 10 February 05:00–06:00\./);
  });

  test("a start that was asked for is compared with starting then", async () => {
    const at = await on(...EVENING);
    expect(await at.answers.cheapest({ hours: 1, from: "20:00", ready_by: "23:30" })).toMatch(/^Cheapest 1 h in a row: Wed 10 February 22:30–23:30\..*\nStarting at once, Wed 10 February 20:00–21:00: 12\.74 c\/kWh\. Waiting saves 7\.53 c\/kWh\.\nLooked at: Wed 10 February 20:00–23:30\./);
  });

  test("a saving too small to matter isn't one", async () => {
    const at = await on(...EVENING);
    at.hosts.price = (t) => (t === momentAt("2027-02-11", "03:00") ? 9.99 : 10);
    expect(await at.answers.cheapest({ hours: 1 })).toContain("No need to wait: the difference is too small to show.");
    expect(await at.answers.cheapest({ hours: 1, kw: 1 })).toContain("No need to wait: the difference is too small to show.");
  });

  test("before tomorrow is out, only what's out was looked at, and it says when to ask again", async () => {
    const at = await on(...NOON);
    for (const ready_by of [undefined, "tomorrow 07:00"]) {
      const said = await at.answers.cheapest({ hours: 1, ready_by });
      expect(said).toContain("Cheapest 1 h in a row: Thu 11 February 00:00–01:00.");
      expect(said).toContain(`\nLooked at: Wed 10 February 13:00 – Thu 11 February 01:00, all that's out.\n${NOT_OUT}\n`);
    }
    // All of it is known
    expect(await at.answers.cheapest({ hours: 1, ready_by: "18:00" })).not.toMatch(/all that's out|aren't out/);
    expect(await at.answers.cheapest({ hours: 1, from: "tomorrow 05:00" })).toBe([`1 h from Thu 11 February 05:00 on can't be compared yet: prices are known until Thu 11 February 01:00.`, NOT_OUT, SOURCE].join("\n"));
  });

  test("once tomorrow is out, the day after it is the next that comes", async () => {
    const at = await on(...EVENING);
    expect(await at.answers.cheapest({ hours: 1 })).not.toContain("all that's out");
    expect(await at.answers.cheapest({ hours: 1, ready_by: "2027-02-12 07:00" })).toMatch(/ – Fri 12 February 01:00, all that's out\.\nThe prices of Friday 12 February come on Thursday 11 February at about 14:00, and are here by about 14:30\.\n/);
    expect(await at.answers.cheapest({ hours: 3, from: "tomorrow 23:00" })).toMatch(/^3 h from Thu 11 February 23:00 on can't be compared yet: prices are known until Fri 12 February 01:00\.\nThe prices of Friday 12 February come on /);
  });

  test("a time that doesn't fit is told, and nothing is asked for one that isn't understood", async () => {
    const at = await on(...EVENING);
    await expect(at.answers.cheapest({ hours: 3, ready_by: "20:00" })).rejects.toThrow("3 h doesn't fit between Wed 10 February 18:20 and Wed 10 February 20:00.");
    await expect(at.answers.cheapest({ hours: 3, ready_by: "today 07:00" })).rejects.toThrow("ready_by, Wed 10 February 07:00, is over.");
    const other = await on(...EVENING);
    await expect(other.answers.cheapest({})).rejects.toThrow("Say how many hours it takes");
    expect(other.hosts.asked).toEqual([]);
  });

  test("a gap is left out and told, and isn't cheap", async () => {
    const at = await on(...EVENING);
    at.hosts.price = (t) => (t === momentAt("2027-02-11", "03:30") ? null : usual(t));
    const said = await at.answers.cheapest({ hours: 1, ready_by: "07:00" });
    expect(said).toMatch(/^Cheapest 1 h in a row: Thu 11 February 03:45–04:45\..*\nNOT ALL: no price is known for Thu 11 February 03:30–03:45, so that time was left out\.\n/);
    const other = await on(...EVENING);
    other.hosts.price = (t) => (t === momentAt("2027-02-10", "18:30") ? null : usual(t));
    expect(await other.answers.cheapest({ hours: 1 })).toContain("\nWhat it costs now isn't known.\n");
    await expect(other.answers.cheapest({ hours: 1, ready_by: "19:30" })).rejects.toThrow("No 1 h with known prices were found from Wed 10 February 18:20 to Wed 10 February 19:30.\nNOT ALL: no price is known for Wed 10 February 18:30–18:45");
  });

  test("a price below zero is what it is, and pays", async () => {
    const at = await on("2027-02-10", "10:00");
    at.hosts.price = (t) => usual(t) - 60;
    const said = await at.answers.cheapest({ hours: 1, kw: 3, ready_by: "14:00" });
    expect(said).toMatch(/^Cheapest 1 h in a row: Wed 10 February 12:00–13:00\. On average -0\.85 c\/kWh with VAT, about -2\.5 cents for 3 kWh\./);
    expect(said).toContain(BELOW);
  });

  test("across both changes of the clock it's as long as it says", async () => {
    const autumn = await on("2026-10-25", "01:20");
    expect(await autumn.answers.cheapest({ hours: 1.5, ready_by: "06:00" })).toMatch(/^Cheapest 1 h 30 min in a row: Sun 25 October 03:00 \(first\)–03:30 \(second\)\. On average 1\.40/);
    const spring = await on("2027-03-28", "02:20");
    expect(await spring.answers.cheapest({ hours: 3, ready_by: "07:00" })).toMatch(/^Cheapest 3 h in a row: now, Sun 28 March 02:20–06:20\./);
    expect(await spring.answers.cheapest({ hours: 3, ready_by: "07:00" })).toContain("\nLooked at: Sun 28 March 02:20–07:00.\nOn Sun 28 March the clocks go from 03:00 to 04:00.\n");
    expect(await spring.answers.cheapest({ hours: 1, from: "04:00" })).not.toContain("clocks");
  });

  test("is the same as counting it anew from the feed", async () => {
    const at = await on(...EVENING);
    at.hosts.price = (t) => Math.round(1e4 * Math.sin(t / 1e6)) / 100;
    const all = new Map(Array.from({ length: 200 }, (_, i) => momentAt("2027-02-10", "18:15") + i * QUARTER).filter((t) => t < momentAt("2027-02-12", "01:00")).map((t) => [t, (Math.max(at.hosts.price(t)!, 0) * 1.255 + Math.min(at.hosts.price(t)!, 0)) / 10] as const));
    const best = cheapestRow(all, 2 * HOUR, { from: at.clock.at, to: momentAt("2027-02-12", "01:00") })!;
    expect(await at.answers.cheapest({ hours: 2 })).toContain(`On average ${best.price.toFixed(2)} c/kWh`);
  });
});

test("only the feed is ever asked, and its name is in every answer that has a price", async () => {
  const at = await on(...EVENING);
  for (const said of [await at.answers.prices({}), await at.answers.prices({ day: "2027-02-12" }), await at.answers.cheapest({ hours: 1 })]) expect(said.endsWith(SOURCE)).toBe(true);
  expect(new Set(at.hosts.heard.map(({ host }) => host))).toEqual(new Set([VOLTON]));
});
