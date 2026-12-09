const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Execute the real submit handler with successful server responses. UI-only
// failures must not turn a saved booking into an error inviting a duplicate.
for (const rescheduling of [false, true]) test(`successful ${rescheduling ? 'reschedule' : 'booking'} resets without the removed date-picker variable`, async () => {
  const source = fs.readFileSync(require.resolve('./booking.js'), 'utf8');
  const start = source.indexOf('form.addEventListener("submit", async (e) => {');
  const end = source.indexOf('// Setup booking lookup functionality', start);
  let submit, saves = 0, resets = 0;
  const messages = [];
  const button = {textContent: 'Confirm Booking', style: {}};
  const elements = {
    selectedServiceHidden: {value: 'Fade'}, selectedPriceHidden: {value: '30'},
    timeSlotHidden: {value: '2026-12-13 12:30 PM'}
  };
  const sandbox = {
    form: {addEventListener: (_, fn) => {submit = fn;}, reset: () => {resets++;},
      querySelector: selector => selector.includes('submit') ? button : {value: selector.includes('Full Name') ? 'Test Client' : selector.includes('Phone') ? '0412345678' : ''}},
    document: {getElementById: id => elements[id] || null},
    validateName: () => ({isValid: true}), validatePhoneNumber: () => ({isValid: true}),
    removeNameError() {}, removePhoneError() {},
    authManager: {isLoggedIn: () => false}, isRateLimitedLocally: () => false,
    rescheduleState: rescheduling ? {bookingId: 'b1'} : null,
    submitBookingReschedule: async () => {saves++; return {notificationChannel:'wallet'};},
    cancelBookingReschedule() {}, createGuestBooking: async () => {saves++;},
    recordBookingTimestamp() {}, showPopup: message => messages.push(message),
    showCalendarOption() {}, window: {}, setTimeout() {}, console: {error() {}, log() {}}
    // Deliberately no slotContainer or optional CDN confetti global.
  };
  vm.runInNewContext(source.slice(start, end), sandbox);
  await submit({preventDefault() {}});
  assert.equal(saves, 1);
  assert.equal(resets, 1);
  assert.equal(messages.length, 1);
  assert.match(messages[0], rescheduling ? /Appointment rescheduled/ : /Booking Confirmed/);
  assert.doesNotMatch(messages[0], /queued|Wallet card update/);
  assert.equal(button.disabled, false);
});
