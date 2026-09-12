'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const AdminAvailabilityManager = require('./admin-availability');

const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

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
