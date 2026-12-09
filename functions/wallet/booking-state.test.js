'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { deriveBookingState, parseBookingTime } = require('./booking-state');

test('selects the earliest approved future booking and latest approved past booking', () => {
  const state = deriveBookingState([
    { id: 'past', timeSlot: '2026-08-01 09:00 AM', status: 'approved' },
    { id: 'later', timeSlot: '2026-09-20 02:30 PM', status: 'approved' },
    { id: 'next', timeSlot: '2026-09-18 02:30 PM', status: 'approved' },
    { id: 'pending', timeSlot: '2026-09-17 02:30 PM', status: 'pending' },
    { id: 'rejected', timeSlot: '2026-09-16 02:30 PM', status: 'rejected' }
  ], new Date('2026-08-26T00:00:00+10:00'));
  assert.equal(state.kind, 'upcoming');
  assert.equal(state.nextAppointment.id, 'next');
  assert.equal(state.lastCompletedAppointment.id, 'past');
});

test('uses no-upcoming state and treats a missing legacy status as approved', () => {
  const state = deriveBookingState([
    { id: 'legacy', timeSlot: '2026-08-20 09:00 AM' }
  ], new Date('2026-08-26T00:00:00+10:00'));
  assert.equal(state.kind, 'no-upcoming');
  assert.equal(state.lastCompletedAppointment.id, 'legacy');
});

test('parses Brisbane appointment slots without relying on server timezone', () => {
  assert.equal(parseBookingTime('2026-09-18 02:30 PM').toISOString(), '2026-09-18T04:30:00.000Z');
  assert.equal(parseBookingTime('bad-value'), null);
});
