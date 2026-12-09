'use strict';

const isApproved = booking => Boolean(booking) && (booking.status || 'approved') === 'approved';

function bookingChangeType(before, after) {
  if (!before && !after) return null;
  if (before && after && ['userId', 'timeSlot', 'status', 'service', 'price', 'barber'].every(key => before[key] === after[key])) return null;
  if (!after) return isApproved(before) ? 'booking-cancelled' : null;
  if (after.status === 'rejected') return before?.status === 'rejected' ? null : 'booking-rejected';
  // Pending requests aren't on the card yet. Don't push or overwrite its last alert.
  if (!isApproved(after)) return isApproved(before) ? 'booking-pending' : null;
  if (!isApproved(before)) return 'booking-confirmation';
  return before.timeSlot !== after.timeSlot ? 'booking-rescheduled' : 'booking-confirmation';
}

module.exports = { bookingChangeType };
