'use strict';
// Phone matching remains a legacy guest fallback only. An account-owned
// appointment requires that account's login or a scoped Wallet action token.
function canAccessBooking(booking, user, walletAuthorized, phone) {
  if (walletAuthorized) return true;
  if (booking.userId) return Boolean(user && user.uid === booking.userId);
  const normalize = value => String(value || '').replace(/\D/g, '').replace(/^61/, '0');
  return Boolean(phone && normalize(booking.phone) === normalize(phone));
}
module.exports = { canAccessBooking };
