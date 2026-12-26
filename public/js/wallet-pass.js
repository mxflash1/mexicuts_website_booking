'use strict';

(function initializeLoyaltyCard() {
  const section = document.getElementById('walletPassSection');
  const button = document.getElementById('downloadWalletPassBtn');
  const status = document.getElementById('walletPassStatus');
  if (!section || !button || !status) return;
  const badge = '<img src="/images/add-to-apple-wallet.svg" alt="Add to Apple Wallet" width="168" height="54">';
  let unsubscribe, generation = 0, currentUser = null, enabled = false, installed = false, promptKey = '';
  let pendingInstallation = false, pollTimer, polls = 0, checkingGeneration = null;
  const dismissed = new Set();
  const dialog = document.createElement('dialog');
  dialog.className = 'wallet-invitation';
  dialog.setAttribute('aria-labelledby', 'walletInvitationTitle');
  dialog.setAttribute('aria-describedby', 'walletInvitationDescription');
  dialog.innerHTML = `<form method="dialog"><div class="wallet-invitation__colours" aria-hidden="true"><i></i><i></i><i></i></div><img class="wallet-invitation__brand" src="/images/logo_open.png" alt="Mexi Cuts" width="140" height="140"><p class="wallet-invitation__eyebrow">THE MEXICUTS LOYALTY CARD</p><span class="wallet-invitation__check" aria-hidden="true" hidden>✓</span><h2 id="walletInvitationTitle">YOUR NEXT CUT.<br>IN YOUR POCKET.</h2><p id="walletInvitationDescription">Appointment reminders and updates from Matias, all in Wallet.</p><button type="button" class="wallet-badge-button" data-wallet-add>${badge}</button><button type="button" class="wallet-invitation__check-status" data-wallet-check hidden>Check installation</button><button type="submit" class="wallet-invitation__later" data-wallet-close>Not now</button><p role="status" aria-live="polite" data-wallet-status></p></form>`;
  document.body.appendChild(dialog);
  const add = dialog.querySelector('[data-wallet-add]');
  const check = dialog.querySelector('[data-wallet-check]');
  const close = dialog.querySelector('[data-wallet-close]');
  const popupStatus = dialog.querySelector('[data-wallet-status]');
  function stopPolling() { clearTimeout(pollTimer); pollTimer = undefined; }
  function rememberDismissal() {
    if (!promptKey) return;
    dismissed.add(promptKey);
    try { sessionStorage.setItem(promptKey, '1'); } catch {}
  }
  dialog.addEventListener('close', () => { rememberDismissal(); stopPolling(); });
  function wasDismissed() {
    try { return dismissed.has(promptKey) || sessionStorage.getItem(promptKey) === '1'; }
    catch { return dismissed.has(promptKey); }
  }
  function render() {
    dialog.dataset.state = installed ? 'done' : pendingInstallation ? 'waiting' : 'invite';
    dialog.querySelector('#walletInvitationTitle').innerHTML = installed ? 'YOU’RE IN.' : 'YOUR NEXT CUT.<br>IN YOUR POCKET.';
    dialog.querySelector('#walletInvitationDescription').textContent = installed ? 'Your MexiCuts loyalty card is in Apple Wallet. See you at your next cut.' : 'Appointment reminders and updates from Matias, all in Wallet.';
    dialog.querySelector('.wallet-invitation__check').hidden = !installed;
    add.hidden = installed;
    check.hidden = installed || !pendingInstallation;
    close.textContent = installed ? 'Done' : pendingInstallation ? 'Close' : 'Not now';
    button.classList.toggle('wallet-badge-button', !installed);
    if (installed) {
      button.textContent = '✓ Added to Apple Wallet · View status';
      status.textContent = popupStatus.textContent = 'Added to Apple Wallet.';
    } else button.innerHTML = badge;
  }
  function hide() {
    stopPolling(); pendingInstallation = false; installed = false;
    section.hidden = true; enabled = false;
    if (dialog.open) dialog.close();
  }
  async function endpoint(query = '') {
    const token = await currentUser.getIdToken();
    return fetch(`https://us-central1-${firebase.app().options.projectId}.cloudfunctions.net/downloadWalletPass${query}`, { headers: { Authorization: `Bearer ${token}` } });
  }
  function schedulePoll() {
    stopPolling();
    if (!pendingInstallation || !enabled || installed || !dialog.open || document.hidden) return;
    if (polls >= 60) {
      status.textContent = popupStatus.textContent = 'Still waiting for Wallet. Finish adding your card, then tap Check installation.';
      return;
    }
    pollTimer = setTimeout(() => { polls++; refreshStatus(false); }, 2000);
  }
  async function refreshStatus(mayOpen = false) {
    if (!currentUser || !enabled || checkingGeneration === generation) return;
    const request = generation;
    checkingGeneration = request;
    try {
      const response = await endpoint('?status=1');
      if (!response.ok) throw Error('Could not check Wallet yet. Tap Check installation to try again.');
      const state = await response.json();
      if (request !== generation) return;
      if (!state.enabled) { hide(); return; }
      installed = state.installed === true;
      if (installed) { pendingInstallation = false; stopPolling(); rememberDismissal(); }
      render();
      if (mayOpen && !installed && !wasDismissed() && !dialog.open) dialog.showModal();
    } catch (error) {
      if (request === generation) status.textContent = popupStatus.textContent = error.message;
    } finally {
      if (checkingGeneration === request) checkingGeneration = null;
      if (request === generation) schedulePoll();
    }
  }
  async function download() {
    if (!currentUser || !enabled) return;
    if (installed) { render(); dialog.showModal(); return; }
    const request = generation;
    button.disabled = add.disabled = true;
    status.textContent = popupStatus.textContent = 'Preparing your loyalty card…';
    try {
      const response = await endpoint('?prepare=1');
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw Error(body.error || 'Could not prepare your card. Try again.');
      }
      const { token } = await response.json();
      if (request !== generation || !enabled) return;
      if (typeof token !== 'string' || !token) throw Error('Could not prepare your card. Try again.');
      // Navigate to the real HTTPS response so iOS receives the pass MIME type.
      // Blob downloads can be displayed as raw ZIP text by in-app browsers.
      window.location.assign(`https://us-central1-${firebase.app().options.projectId}.cloudfunctions.net/downloadWalletPass?ticket=${encodeURIComponent(token)}`);
      pendingInstallation = true; polls = 0;
      status.textContent = popupStatus.textContent = 'Tap Add in Apple Wallet. If it doesn’t open, open mexicuts.au in Safari, sign in and try again.';
      if (!dialog.open) dialog.showModal();
      render(); rememberDismissal(); schedulePoll();
    } catch (error) {
      if (request === generation) status.textContent = popupStatus.textContent = error.message;
    } finally {
      if (request === generation) button.disabled = add.disabled = false;
    }
  }
  button.addEventListener('click', download);
  add.addEventListener('click', download);
  check.addEventListener('click', () => { polls = 0; refreshStatus(false); });
  function resume() { if (!document.hidden && enabled) refreshStatus(false); }
  window.addEventListener('focus', resume);
  window.addEventListener('pageshow', resume);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopPolling(); else resume(); });
  function start() {
    if (typeof firebase === 'undefined' || !firebase.apps?.length) return setTimeout(start, 100);
    firebase.auth().onAuthStateChanged(user => {
      generation++;
      if (unsubscribe) unsubscribe();
      hide(); currentUser = user; promptKey = ''; status.textContent = popupStatus.textContent = ''; button.disabled = add.disabled = false;
      if (!user) return;
      unsubscribe = firebase.firestore().collection('walletEnrollments').doc(user.uid).onSnapshot(async snapshot => {
        generation++;
        const enrollment = snapshot.data() || {};
        if (enrollment.enabled !== true) { hide(); return; }
        enabled = true; section.hidden = false;
        promptKey = `mexicuts-wallet-invite:${user.uid}:${enrollment.promptVersion || 0}`;
        await refreshStatus(true);
      }, () => { generation++; hide(); });
    });
  }
  start();
})();
