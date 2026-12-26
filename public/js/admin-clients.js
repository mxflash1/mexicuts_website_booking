// Admin Clients Management
console.log('👥 Admin-clients.js loaded');

let allClients = [];
let clientDetailsRequest = 0;
let clientEditRequest = 0;
function clientLoadingModal(id, closeFunction, message) {
  document.getElementById(id)?.remove();
  document.body.insertAdjacentHTML('beforeend', `<div id="${id}" class="modal" style="display:block" role="dialog" aria-modal="true" aria-label="${message}"><div class="modal-content"><button type="button" class="btn btn-ghost" onclick="${closeFunction}()">Close</button><div class="loading-state" role="status"><span class="loading-state__spinner" aria-hidden="true"></span>${message}</div></div></div>`);
}


// A phone entered at signup isn't verified. Only an admin may grant access.
function clientPhones(phone) {
  const local = String(phone || '').replace(/\D/g, '').replace(/^61/, '0');
  if (!/^0\d{9}$/.test(local)) return [];
  return [...new Set([phone, local, '61' + local.slice(1), '+61' + local.slice(1)])];
}

function guestMatch(client, booking) {
  const name = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return !booking.userId && clientPhones(client.phone).includes(booking.phone)
    && !!name(client.name) && name(client.name) === name(booking.name);
}

async function clientBookings(client) {
  const bookings = window.db.collection('bookings');
  const phones = clientPhones(client.phone);
  const [owned, candidates] = await Promise.all([
    bookings.where('userId', '==', client.id).get(),
    phones.length ? window.db.collection('bookings').where('phone', 'in', phones).get() : { docs: [] }
  ]);
  const guests = candidates.docs.filter(doc => guestMatch(client, doc.data()));
  return { owned: owned.docs, guests };
}

function bookingSummary(client) {
  return client.bookingCount + ' booking' + (client.bookingCount === 1 ? '' : 's')
    + (client.guestCount ? ' · ' + client.guestCount + ' unlinked' : '');
}

function updateClientCounts(id, total, guests) {
  const cached = allClients.find(c => c.id === id);
  const counts = { bookingCount: total, guestCount: guests };
  if (cached) Object.assign(cached, counts);
  AdminActions.rows('data-client-id', id).forEach(row => {
    const summary = row.querySelector('[data-booking-summary]');
    if (summary) summary.textContent = bookingSummary(counts);
    const link = row.querySelector('[data-link-guests]');
    if (link) {
      link.hidden = !guests || cached?.accountStatus !== 'approved';
      link.style.display = link.hidden ? 'none' : '';
    }
  });
}

async function approveWithBookings(id, linkOnly) {
  const ref = window.db.collection('users').doc(id);
  const profile = await ref.get();
  if (!profile.exists) throw new Error('Client no longer exists.');
  const client = { ...profile.data(), id };
  const { owned, guests } = await clientBookings(client);
  const link = guests.length && window.confirm(
    `Have you verified that ${client.name} controls ${client.phone}?\n\nLink ${guests.length} matching guest booking(s) to this account? This grants access to appointment details, cancellation and rescheduling.\n\n` +
    (linkOnly ? 'Cancel leaves bookings unchanged.' : 'Cancel approves the account without linking bookings.'));
  if (linkOnly && !link) return false;
  const count = owned.length + (link ? guests.length : 0);
  await window.db.runTransaction(async tx => {
    const current = await tx.get(ref);
    if (!current.exists || current.data().phone !== client.phone || current.data().name !== client.name ||
        (linkOnly && current.data().accountStatus !== 'approved')) {
      throw new Error('Client changed. Refresh before linking.');
    }
    if (link) {
      const fresh = await Promise.all(guests.map(doc => tx.get(doc.ref)));
      if (fresh.some(doc => !doc.exists || !guestMatch(client, doc.data()))) {
        throw new Error('Bookings changed. Refresh before linking.');
      }
      guests.forEach(doc => tx.update(doc.ref, { userId: id, linkedAt: firebase.firestore.FieldValue.serverTimestamp() }));
    }
    tx.update(ref, { accountStatus: 'approved', bookingCount: count });
  });
  return { total: owned.length + guests.length, guests: link ? 0 : guests.length };
}

// Load clients from Firestore
async function loadClients() {
  const clientsList = document.getElementById('clientsList');
  const totalCount = document.getElementById('totalClientsCount');
  const newThisWeek = document.getElementById('newThisWeek');

  // Check if db is available
  if (!window.db) {
    console.error('Database not initialized yet');
    clientsList.innerHTML = `
      <div class="loading-state"><span class="loading-state__spinner" aria-hidden="true"></span> Connecting…</div>
    `;
    // Retry after 1 second
    setTimeout(loadClients, 1000);
    return;
  }

  try {
    console.log('📋 Loading clients from Firestore...');
    if (AdminActions.hasPending('client:')) return;
    const loadVersion = AdminActions.version('clients');
    const [usersSnapshot, bookings] = await Promise.all([
      window.db.collection('users').get(), window.db.collection('bookings').get()
    ]);
    const owned = new Map(), guests = new Map();
    bookings.forEach(doc => {
      const b = doc.data();
      if (b.userId) owned.set(b.userId, (owned.get(b.userId) || 0) + 1);
      else if (b.phone) {
        if (!guests.has(b.phone)) guests.set(b.phone, []);
        guests.get(b.phone).push(b);
      }
    });
    
    if (loadVersion !== AdminActions.version('clients')) return;
    allClients = [];
    usersSnapshot.forEach(doc => {
      const client = { ...doc.data(), id: doc.id };
      client.guestCount = clientPhones(client.phone).flatMap(phone => guests.get(phone) || [])
        .filter(b => guestMatch(client, b)).length;
      client.bookingCount = (owned.get(doc.id) || 0) + client.guestCount;
      allClients.push(client);
    });

    // Sort by creation date (newest first)
    allClients.sort((a, b) => {
      const timeA = a.createdAt ? a.createdAt.toDate() : new Date(0);
      const timeB = b.createdAt ? b.createdAt.toDate() : new Date(0);
      return timeB - timeA;
    });

    // Calculate stats
    totalCount.textContent = allClients.length;

    // Count new clients this week
    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
    const newClientsCount = allClients.filter(client => {
      if (!client.createdAt) return false;
      return client.createdAt.toDate() > oneWeekAgo;
    }).length;
    newThisWeek.textContent = newClientsCount;

    // Display clients
    displayClients(allClients);

  } catch (error) {
    console.error('Error loading clients:', error);
    clientsList.innerHTML = `
      <div class="empty-state">
        <svg class="empty-state__icon"><use href="#i-info"/></svg>
        <div class="empty-state__title">Couldn't load clients</div>
        <div class="empty-state__hint">Please refresh and try again.</div>
      </div>
    `;
  }
}

function clientEscapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function escapeAttr(value) {
  // These values appear inside single-quoted inline JavaScript and HTML attributes.
  // Encode JS delimiters first, then the HTML context (including ampersands).
  return clientEscapeHtml(String(value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n'));
}

// Display clients in the list
function displayClients(clients) {
  const clientsList = document.getElementById('clientsList');

  if (clients.length === 0) {
    clientsList.innerHTML = `
      <div class="empty-state">
        <svg class="empty-state__icon"><use href="#i-users"/></svg>
        <div class="empty-state__title">No registered clients yet</div>
        <div class="empty-state__hint">Bookings will appear here once customers create accounts.</div>
      </div>
    `;
    return;
  }

  let html = '';
  clients.forEach(client => {
    const joinDate = client.createdAt
      ? client.createdAt.toDate().toLocaleDateString('en-AU', { year:'numeric', month:'short', day:'numeric' })
      : 'Unknown';

    const isNew = client.createdAt && (new Date() - client.createdAt.toDate()) < (7 * 24 * 60 * 60 * 1000);
    const status = client.accountStatus || 'approved';
    const badgeClass = status === 'approved' ? 'badge--success'
                     : status === 'rejected' ? 'badge--danger'
                     : 'badge--warning';

    const safeId = escapeAttr(client.id);
    const safeName = escapeAttr(client.name || 'Unknown');

    html += `
      <div class="list-card" data-client-id="${safeId}">
        <div class="list-card__row">
          <div style="flex:1; min-width:0;">
            <div class="list-card__title">
              ${clientEscapeHtml(client.name || 'Unknown')}
              ${isNew ? '<span class="badge badge--brand">New</span>' : ''}
              <span class="badge ${badgeClass}" data-client-status>${clientEscapeHtml(status)}</span>
            </div>
            <div class="list-card__meta">
              <div class="list-card__meta-row">
                <svg><use href="#i-phone"/></svg>${clientEscapeHtml(client.phone || 'No phone')}
              </div>
              <div class="list-card__meta-row">
                <svg><use href="#i-calendar"/></svg>Joined ${joinDate}
              </div>
              <div class="list-card__meta-row">
                <svg><use href="#i-list"/></svg><span data-booking-summary>${clientEscapeHtml(bookingSummary(client))}</span>
              </div>
            </div>
          </div>
        </div>
        <div class="list-card__actions">
          <button class="btn btn-quiet btn-sm" type="button" onclick="viewClientDetails('${safeId}')">View</button>
          <button data-link-guests ${client.guestCount && client.accountStatus === 'approved' ? '' : 'hidden style="display:none"'} class="btn btn-quiet btn-sm" type="button" onclick="setClientStatus('${safeId}', 'approved', true)">Link bookings</button>
          <button class="btn btn-ghost btn-sm" type="button" onclick="editClient('${safeId}')">Edit</button>
          ${`<button ${status === 'approved' ? 'hidden style="display:none"' : ''} class="btn btn-success btn-sm" type="button" onclick="approveClient('${safeId}')">Approve</button>`}
          ${`<button ${status === 'rejected' ? 'hidden style="display:none"' : ''} class="btn btn-quiet btn-sm" type="button" onclick="rejectClient('${safeId}')">Reject</button>`}
          <button class="btn btn-danger btn-sm" type="button" onclick="deleteClient('${safeId}', '${safeName}')">Delete</button>
        </div>
      </div>
    `;
  });

  clientsList.innerHTML = html;
}

// Search clients
function setupClientSearch() {
  const searchInput = document.getElementById('clientSearch');
  if (!searchInput) return;

  searchInput.addEventListener('input', (e) => {
    const searchTerm = e.target.value.toLowerCase().trim();

    if (searchTerm === '') {
      displayClients(allClients);
      return;
    }

    const filtered = allClients.filter(client => {
      const name = (client.name || '').toLowerCase();
      const phone = (client.phone || '').toLowerCase();
      return name.includes(searchTerm) || phone.includes(searchTerm);
    });

    displayClients(filtered);
  });
}

// View client details
async function viewClientDetails(clientId) {
  const request = ++clientDetailsRequest;
  clientLoadingModal('clientDetailsModal', 'closeClientModal', 'Loading client details…');
  try {
    // Get client data
    const clientDoc = await window.db.collection('users').doc(clientId).get();
    if (!clientDoc.exists) {
      throw new Error('Client not found');
    }

    const client = { ...clientDoc.data(), id: clientId };

    const { owned, guests } = await clientBookings(client);
    const bookings = [...owned, ...guests].map(doc => ({ ...doc.data(), id: doc.id }));
    if (request !== clientDetailsRequest) return;
    updateClientCounts(clientId, bookings.length, guests.length);

    // Load the one-to-one Wallet pass identity and any device registrations.
    // These collections are admin-readable and Cloud-Functions-write-only.
    let walletConnection = null;
    try {
      const enrollment = (await window.db.collection('walletEnrollments').doc(clientId).get()).data() || {};
      walletConnection = { invitationEnabled: enrollment.enabled === true, registeredDeviceCount: 0 };
      const passDocument = await window.db.collection('walletPasses').doc(clientId).get();
      if (passDocument.exists) {
        const pass = passDocument.data();
        const registrations = await window.db.collection('walletRegistrations')
          .where('clientId', '==', clientId)
          .get();
        walletConnection = { ...walletConnection, ...pass, registeredDeviceCount: registrations.size };
      }
    } catch (walletError) {
      walletConnection = { unavailable: true };
      console.warn('Could not load Wallet connection:', walletError);
    }

    // Show modal with details
    if (request === clientDetailsRequest) showClientModal(client, bookings, walletConnection);

  } catch (error) {
    console.error('Error loading client details:', error);
    if (request === clientDetailsRequest) {
      const panel = document.querySelector('#clientDetailsModal .modal-content');
      panel?.querySelector('.loading-state')?.remove();
      AdminActions.status(panel, 'Could not load client details. Close and try again.', true);
    }
  }
}

// Show client details modal
function showClientModal(client, bookings, walletConnection) {
  // Separate upcoming and past bookings
  const now = new Date();
  const upcomingBookings = [];
  const pastBookings = [];

  bookings.forEach(booking => {
    if (booking.timeSlot) {
      const bookingDate = parseBookingDate(booking.timeSlot);
      if (bookingDate >= now) {
        upcomingBookings.push(booking);
      } else {
        pastBookings.push(booking);
      }
    }
  });

  // Sort upcoming bookings (earliest first)
  upcomingBookings.sort((a, b) => new Date(a.timeSlot) - new Date(b.timeSlot));
  
  // Sort past bookings (most recent first)
  pastBookings.sort((a, b) => new Date(b.timeSlot) - new Date(a.timeSlot));

  // Format a single booking row
  function formatBooking(booking) {
    const [datePart, timePart, ampm] = booking.timeSlot.split(' ');
    const [year, month, day] = datePart.split('-');
    const bookingDate = new Date(year, month - 1, day);

    const dateStr = bookingDate.toLocaleDateString('en-AU', {
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
    });

    const service = booking.service
      ? `${booking.service}${booking.price ? ` · $${booking.price}` : ''}`
      : 'Haircut · $20';

    return `
      <div class="list-card">
        <div class="list-card__title">${dateStr}</div>
        <div class="list-card__meta">
          <div class="list-card__meta-row"><svg><use href="#i-clock"/></svg>${timePart} ${ampm}</div>
          <div class="list-card__meta-row"><svg><use href="#i-scissors"/></svg>${service}</div>
          <div class="list-card__meta-row text-tertiary">Peregian Springs, Sunshine Coast</div>
          ${booking.notes ? `<div class="list-card__meta-row text-tertiary">"${(booking.notes || '').replace(/</g,'&lt;')}"</div>` : ''}
        </div>
      </div>
    `;
  }

  const joined = client.createdAt
    ? client.createdAt.toDate().toLocaleDateString('en-AU', { year:'numeric', month:'short', day:'numeric' })
    : 'Unknown';

  const modalHTML = `
    <div id="clientDetailsModal" class="modal" style="display:block;" role="dialog" aria-modal="true">
      <div class="modal-content" style="max-width: 720px;">
        <div class="modal__head">
          <h3 class="modal__title">
            <svg><use href="#i-users"/></svg>
            ${clientEscapeHtml(client.name || 'Client')}
          </h3>
          <button type="button" class="modal__close" aria-label="Close" onclick="closeClientModal()">
            <svg><use href="#i-x"/></svg>
          </button>
        </div>

        <div class="stats-grid" style="margin-bottom: var(--space-5);">
          <div class="stat-card">
            <svg class="stat-card__icon"><use href="#i-phone"/></svg>
            <div class="stat-number" style="font-size: var(--text-md);">${clientEscapeHtml(client.phone || 'N/A')}</div>
            <div class="stat-label">Phone</div>
          </div>
          <div class="stat-card">
            <svg class="stat-card__icon"><use href="#i-calendar"/></svg>
            <div class="stat-number" style="font-size: var(--text-md);">${joined}</div>
            <div class="stat-label">Joined</div>
          </div>
          <div class="stat-card">
            <svg class="stat-card__icon"><use href="#i-list"/></svg>
            <div class="stat-number">${bookings.length}</div>
            <div class="stat-label">Total bookings${bookings.some(b => !b.userId) ? ' · ' + bookings.filter(b => !b.userId).length + ' unlinked' : ''}</div>
          </div>
        </div>

        <div class="wallet-connection" aria-label="Apple Wallet connection" data-available="${!walletConnection?.unavailable}" data-enabled="${walletConnection?.invitationEnabled === true}" data-installed="${walletConnection?.registeredDeviceCount > 0}">
          <div class="wallet-connection__head">
            <div>
              <div class="section-heading" style="margin:0;">Apple Wallet loyalty card</div>
              <p class="text-tertiary">Appointment details and reminders on their iPhone.</p>
            </div>
            <span class="badge ${walletConnection && walletConnection.registeredDeviceCount > 0 ? 'badge--success' : walletConnection ? 'badge--warning' : ''}">
              ${walletConnection?.unavailable ? 'Status unavailable' : walletConnection && walletConnection.registeredDeviceCount > 0 ? 'Installed' : walletConnection?.serialNumber ? 'Not installed' : 'Not issued'}
            </span>
          </div>
          ${walletConnection?.serialNumber && !walletConnection.unavailable ? `
            <dl class="wallet-connection__details">
              <div><dt>Pass serial</dt><dd>${(walletConnection.serialNumber || '').replace(/</g, '&lt;')}</dd></div>
              <div><dt>Member ID</dt><dd>${(walletConnection.memberIdentifier || '').replace(/</g, '&lt;')}</dd></div>
              <div><dt>Last update</dt><dd>${({ queued: 'Update queued', accepted: 'Apple accepted the update', failed: 'Update failed; retry pending', 'no-devices': 'No registered device' })[walletConnection.lastPushStatus] || 'No update sent yet'}</dd></div>
              <div><dt>Registered devices</dt><dd>${walletConnection.registeredDeviceCount}</dd></div>
            </dl>
          ` : `<p class="wallet-connection__empty">Clients can sign in on their iPhone to add their card. You can also download their card here and share it directly with them.</p>`}
          <div class="wallet-invitation-control">
            <div><strong>Loyalty card invitation</strong><p class="text-tertiary">When on, this client sees an invitation after signing in. Installed cards receive appointment updates and personal messages. Off keeps SMS.</p></div>
            <button type="button" class="btn" role="switch" aria-checked="${walletConnection?.invitationEnabled === true}" aria-label="Loyalty card invitation" data-wallet-action="enrollment" ${walletConnection?.unavailable ? 'disabled' : ''}>${walletConnection?.invitationEnabled ? 'On' : 'Off'}</button>
          </div>
          <div class="wallet-connection__actions">
            <button type="button" class="btn" data-wallet-action="download">Download client card</button>
            <button type="button" class="btn" data-wallet-action="link">Copy setup link</button>
            <button type="button" class="btn" data-wallet-action="status">Check delivery</button>
            ${walletConnection?.serialNumber && !walletConnection.unavailable ? '<button type="button" class="btn" data-wallet-action="refresh">Refresh card</button>' : ''}
          </div>
          <label for="walletPersonalMessage">Personal message</label>
          <textarea id="walletPersonalMessage" class="form-input" rows="3" maxlength="240" placeholder="Write a message for this client"></textarea>
          <p class="text-tertiary">Up to 240 characters. Available after this client installs their card. Wallet alerts depend on their device settings.</p>
          <button type="button" class="btn" data-wallet-action="message">Send Wallet message</button>
          <p class="text-tertiary">Share this client's card only with them. Installation does not guarantee alerts; clients control Wallet notifications.</p>
          <p class="wallet-action-status" role="status" aria-live="polite"></p>
        </div>

        ${upcomingBookings.length > 0 ? `
          <div class="section-heading"><svg class="icon-leading"><use href="#i-calendar"/></svg> Upcoming · ${upcomingBookings.length}</div>
          ${upcomingBookings.map(formatBooking).join('')}
        ` : ''}

        <div class="section-heading" style="margin-top: var(--space-5);"><svg class="icon-leading"><use href="#i-clock"/></svg> Past · ${pastBookings.length}</div>
        ${pastBookings.length === 0
          ? `<div class="empty-state"><div class="empty-state__hint">No past appointments yet.</div></div>`
          : pastBookings.map(formatBooking).join('')}

        <button type="button" class="btn btn-block" style="margin-top: var(--space-5);" onclick="closeClientModal()">Close</button>
      </div>
    </div>
  `;

  // Add to page
  const existingModal = document.getElementById('clientDetailsModal');
  if (existingModal) {
    existingModal.remove();
  }

  document.body.insertAdjacentHTML('beforeend', modalHTML);
  const walletPanel = document.querySelector('#clientDetailsModal .wallet-connection');
  walletPanel.querySelectorAll('[data-wallet-action]').forEach(button => {
    button.addEventListener('click', () => manageClientWallet(client.id, button, walletPanel));
  });
  updateWalletControls(walletPanel);
}

// Helper function to parse booking date
function parseBookingDate(timeSlot) {
  try {
    const [datePart, timePart, ampm] = timeSlot.split(' ');
    const [year, month, day] = datePart.split('-');
    const [hour, minute] = timePart.split(':');
    
    let hour24 = parseInt(hour);
    if (ampm === 'PM' && hour24 !== 12) {
      hour24 += 12;
    } else if (ampm === 'AM' && hour24 === 12) {
      hour24 = 0;
    }
    
    return new Date(year, month - 1, day, hour24, parseInt(minute));
  } catch (error) {
    console.error('Error parsing booking date:', timeSlot);
    return new Date(0);
  }
}

// Close client modal
function closeClientModal() {
  clientDetailsRequest++;
  const modal = document.getElementById('clientDetailsModal');
  if (modal) {
    modal.remove();
  }
}

// Initialize when DOM loads
document.addEventListener('DOMContentLoaded', () => {
  console.log('👥 Admin clients page loaded, waiting for database...');
  
  // Wait for Firebase to initialize
  const checkDatabase = () => {
    if (window.db) {
      console.log('✅ Database ready, loading clients...');
      loadClients();
      setupClientSearch();
    } else {
      console.log('⏳ Waiting for database...');
      setTimeout(checkDatabase, 500);
    }
  };
  
  // Start checking after a short delay
  setTimeout(checkDatabase, 500);
});

// Load only pending clients for Pending tab
async function loadPendingClients() {
  const container = document.getElementById('pendingClientsList');
  if (!container || !window.db) return;

  if (AdminActions.hasPending('client:')) return;
  const loadVersion = AdminActions.version('clients');
  if (!container.querySelector('[data-client-id]')) AdminActions.loading(container, 'Loading pending clients…');
  try {
    const snapshot = await window.db.collection('users')
      .where('accountStatus', '==', 'pending')
      .get();

    if (loadVersion !== AdminActions.version('clients')) return;
    if (snapshot.empty) {
      container.innerHTML = `
        <div class="empty-state">
          <svg class="empty-state__icon"><use href="#i-check"/></svg>
          <div class="empty-state__title">All caught up</div>
          <div class="empty-state__hint">No pending clients right now.</div>
        </div>
      `;
      return;
    }

    let html = '';
    snapshot.forEach(doc => {
      const client = { id: doc.id, ...doc.data() };
      const joinDate = client.createdAt
        ? client.createdAt.toDate().toLocaleDateString('en-AU', { year:'numeric', month:'short', day:'numeric' })
        : 'Unknown';
      const safeId = escapeAttr(client.id);
      const safeName = escapeAttr(client.name || 'Unknown');

      html += `
        <div class="list-card list-card--warning" data-client-id="${safeId}">
          <div class="list-card__row">
            <div style="flex:1; min-width:0;">
              <div class="list-card__title">
                ${clientEscapeHtml(client.name || 'Unknown')}
                <span class="badge badge--warning">Pending</span>
              </div>
              <div class="list-card__meta">
                <div class="list-card__meta-row"><svg><use href="#i-phone"/></svg>${clientEscapeHtml(client.phone || 'No phone')}</div>
                <div class="list-card__meta-row"><svg><use href="#i-calendar"/></svg>Joined ${joinDate}</div>
              </div>
            </div>
          </div>
          <div class="list-card__actions">
            <button class="btn btn-success btn-sm" type="button" onclick="approveClient('${safeId}')">Approve</button>
            <button class="btn btn-quiet btn-sm" type="button" onclick="rejectClient('${safeId}')">Reject</button>
            <button class="btn btn-danger btn-sm" type="button" onclick="deleteClient('${safeId}', '${safeName}')">Delete</button>
          </div>
        </div>
      `;
    });

    container.innerHTML = html;
  } catch (error) {
    console.error('Error loading pending clients:', error);
    container.innerHTML = `
      <div class="empty-state">
        <svg class="empty-state__icon"><use href="#i-info"/></svg>
        <div class="empty-state__title">Couldn't load pending clients</div>
      </div>
    `;
  }
}

// Edit client function
async function editClient(clientId) {
  const request = ++clientEditRequest;
  clientLoadingModal('editClientModal', 'closeEditClientModal', 'Loading client editor…');
  try {
    // Get client data
    const clientDoc = await window.db.collection('users').doc(clientId).get();
    if (!clientDoc.exists) {
      throw new Error('Client not found');
    }

    if (request !== clientEditRequest) return;
    const client = clientDoc.data();

    // Show edit modal
    const safeName = clientEscapeHtml(client.name);
    const safePhone = clientEscapeHtml(client.phone);
    const modalHTML = `
      <div id="editClientModal" class="modal" style="display:block;" role="dialog" aria-modal="true">
        <div class="modal-content">
          <div class="modal__head">
            <h3 class="modal__title">
              <svg><use href="#i-edit"/></svg>
              Edit client
            </h3>
            <button type="button" class="modal__close" aria-label="Close" onclick="closeEditClientModal()">
              <svg><use href="#i-x"/></svg>
            </button>
          </div>

          <form id="editClientForm" class="modal__form">
            <div class="field">
              <label for="editClientName" class="field__label">Name</label>
              <input type="text" id="editClientName" class="input" value="${safeName}" required>
            </div>

            <div class="field">
              <label for="editClientPhone" class="field__label">Phone</label>
              <input type="tel" id="editClientPhone" class="input" inputmode="tel" autocomplete="tel" value="${safePhone}" required>
              <span class="field__hint">Note: changing this number won't update their login credentials. They'll still sign in with their original phone.</span>
            </div>

            <div class="btn-row">
              <button type="submit" class="btn btn-secondary">
                <svg class="btn-icon"><use href="#i-save"/></svg>
                Save changes
              </button>
              <button type="button" class="btn btn-ghost" onclick="closeEditClientModal()">Cancel</button>
            </div>
          </form>
        </div>
      </div>
    `;

    // Add to page
    const existingModal = document.getElementById('editClientModal');
    if (existingModal) {
      existingModal.remove();
    }

    document.body.insertAdjacentHTML('beforeend', modalHTML);

    // Handle form submission
    document.getElementById('editClientForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      
      const newName = document.getElementById('editClientName').value.trim();
      const newPhone = document.getElementById('editClientPhone').value.trim();

      if (!newName || !newPhone) {
        alert('Please fill in all fields');
        return;
      }

      return AdminActions.run('client:' + clientId, [document.getElementById('editClientForm')], 'Saving client…', async () => {
        AdminActions.invalidate('clients');
        // Update user in Firestore
        await window.db.collection('users').doc(clientId).update({
          name: newName,
          phone: newPhone
        });

        AdminActions.invalidate('clients');
        AdminActions.notify('Client saved.');
        closeEditClientModal();
        setTimeout(() => { loadClients(); loadPendingClients(); }, 0);
      });
    });

  } catch (error) {
    console.error('Error loading client for edit:', error);
    if (request === clientEditRequest) { const panel = document.querySelector('#editClientModal .modal-content'); panel?.querySelector('.loading-state')?.remove(); AdminActions.status(panel, 'Could not load client editor. Close and try again.', true); }
  }
}

// Close edit client modal
function closeEditClientModal() {
  clientEditRequest++;
  const modal = document.getElementById('editClientModal');
  if (modal) {
    modal.remove();
  }
}

// Delete client function
async function deleteClient(clientId, clientName) {
  // Confirm deletion
  const confirmed = confirm(
    `⚠️ Are you sure you want to delete ${clientName}?\n\n` +
    `This will:\n` +
    `• Delete their user account from Firestore\n` +
    `• Delete their Firebase Authentication account\n` +
    `• Remove them from the public leaderboard\n` +
    `• Keep their bookings (but unlink them from the user)\n\n` +
    `This action CANNOT be undone!`
  );

  if (!confirmed) {
    return;
  }

  return AdminActions.run('client:' + clientId, AdminActions.rows('data-client-id', clientId), 'Deleting client…', async () => {
  AdminActions.invalidate('clients');
  try {
    const auth = firebase.auth();
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('You must be logged in as admin to delete clients.');
    }

    const idToken = await currentUser.getIdToken(true);
    const response = await fetch('https://us-central1-mexicuts-booking.cloudfunctions.net/deleteUserCompletely', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        idToken,
        userId: clientId
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      console.error('Error from deleteUserCompletely:', data);
      throw new Error(data.message || 'Could not delete client. Please try again.');
    }

    AdminActions.invalidate('clients');
    allClients = allClients.filter(client => client.id !== clientId);
    AdminActions.removeRows('data-client-id', clientId, 'pendingClientsList', 'All caught up');
    AdminActions.notify('Client deleted.');
    document.getElementById('totalClientsCount').textContent = allClients.length;

  } catch (error) {
    console.error('Error deleting client:', error);
    throw error;
  }
  });
}

async function setClientStatus(clientId, accountStatus, linkOnly = false) {
  const rows = AdminActions.rows('data-client-id', clientId);
  return AdminActions.run('client:' + clientId, rows, accountStatus === 'approved' ? 'Approving client…' : 'Rejecting client…', async () => {
    AdminActions.invalidate('clients');
    let counts;
    if (accountStatus === 'approved') {
      counts = await approveWithBookings(clientId, linkOnly);
      if (!counts) {
        AdminActions.notify('No bookings linked.');
        rows.forEach(row => AdminActions.status(row, 'No bookings linked.'));
        return;
      }
    } else {
      await window.db.collection('users').doc(clientId).update({ accountStatus });
    }
    AdminActions.invalidate('clients');
    const cached = allClients.find(client => client.id === clientId);
    if (cached) cached.accountStatus = accountStatus;
    rows.forEach(row => {
    if (counts) updateClientCounts(clientId, counts.total, counts.guests);
    else if (cached) updateClientCounts(clientId, cached.bookingCount, cached.guestCount);
      if (row.closest('#pendingClientsList')) { row.remove(); return; }
      const badge = row.querySelector('[data-client-status]');
      if (badge) { badge.textContent = accountStatus; badge.className = 'badge ' + (accountStatus === 'approved' ? 'badge--success' : 'badge--danger'); }
      // Keep the opposite action available to correct a mistaken decision.
      row.querySelectorAll('button').forEach(button => {
        const action = button.getAttribute('onclick') || '';
        if (action.startsWith('approveClient(')) { button.hidden = accountStatus === 'approved'; button.style.display = button.hidden ? 'none' : ''; }
        if (action.startsWith('rejectClient(')) { button.hidden = accountStatus === 'rejected'; button.style.display = button.hidden ? 'none' : ''; }
      });
      AdminActions.status(row, linkOnly ? 'Bookings linked.' : 'Client ' + accountStatus + '.');
    });
    const pending = document.getElementById('pendingClientsList');
    if (pending && !pending.querySelector('[data-client-id]')) pending.innerHTML = '<div class="empty-state"><div class="empty-state__title">All caught up</div></div>';
    AdminActions.notify(linkOnly ? 'Bookings linked.' : 'Client ' + accountStatus + '.');
  });
}
const approveClient = clientId => setClientStatus(clientId, 'approved');
const rejectClient = clientId => setClientStatus(clientId, 'rejected');

// Export functions
window.viewClientDetails = viewClientDetails;
window.closeClientModal = closeClientModal;
window.editClient = editClient;
window.closeEditClientModal = closeEditClientModal;
window.deleteClient = deleteClient;
window.approveClient = approveClient;
window.rejectClient = rejectClient;
window.loadPendingClients = loadPendingClients;

async function manageClientWallet(clientId, button, panel) {
  const status = panel.querySelector('.wallet-action-status');
  const buttons = [...panel.querySelectorAll('button')];
  buttons.forEach(control => { control.disabled = true; });
  status.textContent = 'Preparing…';
  try {
    const action = button.dataset.walletAction;
    if (action === 'link') {
      await navigator.clipboard.writeText('https://mexicuts.au/#walletPassSection');
      status.textContent = 'Setup link copied. Ask the client to sign in on their iPhone and add their card.';
      return;
    }
    const payload = { clientId, action };
    if (action === 'enrollment') payload.enabled = panel.dataset.enabled !== 'true';
    if (action === 'message') {
      const input = panel.querySelector('#walletPersonalMessage');
      const message = input.value.trim();
      if (!message || message.length > 240) throw Error('Write a message between 1 and 240 characters.');
      if (input.dataset.requestText !== message) {
        input.dataset.requestText = message;
        input.dataset.requestId = crypto.randomUUID();
      }
      payload.message = message; payload.requestId = input.dataset.requestId;
    }
    const user = firebase.auth().currentUser;
    if (!user) throw new Error('Sign in again to manage client cards.');
    const token = await user.getIdToken();
    const project = firebase.app().options.projectId;
    const response = await fetch(`https://us-central1-${project}.cloudfunctions.net/adminWalletCard`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || 'Wallet is not available yet. Check the service setup.');
    }
    if (action === 'status') {
      const result = await response.json();
      panel.dataset.enabled = String(result.enabled);
      panel.dataset.installed = String(result.installed);
      const toggle = panel.querySelector('[data-wallet-action="enrollment"]');
      toggle.setAttribute('aria-checked', String(result.enabled));
      toggle.textContent = result.enabled ? 'On' : 'Off';
      const delivery = { queued: 'Update queued.', accepted: 'Apple accepted the latest push. This does not confirm that an alert was shown.', failed: 'Push failed; retry is pending.', 'no-devices': 'No reachable Wallet device.', none: 'No push sent yet.' };
      status.textContent = `${result.channel === 'wallet' ? 'Appointment messages use Wallet; SMS is skipped.' : 'Appointment messages use SMS.'} ${delivery[result.pushStatus] || delivery.none}`;
      return;
    }
    if (action === 'enrollment') {
      const result = await response.json();
      panel.dataset.enabled = String(result.enabled);
      const toggle = panel.querySelector('[data-wallet-action="enrollment"]');
      toggle.setAttribute('aria-checked', String(result.enabled));
      toggle.textContent = result.enabled ? 'On' : 'Off';
      status.textContent = result.enabled ? 'Invitation enabled for this client only. Ask them to sign in on their iPhone.' : 'Invitation and Wallet messages off. This client keeps normal SMS.';
      return;
    }
    if (action === 'message') {
      status.textContent = 'Message queued for this client’s Wallet card. Check update status shortly.';
      const input = panel.querySelector('#walletPersonalMessage');
      input.value = '';
      delete input.dataset.requestText;
      delete input.dataset.requestId;
      return;
    }
    if (action === 'refresh') {
      status.textContent = 'Refresh queued. Reopen this client shortly to check the update status.';
      return;
    }
    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'mexi-cuts-client-card.pkpass';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    status.textContent = 'Card downloaded. Share it with this client to open in Apple Wallet.';
  } catch (error) {
    status.textContent = error.message || 'Could not prepare the card. Try again.';
  } finally {
    updateWalletControls(panel);
  }
}

function updateWalletControls(panel) {
  const enabled = panel.dataset.enabled === 'true';
  const installed = panel.dataset.installed === 'true';
  panel.querySelectorAll('[data-wallet-action]').forEach(button => {
    const action = button.dataset.walletAction;
    button.disabled = panel.dataset.available === 'false' || (['enrollment', 'status'].includes(action) ? false : action === 'message' ? !enabled || !installed : !enabled);
  });
  const input = panel.querySelector('#walletPersonalMessage');
  if (input) input.disabled = !enabled || !installed;
}
