'use strict';

const { parseBookingTime, isApproved } = require('./booking-state');
const { uniqueVisitDates } = require('../leaderboard-visits');
const DAY_MS = 86400000;
const HISTORY_START = new Date('2026-02-14T00:00:00+10:00');
const REMINDER_MESSAGE = "You're due for a haircut! Book your next visit at Mexi Cuts.";

// Match the admin frequency stats: one approved visit per Brisbane day,
// arithmetic average since tracking began, and at least two real visits.
function frequencyReminderPlan(bookings, now = new Date()) {
  const parsed = bookings.map(booking => ({ ...booking, at: parseBookingTime(booking.timeSlot) }))
    .filter(booking => booking.at);
  if (parsed.some(booking => booking.at >= now &&
      (isApproved(booking) || booking.status === 'pending'))) return null;
  const visits = uniqueVisitDates(parsed.filter(booking => isApproved(booking) &&
    booking.at >= HISTORY_START && booking.at < now).map(booking => booking.at));
  if (visits.length < 2) return null;
  const last = visits[visits.length - 1];
  const averageDays = (last - visits[0]) / (visits.length - 1) / DAY_MS;
  const due = new Date(last.getTime() + Math.ceil(averageDays) * DAY_MS);
  if (now < due) return null;
  // The visit, not a recalculated average, identifies the cycle. Editing older
  // history must never generate another reminder for the same last visit.
  return { cycle: `frequency:${last.toISOString()}`, averageDays, dueAt: due.toISOString() };
}

async function queueFrequencyReminder(db, admin, clientId, now = new Date()) {
  return db.runTransaction(async tx => {
    const passRef = db.collection('walletPasses').doc(clientId);
    const [settings, enrollment, pass, client, bookings, registrations, cursor] = await Promise.all([
      tx.get(db.collection('settings').doc('wallet')),
      tx.get(db.collection('walletEnrollments').doc(clientId)), tx.get(passRef),
      tx.get(db.collection('users').doc(clientId)),
      tx.get(db.collection('bookings').where('userId', '==', clientId)),
      tx.get(db.collection('walletRegistrations').where('clientId', '==', clientId)),
      tx.get(db.collection('walletMetadata').doc('updates'))
    ]);
    if (settings.data()?.enabled !== true || settings.data()?.frequencyRemindersEnabled === false ||
        enrollment.data()?.enabled !== true || !pass.exists || !client.exists) return false;
    const plan = frequencyReminderPlan(bookings.docs.map(doc => doc.data()), now);
    if (!plan || pass.data().lastFrequencyReminderCycle === plan.cycle) return false;
    const validRegistrations = registrations.docs.map(doc => doc.data()).filter(registration =>
      registration.deviceLibraryIdentifier && registration.passTypeIdentifier === pass.data().passTypeIdentifier);
    const devices = await Promise.all(validRegistrations.map(registration =>
      tx.get(db.collection('walletDevices').doc(registration.deviceLibraryIdentifier))));
    if (!devices.some(device => typeof device.data()?.pushToken === 'string' && device.data().pushToken.trim())) return false;
    const updateTag = Math.max(Number(cursor.data()?.value || 0), Number(pass.data().updateTag || 0)) + 1;
    tx.set(db.collection('walletMetadata').doc('updates'), { value: updateTag });
    tx.update(passRef, {
      updateTag, lastPushStatus: 'queued', lastNotificationType: plan.cycle,
      lastFrequencyReminderCycle: plan.cycle, frequencyReminderDueAt: plan.dueAt,
      frequencyReminderAverageDays: plan.averageDays,
      lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp()
    });
    return true;
  });
}

async function sendFrequencyReminders(db, admin, now = new Date()) {
  const settings = (await db.collection('settings').doc('wallet').get()).data();
  if (settings?.enabled !== true || settings.frequencyRemindersEnabled === false) return { queued: 0 };
  const enrollments = await db.collection('walletEnrollments').where('enabled', '==', true).get();
  let queued = 0;
  const failures = [];
  for (const enrollment of enrollments.docs) {
    try { if (await queueFrequencyReminder(db, admin, enrollment.id, now)) queued++; }
    catch { failures.push(enrollment.id); }
  }
  // Retry the job after processing other clients. Successful claims are retained.
  if (failures.length) throw new Error(`WALLET_FREQUENCY_SCAN_FAILED:${failures.length}`);
  return { queued };
}

module.exports = { frequencyReminderPlan, queueFrequencyReminder, sendFrequencyReminders, REMINDER_MESSAGE };
