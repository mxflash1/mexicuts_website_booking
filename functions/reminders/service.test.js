'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createReminderService, parseSlot, planFor, relevantChange, messageFor, DAY, HORIZON } = require('./service');

const booking = { status: 'approved', timeSlot: '2026-10-20 03:30 PM', phone: '0412345678' };
const appointment = Date.parse('2026-10-20T05:30:00Z');

function setup(initial = booking, sendNotification) {
  const docs = new Map([['bookings/b1', structuredClone(initial)]]);
  const tasks = [], messages = [], logs = [];
  let clock = appointment - 3 * DAY, version = 0, enqueueError, sendError;
  let lock = Promise.resolve();
  const db = {
    collection: name => ({ doc: id => ({ path: `${name}/${id}` }) }),
    runTransaction: fn => {
      const result = lock.then(async () => {
        const staged = new Map();
        const out = await fn({
          get: async ref => ({ data: () => structuredClone(docs.get(ref.path)) }),
          set: (ref, value) => staged.set(ref.path, structuredClone(value)),
          update: (ref, value) => staged.set(ref.path, { ...docs.get(ref.path), ...structuredClone(value) })
        });
        for (const [key, value] of staged) docs.set(key, value);
        return out;
      });
      lock = result.catch(() => {});
      return result;
    }
  };
  const service = createReminderService({ db, sendNotification, now: () => clock, newVersion: () => `version-${++version}`,
    queue: { enqueue: async (data, options) => { if (enqueueError) throw enqueueError; tasks.push({ data, options }); } },
    sendSms: async (to, body) => { if (sendError) throw sendError; messages.push({ to, body }); return { sid: 'SM-test' }; },
    log: { info: (...args) => logs.push(args), error: (...args) => logs.push(args) }
  });
  return { ...service, docs, tasks, messages, logs,
    setTime: value => { clock = value; }, setEnqueueError: value => { enqueueError = value; },
    setSendError: value => { sendError = value; },
    update: patch => docs.set('bookings/b1', { ...docs.get('bookings/b1'), ...patch }),
    state: () => docs.get('appointmentReminders/b1') };
}

test('Brisbane date parsing rejects malformed/normalized dates and handles noon/midnight', () => {
  assert.equal(parseSlot(booking.timeSlot), appointment);
  for (const slot of ['Not selected', '2026-02-30 01:00 PM', '2026-10-20 13:00 AM', '2026-10-20 03:60 PM']) assert.equal(parseSlot(slot), null);
  assert.equal(parseSlot('2026-10-20 12:00 AM'), Date.parse('2026-10-19T14:00:00Z'));
  assert.equal(parseSlot('2026-10-20 12:00 PM'), Date.parse('2026-10-20T02:00:00Z'));
});

test('schedules 24 hours ahead and duplicate event uses the same task ID', async () => {
  const h = setup(); await h.sync('b1'); await h.sync('b1');
  assert.equal(h.tasks[0].options.scheduleTime.getTime(), appointment - DAY);
  assert.equal(h.tasks[0].options.id, h.tasks[1].options.id);
  assert.deepEqual(Object.keys(h.tasks[0].data).sort(), ['bookingId', 'taskId', 'version']);
});

test('pending booking waits for approval; payment changes do not schedule work', async () => {
  const h = setup({ ...booking, status: 'pending' }); await h.sync('b1'); assert.equal(h.tasks.length, 0);
  h.update({ status: 'approved' }); await h.sync('b1'); assert.equal(h.tasks.length, 1);
  assert.equal(relevantChange(booking, { ...booking, paymentMethod: 'card' }), false);
});

test('late approval is immediate, but expired appointments never send', async () => {
  const h = setup(); h.setTime(appointment - 3600000); await h.sync('b1');
  assert.equal(h.tasks[0].options.scheduleTime.getTime(), appointment - 3600000);
  h.setTime(appointment); await h.dispatch(h.tasks[0].data); assert.equal(h.messages.length, 0);
});

test('cancellation/deletion is checked even before its Firestore trigger arrives', async () => {
  for (const remove of [false, true]) {
    const h = setup(); await h.sync('b1'); h.setTime(appointment - DAY);
    if (remove) h.docs.delete('bookings/b1'); else h.update({ status: 'cancelled' });
    await h.dispatch(h.tasks[0].data); assert.equal(h.messages.length, 0);
  }
});

test('rescheduling invalidates the old task and resets a legacy sent marker', async () => {
  const h = setup(); await h.sync('b1'); const old = h.tasks[0].data;
  h.update({ timeSlot: '2026-10-22 03:30 PM', reminderSent: true }); await h.sync('b1');
  assert.equal(h.docs.get('bookings/b1').reminderSent, false);
  h.setTime(appointment + DAY); await h.dispatch(old); assert.equal(h.messages.length, 0);
  await h.dispatch(h.tasks[1].data); assert.equal(h.messages.length, 1);
});

test('phone change and out-of-order events use the current booking', async () => {
  const h = setup(); await h.sync('b1'); const old = h.tasks[0].data;
  h.update({ phone: '0498765432' }); await h.sync('b1'); await h.sync('b1');
  h.setTime(appointment - DAY); await h.dispatch(old); await h.dispatch(h.tasks[1].data);
  assert.equal(h.messages.length, 1); assert.equal(h.messages[0].to, '+61498765432');
});

test('concurrent deliveries and retries send once', async () => {
  const h = setup(); await h.sync('b1'); h.setTime(appointment - DAY);
  await Promise.all([h.dispatch(h.tasks[0].data), h.dispatch(h.tasks[0].data)]);
  await h.dispatch(h.tasks[0].data);
  assert.equal(h.messages.length, 1); assert.equal(h.state().status, 'sent');
  assert.equal(h.docs.get('bookings/b1').reminderTimeSlot, booking.timeSlot);
});

test('enqueue failure recovers from persisted state with the same ID', async () => {
  const h = setup(); h.setEnqueueError(new Error('unavailable'));
  await assert.rejects(h.sync('b1')); const id = h.state().taskId;
  h.setEnqueueError(null); await h.sync('b1'); assert.equal(h.tasks[0].options.id, id);
  h.setEnqueueError({ code: 'functions/task-already-exists' }); await h.sync('b1');
});

test('long-horizon bookings hand off only their own task, with recoverable enqueue', async () => {
  const h = setup(); const start = appointment - 80 * DAY; h.setTime(start); await h.sync('b1');
  assert.equal(h.tasks[0].options.scheduleTime.getTime(), start + HORIZON);
  const first = h.tasks[0].data; h.setTime(start + HORIZON); h.setEnqueueError(new Error('queue down'));
  await assert.rejects(h.dispatch(first)); const nextId = h.state().taskId;
  h.setEnqueueError(null); await h.dispatch(first); assert.equal(h.tasks[1].options.id, nextId);
  assert.equal(h.messages.length, 0);
});

test('migration skips previously sent reminders, including legacy sends after enqueue', async () => {
  const sent = setup({ ...booking, reminderSent: true }); await sent.sync('b1'); assert.equal(sent.tasks.length, 0);
  const h = setup(); await h.sync('b1'); h.update({ reminderSent: true }); h.setTime(appointment - DAY);
  await h.dispatch(h.tasks[0].data); assert.equal(h.messages.length, 0);
});

test('definitive throttling retries; ambiguous provider failures require review without duplicate SMS', async () => {
  const h = setup(); await h.sync('b1'); h.setTime(appointment - DAY);
  h.setSendError({ status: 429, code: 20429 }); await assert.rejects(h.dispatch(h.tasks[0].data)); assert.equal(h.state().status, 'pending');
  h.setSendError({ code: 'ETIMEDOUT' }); await h.dispatch(h.tasks[0].data); assert.equal(h.state().status, 'uncertain');
  h.setSendError(null); await h.dispatch(h.tasks[0].data); assert.equal(h.messages.length, 0);
});

test('message uses the actual appointment date, even for late approval/retries', () => {
  assert.match(messageFor(planFor(booking, appointment - DAY)), /20 Oct at 3:30 pm/);
  assert.doesNotMatch(messageFor(planFor(booking, appointment - DAY)), /tomorrow/);
});


test('wallet reminder receipt is queued once and includes the current booking identity', async () => {
  const deliveries=[];
  const h=setup({...booking,userId:'client1'}, async (current,id,to,body) => {
    deliveries.push({current,id,to,body});return {sid:'wallet:12',channel:'wallet',status:'queued'};
  });
  await h.sync('b1');h.setTime(appointment-DAY);
  await h.dispatch(h.tasks[0].data);await h.dispatch(h.tasks[0].data);
  assert.equal(deliveries.length,1);assert.equal(deliveries[0].current.userId,'client1');
  assert.equal(deliveries[0].id,'b1');assert.equal(h.messages.length,0);
  assert.equal(h.state().channel,'wallet');assert.equal(h.state().deliveryStatus,'queued');
});
