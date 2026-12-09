'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isSlotInUnavailableWindow } = require('./availability');

test('blocks the recurring lunch window on every date', () => {
  const config = {
    lunchBreak: { enabled: true, startTime: '12:15', endTime: '13:15' },
    blockedTimes: {}
  };

  assert.equal(isSlotInUnavailableWindow(config, '2026-09-12', 12 * 60, 30), true);
  assert.equal(isSlotInUnavailableWindow(config, '2026-09-19', 12 * 60 + 30), true);
  assert.equal(isSlotInUnavailableWindow(config, '2026-09-19', 13 * 60, 30), true);
  assert.equal(isSlotInUnavailableWindow(config, '2026-09-19', 13 * 60 + 30), false);
});

test('ignores a disabled or malformed lunch break', () => {
  assert.equal(isSlotInUnavailableWindow({
    lunchBreak: { enabled: false, startTime: '12:00', endTime: '13:00' }
  }, '2026-09-12', 12 * 60), false);

  assert.equal(isSlotInUnavailableWindow({
    lunchBreak: { enabled: true, startTime: '13:00', endTime: '12:00' }
  }, '2026-09-12', 12 * 60), false);
});

test('keeps one-off blocked windows working alongside lunch', () => {
  const config = {
    lunchBreak: { enabled: true, startTime: '12:00', endTime: '13:00' },
    blockedTimes: {
      '2026-09-12': [{ startTime: '15:00', endTime: '16:00' }]
    }
  };

  assert.equal(isSlotInUnavailableWindow(config, '2026-09-12', 15 * 60 + 30), true);
  assert.equal(isSlotInUnavailableWindow(config, '2026-09-19', 15 * 60 + 30), false);
});
