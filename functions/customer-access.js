'use strict';
function normalizedPhone(value) {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/\D/g, '').replace(/^61/, '0');
  return /^0\d{9}$/.test(digits) ? digits : null;
}
// A submitted phone number or editable user profile is never identity proof.
// phone_number must come from a verified, non-revoked Firebase ID token.
function canAccessBooking(booking, user, walletAuthorized) {
  if (walletAuthorized) return true;
  if (booking.userId) return Boolean(user && user.uid === booking.userId);
  const phone = normalizedPhone(booking.phone);
  return Boolean(phone && user && normalizedPhone(user.phone_number) === phone);
}
module.exports = { canAccessBooking };
