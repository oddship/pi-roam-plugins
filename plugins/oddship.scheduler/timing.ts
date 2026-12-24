// Server only. Croner calculates occurrences; the engine owns all timers.
import { Cron } from "croner";
import type { Draft, Schedule } from "./contract.ts";

function instant(value: string): number {
  // Date.parse alone silently carries invalid days into the next month.
  const match =
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      value,
    );
  const time = Date.parse(value);
  if (!match || !Number.isFinite(time) || new Date(match[1]!).toISOString().slice(0, 10) !== match[1])
    throw Error("Expected a valid ISO date and time with Z or a numeric offset");
  return time;
}

// Only ordinary lists, ranges and steps. No hashed/random, relative or
// current-time substitutions. Limit both input size and parser expansion.
const term = /^(?:\*|(?:\d{1,2}|[a-z]{3})(?:-(?:\d{1,2}|[a-z]{3}))?)(?:\/[1-9]\d?)?$/i;
const months = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)$/i;
const weekdays = /^(sun|mon|tue|wed|thu|fri|sat)$/i;

function calendar(expression: string, zone?: string): Cron {
  if (!zone || zone.length > 100 || !/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(zone))
    throw Error("Cron requires an IANA time zone");
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
  } catch {
    throw Error("Invalid IANA time zone");
  }
  if (expression.length > 180 || /[^a-z0-9*,/ \t-]/i.test(expression)) throw Error("Invalid cron pattern");
  const fields = expression.trim().split(/[ \t]+/);
  if (fields.length !== 5) throw Error("Expected five cron fields without seconds");
  for (const [index, field] of fields.entries()) {
    const items = field.split(",");
    if (items.length > 60 || items.some((item) => !term.test(item))) throw Error("Invalid cron field");
    for (const name of field.match(/[a-z]+/gi) ?? []) {
      if (!(index === 3 && months.test(name)) && !(index === 4 && weekdays.test(name)))
        throw Error("Invalid cron name");
    }
  }
  try {
    // Fixed wall times move to the end of a spring gap and run only once
    // in a fold. Wildcard/step schedules follow both passes of a repeated hour.
    return new Cron(fields.join(" "), { mode: "5-part", timezone: zone, fixedTimeRule: "single-value" });
  } catch {
    throw Error("Invalid cron pattern");
  }
}

function following(cron: Cron, after: number): number {
  const time = cron.nextRun(new Date(after))?.getTime();
  if (time === undefined || !(time > after)) throw Error("No next cron occurrence");
  return time;
}

function timing(d: Draft) {
  if (!Number.isInteger(d.minutes) || d.minutes < 1 || d.minutes > 525600) throw Error("Invalid interval");
  if ([d.at, d.until, d.cron].filter((value) => value !== undefined).length > 1)
    throw Error("Choose only one of at, until or cron");
  if ((d.cron !== undefined || d.at !== undefined) && d.minutes !== 1)
    throw Error("Cannot combine an interval with at or cron");
  if (d.cron !== undefined) return { cron: calendar(d.cron, d.zone) };
  if (d.zone !== undefined) throw Error("Only cron accepts a separate zone");
  if (d.at !== undefined) return { at: instant(d.at) };
  if (d.until !== undefined) {
    if (!/^[a-z][a-z0-9_-]{0,47}$/.test(d.probe)) throw Error("Wait requires a named probe");
    return { until: instant(d.until) };
  }
  return {};
}

export function validateTiming(draft: Draft): void {
  const { cron } = timing(draft);
  // Check reachability (e.g. February 31) independently of the host clock.
  if (cron) following(cron, Date.UTC(2000, 0, 1));
}

export function firstSlot(draft: Draft, now: number): number {
  const { cron, at, until } = timing(draft);
  if (cron) return following(cron, now);
  if ((at !== undefined && at <= now) || (until !== undefined && until <= now))
    throw Error("One-off time or wait deadline must be in the future");
  return at ?? Math.min(now + draft.minutes * 60000, until ?? Infinity);
}

export function nextSlot(s: Schedule, now: number): number {
  const { cron, at, until } = timing(s);
  if (at !== undefined) return 0;
  const through = Math.max(now, s.next);
  if (cron) return following(cron, through);
  const period = s.minutes * 60000;
  const steps = 1 + Math.floor((through - s.next) / period);
  return Math.min(s.next + steps * period, until ?? Infinity);
}

export function resumeSlot(s: Schedule, now: number): number {
  if (s.completed) throw Error("Cannot resume a completed schedule");
  return firstSlot(s, now);
}
