'use strict';

const ACTIVE_STATUS = new Set(['approved']);

function parseBookingTime(timeSlot) {
  const match = String(timeSlot || '').trim().match(
    /^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})\s+(AM|PM)$/i
  );
  if (!match) return null;
  const [, year, month, day, hourText, minuteText, meridiem] = match;
  let hour = Number(hourText);
  if (meridiem.toUpperCase() === 'AM' && hour === 12) hour = 0;
  if (meridiem.toUpperCase() === 'PM' && hour !== 12) hour += 12;
  const iso = `${year}-${month}-${day}T${String(hour).padStart(2, '0')}:${minuteText}:00+10:00`;
  const value = new Date(iso);
  return Number.isNaN(value.getTime()) ? null : value;
}

function normalizedStatus(booking) {
  return booking && booking.status ? booking.status : 'approved';
}

function isApproved(booking) {
  return ACTIVE_STATUS.has(normalizedStatus(booking));
}

function deriveBookingState(bookings, now = new Date()) {
  const eligible = (bookings || [])
    .map(booking => ({ ...booking, appointmentAt: parseBookingTime(booking.timeSlot) }))
    .filter(booking => booking.appointmentAt && isApproved(booking));

  const upcoming = eligible
    .filter(booking => booking.appointmentAt >= now)
    .sort((a, b) => a.appointmentAt - b.appointmentAt);
  const completed = eligible
    .filter(booking => booking.appointmentAt < now)
    .sort((a, b) => b.appointmentAt - a.appointmentAt);

  return {
    kind: upcoming.length ? 'upcoming' : 'no-upcoming',
    nextAppointment: upcoming[0] || null,
    lastCompletedAppointment: completed[0] || null,
    completedAppointments: completed,
    upcomingAppointments: upcoming
  };
}

module.exports = { deriveBookingState, isApproved, normalizedStatus, parseBookingTime };
