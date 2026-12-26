'use strict';

const crypto = require('node:crypto');
const DAY = 86400000;
const HORIZON = 28 * DAY;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

function parseSlot(slot) {
  const m = String(slot || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})\s+(AM|PM)$/i);
  if (!m) return null;
  const [, y, mo, d, h, mi, period] = m;
  if (+h < 1 || +h > 12 || +mi > 59 || +mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
  const hour = (+h % 12) + (period.toUpperCase() === 'PM' ? 12 : 0);
  const local = `${y}-${mo}-${d}T${String(hour).padStart(2, '0')}:${mi}:00`;
  const ms = Date.parse(`${local}+10:00`);
  // Reject normalized dates such as February 30, not just Invalid Date.
  return Number.isFinite(ms) && new Date(ms + 10 * 3600000).toISOString().slice(0, 19) === local ? ms : null;
}

function phoneNumber(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (/^0\d{9}$/.test(digits)) return `+61${digits.slice(1)}`;
  if (/^61\d{9}$/.test(digits)) return `+${digits}`;
  return null;
}

function planFor(booking, now) {
  if (!booking || (booking.status || 'approved') !== 'approved') return null;
  const appointmentMs = parseSlot(booking.timeSlot);
  const phone = phoneNumber(booking.phone);
  if (!phone || appointmentMs === null || appointmentMs <= now) return null;
  const fingerprint = hash(JSON.stringify([booking.timeSlot, phone]));
  return { fingerprint, timeSlot: booking.timeSlot, phone, appointmentMs, dueMs: appointmentMs - DAY };
}

function relevantChange(before, after) {
  return ['timeSlot', 'phone', 'status', 'reminderSent'].some(field => before?.[field] !== after?.[field]);
}

function messageFor(plan) {
  const date = new Date(plan.appointmentMs);
  const day = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short' }).format(date);
  const time = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Brisbane', hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
  return `Reminder: Your Mexi Cuts appointment is on ${day} at ${time}. See you then! DO NOT REPLY`;
}

// All state is in a server-only collection. Clients cannot forge dispatch state.
function createReminderService({ db, queue, sendSms, sendNotification, now = Date.now, newVersion = crypto.randomUUID, log = console }) {
  const refs = id => ({ booking: db.collection('bookings').doc(id), state: db.collection('appointmentReminders').doc(id) });
  const nextTask = (state, time, sequence) => ({
    ...state, sequence, taskId: hash(`${state.version}:${sequence}`),
    scheduledMs: Math.max(time, Math.min(state.dueMs, time + HORIZON))
  });

  async function enqueue(bookingId, state) {
    if (!state || state.status !== 'pending') return;
    try {
      await queue.enqueue({ bookingId, version: state.version, taskId: state.taskId }, {
        id: state.taskId, scheduleTime: new Date(Math.max(now(), state.scheduledMs)), dispatchDeadlineSeconds: 120
      });
    } catch (error) {
      if (error.code !== 'functions/task-already-exists') throw error;
    }
  }

  async function sync(bookingId, { previousSlot } = {}) {
    const ref = refs(bookingId);
    const version = newVersion();
    const state = await db.runTransaction(async tx => {
      const [bookingDoc, stateDoc] = await Promise.all([tx.get(ref.booking), tx.get(ref.state)]);
      const booking = bookingDoc.data();
      const old = stateDoc.data();
      const plan = planFor(booking, now());
      if (!plan) {
        if (old && old.status !== 'cancelled') tx.set(ref.state, { ...old, status: 'cancelled' });
        return null;
      }
      if (old?.fingerprint === plan.fingerprint && old.status !== 'cancelled') return old;
      // Preserve reminders already sent by the old scanner during migration.
      const rescheduled = (old && old.timeSlot !== plan.timeSlot) || (previousSlot && previousSlot !== plan.timeSlot);
      if (booking.reminderSent && !rescheduled && (!booking.reminderTimeSlot || booking.reminderTimeSlot === plan.timeSlot)) return null;
      const next = nextTask({ ...plan, version, status: 'pending' }, now(), 0);
      tx.set(ref.state, next);
      if (rescheduled && booking.reminderSent) tx.update(ref.booking, { reminderSent: false });
      return next;
    });
    // Persist first, then enqueue. Trigger retries recover an enqueue failure using the same ID.
    await enqueue(bookingId, state);
  }

  async function dispatch(payload) {
    if (!payload || !['bookingId', 'version', 'taskId'].every(k => typeof payload[k] === 'string' && payload[k] && !payload[k].includes('/'))) {
      throw new Error('Invalid reminder task payload');
    }
    const { bookingId, version, taskId } = payload;
    const ref = refs(bookingId);
    const action = await db.runTransaction(async tx => {
      const [bookingDoc, stateDoc] = await Promise.all([tx.get(ref.booking), tx.get(ref.state)]);
      const state = stateDoc.data();
      const plan = planFor(bookingDoc.data(), now());
      if (!state || state.version !== version || !plan || plan.fingerprint !== state.fingerprint) return null;
      if (state.status === 'sending') return { uncertain: true };
      if (state.status !== 'pending') return null;
      const booking = bookingDoc.data();
      if (booking.reminderSent && (!booking.reminderTimeSlot || booking.reminderTimeSlot === state.timeSlot)) {
        tx.update(ref.state, { status: 'sent', migratedLegacyReceipt: true });
        return null;
      }
      if (taskId !== state.taskId) return { enqueue: state };
      if (now() < state.dueMs) {
        const next = nextTask(state, now(), state.sequence + 1);
        tx.set(ref.state, next);
        return { enqueue: next };
      }
      // A durable reservation prevents concurrent/retried deliveries sending twice.
      tx.set(ref.state, { ...state, status: 'sending', startedMs: now() });
      return { send: state, booking };
    });
    if (!action) return;
    if (action.uncertain) {
      log.error('Reminder needs delivery review', { bookingId, version });
      return;
    }
    if (action.enqueue) return enqueue(bookingId, action.enqueue);

    let message;
    try {
      message = sendNotification
        ? await sendNotification(action.booking, bookingId, action.send.phone, messageFor(action.send))
        : await sendSms(action.send.phone, messageFor(action.send));
    } catch (error) {
      // An HTTP rejection confirms no message was accepted. A timeout/5xx may
      // have accepted the SMS: do not blindly retry and send a duplicate.
      const rejected = error.status >= 400 && error.status < 500 && error.status !== 408;
      const retry = rejected && error.status === 429;
      await db.runTransaction(async tx => {
        const snap = await tx.get(ref.state);
        if (snap.data()?.version === version) tx.update(ref.state, {
          status: retry ? 'pending' : rejected ? 'failed' : 'uncertain',
          errorCode: String(error.code || error.status || 'unknown'), failedMs: now()
        });
      });
      log.error('Reminder SMS failed', { bookingId, version, retry, ambiguous: !rejected, code: String(error.code || 'unknown') });
      if (retry) throw error;
      return;
    }

    // If this transaction fails after provider acceptance, leave the reservation
    // intact. A retry reports it for review instead of sending the SMS again.
    await db.runTransaction(async tx => {
      const [stateDoc, bookingDoc] = await Promise.all([tx.get(ref.state), tx.get(ref.booking)]);
      if (stateDoc.data()?.version !== version) return;
      tx.update(ref.state, { status: 'sent', channel: message.channel || 'sms', deliveryStatus: message.status || 'sent', messageSid: message.sid, sentMs: now() });
      const current = planFor(bookingDoc.data(), now());
      if (current?.fingerprint === action.send.fingerprint) tx.update(ref.booking, {
        reminderSent: true, reminderTimeSlot: current.timeSlot, reminderSentAt: new Date(now())
      });
    });
    log.info('Appointment reminder sent', { bookingId });
  }
  return { sync, dispatch };
}

module.exports = { createReminderService, parseSlot, phoneNumber, planFor, relevantChange, messageFor, DAY, HORIZON };
