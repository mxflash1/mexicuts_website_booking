'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const AvailabilityManager = require('./availability-utils');

test('customer slots include the weekly lunch break and dated blocks', () => {
  const manager = new AvailabilityManager();
  manager.config = {
    businessHours: {
      Saturday: { enabled: true, startTime: '08:00', endTime: '18:00', slotDuration: 30 }
    },
    lunchBreak: { enabled: true, startTime: '12:15', endTime: '13:15' },
    blockedTimes: {
      '2026-09-12': [{ startTime: '15:00', endTime: '16:00' }]
    }
  };

  assert.equal(manager.isSlotBlocked('2026-09-12', '12:00 PM'), true);
  assert.equal(manager.isSlotBlocked('2026-09-19', '12:30 PM'), true);
  assert.equal(manager.isSlotBlocked('2026-09-19', '01:00 PM'), true);
  assert.equal(manager.isSlotBlocked('2026-09-12', '03:30 PM'), true);
  assert.equal(manager.isSlotBlocked('2026-09-19', '03:30 PM'), false);
  assert.equal(manager.isSlotBlocked('2026-09-12', '01:30 PM'), false);
});

test('disabled lunch breaks do not hide customer slots', () => {
  const manager = new AvailabilityManager();
  manager.config = {
    businessHours: {},
    lunchBreak: { enabled: false, startTime: '12:00', endTime: '13:00' },
    blockedTimes: {}
  };

  assert.equal(manager.isSlotBlocked('2026-09-12', '12:00 PM'), false);
});
