'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const AdminAvailabilityManager = require('./admin-availability');

const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

test('past blocks are collapsed, today stays upcoming, and history is newest first', () => {
  const manager = new AdminAvailabilityManager(null);
  const container = { innerHTML: '', querySelector: () => null };
  manager.renderBlockedHistory(container, [
    { date: '2026-11-01', html: 'OLD_BLOCK' },
    { date: '2026-11-30', html: 'RECENT_BLOCK' },
    { date: '2026-12-01', html: 'TODAY_BLOCK' },
    { date: '2026-12-24', html: 'FUTURE_BLOCK' }
  ], 'blocked dates', '2026-12-01');
  const [upcoming, history] = container.innerHTML.split('<details>');
  assert.match(upcoming, /TODAY_BLOCK[\s\S]*FUTURE_BLOCK/);
  assert.doesNotMatch(upcoming, /OLD_BLOCK|RECENT_BLOCK/);
  assert.match(history, /Past blocked dates \(2\)/);
  assert.match(history, /RECENT_BLOCK[\s\S]*OLD_BLOCK/);
  assert.doesNotMatch(history, /TODAY_BLOCK|FUTURE_BLOCK/);
});

test('past-only history has an upcoming empty state and preserves expanded state', () => {
  const manager = new AdminAvailabilityManager(null);
  const container = { innerHTML: '', querySelector: () => ({ open: true }) };
  manager.renderBlockedHistory(container, [{ date: '2026-11-30', html: 'PAST' }], 'blocked time windows', '2026-12-01');
  assert.match(container.innerHTML, /No upcoming blocks/);
  assert.match(container.innerHTML, /<details open>/);
  assert.match(container.innerHTML, /Past blocked time windows \(1\)/);
});

function formDocument({ enabled, startTime, endTime }) {
  const elements = {
    'lunch-enabled': { checked: enabled },
    'lunch-start': { value: startTime },
    'lunch-end': { value: endTime }
  };
  days.forEach(day => {
    elements[`enabled-${day}`] = { checked: false };
  });
  return { getElementById: id => elements[id] || null };
}

test('renders the recurring lunch controls for existing availability documents', () => {
  const manager = new AdminAvailabilityManager(null);
  manager.config = {
    businessHours: {
      Saturday: { enabled: true, startTime: '08:00', endTime: '18:00', slotDuration: 30 }
    },
    lunchBreak: { enabled: true, startTime: '12:15', endTime: '13:15' }
  };

  const html = manager.generateAdminForm();
  assert.match(html, /id="lunch-enabled" checked/);
  assert.match(html, /id="lunch-start"[^>]+value="12:15"/);
  assert.match(html, /id="lunch-end"[^>]+value="13:15"/);
  assert.match(html, /Repeats on every open day/);
});

test('defaults the lunch editor to a disabled midday break', () => {
  const manager = new AdminAvailabilityManager(null);
  manager.config = {
    businessHours: {},
    lunchBreak: { enabled: false, startTime: '12:00', endTime: '13:00' }
  };

  const html = manager.generateAdminForm();
  assert.doesNotMatch(html, /id="lunch-enabled" checked/);
  assert.match(html, /id="lunch-start"[^>]+value="12:00"/);
  assert.match(html, /id="lunch-end"[^>]+value="13:00"/);
});

test('serializes the enabled weekly break into availability settings', t => {
  const previousDocument = global.document;
  t.after(() => { global.document = previousDocument; });
  global.document = formDocument({ enabled: true, startTime: '12:15', endTime: '13:15' });

  const manager = new AdminAvailabilityManager(null);
  manager.config = {
    businessHours: {},
    displayText: { scheduleText: {} },
    blockedDates: {},
    blockedTimes: {}
  };

  assert.deepEqual(manager.collectFormData().lunchBreak, {
    enabled: true,
    startTime: '12:15',
    endTime: '13:15'
  });
});

test('rejects an invalid enabled lunch range', t => {
  const previousDocument = global.document;
  t.after(() => { global.document = previousDocument; });
  global.document = formDocument({ enabled: true, startTime: '13:00', endTime: '12:00' });

  const manager = new AdminAvailabilityManager(null);
  manager.config = {
    businessHours: {},
    displayText: { scheduleText: {} },
    blockedDates: {},
    blockedTimes: {}
  };

  assert.throws(
    () => manager.collectFormData(),
    /Lunch break end time must be after its start time/
  );
});

test('calendar hours support dated openings and closures without changing other weeks', () => {
  const manager = new AdminAvailabilityManager(null);
  manager.config = structuredClone(manager.defaultConfig);
  manager.config.dateOverrides = {
    '2026-11-10': { enabled: true, startTime: '11:00', endTime: '17:00' },
    '2026-11-14': { enabled: false }
  };
  assert.deepEqual(manager.getHoursForDate('2026-11-10'), {
    enabled: true, startTime: '11:00', endTime: '17:00'
  });
  assert.equal(manager.getHoursForDate('2026-11-14').enabled, false);
  assert.equal(manager.getHoursForDate('2026-11-17'), manager.config.businessHours.Tuesday);
  assert.equal(manager.getHoursForDate('2026-11-21').enabled, true);
  assert.equal(manager.config.businessHours.Tuesday.startTime, '15:30');
  delete manager.config.dateOverrides;
  assert.equal(manager.getHoursForDate('2026-11-10'), manager.config.businessHours.Tuesday);
});
