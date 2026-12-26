'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  appointmentReminderKey,
  frequencyReminderCycle,
  isWithinReminderWindow,
  shouldSendFrequencyReminder
} = require('./reminder-state');

test('24-hour update eligibility is bounded and has a stable deduplication key', () => {
  const now = new Date('2026-09-17T14:00:00.000Z');
  assert.equal(isWithinReminderWindow(new Date('2026-09-18T13:30:00.000Z'), now), true);
  assert.equal(isWithinReminderWindow(new Date('2026-09-18T15:00:00.000Z'), now), false);
  assert.equal(appointmentReminderKey('booking-1'), 'appointment-24h:booking-1');
});

test('frequency reminders are blocked by future bookings and repeat cycles', () => {
  const cycle = frequencyReminderCycle('booking-1', '2026-09-22T00:00:00.000Z');
  const now = new Date('2026-09-22T12:00:00.000Z');
  assert.equal(shouldSendFrequencyReminder({ hasUpcoming: false, estimatedDueDate: '2026-09-22', lastCycle: null, cycle }, now), true);
  assert.equal(shouldSendFrequencyReminder({ hasUpcoming: true, estimatedDueDate: '2026-09-22', lastCycle: null, cycle }, now), false);
  assert.equal(shouldSendFrequencyReminder({ hasUpcoming: false, estimatedDueDate: '2026-09-22', lastCycle: cycle, cycle }, now), false);
});
