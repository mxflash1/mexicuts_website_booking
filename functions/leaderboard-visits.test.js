'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { uniqueVisitDates } = require('./leaderboard-visits');

test('multiple haircuts on one Brisbane day are only one qualifying visit', () => {
  const dates = uniqueVisitDates([
    new Date('2026-12-01T09:15:00+10:00'),
    new Date('2026-12-01T15:00:00+10:00')
  ]);
  assert.equal(dates.length, 1);
  assert.equal(dates[0].toISOString(), '2026-11-30T14:00:00.000Z');
});

test('distinct Brisbane dates count even when they share a UTC date', () => {
  assert.equal(uniqueVisitDates([
    new Date('2026-12-01T13:59:00Z'),
    new Date('2026-12-01T14:01:00Z')
  ]).length, 2);
});

test('frequency uses ordered distinct days, independent of time or input order', () => {
  const visits = uniqueVisitDates([
    new Date('2026-12-15T11:00:00+10:00'),
    new Date('2026-12-01T10:00:00+10:00'),
    new Date('2026-12-01T09:15:00+10:00'),
    new Date('2026-12-08T15:00:00+10:00')
  ]);
  assert.equal(visits.length, 3);
  assert.equal((visits[2] - visits[0]) / (visits.length - 1) / 604800000, 1);
  assert.deepEqual(uniqueVisitDates([]), []);
});
