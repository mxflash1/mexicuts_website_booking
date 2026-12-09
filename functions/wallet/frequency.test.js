'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateVisitFrequency } = require('./frequency');

test('uses the median completed-visit interval and ignores abnormal gaps', () => {
  const result = calculateVisitFrequency([
    { appointmentAt: '2026-01-01T00:00:00.000Z' },
    { appointmentAt: '2026-01-22T00:00:00.000Z' },
    { appointmentAt: '2026-02-12T00:00:00.000Z' },
    { appointmentAt: '2026-07-12T00:00:00.000Z' }
  ]);
  assert.equal(result.estimatedIntervalDays, 21);
  assert.equal(result.source, 'client-history');
  assert.equal(result.confidence, 'medium');
  assert.equal(result.estimatedDueDate, '2026-08-02T00:00:00.000Z');
});

test('falls back to the business interval below the history threshold', () => {
  const result = calculateVisitFrequency([
    { appointmentAt: '2026-08-01T00:00:00.000Z' },
    { appointmentAt: '2026-08-20T00:00:00.000Z' }
  ], { defaultIntervalDays: 28 });
  assert.equal(result.estimatedIntervalDays, 28);
  assert.equal(result.source, 'business-default');
  assert.equal(result.confidence, 'low');
});
