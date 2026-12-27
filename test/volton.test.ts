/** Volton's feed: what's understood of it, when it's asked, and what's kept. */
import { describe, expect, test } from "vitest";
import { queues, Gate } from "../src/data/gate.ts";
import { send, USER_AGENT } from "../src/data/send.ts";
import { couldBeOut, feedFrom, isOut, Volton } from "../src/data/volton.ts";
import { HOUR, momentAt, QUARTER } from "../src/when.ts";
import { usual } from "./emulator/hosts.ts";
import { program } from "./support/setup.ts";

const AT = "2027-02-10T00:00:00Z";
const feed = (rows: unknown[], more: object = {}) => feedFrom(new TextEncoder().encode(JSON.stringify({ generated_at: AT, meta: { unit: "EUR/MWh", resolution_minutes: 15 }, rows, ...more })));
const row = (mtu_start: unknown, price_eur_mwh: unknown) => ({ mtu_start, price_eur_mwh });

describe("the feed", () => {
  test("is a price for each quarter, also 0 and below", () => {
    expect(feed([row(AT, 12.34), row("2027-02-10T00:15:00Z", 0), row("2027-02-10T00:30:00.000Z", -3.5)])).toEqual({
      made: Date.parse(AT),
      rows: [12.34, 0, -3.5].map((price, i) => ({ at: Date.parse(AT) + i * QUARTER, price })),
    });
  });

  test("a row that can't be read is a gap, and so are two that contradict each other", () => {
    const rows = [row(AT, 1), row("2027-02-10T00:15:00Z", null), row("2027-02-10T00:30:00Z", "7"), row("2027-02-10T00:07:00Z", 7), row("10.2.2027", 7), row("2027-13-45T00:00:00Z", 7), null, row("2027-02-10T00:45:00Z", 1), row("2027-02-10T00:45:00Z", 2), row(AT, 1)];
    expect(feed(rows).rows.filter(({ price }) => price !== null)).toEqual([{ at: Date.parse(AT), price: 1 }]);
  });

  test.each([
    ["cents", { meta: { unit: "c/kWh", resolution_minutes: 15 } }],
    ["hours", { meta: { unit: "EUR/MWh", resolution_minutes: 60 } }],
    ["no unit", { meta: undefined }],
    ["no prices", { rows: [] }],
    ["only gaps", { rows: [row(AT, null)] }],
    ["no list", { rows: "none" }],
  ])("one with %s isn't understood", (_, more) => {
    expect(() => feed([row(AT, 1)], more)).toThrow();
  });

  test("that doesn't say when it was made is still one", () => {
    expect(feed([row(AT, 1)], { generated_at: undefined }).made).toBeUndefined();
    expect(feed([row(AT, 1)], { generated_at: "soon" }).made).toBeUndefined();
  });
});

describe("what could be out", () => {
  test("is the market's today, and from 13:45 on tomorrow too. Both end an hour after Finland's days", () => {
    expect(couldBeOut(momentAt("2027-02-10", "13:44"))).toBe(momentAt("2027-02-11", "01:00"));
    expect(couldBeOut(momentAt("2027-02-10", "13:45"))).toBe(momentAt("2027-02-12", "01:00"));
    // 25 hours
    expect(couldBeOut(momentAt("2026-10-24", "15:00")) - momentAt("2026-10-25", "00:00")).toBe(26 * HOUR);
  });

  test("a day whose first hour is known isn't out: that came with the day before", () => {
    const from = momentAt("2027-02-11", "00:00");
    const first = new Map([0, 1, 2, 3].map((n) => [from + n * QUARTER, 5]));
    expect(isOut(first, "2027-02-11")).toBe(false);
    expect(isOut(first.set(from + HOUR, 5), "2027-02-11")).toBe(true);
  });
});

/** What the feed was asked for, by the clock in Finland, when somebody asks at these times */
async function asked(times: string[], change: (at: Awaited<ReturnType<typeof program>>) => void = () => undefined) {
  const at = await program("2027-02-10T00:00:00+02:00");
  change(at);
  const volton = new Volton(at.gate);
  const when: string[] = [];
  for (const time of times) {
    at.go(time);
    const before = at.hosts.heard.length;
    await volton.known().catch(() => undefined);
    if (at.hosts.heard.length > before) when.push(time);
  }
  return { at, volton, when };
}
/** Each fifth minute of a day */
const ALL_DAY = Array.from({ length: 24 * 12 }, (_, i) => `${String(Math.floor(i / 12)).padStart(2, "0")}:${String((i % 12) * 5).padStart(2, "0")}`);

describe("how often it's asked", () => {
  test("three times on a usual day, whoever asks and however often", async () => {
    const { at, when } = await asked(ALL_DAY);
    expect(when).toEqual(["00:00", "13:45", "14:30"]);
    expect(at.hosts.asked).toEqual(["feed", "feed again", "feed again"]);
    expect(at.hosts.heard[0]!.headers["user-agent"]).toBe(USER_AGENT);
  });

  test("not before something newer can be in it, and then every ten minutes at most until it's there", async () => {
    const { when } = await asked(ALL_DAY, ({ hosts }) => (hosts.out = "15:10"));
    // Made at 13:26, 14:26 and 15:26
    expect(when).toEqual(["00:00", "13:45", "14:30", "15:30"]);
    const slow = await asked(ALL_DAY.slice(0, 15 * 12), ({ hosts }) => (hosts.stopped = Date.parse("2027-02-10T12:30:00+02:00")));
    expect(slow.when).toEqual(["00:00", "13:45", "13:55", "14:05", "14:15", "14:25", "14:35", "14:45", "14:55"]);
  });

  test("a feed whose time is ahead of this clock is asked again too", async () => {
    const { when } = await asked(["12:00", "14:00", "14:05", "14:10"], ({ hosts }) => {
      const feed = hosts.feed.bind(hosts);
      hosts.feed = () => ({ ...feed(), generated_at: "2030-01-01T00:00:00Z" });
    });
    expect(when).toEqual(["12:00", "14:00", "14:10"]);
  });

  test("many at once are one question", async () => {
    const at = await program("2027-02-10T10:00:00+02:00");
    const volton = new Volton(at.gate);
    const all = await Promise.all(Array.from({ length: 20 }, () => volton.known()));
    expect(new Set(all.map(({ until }) => until))).toEqual(new Set([momentAt("2027-02-11", "01:00")]));
    expect(at.hosts.asked).toEqual(["feed"]);
  });

  test("with its tag, and an answer that it's still the same counts as a reading", async () => {
    const { at, when } = await asked(["12:00", "13:50", "13:55", "14:00"], ({ hosts }) => (hosts.stopped = Date.parse("2027-02-10T11:59:00+02:00")));
    expect(at.hosts.asked).toEqual(["feed", "feed again", "feed again"]);
    expect(when).toEqual(["12:00", "13:50", "14:00"]);
  });
});

describe("what's known", () => {
  test("stays when the feed can't be read, and says why", async () => {
    const { at, volton } = await asked(["12:00"]);
    at.go("14:30");
    at.hosts.instead = () => "hang up";
    const { prices, until, why } = await volton.known();
    expect(why).toBe("Volton's price feed didn't answer. It's asked again after 14:32.");
    expect(until).toBe(momentAt("2027-02-11", "01:00"));
    expect(prices.get(momentAt("2027-02-10", "18:00"))).toBe(usual(momentAt("2027-02-10", "18:00")));
    at.hosts.instead = () => undefined;
    at.go("14:33");
    expect(await volton.known()).not.toHaveProperty("why");
  });

  test("is a failure when nothing was ever read", async () => {
    const at = await program("2027-02-10T10:00:00+02:00");
    at.hosts.instead = () => ({ body: "<html>" });
    await expect(new Volton(at.gate).known()).rejects.toThrow("Volton's price feed answered in a form that this server doesn't know");
  });

  test("a price that was known isn't lost when a newer feed has a gap, and one that changed is the newer one", async () => {
    const [evening, night] = [momentAt("2027-02-10", "18:00"), momentAt("2027-02-10", "03:00")];
    const { at, volton } = await asked(["12:00"]);
    at.hosts.price = (when) => (when === evening ? null : when === night ? 99 : usual(when));
    at.go("14:30");
    const { prices } = await volton.known();
    expect([prices.get(evening), prices.get(night)]).toEqual([usual(evening), 99]);
  });

  test("goes back seven days, and a wrong year in the feed doesn't fill the storage", async () => {
    const at = await program("2027-02-10T10:00:00+02:00");
    const real = at.hosts.feed.bind(at.hosts);
    at.hosts.feed = () => {
      const feed = real();
      return { ...feed, rows: [...feed.rows, row("2020-01-01T00:00:00Z", 5), row("2099-01-01T00:00:00Z", 5)] };
    };
    const volton = new Volton(at.gate);
    expect(Math.min(...(await volton.known()).prices.keys())).toBe(momentAt("2027-02-03", "00:00"));
    expect((await volton.known()).until).toBe(momentAt("2027-02-11", "01:00"));
    expect(String(at.database.all("SELECT value FROM kept WHERE name = 'feed'")[0]!["value"]).length).toBeLessThan(10_000);
    at.go("2027-02-11 09:00");
    expect(Math.min(...(await volton.known()).prices.keys())).toBe(momentAt("2027-02-04", "00:00"));
  });

  test("is there after a restart, and nothing about any question is", async () => {
    const { at } = await asked(["15:00"]);
    const again = new Volton(new Gate(at.kept, send, queues()));
    expect((await again.known()).until).toBe(momentAt("2027-02-12", "01:00"));
    expect(at.hosts.asked).toHaveLength(1);
    expect(at.database.all("SELECT name FROM kept").map((r) => r["name"])).toEqual(["feed", "times asked public-data.volton.energy"]);
  });
});
