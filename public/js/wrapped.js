/* Private, account-scoped recap. No collection-wide reads or public stats. */
(function () {
  'use strict';
  const stats = window.MexiWrappedStats;
  const FIELD = 'wrapped2026';
  const button = document.getElementById('wrappedButton');
  const dialog = document.getElementById('wrappedDialog');
  if (!stats || !button || !dialog) return;
  const title = dialog.querySelector('[data-wrapped-title]');
  const kicker = dialog.querySelector('[data-wrapped-kicker]');
  const copy = dialog.querySelector('[data-wrapped-copy]');
  const art = dialog.querySelector('[data-wrapped-art]');
  const next = dialog.querySelector('[data-wrapped-next]');
  const previous = dialog.querySelector('[data-wrapped-previous]');
  const progress = dialog.querySelector('[data-wrapped-progress]');
  let generation = 0, userId = null, state = null, page = 0, expiryTimer = null;
  let returnFocus = null, previousOverflow = '', touchStart = null;
  const sharing = window.MexiWrappedShare?.create(dialog, () => stats.available(state));
  const dayLabel = ms => new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', year: 'numeric'
  }).format(new Date(ms));
  function close() { if (dialog.open) dialog.close(); }
  dialog.addEventListener('close', () => {
    document.body.style.overflow = previousOverflow;
    if (returnFocus?.isConnected && !returnFocus.hidden) returnFocus.focus();
  });
  function reset() {
    clearTimeout(expiryTimer);
    button.hidden = true;
    state = null;
    sharing?.clear();
    close();
    document.body.classList.remove('has-wrapped');
  }
  function setText(node, text) { node.textContent = text; }
  function render() {
    const recap = state.recap;
    dialog.dataset.page = String(page);
    art.replaceChildren();
    const rank = Number.isInteger(recap.rank) && recap.rank > 0 ? `Ranked #${recap.rank} for frequency.` : '';
    const slides = [
      ['YOUR YEAR, WRAPPED', `${recap.visits} visits.`, rank || 'Fresh cuts. Good times.'],
      ['YOUR RHYTHM', `Every ${Number((recap.averageDays / 7).toFixed(1))}\nweeks.`, 'Always looking sharp.']
    ];
    const slide = slides[page];
    setText(kicker, slide[0]); setText(title, slide[1]); setText(copy, slide[2]);
    setText(dialog.querySelector('[data-wrapped-period]'), `1 Jan – ${dayLabel(recap.asOf)}`);
    setText(dialog.querySelector('[data-wrapped-expiry]'), `Available until ${dayLabel(stats.timestampMillis(state.firstSeenAt) + stats.WEEK)}`);
    previous.disabled = page === 0;
    next.textContent = page === 1 ? '✓' : '→';
    next.setAttribute('aria-label', page === 1 ? 'Close Wrapped' : 'See your visit frequency');
    progress.setAttribute('aria-label', `Story ${page + 1} of 2`);
    [...progress.children].forEach((segment, index) => segment.classList.toggle('is-current', index <= page));
  }
  function open() {
    if (!stats.available(state)) { reset(); return; }
    page = 0; render();
    sharing?.prepare(state.recap);
    if (!dialog.open) {
      returnFocus = document.activeElement;
      previousOverflow = document.body.style.overflow;
      dialog.showModal();
      document.body.style.overflow = 'hidden';
      dialog.querySelector('[data-wrapped-close]').focus();
    }
  }
  function move(delta) {
    if (page + delta > 1) { close(); return; }
    page = Math.max(0, Math.min(1, page + delta)); render();
  }
  button.addEventListener('click', open);
  next.addEventListener('click', () => move(1));
  previous.addEventListener('click', () => move(-1));
  dialog.querySelector('[data-wrapped-close]').addEventListener('click', close);
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault(); move(event.key === 'ArrowRight' ? 1 : -1);
    }
  });
  dialog.addEventListener('touchstart', event => { touchStart = event.touches[0]; }, { passive: true });
  dialog.addEventListener('touchend', event => {
    if (!touchStart) return;
    const dx = event.changedTouches[0].clientX - touchStart.clientX;
    const dy = event.changedTouches[0].clientY - touchStart.clientY;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 1 : -1);
    touchStart = null;
  }, { passive: true });
  async function readRank(db, uid) {
    try {
      const entry = await db.collection('leaderboardPublic').doc(uid).get({ source: 'server' });
      const position = entry.exists ? entry.data().position : null;
      return Number.isInteger(position) && position > 0 ? position : null;
    } catch (_) { return null; }
  }
  async function load(user) {
    if (user?.uid === userId) return;
    userId = user?.uid || null;
    const token = ++generation;
    reset();
    if (!userId || Date.now() < stats.LAUNCH) return;
    const uid = userId;
    const db = window.authManager.db;
    const ref = db.collection('users').doc(uid);
    const current = () => token === generation && window.authManager.auth.currentUser?.uid === uid;
    try {
      let profile = await ref.get({ source: 'server' });
      if (!current() || !profile.exists) return;
      let saved = profile.data()[FIELD];
      let newlyCreated = false;
      if (!saved) {
        if (Date.now() >= stats.CAMPAIGN_END) return;
        const bookings = await db.collection('bookings').where('userId', '==', uid).get({ source: 'server' });
        if (!current()) return;
        const recap = stats.summarize(bookings.docs.map(doc => doc.data()));
        if (recap.visits < 2) return;
        recap.rank = await readRank(db, uid);
        if (!current()) return;
        newlyCreated = await db.runTransaction(async transaction => {
          const latest = await transaction.get(ref);
          if (!current() || !latest.exists || latest.data()[FIELD]) return false;
          transaction.update(ref, { [FIELD]: { firstSeenAt: firebase.firestore.FieldValue.serverTimestamp(), recap } });
          return true;
        });
        profile = await ref.get({ source: 'server' });
        saved = profile.data()?.[FIELD];
      }
      if (!current() || !stats.available(saved) || saved.recap?.visits < 2) return;
      // Older snapshots created before ranking was added can show the current rank.
      if (saved.recap.rank === undefined) {
        saved.recap.rank = await readRank(db, uid);
        if (!current()) return;
      }
      state = saved;
      button.hidden = false;
      document.body.classList.add('has-wrapped');
      expiryTimer = setTimeout(reset, stats.timestampMillis(state.firstSeenAt) + stats.WEEK - Date.now());
      if (newlyCreated) open();
    } catch (error) {
      // A recap failure must never interrupt booking or consume a local-only week.
      console.warn('MexiCuts Wrapped is unavailable. Try again on your next visit.', error.code || 'load-failed');
    }
  }
  window.addEventListener('mexicuts:auth-ready', event => load(event.detail));
  // Clear immediately at sign-out, even while profile work is still in flight.
  window.addEventListener('mexicuts:auth-changed', event => {
    if (event.detail?.uid !== userId) { userId = null; ++generation; reset(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state && !stats.available(state)) reset();
  });
})();
