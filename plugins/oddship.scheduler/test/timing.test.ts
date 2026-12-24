import assert from "node:assert/strict";
import { test } from "node:test";
import type { Draft, Schedule } from "../contract.ts";
import { firstSlot, nextSlot, resumeSlot, validateTiming } from "../timing.ts";

const ms = Date.parse;
const base: Draft = { session: "demo", minutes: 1, text: "Reminder", probe: "" };
const daily = { ...base, cron: "30 2 * * *", zone: "Europe/Berlin" };
function row(draft: Draft, next: number): Schedule {
  return { ...draft, id: "a", next, history: [], enabled: true };
}

test("interval coalesces on its original phase; resume resets", () => {
  const d = { ...base, minutes: 1440 };
  const start = ms("2026-03-28T08:00Z");
  const next = firstSlot(d, start);
  assert.equal(next, ms("2026-03-29T08:00Z"));
  const now = ms("2026-04-02T12:34Z");
  assert.equal(nextSlot(row(d, next), now), ms("2026-04-03T08:00Z"));
  assert.equal(resumeSlot(row(d, next), now), ms("2026-04-03T12:34Z"));
  assert.equal(firstSlot({ ...daily, cron: "0 9 * * *" }, start), ms("2026-03-29T07:00Z"));
});

test("fixed Berlin time uses gap end and first repeated occurrence; wildcard sees both hours", () => {
  assert.equal(firstSlot(daily, ms("2026-03-28T12:00Z")), ms("2026-03-29T01:00Z"));
  const first = firstSlot(daily, ms("2026-10-24T12:00Z"));
  assert.equal(first, ms("2026-10-25T00:30Z"));
  assert.equal(nextSlot(row(daily, first), first), ms("2026-10-26T01:30Z"));
  assert.equal(firstSlot({ ...daily, cron: "* * * * *" }, ms("2026-10-25T00:59Z")), ms("2026-10-25T01:00Z"));
});

test("calendar skips missing dates, downtime and already scheduled slots", () => {
  const d = { ...daily, cron: "0 0 31 * *", zone: "UTC" };
  const jan = ms("2026-01-31T00:00Z");
  assert.equal(nextSlot(row(d, jan), jan - 1), ms("2026-03-31T00:00Z"));
  assert.equal(nextSlot(row(d, jan), ms("2026-05-31T00:00Z")), ms("2026-07-31T00:00Z"));
  assert.equal(resumeSlot(row(d, jan), jan - 1), jan);
  assert.equal(firstSlot({ ...d, zone: "Asia/Kolkata" }, jan), ms("2026-03-30T18:30Z"));
  assert.equal(firstSlot({ ...d, cron: "0 0 29 FEB *" }, jan), ms("2028-02-29T00:00Z"));
  assert.equal(firstSlot({ ...d, cron: "*/15 9-17 * * MON-FRI" }, jan), ms("2026-02-02T09:00Z"));
});

test("one-off is absolute; structural validation permits historical records", () => {
  const d = { ...base, at: "2020-02-29T17:00:01.123+05:30" };
  const target = ms("2020-02-29T11:30:01.123Z");
  validateTiming(d);
  assert.equal(firstSlot(d, target - 1), target);
  assert.equal(resumeSlot(row(d, target), target - 1), target);
  assert.equal(nextSlot(row(d, target), target), 0);
  assert.throws(() => firstSlot(d, target));
  assert.throws(() => resumeSlot(row(d, target), target + 1));
});

test("wait wakes by the deadline even across missed checks", () => {
  const d = { ...base, until: "2026-10-01T10:00Z", probe: "ready" };
  const end = ms(d.until);
  assert.equal(firstSlot(d, end - 1), end);
  assert.equal(nextSlot(row(d, end - 130000), end - 4000), end);
  assert.equal(nextSlot(row(d, end - 130000), end + 1), end);
  assert.throws(() => resumeSlot(row(d, end), end));
  assert.throws(() => firstSlot(d, end + 1));
});

test("rejects ambiguous modes, invalid dates, zones, unsafe patterns and impossible schedules", () => {
  const time = "2026-01-01T00:00Z";
  for (const at of ["", "2026-02-29T12:00Z", "2026-04-31T00:00Z", "2026-01-01T24:00Z", "2026-01-01T00:00", "2026-01-01"])
    assert.throws(() => validateTiming({ ...base, at }), at);
  for (const zone of [undefined, "", "Bad/Place", "+05:30"])
    assert.throws(() => validateTiming({ ...daily, zone }));
  for (const cron of ["", "@daily", "* * * * * *", "* * * *", "H * * * *", "? * * * *", "R * * * *", "*/0 * * * *", "60 * * * *", "0 0 31 2 *", "1,".repeat(100) + "2 * * * *"])
    assert.throws(() => validateTiming({ ...daily, cron }), cron);
  for (const d of [{ ...base, minutes: 0 }, { ...base, until: time }, { ...daily, at: time }, { ...daily, minutes: 2 }, { ...base, at: time, until: time, probe: "ready" }, { ...base, zone: "UTC" }])
    assert.throws(() => validateTiming(d));
});
