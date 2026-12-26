'use strict';

const DAY_MS = 24 * 60 * 60 * 1000;

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function calculateVisitFrequency(completedAppointments, options = {}) {
  const defaultIntervalDays = options.defaultIntervalDays || 28;
  const minimumVisits = options.minimumVisits || 3;
  const minIntervalDays = options.minIntervalDays || 7;
  const maxIntervalDays = options.maxIntervalDays || 120;
  const visits = (completedAppointments || [])
    .map(item => item.appointmentAt instanceof Date ? item.appointmentAt : new Date(item.appointmentAt))
    .filter(date => !Number.isNaN(date.getTime()))
    .sort((a, b) => a - b);
  const last = visits.length ? visits[visits.length - 1] : null;
  const intervals = [];
  for (let index = 1; index < visits.length; index += 1) {
    const days = (visits[index] - visits[index - 1]) / DAY_MS;
    if (days >= minIntervalDays && days <= maxIntervalDays) intervals.push(days);
  }
  const personalized = visits.length >= minimumVisits && intervals.length >= minimumVisits - 1;
  const estimatedIntervalDays = Math.round(personalized ? median(intervals) : defaultIntervalDays);
  return {
    estimatedIntervalDays,
    confidence: personalized && intervals.length >= 4 ? 'high' : personalized ? 'medium' : 'low',
    source: personalized ? 'client-history' : 'business-default',
    lastCompletedAppointment: last ? last.toISOString() : null,
    estimatedDueDate: last ? new Date(last.getTime() + estimatedIntervalDays * DAY_MS).toISOString() : null
  };
}

module.exports = { calculateVisitFrequency, median };
