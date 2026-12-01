'use strict';

// Appointment dates are Brisbane dates, regardless of the server's timezone.
// Use midnight for each visit so haircut times cannot distort visit frequency.
function uniqueVisitDates(dates) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Brisbane', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  const days = new Set(dates.map(date => formatter.format(date)));
  return [...days].sort().map(day => new Date(`${day}T00:00:00+10:00`));
}

module.exports = { uniqueVisitDates };
