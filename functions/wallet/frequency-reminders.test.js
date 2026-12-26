'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { frequencyReminderPlan, queueFrequencyReminder, sendFrequencyReminders, REMINDER_MESSAGE } = require('./frequency-reminders');
const { buildNotificationState, loadClientPassContext } = require('./pass-service');
const { database, admin, initial } = require('./test-support');
const now = new Date('2026-12-09T09:00:00+10:00');
const booking = (day, status = 'approved') => ({ userId: 'c1', timeSlot: `${day} 10:00 AM`, status });
const history = [booking('2026-10-28'), booking('2026-11-11'), booking('2026-11-25')];
function fixture(extra = {}) {
  return database({ ...initial, 'users/c1': { name: 'Client' },
    ...Object.fromEntries(history.map((item, index) => [`bookings/b${index}`, item])), ...extra });
}

test('due at the average interval boundary, never before', () => {
  assert.equal(frequencyReminderPlan(history, new Date('2026-12-08T23:59:59+10:00')), null);
  const plan = frequencyReminderPlan(history, now);
  assert.equal(plan.averageDays, 14);
  assert.equal(plan.dueAt, '2026-12-08T14:00:00.000Z');
});

test('arithmetic mean matches admin stats, duplicate visit days count once', () => {
  const visits = [booking('2026-10-01'), booking('2026-10-08'), booking('2026-10-15'), booking('2026-11-05'), booking('2026-11-05')];
  const plan = frequencyReminderPlan(visits, now);
  assert.equal(plan.averageDays, 35 / 3);
  assert.equal(plan.dueAt, '2026-11-16T14:00:00.000Z');
});

test('insufficient history, old history and non-completed bookings do not invent a frequency', () => {
  for (const visits of [[], [history[0]], [booking('2026-01-01'), history[0]],
    [history[0], booking('2026-11-25', 'pending')],
    [history[0], booking('2026-11-25', 'cancelled')],
    [history[0], booking('2026-11-25', 'rejected')],
    [history[0], { timeSlot: 'invalid' }]]) assert.equal(frequencyReminderPlan(visits, now), null);
});

test('approved and pending future bookings block, cancelled/rejected do not', () => {
  for (const status of ['approved', 'pending']) assert.equal(frequencyReminderPlan([...history, booking('2026-12-10', status)], now), null);
  for (const status of ['cancelled', 'rejected']) assert.ok(frequencyReminderPlan([...history, booking('2026-12-10', status)], now));
});

test('legacy missing status counts and calendar days use Brisbane', () => {
  const plan = frequencyReminderPlan([
    { timeSlot: '2026-11-01 11:30 PM' }, { timeSlot: '2026-11-01 01:00 AM' },
    { timeSlot: '2026-11-15 12:30 AM' }
  ], now);
  assert.equal(plan.averageDays, 14);
});

test('scan queues one update per cycle and preserves other pass fields', async () => {
  const { db, data } = fixture();
  assert.deepEqual(await sendFrequencyReminders(db, admin, now), { queued: 1 });
  const pass = data.get('walletPasses/c1');
  assert.equal(pass.lastPushStatus, 'queued');
  assert.equal(pass.updateTag, 3);
  assert.equal(pass.serialNumber, 's1');
  assert.equal(pass.frequencyReminderAverageDays, 14);
  assert.deepEqual(await sendFrequencyReminders(db, admin, now), { queued: 0 });
  assert.equal(data.get('walletPasses/c1').updateTag, 3);
  data.set('bookings/b0', booking('2026-11-01'));
  assert.equal(await queueFrequencyReminder(db, admin, 'c1', now), false);
  data.set('bookings/new', booking('2026-12-10'));
  assert.equal(await queueFrequencyReminder(db, admin, 'c1', new Date('2027-01-09T09:00:00+10:00')), true);
});

test('all enablement, account and installation gates prevent updates', async () => {
  for (const [path, value] of [
    ['settings/wallet', {}], ['settings/wallet', { enabled: true, frequencyRemindersEnabled: false }],
    ['walletEnrollments/c1', { enabled: false }], ['walletDevices/d1', { pushToken: ' ' }],
    ['walletRegistrations/r1', { clientId: 'c1', deviceLibraryIdentifier: 'd1', passTypeIdentifier: 'wrong' }],
    ['walletPasses/c1', null], ['users/c1', null], ['walletRegistrations/r1', null], ['walletDevices/d1', null]
  ]) {
    const { db, data } = fixture();
    if (value === null) data.delete(path); else data.set(path, value);
    assert.equal(await queueFrequencyReminder(db, admin, 'c1', now), false, path);
    assert.equal(data.has('walletMetadata/updates'), false);
  }
});

test('future pending request suppresses transactional queue', async () => {
  const { db } = fixture({ 'bookings/pending': booking('2026-12-10', 'pending') });
  assert.equal(await queueFrequencyReminder(db, admin, 'c1', now), false);
});

test('notification is readable, varies per due date and is silent when already booked', () => {
  const pass = { lastNotificationType: 'frequency:cycle', frequencyReminderDueAt: '2026-12-09' };
  const first = buildNotificationState(pass, {});
  assert.equal(first.changeMessage, REMINDER_MESSAGE);
  assert.doesNotMatch(first.value, /frequency:/);
  const next = buildNotificationState({ ...pass, frequencyReminderDueAt: '2026-12-23' }, {});
  assert.notEqual(first.value, next.value);
  assert.equal(buildNotificationState(pass, { nextAppointment: {} }).changeMessage, undefined);
});


test('pass fetch suppresses a stale reminder after a pending request or a new visit', async () => {
  const environment = { APPLE_WALLET_PASS_TYPE_ID: 'pass.test', APPLE_WALLET_TEAM_ID: 'team',
    WALLET_AUTH_SECRET: 'a'.repeat(32), WALLET_ACTION_SECRET: 'b'.repeat(32) };
  for (const [timeSlot, status] of [['2099-01-01 10:00 AM', 'pending'], ['2026-12-01 10:00 AM', 'approved']]) {
    const { db, data } = fixture();
    await queueFrequencyReminder(db, admin, 'c1', now);
    data.set('bookings/new', { userId: 'c1', timeSlot, status });
    const context = await loadClientPassContext(db, admin, 'c1', environment);
    assert.equal(context.notificationState, null);
  }
});

test('scan continues after one client fails and retry skips successful claims', async () => {
  const { db, data } = fixture({ 'walletEnrollments/broken': { enabled: true } });
  const originalTransaction = db.runTransaction;
  let fail = true;
  db.runTransaction = fn => originalTransaction(tx => fn({ ...tx, get: ref => {
    if (fail && ref.path === 'walletPasses/broken') throw Error('temporary');
    return tx.get(ref);
  } }));
  await assert.rejects(sendFrequencyReminders(db, admin, now), /SCAN_FAILED:1/);
  assert.equal(data.get('walletPasses/c1').updateTag, 3);
  fail = false;
  assert.deepEqual(await sendFrequencyReminders(db, admin, now), { queued: 0 });
});
