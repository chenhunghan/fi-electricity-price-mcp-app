/** Days and times in Finland. A day is a text such as "2026-12-26", so that it can't turn into another one somewhere else. */

const DAY = 86_400_000;
export const HOUR = 3_600_000;
/** The market's time unit */
export const QUARTER = HOUR / 4;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const FORMAT = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Helsinki", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

export type Day = string;
/** From one moment until another */
export interface Span {
  from: number;
  to: number;
}

const partsOf = (at: number): Record<string, string> => Object.fromEntries(FORMAT.formatToParts(at).map(({ type, value }) => [type, value]));

export function dateOf(at: number): Day {
  const p = partsOf(at);
  return `${p["year"]}-${p["month"]}-${p["day"]}`;
}
/** "15:04" */
export function clock(at: number): string {
  const p = partsOf(at);
  return `${p["hour"]}:${p["minute"]}`;
}

/** Days are counted without a place: every one of them has 24 hours here */
const utc = (day: Day): number => Date.parse(`${day}T00:00:00Z`);
const dayAt = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);
export const isDay = (text: string): boolean => /^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(utc(text)) && dayAt(utc(text)) === text;
export const addDays = (day: Day, n: number): Day => dayAt(utc(day) + n * DAY);

/** When the day begins in Finland, which is 2 or 3 hours ahead of UTC */
export function startOf(day: Day): number {
  const summer = utc(day) - 3 * HOUR;
  return dateOf(summer) === day ? summer : summer + HOUR;
}
/** From its midnight to the next one: 23, 24 or 25 hours */
export const wholeDay = (day: Day): Span => ({ from: startOf(day), to: startOf(addDays(day, 1)) });

/**
 * The moment when a clock in Finland shows this on that day, "24:00" too. In the
 * night when an hour comes twice, `last` takes the second one. A time that's skipped
 * in spring is the moment after the gap.
 */
export function momentAt(day: Day, time: string, last = false): number {
  const { from, to } = wholeDay(day);
  if (time === "24:00") return to;
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const guess = from + minutes * 60_000;
  // Up to an hour off, after the clocks have changed
  const found = [guess - HOUR, guess, guess + HOUR].filter((at) => at >= from && at < to && clock(at) === time);
  return found.at(last ? -1 : 0) ?? from + 3 * HOUR;
}

/** "15:04", and in the night when an hour comes twice which of the two it is */
export function sayClock(at: number): string {
  const time = clock(at);
  return clock(at + HOUR) === time ? `${time} (first)` : clock(at - HOUR) === time ? `${time} (second)` : time;
}
/** The end of something: midnight belongs to the day before it */
const sayEnd = (at: number): string => (clock(at) === "00:00" ? "24:00" : sayClock(at));

const sayName = (day: Day): string => WEEKDAYS[new Date(utc(day)).getUTCDay()]!;
const sayDate = (day: Day): string => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
/** "Monday 28 December" */
export const sayDay = (day: Day): string => `${sayName(day)} ${sayDate(day)}`;
const short = (day: Day): string => `${sayName(day).slice(0, 3)} ${sayDate(day)}`;
/** "Mon 28 December 07:00" */
export const sayMoment = (at: number): string => `${short(dateOf(at))} ${sayClock(at)}`;

/** Within one day: "02:15–04:00", or "22:00–24:00" */
export const sayTimes = ({ from, to }: Span): string => `${sayClock(from)}–${sayEnd(to)}`;
/** Each with its day, which is only said when it's another one than before: "Mon 28 December 23:30–24:00, Tue 29 December 02:00–03:00" */
export function sayDays(spans: Span[]): string {
  let before = "";
  return spans
    .map(({ from, to }) => {
      const [first, last] = [dateOf(from), dateOf(to - 1)];
      const said = `${first === before ? "" : `${short(first)} `}${first === last ? sayTimes({ from, to }) : `${sayClock(from)} – ${short(last)} ${sayEnd(to)}`}`;
      before = last;
      return said;
    })
    .join(", ");
}
/** When the clocks change in this time, two of its hours look like three, or like one */
export function sayChange({ from, to }: Span): string | undefined {
  for (let day = dateOf(from); startOf(day) < to; day = addDays(day, 1)) {
    const whole = wholeDay(day);
    const hours = (whole.to - whole.from) / HOUR;
    const at = whole.from + (hours < 24 ? 3 : 4) * HOUR;
    if (hours !== 24 && at > from && at < to) return `On ${short(day)} the clocks go from ${hours < 24 ? "03:00 to 04:00" : "04:00 back to 03:00, so that hour comes twice"}.`;
  }
  return undefined;
}
/** "2 h", "45 min", "1 h 15 min" */
export function sayLength(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const [h, min] = [Math.floor(minutes / 60), minutes % 60];
  return [h && `${h} h`, min && `${min} min`].filter(Boolean).join(" ");
}
