import { test } from "node:test";
import assert from "node:assert/strict";
import { addReadingInterval, dayKey, formatReadingTime, readingTotals, recordReadingTime } from "../lib/reading-time.ts";

test("shared reading totals use Pakistan days, Monday weeks, and calendar months in every location", () => {
  const now = new Date("2026-11-01T12:00:00+05:00"); // Sunday: week crosses a month boundary.
  const days = { "2026-10-25": 999, "2026-10-26": 120000, "2026-10-31": 60000, "2026-11-01": 180000, "2026-11-02": 999999 };
  assert.deepEqual(readingTotals(days, now), { today: 180000, week: 360000, month: 180000 });
  assert.equal(dayKey(new Date("2025-12-31T19:00:00Z")), "2026-01-01");
  assert.equal(dayKey(new Date("2026-01-01T00:00:00+05:00")), "2026-01-01");
  const start = new Date("2026-10-31T23:59:30+05:00").getTime();
  assert.deepEqual(addReadingInterval({}, start, start + 90000), { "2026-10-31": 30000, "2026-11-01": 60000 });
  assert.deepEqual([0, 5000, 60000, 24360000].map(formatReadingTime), ["0m", "<1m", "1m", "6h 46m"]);
});

test("one reading tab owns time, pause releases it, and browser sleep cannot inflate totals", () => {
  const start = new Date(2026, 9, 15, 10).getTime(), key = dayKey(new Date(start));
  let state = recordReadingTime(undefined, "a", start, start, 0, true);
  state = recordReadingTime(state, "b", start, start + 5000, 5000, true);
  assert.equal(state.lease.owner, "a"); assert.deepEqual(state.days, {});
  state = recordReadingTime(state, "a", start, start + 5000, 5000, false);
  assert.equal(state.days[key], 5000); assert.equal(state.lease, undefined);
  state = recordReadingTime(state, "b", start + 5000, start + 5000, 0, true);
  state = recordReadingTime(state, "b", start + 5000, start + 3600000, 3595000, true);
  assert.equal(state.days[key], 20000); // Only its valid 15-second lease.
  state = recordReadingTime(state, "b", start + 3600000, start + 3605000, 0, false);
  assert.equal(state.days[key], 20000); // No hidden/background interval.
});
