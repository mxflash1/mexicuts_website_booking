'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { bookingChangeType } = require('./booking-change');
const pending = { userId: 'owner', timeSlot: '2026-12-13 12:30 PM', status: 'pending' };
test('pending creation, edits and deletion do not queue Wallet updates', () => {
 assert.equal(bookingChangeType(null,pending),null);
 assert.equal(bookingChangeType(pending,{...pending,timeSlot:'2026-12-13 05:00 PM'}),null);
 assert.equal(bookingChangeType(pending,null),null);
});
test('approval produces confirmation even when the admin also changes the time', () => {
 assert.equal(bookingChangeType(pending,{...pending,status:'approved'}),'booking-confirmation');
 assert.equal(bookingChangeType(pending,{...pending,status:'approved',timeSlot:'2026-12-13 05:00 PM'}),'booking-confirmation');
});
test('approved changes, cancellation and rejection still synchronize', () => {
 const approved={...pending,status:'approved'};
 assert.equal(bookingChangeType(approved,{...approved,timeSlot:'2026-12-13 05:00 PM'}),'booking-rescheduled');
 assert.equal(bookingChangeType(approved,null),'booking-cancelled');
 assert.equal(bookingChangeType(pending,{...pending,status:'rejected'}),'booking-rejected');
 assert.equal(bookingChangeType(approved,pending),'booking-pending');
 assert.equal(bookingChangeType(approved,{...approved,paid:true}),null);
});
