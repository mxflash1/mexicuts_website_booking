'use strict';

function appointmentReminderKey(bookingId) {
  return `appointment-24h:${bookingId}`;
}

function frequencyReminderCycle(lastBookingId, estimatedDueDate) {
  const due = estimatedDueDate instanceof Date ? estimatedDueDate : new Date(estimatedDueDate);
  return `frequency:${lastBookingId}:${due.toISOString().slice(0, 10)}`;
}

function isWithinReminderWindow(appointmentAt, now = new Date(), windowHours = 24.25) {
  const difference = appointmentAt.getTime() - now.getTime();
  return difference > 0 && difference <= windowHours * 60 * 60 * 1000;
}

function shouldSendFrequencyReminder({ hasUpcoming, estimatedDueDate, lastCycle, cycle }, now = new Date()) {
  if (hasUpcoming || !estimatedDueDate || !cycle || lastCycle === cycle) return false;
  return new Date(estimatedDueDate).getTime() <= now.getTime();
}

module.exports = {
  appointmentReminderKey,
  frequencyReminderCycle,
  isWithinReminderWindow,
  shouldSendFrequencyReminder
};
