'use strict';

function toMinutes(value) {
  const [hours, minutes] = String(value || '').split(':').map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function normalizedWindow(window) {
  if (!window) return null;
  const start = toMinutes(window.startTime);
  let end = toMinutes(window.endTime);
  if (end === 0 && window.endTime === '00:00') end = 1440;
  if (start == null || end == null || end <= start) return null;
  return { start, end };
}

function isSlotInUnavailableWindow(config, datePart, slotMinutes, slotDuration = 30) {
  const datedWindows = config.blockedTimes && Array.isArray(config.blockedTimes[datePart])
    ? config.blockedTimes[datePart]
    : [];
  const lunchBreak = config.lunchBreak && config.lunchBreak.enabled
    ? [config.lunchBreak]
    : [];

  return [...datedWindows, ...lunchBreak].some(window => {
    const normalized = normalizedWindow(window);
    return normalized && slotMinutes < normalized.end && slotMinutes + slotDuration > normalized.start;
  });
}

module.exports = { isSlotInUnavailableWindow, normalizedWindow, toMinutes };
