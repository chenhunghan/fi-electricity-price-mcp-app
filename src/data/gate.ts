/**
 * The way to the source: how often it's asked, and how long it's left alone after a
 * failure. Everything it knows is in the storage, so another process, or the server
 * after a restart, knows it too.
 */
import type { Kept } from "../kept.ts";
import { Tell } from "../tell.ts";
import { clock, dateOf, HOUR, sayMoment } from "../when.ts";
import { type Answer, NoAnswer, pauseOf, type Send } from "./send.ts";

export { HOUR };
const MINUTE = 60_000;
/** So long the source is left alone after a failure, and after another one within the hour */
export const AWAY = 2 * MINUTE;
export const STILL_AWAY = 10 * MINUTE;

export interface Host {
  /** For the storage */
  id: string;
  /** Begins a sentence */
  name: string;
  /** Requests an hour at most */
  most: number;
}

/** A whole answer has to be there in this time, and isn't larger than this */
const LIMITS = { ms: 20_000, bytes: 1_000_000 };

/** Runs one at a time for each host: on a computer over all of its processes */
export type Alone = <T>(name: string, run: () => Promise<T>) => Promise<T>;
/** One at a time for each host in this process, in the order they came. */
export function queues(): Alone {
  const last = new Map<string, Promise<unknown>>();
  return (name, run) => {
    const next = (last.get(name) ?? Promise.resolve()).then(run);
    last.set(
      name,
      next.catch(() => undefined),
    );
    return next;
  };
}

export class Gate {
  readonly kept: Kept;
  private send: Send;
  readonly alone: Alone;

  constructor(kept: Kept, send: Send, alone: Alone) {
    this.kept = kept;
    this.send = send;
    this.alone = alone;
  }

  now = (): number => this.kept.now();

  /**
   * What `understand` makes of the answer, or undefined when it's still the one with
   * this tag. One that can't be used is a failure like any other, never an empty
   * answer. A failure is a Tell with the reason.
   */
  async ask<T>(host: Host, url: string, understand: (body: Uint8Array, tag: string | undefined) => T, tag?: string): Promise<T | undefined> {
    const answer = await this.answer(host, url, tag);
    if (answer.status === 304) return undefined;
    try {
      return understand(answer.body, answer.headers["etag"]);
    } catch {
      // Not what was thrown: its text could hold a part of the answer
      throw this.failed(host, "answered in a form that this server doesn't know");
    }
  }

  private async answer(host: Host, url: string, tag: string | undefined): Promise<Answer> {
    const away = this.kept.get<string>(`away ${host.id}`);
    if (away) throw new Tell(away);
    const limit = { what: `asked ${host.id}`, most: host.most, ms: HOUR };
    const allowed = this.kept.allow(limit);
    if (!allowed.ok) throw new Tell(`${host.name} has been asked ${host.most} times in the last hour, the most this server does. It can go on after ${this.after(allowed.waitMs)}.`);
    let answer: Answer;
    try {
      answer = await this.send(url, { ...LIMITS, tag, again: () => this.kept.allow(limit).ok });
    } catch (err) {
      if (err instanceof NoAnswer) throw this.failed(host, "didn't answer");
      throw err;
    }
    const pause = pauseOf(answer, this.now());
    if (pause !== undefined) throw this.rest(host, "turned this server's request away", pause);
    if (answer.status !== 200 && !(tag && answer.status === 304)) throw this.failed(host, `answered with an error (${answer.status})`);
    return answer;
  }

  private failed(host: Host, what: string): Tell {
    const name = `failed ${host.id}`;
    const again = this.kept.get(name) !== undefined;
    this.kept.put(name, 1, HOUR);
    return this.rest(host, what, again ? STILL_AWAY : AWAY);
  }
  private rest({ id, name }: Host, what: string, ms: number): Tell {
    const why = `${name} ${what}. It's asked again after ${this.after(ms)}.`;
    this.kept.put(`away ${id}`, why, ms);
    return new Tell(why);
  }
  /** With its day when that isn't today's. The minute after, so that it's true from its start on */
  private after(ms: number): string {
    const [now, at] = [this.now(), this.now() + ms + MINUTE - 1];
    return dateOf(at) === dateOf(now) ? clock(at) : sayMoment(at);
  }
}
