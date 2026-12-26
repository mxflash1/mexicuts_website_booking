'use strict';

const { walletEnabled, hasPushRegistration } = require('./enrollment');
const { markPassUpdated } = require('./repository');

// Rollout is opt-in: keep production SMS until signing, deployment and a real
// device installation have been verified. This setting is admin-write-only.
async function routeClientNotification(db, admin, booking, bookingId, type, sendSms) {
  const settings = (await db.collection('settings').doc('wallet').get()).data() || {};
  if (settings.enabled === true && await walletEnabled(db, booking.userId)) {
    if (await hasPushRegistration(db, booking.userId)) {
      const pass = await markPassUpdated(db, admin, booking.userId, {
        bookingId, notificationType: `${type}:${bookingId}`
      });
      if (pass) return { channel: 'wallet', status: 'queued', sid: `wallet:${pass.updateTag}` };
    }
  }
  const message = await sendSms();
  return { channel: 'sms', status: 'sent', sid: message.sid };
}

module.exports = { routeClientNotification };
