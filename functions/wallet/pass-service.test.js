'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildNotificationState } = require('./pass-service');

test('rescheduling message includes the new date as well as time', () => {
 const state={nextAppointment:{appointmentAt:new Date('2026-12-09T00:00:00Z')}};
 const notice=buildNotificationState({lastNotificationType:'booking-rescheduled:b1'},state);
 assert.match(notice.value,/Wed,? 9 Dec/);assert.match(notice.value,/10:00 am/);assert.equal(notice.changeMessage,'%@');
});

test('cancellation and rejection give readable notification text', () => {
 for(const type of ['booking-cancelled','booking-rejected']) {
  const notice=buildNotificationState({lastNotificationType:type+':b1'},{});
  assert.equal(notice.changeMessage,'%@');assert.doesNotMatch(notice.value,/:b1/);
 }
});

test('notification refers to the changed booking rather than a different earlier visit', () => {
 const first={id:'first',appointmentAt:new Date('2026-12-08T00:00:00Z')};
 const changed={id:'changed',appointmentAt:new Date('2026-12-09T02:00:00Z')};
 const notice=buildNotificationState({lastNotificationType:'appointment-24h:changed',lastBookingId:'changed'}, {nextAppointment:first,upcomingAppointments:[first,changed]});
 assert.match(notice.value,/9 Dec/);assert.match(notice.value,/12:00 pm/);assert.doesNotMatch(notice.value,/tomorrow/);
});


test('confirmation includes the full Brisbane date and time', () => {
 const booking={id:'b1',appointmentAt:new Date('2026-12-13T02:30:00Z')};
 const notice=buildNotificationState({lastNotificationType:'booking-confirmation:b1',lastBookingId:'b1'}, {nextAppointment:booking});
 assert.match(notice.value,/^Booking confirmed for Sunday,? 13 December at 12:30 pm\.$/);
 assert.equal(notice.changeMessage,'%@');
});


test('pending and fallback statuses have no alert message', () => {
 for(const type of ['booking-pending:b1','unknown:b1','booking-confirmation:missing']) {
  const state=buildNotificationState({lastNotificationType:type},{});
  assert.equal(state.changeMessage,undefined);
 }
});
