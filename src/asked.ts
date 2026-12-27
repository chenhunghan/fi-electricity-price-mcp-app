/** What an assistant asks, understood or refused. It may write a time in several ways, and sends an empty text, null or 0 for what it doesn't use. */
import { Tell } from "./tell.ts";
import { addDays, clock, dateOf, type Day, HOUR, isDay, momentAt } from "./when.ts";

type Text = string | null | undefined;
type Amount = number | "" | null | undefined;
export interface Work {
  hours?: Amount;
  kw?: Amount;
  kwh?: Amount;
}

const DAYS: Record<string, number> = { yesterday: -1, today: 0, tomorrow: 1 };
const HOW = "Write it as 07:00, tomorrow 07:00 or 2026-12-28 07:00, in Finnish time.";

/** Today when none is given */
export function dayOf(text: Text, today: Day): Day {
  const said = (text ?? "").trim().toLowerCase() || "today";
  const away = Object.hasOwn(DAYS, said) ? DAYS[said] : undefined;
  if (away !== undefined) return addDays(today, away);
  if (!isDay(said)) throw new Tell("That isn't a day this understands. Say today, tomorrow or yesterday, or a date such as 2026-12-28.");
  return said;
}

const SAID = /^(?:(\d{4}-\d\d-\d\d|today|tomorrow)[ t]+)?(\d{1,2})(?:[:.](\d\d))?(?::\d\d(?:\.\d+)?)?$/;
/** With its distance from UTC, it needs no place */
const EXACT = /^(\d{4}-\d\d-\d\d)t\d\d:\d\d(:\d\d(\.\d+)?)?(z|[+-]\d\d:\d\d)$/;

const MINUTE = 60_000;
export const fullMinute = (at: number): number => at - (at % MINUTE);

/**
 * The moment that's meant. A time without a day is the next one after `after`. In the
 * hour that comes twice, it's the first one after that. Undefined when nothing was said.
 */
export function momentOf(what: string, text: Text, now: number, after: number): number | undefined {
  const said = (text ?? "").trim().toLowerCase();
  if (!said) return undefined;
  if (said === "now") return now;
  const exact = EXACT.exec(said);
  if (exact && isDay(exact[1]!) && !Number.isNaN(Date.parse(said.toUpperCase()))) return fullMinute(Date.parse(said.toUpperCase()));
  const [, day, hour = "", minute = "00"] = SAID.exec(said) ?? [];
  const time = `${hour.padStart(2, "0")}:${minute}`;
  const isTime = hour !== "" && Number(minute) < 60 && (Number(hour) < 24 || time === "24:00");
  if (!isTime || (day && !(day in DAYS) && !isDay(day))) throw new Tell(`${what} isn't a time that this understands. ${HOW}`);
  const both = (on: Day): number[] => [momentAt(on, time), momentAt(on, time, true)];
  const [first, second] = both(day ? dayOf(day, dateOf(now)) : dateOf(after)) as [number, number];
  if (first > after) return first;
  return day || second > after ? second : momentAt(addDays(dateOf(after), 1), time);
}
/** When it may start. A time without a day that has passed within the last hour is now, and not tomorrow. */
export function startOfWork(text: Text, now: number): number {
  const at = momentOf("from", text, now, now - HOUR) ?? now;
  const next = momentOf("from", text, now, now) ?? now;
  // In the second of the two hours, the time of the first one is still to come once more
  const isAgain = clock(now - HOUR) === clock(now) && next - at === HOUR;
  return Math.max(now, isAgain ? next : at);
}

/** How long it takes, and how much electricity, when that's known */
export function workOf({ hours, kw, kwh }: Work): { ms: number; kwh: number | undefined } {
  const long = hours || (kw && kwh ? kwh / kw : undefined);
  if (!long) throw new Tell("Say how many hours it takes, or both how much electricity it needs (kwh) and with what power (kw).");
  const both = kw ? kw * long : undefined;
  if (both && kwh && Math.abs(both - kwh) > kwh / 10) throw new Tell(`${kw} kW for ${long} hours is ${Number(both.toFixed(2))} kWh, and not ${kwh}. Leave out one of the three.`);
  return { ms: Math.max(1, Math.round(long * 60)) * MINUTE, kwh: kwh || both };
}
