import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmt, roundUp, stats, weeklyReview } from '../app/src/main/assets/www/core.js';
import {
  challengePlaceholders,
  createPlaceholderRotation,
} from '../app/src/main/assets/www/copy.js';
const base = {
  id: 'review',
  name: 'Read a book',
  mode: 'total',
  goal: 700,
  unit: 'pages',
  start: '2026-10-26',
  end: '2026-11-08',
  logs: [],
};
const log = (date, amount) => ({ id: date, date, amount, note: '' });
test('zero and tiny rounded negatives never display as negative zero', () => {
  for (const n of [0, -0, -1e-12, -0.004]) assert.equal(fmt(n), '0');
  assert.equal(Object.is(roundUp(0), -0), false);
  assert.equal(fmt(roundUp(0)), '0');
  assert.equal(fmt(-0.01), '-0.01');
  const s = stats({ ...base, goal: 0.3, logs: [log('2026-10-26', 0.2999999999999)] }, '2026-10-26');
  assert.equal(s.due, 0);
  assert.equal(s.remaining, 0);
  assert.equal(s.completed, true);
});
test('ten varied month-free placeholders rotate without repeats in each cycle', () => {
  assert.equal(challengePlaceholders.length, 10);
  assert.equal(new Set(challengePlaceholders).size, 10);
  assert.ok(
    challengePlaceholders.every(
      (s) =>
        !/(january|february|march|april|may\b|june|july|august|september|october|november|december)/i.test(
          s,
        ),
    ),
  );
  const next = createPlaceholderRotation(() => 0.4),
    first = Array.from({ length: 10 }, next),
    second = Array.from({ length: 10 }, next);
  assert.equal(new Set(first).size, 10);
  assert.equal(new Set(second).size, 10);
  assert.notEqual(first.at(-1), second[0]);
});
test('a flexible goal completed early has no invented missed days', () => {
  const r = weeklyReview({ ...base, logs: [log('2026-10-26', 700)] }, '2026-11-02');
  assert.equal(r.total, 700);
  assert.equal(r.missed, 0);
  assert.equal(r.completedAtEnd, true);
  assert.equal(r.nextRemaining, 0);
});
test('flexible review carries earlier progress credit and excludes current-week logs', () => {
  const c = {
    ...base,
    start: '2026-10-19',
    goal: 2100,
    logs: [log('2026-10-19', 1400), log('2026-11-02', 100)],
  };
  const r = weeklyReview(c, '2026-11-02');
  assert.equal(r.total, 0);
  assert.equal(r.paceDifference, 0);
  assert.equal(r.currentTotal, 100);
  assert.equal(r.missed, 0);
});
test('last week and this week use separate Monday-Sunday date ranges and quotas', () => {
  const c = {
    ...base,
    mode: 'daily',
    goal: 10,
    schedule: { days: [1, 2, 3, 4, 5], weekly: 3 },
    logs: [log('2026-10-26', 10), log('2026-10-27', 10), log('2026-11-02', 10)],
  };
  const r = weeklyReview(c, '2026-11-02');
  assert.equal(r.start, '2026-10-26');
  assert.equal(r.end, '2026-11-01');
  assert.equal(r.completed, 2);
  assert.equal(r.missed, 1);
  assert.equal(r.nextStart, '2026-11-02');
  assert.equal(r.nextEnd, '2026-11-08');
  assert.equal(r.nextCompleted, 1);
  assert.equal(r.nextRemainingSessions, 2);
  assert.equal(r.nextAvailableSessions, 2);
  assert.equal(r.nextMissed, 0);
});
test('current week does not call future scheduled days missed', () => {
  const r = weeklyReview(
    { ...base, mode: 'daily', goal: 10, schedule: { days: [1, 2, 3, 4, 5], weekly: 5 } },
    '2026-11-02',
  );
  assert.equal(r.nextMissed, 0);
  assert.equal(r.nextRemainingSessions, 5);
  assert.equal(r.nextAvailableSessions, 5);
});

test('remaining effort rounds up to whole units, or one decimal for fractional units', () => {
  assert.equal(roundUp(214.69, 'reps'), 215);
  assert.equal(roundUp(81.12, 'pages'), 82);
  assert.equal(roundUp(40, 'pages'), 40);
  assert.equal(roundUp(3.21, 'km'), 3.3);
  assert.equal(roundUp(1.25, 'hours'), 1.3);
  assert.equal(roundUp(214.691), 214.7);
  assert.equal(fmt(roundUp(0, 'reps')), '0');
});
