// Admin Payment Management
console.log('💰 Admin-payments.js loaded');

// A single dialog owns its listeners. Repeated taps cannot stack confirmations.
let activeConfirm = null;
function customConfirm(title, message) {
  if (activeConfirm) return Promise.resolve(false);
  return new Promise(resolve => {
    const modal = document.getElementById('customConfirmModal');
    const ok = document.getElementById('confirmOk');
    const cancel = document.getElementById('confirmCancel');
    const previousFocus = document.activeElement;
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmMessage').textContent = message;
    modal.style.display = 'block';
    modal.style.zIndex = '2200';
    const finish = accepted => {
      modal.style.display = 'none'; ok.onclick = null; cancel.onclick = null;
      modal.removeEventListener('keydown', onKey); activeConfirm = null;
      previousFocus?.focus(); resolve(accepted);
    };
    const onKey = event => {
      if (event.key === 'Escape') finish(false);
      if (event.key === 'Tab') { event.preventDefault(); (document.activeElement === cancel ? ok : cancel).focus(); }
    };
    activeConfirm = finish;
    ok.onclick = () => finish(true); cancel.onclick = () => finish(false);
    modal.addEventListener('keydown', onKey); cancel.focus();
  });
}
function customAlert(title, message) {
  AdminActions.notify(title + ': ' + message, /Error|Invalid|❌/.test(title));
  return Promise.resolve();
}
const paymentCache = new Map();
let paymentLoadSequence = 0;
let sheetLoadSequence = 0;
async function paymentAuthHeaders() {
  const user = firebase.auth().currentUser;
  if (!user) throw new Error('Sign in as admin to manage payments.');
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` };
}
async function paymentRequest(url, body) {
  const response = await fetch(url, { method: 'POST', headers: await paymentAuthHeaders(), body: JSON.stringify(body) });
  const text = await response.text();
  let data; try { data = JSON.parse(text); } catch { data = {}; }
  if (!response.ok || data.success === false) throw new Error(data.message || text || 'The request failed. Please try again.');
  return data;
}
function paymentRows(id) { return AdminActions.rows('data-payment-id', id); }
function updatePaymentRow(id, changes) {
  const payment = paymentCache.get(id);
  if (!payment) return;
  Object.assign(payment, changes);
  paymentRows(id).forEach(row => { row.outerHTML = renderPayment(payment); });
}
function removePaymentRow(id) {
  paymentCache.delete(id);
  AdminActions.removeRows('data-payment-id', id, 'pendingPaymentsList', 'No outstanding booking payments');
  const count = document.getElementById('pendingPaymentsCount');
  if (count) count.textContent = paymentCache.size;
}
function runPayment(id, label, task) {
  return AdminActions.run('payment:' + id, paymentRows(id), label, async () => {
    paymentLoadSequence++;
    try { return await task(); } finally { paymentLoadSequence++; }
  });
}

// Load pending payments
async function loadPendingPayments() {
  const paymentsList = document.getElementById('pendingPaymentsList');
  
  if (!paymentsList) {
    console.log('Payments list container not found');
    return;
  }

  // Check if db is available
  if (!window.db) {
    console.error('Database not initialized yet');
    setTimeout(loadPendingPayments, 1000);
    return;
  }

  if (AdminActions.hasPending('payment:')) return;
  const sequence = ++paymentLoadSequence;
  if (!paymentCache.size) AdminActions.loading(paymentsList, 'Loading payments…');
  try {
    console.log('💰 Loading pending payments...');

    // Outstanding payments remain visible regardless of age.
    const bookingsSnapshot = await window.db.collection('bookings').get();

    if (sequence !== paymentLoadSequence) return;
    paymentCache.clear();
    let html = '';
    const pendingPayments = [];
    const now = new Date();

    const parseTimeSlot = (ts) => {
      if (!ts || typeof ts !== 'string') return null;
      const m = ts.match(/^(\d{4}-\d{2}-\d{2}) (\d{1,2}):(\d{2}) (AM|PM)$/);
      if (!m) return null;
      let hour = parseInt(m[2], 10);
      if (m[4] === 'PM' && hour !== 12) hour += 12;
      if (m[4] === 'AM' && hour === 12) hour = 0;
      return new Date(`${m[1]}T${String(hour).padStart(2, '0')}:${m[3]}:00+10:00`);
    };

    bookingsSnapshot.forEach(doc => {
      const data = doc.data();
      const status = data.status || 'approved';
      if (status !== 'approved' || data.attendanceStatus === 'no-show') return;
      const apptDate = parseTimeSlot(data.timeSlot);
      if (!apptDate) return;
      if (apptDate > now) return; // Brisbane appointments that have already happened

      const fullySettled =
        data.paymentStatus === 'paid' &&
        data.paymentMethod &&
        data.paymentMethod !== 'pending';
      if (fullySettled) return;
      pendingPayments.push({ id: doc.id, ...data });
    });

    if (pendingPayments.length === 0) {
      paymentsList.innerHTML = `
        <div class="empty-state">
          <svg class="empty-state__icon"><use href="#i-check"/></svg>
          <div class="empty-state__title">No outstanding booking payments</div>
          <div class="empty-state__hint">No outstanding payments found in booking records. Check sheet reconciliation below for any separate entries.</div>
        </div>
      `;
      const countElement = document.getElementById('pendingPaymentsCount');
      if (countElement) countElement.textContent = '0';
      return;
    }

    pendingPayments.sort((a, b) => parseTimeSlot(b.timeSlot) - parseTimeSlot(a.timeSlot));

    pendingPayments.forEach(payment => paymentCache.set(payment.id, payment));
    html = pendingPayments.map(renderPayment).join('');

    paymentsList.innerHTML = html;

    const countElement = document.getElementById('pendingPaymentsCount');
    if (countElement) countElement.textContent = pendingPayments.length;

  } catch (error) {
    console.error('Error loading pending payments:', error);
    paymentsList.innerHTML = `
      <div class="empty-state">
        <svg class="empty-state__icon"><use href="#i-info"/></svg>
        <div class="empty-state__title">Couldn't load payments</div>
        <div class="empty-state__hint">Please refresh and try again.</div>
      </div>
    `;
  }
}

function renderPayment(payment) {
      const hasPaymentMethod = payment.paymentMethod && payment.paymentMethod !== 'pending';
      const displayPrice = payment.price || 20;
      const service = payment.service || 'Haircut';
      const methodLabel = payment.paymentMethod === 'cash' ? 'Cash' : payment.paymentMethod === 'card' ? 'Card' : '';
      const variantClass = hasPaymentMethod ? 'list-card--success' : 'list-card--urgent';
      const badgeClass = hasPaymentMethod ? 'badge--success' : 'badge--warning';
      const badgeLabel = hasPaymentMethod ? 'Method set' : 'Pending';

      return `
        <div class="list-card ${variantClass}" data-payment-id="${payment.id}">
          <div class="list-card__row">
            <div style="flex:1; min-width:0;">
              <div class="list-card__title">
                ${(payment.name || 'Unknown').replace(/</g,'&lt;')}
                <span class="badge ${badgeClass}">${badgeLabel}</span>
              </div>
              <div class="list-card__meta">
                <div class="list-card__meta-row"><svg><use href="#i-calendar"/></svg>${payment.timeSlot || '—'}</div>
                <div class="list-card__meta-row"><svg><use href="#i-phone"/></svg>${payment.phone || '—'}</div>
                <div class="list-card__meta-row"><svg><use href="#i-scissors"/></svg>${service}</div>
                <div class="list-card__meta-row" style="align-items:center;">
                  <svg><use href="#i-dollar"/></svg>
                  <span style="display:inline-flex; align-items:center; gap:6px;">
                    $
                    <input type="number"
                           id="price-${payment.id}"
                           value="${displayPrice}"
                           min="1"
                           style="width:64px; padding:6px 8px; border-radius:6px; border:1px solid var(--border); background: var(--surface-input); color: var(--text); font-size: var(--text-sm);"
                           oninput="AdminActions.status(this.closest('[data-payment-id]'), 'Price changed. Save it or choose a payment action.')"
                           aria-label="Edit price for ${(payment.name || 'booking').replace(/"/g,'&quot;')}">
                    <button class="btn btn-ghost btn-sm" type="button" onclick="updateBookingPrice('${payment.id}', document.getElementById('price-${payment.id}').value)">Save price</button>
                  </span>
                </div>
                ${hasPaymentMethod ? `<div class="list-card__meta-row text-success" style="font-weight:600;"><svg><use href="#i-check"/></svg>Method: ${methodLabel}</div>` : ''}
              </div>
            </div>
          </div>

          <div style="display:flex; justify-content:flex-end; margin-top: var(--space-2);">
            <button class="btn btn-ghost btn-sm" type="button" onclick="deleteBookingPayment('${payment.id}', '${(payment.name || '').replace(/'/g,"\\'")}')">
              <svg class="btn-icon"><use href="#i-trash"/></svg>Delete
            </button>
          </div>

          <button class="btn btn-secondary btn-block" type="button" onclick="AdminPresentation.toggleNoShow('${payment.id}', this)">${payment.attendanceStatus === 'no-show' ? 'Undo no-show' : 'Mark no-show'}</button>
          ${!hasPaymentMethod ? `
            <div class="text-tertiary" style="font-size: var(--text-sm); margin-top: var(--space-3); margin-bottom: var(--space-2);">Step 1 · Select payment method</div>
            <div class="btn-row">
              <button class="btn btn-secondary" type="button" onclick="setPaymentMethod('${payment.id}', 'cash')">
                <svg class="btn-icon"><use href="#i-cash"/></svg>
                Cash
              </button>
              <button class="btn btn-success" type="button" onclick="setPaymentMethod('${payment.id}', 'card')">
                <svg class="btn-icon"><use href="#i-credit-card"/></svg>
                Card
              </button>
            </div>
          ` : `
            <div class="text-tertiary" style="font-size: var(--text-sm); margin-top: var(--space-3); margin-bottom: var(--space-2);">Step 2 · Mark paid when received</div>
            <button class="btn btn-success btn-block" type="button" onclick="confirmPaymentReceived('${payment.id}')">
              <svg class="btn-icon"><use href="#i-check"/></svg>
              Mark as paid
            </button>
            <button class="btn btn-ghost btn-block btn-sm" type="button" style="margin-top: var(--space-2);" onclick="changePaymentMethod('${payment.id}')">
              Change method
            </button>
          `}
        </div>
      `;
}

async function saveEditedPaymentPrice(id) {
  const input = document.getElementById('price-' + id);
  if (!input) return;
  const price = Number(input.value);
  if (!Number.isFinite(price) || price <= 0) throw new Error('Enter a price greater than $0.');
  const cached = paymentCache.get(id);
  if (cached && Number(cached.price || 20) !== price) {
    await window.db.collection('bookings').doc(id).update({ price });
    cached.price = price;
  }
}

// Keep one request per row in flight and show feedback before awaiting the network.
async function setPaymentMethod(bookingId, method) {
  return runPayment(bookingId, 'Saving payment method…', async () => {
    await saveEditedPaymentPrice(bookingId);
    await window.db.collection('bookings').doc(bookingId).update({ paymentMethod: method });
    await paymentRequest('https://updatepaymentstatus-tktzr4t4nq-uc.a.run.app', { bookingId, paymentMethod: method, methodOnly: true });
    updatePaymentRow(bookingId, { paymentMethod: method });
    AdminActions.notify('Method saved. Mark as paid when payment is received.');
  });
}
async function confirmPaymentReceived(bookingId) {
  return runPayment(bookingId, 'Waiting for confirmation…', async () => {
    if (!await customConfirm('Confirm payment', 'Confirm that payment has been received?')) { paymentRows(bookingId).forEach(row => AdminActions.status(row, 'Payment not changed.')); return; }
    paymentRows(bookingId).forEach(row => AdminActions.status(row, 'Confirming payment…'));
    await saveEditedPaymentPrice(bookingId);
    const booking = paymentCache.get(bookingId);
    if (!booking || !['cash', 'card'].includes(booking.paymentMethod)) throw new Error('Choose a payment method first.');
    await paymentRequest('https://updatepaymentstatus-tktzr4t4nq-uc.a.run.app', { bookingId, paymentMethod: booking.paymentMethod, paymentDate: new Date().toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'long', year: 'numeric' }), methodOnly: false });
    removePaymentRow(bookingId);
    AdminActions.notify('Payment confirmed.');
  });
}
async function changePaymentMethod(bookingId) {
  return runPayment(bookingId, 'Waiting for confirmation…', async () => {
    if (!await customConfirm('Reset method', 'Reset payment method?')) { paymentRows(bookingId).forEach(row => AdminActions.status(row, 'Payment method not changed.')); return; }
    paymentRows(bookingId).forEach(row => AdminActions.status(row, 'Resetting payment method…'));
    await window.db.collection('bookings').doc(bookingId).update({ paymentMethod: 'pending' });
    updatePaymentRow(bookingId, { paymentMethod: 'pending' });
    AdminActions.notify('Choose a new payment method.');
  });
}

// Helper function to get month name
function getMonthName(monthNumber) {
  const months = ['January', 'February', 'March', 'April', 'May', 'June',
                  'July', 'August', 'September', 'October', 'November', 'December'];
  return months[monthNumber];
}

// Initialize when DOM loads
document.addEventListener('DOMContentLoaded', () => {
  console.log('💰 Payment management initializing...');
  
  // Wait for database
  const checkDatabase = () => {
    if (window.db) {
      console.log('✅ Database ready, loading payments...');
      loadPendingPayments();
    } else {
      setTimeout(checkDatabase, 500);
    }
  };
  
  setTimeout(checkDatabase, 500);

  // Sheet-driven fallback: rows in Google Sheets that have no matching
  // Firestore booking. Loaded independently of Firestore readiness.
  loadUnmatchedSheetRows();
});

// ── Unmatched sheet rows (no Firestore counterpart) ────────────────────────
const LIST_SHEET_URL = 'https://us-central1-mexicuts-booking.cloudfunctions.net/listSheetUnsettledRows';
const CONFIRM_SHEET_ROW_URL = 'https://us-central1-mexicuts-booking.cloudfunctions.net/confirmSheetRow';
const DELETE_SHEET_ROW_URL = 'https://us-central1-mexicuts-booking.cloudfunctions.net/deletePaymentSheetRow';
const DELETE_PAYMENT_BOOKING_URL = 'https://us-central1-mexicuts-booking.cloudfunctions.net/deletePaymentBooking';

async function deleteSheetRowAction(rowIndex, name) {
  const container = document.getElementById('unmatchedSheetRowsList');
  return AdminActions.run('sheetRows', [container], 'Waiting for confirmation…', async () => {
    if (!await customConfirm('Delete row', `Delete the sheet row for "${name || 'this customer'}"? This cannot be undone.`)) { AdminActions.status(container, 'Row not deleted.'); return; }
    sheetLoadSequence++;
    AdminActions.status(container, 'Deleting sheet row…');
    await paymentRequest(DELETE_SHEET_ROW_URL, { rowIndex });
    AdminActions.notify('Sheet row deleted.');
    await loadUnmatchedSheetRows();
  });
}

async function deleteBookingPayment(bookingId, name) {
  if (AdminActions.isPending('sheetRows')) { AdminActions.notify('Please wait for the current sheet update to finish.'); return; }
  return AdminActions.run('sheetRows', [document.getElementById('unmatchedSheetRowsList')], 'Updating sheet…', () => runPayment(bookingId, 'Waiting for confirmation…', async () => {
    if (!await customConfirm('Delete booking', `Delete "${name || 'this booking'}" and remove its sheet row? This cannot be undone.`)) { paymentRows(bookingId).forEach(row => AdminActions.status(row, 'Booking not deleted.')); return; }
    paymentRows(bookingId).forEach(row => AdminActions.status(row, 'Deleting booking and sheet row…'));
    sheetLoadSequence++;
    await paymentRequest(DELETE_PAYMENT_BOOKING_URL, { bookingId });
    removePaymentRow(bookingId);
    window.syncAdminBooking?.(bookingId, null);
    AdminActions.notify('Booking deleted.');
    await loadUnmatchedSheetRows();
  }));
}

// Legacy payment rows have no booking ID: only a unique name/day pair can match.
function reconcilePaymentRows(rows, bookings) {
  const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
  const nameKey = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const dayKey = value => {
    const text = String(value || '').trim();
    const iso = text.match(/^(\d{4}-\d{2}-\d{2})(?: |$)/);
    if (iso) return iso[1];
    const parts = text.toLowerCase().match(/^(\d{1,2}) ([a-z]+) (\d{4})$/);
    if (!parts || !months.includes(parts[2])) return null;
    const date = `${parts[3]}-${String(months.indexOf(parts[2]) + 1).padStart(2,'0')}-${parts[1].padStart(2,'0')}`;
    const parsed = new Date(date + 'T00:00:00Z');
    return !isNaN(parsed) && parsed.toISOString().slice(0,10) === date ? date : null;
  };
  const key = (name, date) => nameKey(name) && dayKey(date) ? `${nameKey(name)}|${dayKey(date)}` : null;
  return rows.map(row => {
    const identity = key(row.who, row.whenCut);
    if (!identity) return {...row, matchStatus:'review', reason:'Date or customer name could not be matched.'};
    const matches = bookings.filter(b => key(b.name, b.timeSlot) === identity);
    if (!matches.length) return {...row, matchStatus:'missing'};
    const duplicates = rows.filter(r => key(r.who, r.whenCut) === identity);
    if (matches.length !== 1 || duplicates.length !== 1) return {...row, matchStatus:'review', reason:'Multiple rows or bookings share this customer and date. Check before recording payment.'};
    const booking = matches[0];
    if (booking.attendanceStatus === 'no-show') return {...row, matchStatus:'no-show'};
    if (booking.paymentStatus === 'paid' || (booking.status || 'approved') !== 'approved') return {...row, matchStatus:'review', reason:'A booking exists, but its payment or booking status differs from the sheet.'};
    const amount = Number(String(row.amount).replace(/[$,\s]/g,''));
    if (!Number.isFinite(amount) || amount !== Number(booking.price ?? 20)) return {...row, matchStatus:'review', reason:'A booking exists, but the amounts differ. Check before recording payment.'};
    return {...row, matchStatus:'matched'};
  });
}

async function loadUnmatchedSheetRows() {
  const container = document.getElementById('unmatchedSheetRowsList');
  if (!container) return;

  const sequence = ++sheetLoadSequence;
  try {
    const res = await fetch(LIST_SHEET_URL, { headers: await paymentAuthHeaders() });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Failed to load sheet rows');

    if (sequence !== sheetLoadSequence) return;
    // Fail closed if booking lookup fails; never label unverified rows as missing.
    const snapshot = await window.db.collection('bookings').get();
    if (sequence !== sheetLoadSequence) return;
    const bookings = [];
    snapshot.forEach(doc => bookings.push({id: doc.id, ...doc.data()}));
    const rows = reconcilePaymentRows(Array.isArray(data.rows) ? data.rows : [], bookings)
      .filter(row => !['matched', 'no-show'].includes(row.matchStatus));
    if (rows.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <svg class="empty-state__icon"><use href="#i-check"/></svg>
          <div class="empty-state__title">No unmatched sheet rows</div>
          <div class="empty-state__hint">No separate sheet payments need attention.</div>
        </div>
      `;
      return;
    }

    let html = '';
    rows.forEach(row => {
      const safeName = (row.who || 'Unknown').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
      const safeDate = String(row.whenCut || 'Unknown date').replace(/&/g, '&amp;').replace(/</g, '&lt;');
      if (row.matchStatus === 'review') {
        html += `<div class="list-card"><div class="list-card__title">${safeName} <span class="badge badge--warning">Needs review</span></div><div class="list-card__meta">${safeDate}</div><p>${row.reason}</p></div>`;
        return;
      }
      const amountNumber = parseFloat(String(row.amount || '20').replace(/[^0-9.]/g, '')) || 20;
      html += `
        <div class="list-card list-card--urgent" data-row-index="${row.rowIndex}">
          <div class="list-card__row">
            <div style="flex:1; min-width:0;">
              <div class="list-card__title">
                ${safeName}
                <span class="badge badge--warning">No matching booking</span>
              </div>
              <div class="list-card__meta">
                <div class="list-card__meta-row"><svg><use href="#i-calendar"/></svg>${row.whenCut || '—'}</div>
                <div class="list-card__meta-row" style="align-items:center;">
                  <svg><use href="#i-dollar"/></svg>
                  <span style="display:inline-flex; align-items:center; gap:6px;">
                    $
                    <input type="number"
                           id="sheet-amount-${row.rowIndex}"
                           value="${amountNumber}"
                           min="1"
                           style="width:64px; padding:6px 8px; border-radius:6px; border:1px solid var(--border); background: var(--surface-input); color: var(--text); font-size: var(--text-sm);"
                           aria-label="Amount for ${safeName}">
                    <span class="text-tertiary" style="font-size: 11px;">editable</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
          <div class="text-tertiary" style="font-size: var(--text-sm); margin-top: var(--space-3); margin-bottom: var(--space-2);">Confirm payment</div>
          <div class="btn-group">
            <button class="btn btn-secondary" type="button" onclick="confirmSheetRowAction(${row.rowIndex}, 'cash')">
              <svg class="btn-icon"><use href="#i-cash"/></svg>Cash
            </button>
            <button class="btn btn-success" type="button" onclick="confirmSheetRowAction(${row.rowIndex}, 'card')">
              <svg class="btn-icon"><use href="#i-credit-card"/></svg>Card
            </button>
          </div>
          <button class="btn btn-ghost btn-block btn-sm" type="button" style="margin-top: var(--space-2);" onclick="deleteSheetRowAction(${row.rowIndex}, '${safeName.replace(/'/g,"\\'")}')">
            <svg class="btn-icon"><use href="#i-trash"/></svg>Delete row
          </button>
        </div>
      `;
    });
    container.innerHTML = html;
  } catch (err) {
    console.error('Error loading unmatched sheet rows:', err);
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state__title">Couldn't load sheet rows</div>
        <div class="empty-state__hint">${err.message}</div>
      </div>
    `;
  }
}

async function confirmSheetRowAction(rowIndex, paymentMethod) {
  const container = document.getElementById('unmatchedSheetRowsList');
  const amount = Number(document.getElementById(`sheet-amount-${rowIndex}`)?.value);
  if (!Number.isFinite(amount) || amount <= 0) { AdminActions.notify('Enter a price greater than $0.', true); return; }
  return AdminActions.run('sheetRows', [container], 'Waiting for confirmation…', async () => {
    if (!await customConfirm('Confirm payment', `Mark this row as paid by ${paymentMethod} for $${amount}?`)) { AdminActions.status(container, 'Payment not changed.'); return; }
    sheetLoadSequence++;
    AdminActions.status(container, 'Confirming sheet payment…');
    await paymentRequest(CONFIRM_SHEET_ROW_URL, { rowIndex, paymentMethod, amount, paymentDate: new Date().toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'long', year: 'numeric' }) });
    AdminActions.notify('Sheet payment confirmed.');
    await loadUnmatchedSheetRows();
  });
}

// Test payment sheet auto-add
async function testPaymentSheetAdd() {
  const bookingIdInput = document.getElementById('testBookingId');
  const bookingId = bookingIdInput.value.trim();
  const resultDiv = document.getElementById('testResult');
  
  const setResult = (state, html) => {
    resultDiv.style.display = 'block';
    resultDiv.innerHTML = html;
    if (state === 'error') {
      resultDiv.style.background = 'var(--danger-soft)';
      resultDiv.style.border = '1px solid rgba(239,68,68,0.4)';
      resultDiv.style.color = 'var(--danger)';
    } else if (state === 'success') {
      resultDiv.style.background = 'var(--success-soft)';
      resultDiv.style.border = '1px solid rgba(34,197,94,0.4)';
      resultDiv.style.color = 'var(--success)';
    } else {
      resultDiv.style.background = 'var(--surface-2)';
      resultDiv.style.border = '1px solid var(--border)';
      resultDiv.style.color = 'var(--text-secondary)';
    }
  };

  if (!bookingId) {
    setResult('error', 'Please enter a booking ID first.');
    return;
  }

  setResult('loading', 'Testing… this may take a few seconds.');

  try {
    const response = await fetch(`https://testpaymentsheetadd-tktzr4t4nq-uc.a.run.app?bookingId=${encodeURIComponent(bookingId)}`, { headers: await paymentAuthHeaders() });
    const text = await response.text();

    if (response.ok) {
      setResult('success', `${text}<br><br><strong>Now check:</strong><br>• Your Google Sheet for the new row<br>• Your email inbox for the notification<br>• The Payments list above for the pending row`);
      setTimeout(() => loadPendingPayments(), 2000);
    } else {
      setResult('error', text);
    }
  } catch (error) {
    setResult('error', `Error: ${error.message}`);
  }
}

// Update the price for a booking directly from the payments page
async function updateBookingPrice(bookingId, newPrice) {
  const price = Number(newPrice);
  if (!Number.isFinite(price) || price <= 0) { AdminActions.notify('Enter a price greater than $0.', true); return; }
  return runPayment(bookingId, 'Saving price…', async () => {
    await window.db.collection('bookings').doc(bookingId).update({ price });
    const cached = paymentCache.get(bookingId); if (cached) cached.price = price;
    paymentRows(bookingId).forEach(row => AdminActions.status(row, 'Price saved.'));
  });
}

// Export functions
window.loadPendingPayments = loadPendingPayments;
window.setPaymentMethod = setPaymentMethod;
window.confirmPaymentReceived = confirmPaymentReceived;
window.changePaymentMethod = changePaymentMethod;
window.testPaymentSheetAdd = testPaymentSheetAdd;
window.updateBookingPrice = updateBookingPrice;
window.loadUnmatchedSheetRows = loadUnmatchedSheetRows;
window.confirmSheetRowAction = confirmSheetRowAction;
window.deleteSheetRowAction = deleteSheetRowAction;
window.deleteBookingPayment = deleteBookingPayment;

