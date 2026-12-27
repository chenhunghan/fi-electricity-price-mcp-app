/** The way to the source: how often it's asked, and when it's left alone. */
import { describe, expect, test, vi } from "vitest";
import { Gate, type Host, HOUR } from "../src/data/gate.ts";
import { NoAnswer, read, type Send } from "../src/data/send.ts";
import { later, memory } from "./support/setup.ts";

const SOURCE: Host = { id: "feed.example.com", name: "The feed", most: 5 };
const MINUTE = 60_000;
const text = (body: Uint8Array): string => new TextDecoder().decode(body);

/** A gate whose clock and answers the test decides */
function gated(answer: { status?: number; headers?: Record<string, string>; body?: string } | undefined) {
  const at = { now: Date.parse("2027-01-11T10:00:00+02:00"), answer, asked: [] as (string | undefined)[] };
  const send: Send = async (_url, { tag }) => {
    at.asked.push(tag);
    if (!at.answer) throw new NoAnswer();
    const { status = 200, headers = {}, body = "" } = at.answer;
    return { status, headers, body: new TextEncoder().encode(body) };
  };
  const { kept } = memory(() => at.now);
  const gate = new Gate(kept, send, (_, run) => run());
  const ask = (understand: (body: Uint8Array, tag: string | undefined) => unknown = text, tag?: string) => gate.ask(SOURCE, "https://feed.example.com/", understand, tag).catch((err: Error) => `Error: ${err.message}`);
  return Object.assign(at, { ask, kept });
}

describe("an answer", () => {
  test("is what's made of it, with its tag, and undefined when it's still the same", async () => {
    const at = gated({ headers: { etag: '"a"' }, body: "prices" });
    expect(await at.ask((body, tag) => [text(body), tag])).toEqual(["prices", '"a"']);
    at.answer = { status: 304 };
    expect(await at.ask(text, '"a"')).toBeUndefined();
    expect(at.asked).toEqual([undefined, '"a"']);
    // Nobody asked whether it's still the same
    expect(await at.ask()).toContain("The feed answered with an error (304)");
  });

  test("that can't be used is a failure, and never told with its own words", async () => {
    const at = gated({ body: "secret" });
    const said = await at.ask((body) => {
      throw new Error(text(body));
    });
    expect(said).toBe("Error: The feed answered in a form that this server doesn't know. It's asked again after 10:02.");
    expect(await at.ask()).toBe(said);
    expect(at.asked).toHaveLength(1);
  });

  test.each([302, 404, 500])("with status %i isn't read", async (status) => {
    expect(await gated({ status, body: "prices" }).ask()).toContain(`answered with an error (${status})`);
  });
});

describe("the source is left alone", () => {
  test("for two minutes after a failure, and for ten after the next one within the hour", async () => {
    const at = gated(undefined);
    expect(await at.ask()).toBe("Error: The feed didn't answer. It's asked again after 10:02.");
    at.now += 2 * MINUTE - 1;
    expect(await at.ask()).toContain("after 10:02");
    at.now += 1;
    expect(await at.ask()).toContain("after 10:12");
    at.now += 10 * MINUTE - 1;
    await at.ask();
    expect(at.asked).toHaveLength(2);
    at.now += HOUR;
    expect(await at.ask()).toMatch(/after 11:1[34]/);
    expect(at.asked).toHaveLength(3);
  });

  test.each([
    [403, {}, 60],
    [429, {}, 15],
    [429, { "retry-after": "7200" }, 120],
    [429, { "retry-after": "Mon, 11 Jan 2027 09:00:00 GMT" }, 60],
    [403, { "retry-after": "5" }, 60],
    [429, { "retry-after": "99999999" }, 24 * 60],
  ])("after a %i with %o for %i minutes", async (status, headers, minutes) => {
    const at = gated({ status, headers });
    expect(await at.ask()).toContain("The feed turned this server's request away.");
    at.answer = { body: "prices" };
    at.now += minutes * MINUTE - 1;
    expect(await at.ask()).toContain("turned this server's request away");
    at.now += 1;
    expect(await at.ask()).toBe("prices");
  });

  test("a time that isn't today's is told with its day", async () => {
    const at = gated({ status: 403, headers: { "retry-after": "72000" } });
    expect(await at.ask()).toContain("It's asked again after Tue 12 January 06:00.");
  });

  test("no shorter than what it says, to the minute", async () => {
    const at = gated(undefined);
    at.now += 30_000;
    expect(await at.ask()).toContain("after 10:03.");
  });

  test("once it was asked as often as it may be in an hour", async () => {
    const at = gated({ body: "prices" });
    for (let i = 0; i < SOURCE.most; i++) {
      expect(await at.ask()).toBe("prices");
      at.now += MINUTE;
    }
    expect(await at.ask()).toBe("Error: The feed has been asked 5 times in the last hour, the most this server does. It can go on after 11:00.");
    expect(at.asked).toHaveLength(5);
    at.now += 55 * MINUTE;
    expect(await at.ask()).toBe("prices");
  });

  test("when something in this program is wrong, that isn't called the source's fault", async () => {
    const gate = new Gate(memory().kept, () => Promise.reject(new TypeError("a fault")), (_, run) => run());
    await expect(gate.ask(SOURCE, "https://feed.example.com/", text)).rejects.toThrow(TypeError);
  });
});

describe("reading", () => {
  const LIMITS = { ms: 20_000, bytes: 10, again: () => true };
  test("ends when the answer is too long, breaks off or doesn't come", async () => {
    expect(text((await read(LIMITS, async () => new Response("x".repeat(10)))).body)).toBe("x".repeat(10));
    await expect(read(LIMITS, async () => new Response("x".repeat(11)))).rejects.toBeInstanceOf(NoAnswer);
    await expect(read(LIMITS, async () => new Response(new ReadableStream({ start: (c) => c.error(new Error("gone")) })))).rejects.toBeInstanceOf(NoAnswer);
    vi.useFakeTimers();
    later(() => vi.useRealTimers());
    let isStopped = false;
    const waiting = expect(read(LIMITS, (signal) => new Promise(() => signal.addEventListener("abort", () => (isStopped = true))))).rejects.toBeInstanceOf(NoAnswer);
    await vi.advanceTimersByTimeAsync(20_000);
    await waiting;
    expect(isStopped).toBe(true);
  });
});
