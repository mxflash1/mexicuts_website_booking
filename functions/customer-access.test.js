'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { canAccessBooking } = require('./customer-access');
test('account bookings require ownership or a scoped token', () => {
  const b = { userId: 'owner', phone: '0400000000' };
  assert.equal(canAccessBooking(b, null, false, b.phone), false);
  assert.equal(canAccessBooking(b, { uid: 'other', phone_number: '+61400000000' }, false), false);
  assert.equal(canAccessBooking(b, { uid: 'owner' }, false), true);
  assert.equal(canAccessBooking(b, null, true), true);
});
test('guest access rejects phone knowledge and editable profile fields', () => {
  const b = { phone: '0400000000' };
  assert.equal(canAccessBooking(b, null, false, b.phone), false);
  assert.equal(canAccessBooking(b, { uid: 'other', phone: b.phone }, false, b.phone), false);
  assert.equal(canAccessBooking(b, { phone_number: '+61400000001' }, false), false);
  assert.equal(canAccessBooking({}, { phone_number: '' }, false), false);
  assert.equal(canAccessBooking({ phone: 'garbage' }, { phone_number: 'garbage' }, false), false);
  assert.equal(canAccessBooking(b, { phone_number: '+61400000000' }, false), true);
  assert.equal(canAccessBooking(b, null, true), true);
});
