/* Shared with the Node regression tests. All visit dates are Brisbane dates. */
(function (root) {
  'use strict';
  const YEAR = 2026;
  const WEEK = 7 * 86400000;
  const LAUNCH = Date.parse('2026-12-03T00:00:00+10:00');
  const CAMPAIGN_END = Date.parse('2027-02-01T00:00:00+10:00');
  function parseSlot(slot) {
    const match = String(slot || '').trim().match(/^(2026)-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})\s+(AM|PM)$/i);
    if (!match) return null;
    const [, year, month, day, hour, minute, period] = match;
    if (+hour < 1 || +hour > 12 || +minute > 59) return null;
    const date = `${year}-${month}-${day}`;
    const midnight = Date.parse(`${date}T00:00:00Z`);
    if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== date) return null;
    const hour24 = (+hour % 12) + (period.toUpperCase() === 'PM' ? 12 : 0);
    return { day: date, time: Date.parse(`${date}T${String(hour24).padStart(2, '0')}:${minute}:00+10:00`) };
  }
  function summarize(bookings, now = Date.now()) {
    const days = [...new Set(bookings.flatMap(booking => {
      // Match the leaderboard's legacy-approved convention, not payment status.
      if ((booking.status || 'approved') !== 'approved') return [];
      const slot = parseSlot(booking.timeSlot);
      return slot && slot.time <= now ? [slot.day] : [];
    }))].sort();
    const monthly = Array(12).fill(0);
    days.forEach(day => monthly[Number(day.slice(5, 7)) - 1]++);
    const averageDays = days.length > 1
      ? (Date.parse(days.at(-1)) - Date.parse(days[0])) / 86400000 / (days.length - 1) : null;
    return { year: YEAR, visits: days.length, averageDays, monthly,
      firstVisit: days[0] || null, lastVisit: days.at(-1) || null,
      asOf: Math.min(now, Date.parse('2027-01-01T00:00:00+10:00') - 1) };
  }
  function timestampMillis(value) {
    return value && typeof value.toMillis === 'function' ? value.toMillis() : Number(value);
  }
  function available(state, now = Date.now()) {
    const start = timestampMillis(state?.firstSeenAt);
    return Number.isFinite(start) && start > 0 && now >= start && now < start + WEEK;
  }
  const api = { YEAR, WEEK, LAUNCH, CAMPAIGN_END, parseSlot, summarize, available, timestampMillis };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MexiWrappedStats = api;
})(typeof window !== 'undefined' ? window : globalThis);
