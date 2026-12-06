/* Opening hours are read from the same live configuration as the booking picker. */
(function (global) {
  'use strict';
  const zone = 'Australia/Brisbane';
  const dateValue = key => new Date(`${key}T12:00:00Z`);
  const keyOf = date => date.toISOString().slice(0, 10);
  const addDays = (key, count) => { const date = dateValue(key); date.setUTCDate(date.getUTCDate() + count); return keyOf(date); };
  const monday = key => addDays(key, -((dateValue(key).getUTCDay() + 6) % 7));
  const todayKey = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const formatDate = (key, options) => dateValue(key).toLocaleDateString('en-AU', { timeZone: 'UTC', ...options });
  function clock(value) {
    const [hours, minutes] = value.split(':').map(Number);
    return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'am' : 'pm'}`;
  }
  function dayState(manager, key) {
    const hours = manager.getHoursForDate(key);
    const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    const open = !!(hours?.enabled && !manager.isDateBlocked(key) && validTime(hours.startTime) && validTime(hours.endTime) && hours.endTime > hours.startTime);
    return { key, open, label: open ? `${clock(hours.startTime)} – ${clock(hours.endTime)}` : 'Closed' };
  }
  function weekLabel(start) {
    const end = addDays(start, 6);
    if (start.slice(0, 7) === end.slice(0, 7)) return `${Number(start.slice(8))}–${formatDate(end, { day: 'numeric', month: 'long', year: 'numeric' })}`;
    return `${formatDate(start, { day: 'numeric', month: 'short', ...(start.slice(0, 4) !== end.slice(0, 4) ? {year: 'numeric'} : {}) })} – ${formatDate(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }
  let mounted = false;
  let selection = null;
  function mount(db, sharedManager) {
    const root = document.getElementById('openingHours');
    if (!root || mounted) return;
    mounted = true;
    const find = name => root.querySelector(`[data-hours-${name}]`);
    const manager = sharedManager || new global.AvailabilityManager();
    let today = todayKey(), week = monday(today), selected = today, ready = false, error = false;
    const days = find('days');
    function render() {
      today = todayKey();
      find('week').textContent = weekLabel(week);
      find('prev').disabled = week <= monday(today);
      days.replaceChildren();
      for (let i = 0; i < 7; i++) {
        const key = addDays(week, i);
        const state = ready ? dayState(manager, key) : { open: false };
        const button = document.createElement('button');
        button.type = 'button'; button.dataset.date = key;
        button.className = `hours-day${key === selected ? ' is-selected' : ''}${ready && !state.open ? ' is-closed' : ''}`;
        button.setAttribute('aria-pressed', String(key === selected));
        button.setAttribute('aria-label', `${formatDate(key, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${ready ? (state.open ? `Open, ${state.label}` : 'Closed') : 'Hours unavailable'}`);
        if (key === today) button.setAttribute('aria-current', 'date');
        for (const [cls, text] of [['weekday', formatDate(key, { weekday: 'short' })], ['number', String(Number(key.slice(8)))], ['state', ready ? (state.open ? 'Open' : '—') : '…']]) {
          const span = document.createElement('span'); span.className = `hours-${cls}`; span.textContent = text; button.append(span);
        }
        button.addEventListener('click', () => { selected = key; render(); days.querySelector(`[data-date="${key}"]`).focus({preventScroll: true}); });
        days.append(button);
      }
      find('date').textContent = formatDate(selected, { weekday: 'long', day: 'numeric', month: 'long' });
      const state = ready ? dayState(manager, selected) : null;
      find('time').textContent = state ? state.label : (error ? 'Opening hours are temporarily unavailable.' : 'Loading opening hours…');

      selection = { date: selected, ready, error, bookable: !!state?.open && selected > today };
      root.dispatchEvent(new global.CustomEvent('hours-date-change', {detail: selection}));
    }
    function move(count) {
      const next = addDays(week, count * 7);
      if (next < monday(todayKey())) return;
      week = next; selected = week;
      if (ready) selected = Array.from({length: 7}, (_, i) => addDays(week, i)).find(key => key > todayKey() && dayState(manager, key).open) || week;
      render();
    }
    find('prev').addEventListener('click', () => move(-1));
    find('next').addEventListener('click', () => move(1));
    find('today').addEventListener('click', () => { today = todayKey(); week = monday(today); selected = today; render(); });
    let touch;
    days.addEventListener('touchstart', event => { if (event.touches.length === 1) touch = {x: event.touches[0].clientX, y: event.touches[0].clientY}; }, {passive: true});
    days.addEventListener('touchend', event => {
      if (!touch || !event.changedTouches.length) return;
      const dx = event.changedTouches[0].clientX - touch.x, dy = event.changedTouches[0].clientY - touch.y;
      touch = null;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) { event.preventDefault(); move(dx < 0 ? 1 : -1); }
    }, {passive: false});
    days.addEventListener('touchcancel', () => { touch = null; });
    render();
    try {
      db.collection('settings').doc('availability').onSnapshot(snapshot => {
        if (!snapshot.exists || !snapshot.data()?.businessHours) { ready = false; error = true; render(); return; }
        manager.config = snapshot.data();
        if (!ready) selected = Array.from({length: 7}, (_, i) => addDays(week, i)).find(key => key > today && dayState(manager, key).open) || today;
        ready = true; error = false; render();
      }, () => { ready = false; error = true; render(); });
    } catch (_) { error = true; render(); }
  }
  // Keep availability rendering and selected-slot validity together.
  function connectBooking(form, manager, db, onBookings = () => {}) {
    const root = document.getElementById('openingHours');
    const container = document.getElementById('timeSlots');
    const status = root.querySelector('[data-hours-slot-status]');
    let booked = [], loaded = false, failed = false, activeDate = null;
    const hidden = document.createElement('input');
    hidden.type = 'hidden'; hidden.name = 'timeSlot'; hidden.id = 'timeSlotHidden';
    form.append(hidden);
    function render(detail = selection, clear = false) {
      const previous = !clear && activeDate === detail?.date ? hidden.value : '';
      hidden.value = '';
      activeDate = detail?.date || null;
      container.replaceChildren();
      container.classList.remove('active');
      let message;
      if (detail?.error || failed) message = 'Available times could not be loaded. Please reload to try again.';
      else if (!detail?.ready) message = 'Loading opening hours…';
      else if (!detail.bookable) message = detail.date <= todayKey() ? 'Online bookings are available from tomorrow. Choose a future open day.' : 'Closed on this date. Choose another day.';
      else if (!loaded) message = 'Loading available times…';
      else {
        const weekday = formatDate(detail.date, {weekday: 'long'});
        const slots = manager.generateTimeSlots(weekday, detail.date);
        let available = 0;
        for (const time of slots) {
          const fullSlot = `${detail.date} ${time}`;
          const isBooked = booked.includes(fullSlot);
          const unavailable = isBooked || manager.isSlotBlocked(detail.date, time);
          const button = document.createElement('button');
          button.type = 'button'; button.textContent = time; button.dataset.slot = fullSlot;
          button.disabled = unavailable;
          button.setAttribute('aria-label', `${time}${unavailable ? (isBooked ? ', already booked' : ', unavailable') : ''}`);
          button.setAttribute('aria-pressed', 'false');
          if (unavailable) button.title = isBooked ? 'Already booked' : 'Unavailable';
          else {
            available++;
            if (fullSlot === previous) { hidden.value = fullSlot; button.classList.add('time-selected'); button.setAttribute('aria-pressed', 'true'); }
            button.addEventListener('click', () => {
              container.querySelectorAll('button').forEach(item => {item.classList.remove('time-selected'); item.setAttribute('aria-pressed', 'false');});
              button.classList.add('time-selected'); button.setAttribute('aria-pressed', 'true');
              hidden.value = fullSlot;
              status.textContent = `Selected: ${formatDate(detail.date, {weekday:'long', day:'numeric',month:'long'})} at ${time}.`;
            });
          }
          container.append(button);
        }
        if (slots.length) container.classList.add('active');
        message = available ? (hidden.value ? `Selected: ${hidden.value}.` : 'Select an available time.') : 'No available times on this date. Choose another day.';
      }
      status.textContent = message;
    }
    root.addEventListener('hours-date-change', event => render(event.detail));
    form.addEventListener('reset', () => render(selection, true));
    render();
    try {
      db.collection('bookedSlots').onSnapshot(snapshot => {
        booked = snapshot.docs.map(doc => doc.data().timeSlot).filter(Boolean);
        onBookings(booked);
        loaded = true; failed = false; render();
      }, () => { failed = true; render(); });
    } catch (_) { failed = true; render(); }
  }

  global.MexiOpeningHours = { mount, connectBooking, dayState, todayKey, monday, addDays, weekLabel };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.MexiOpeningHours;
})(typeof window !== 'undefined' ? window : globalThis);
