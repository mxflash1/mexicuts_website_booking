'use strict';

const admin = require('firebase-admin');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { sendFrequencyReminders } = require('./frequency-reminders');
const { defineSecret } = require('firebase-functions/params');
const { onRequest } = require('firebase-functions/v2/https');
const { onDocumentUpdated, onDocumentWritten } = require('firebase-functions/v2/firestore');
const { walletEnabled, hasPushRegistration, setEnrollment, queuePersonalMessage } = require('./enrollment');
const { pushPassUpdate } = require('./push-service');
const { generateSignedPass } = require('./pass-service');
const { bookingChangeType } = require('./booking-change');
const {
  findPassBySerial,
  isAuthorizedPass,
  listUpdatedPasses,
  registerDevice,
  markPassUpdated,
  unregisterDevice
} = require('./repository');
const { deriveAuthenticationToken, verifyActionToken } = require('./security');

const APPLE_WALLET_PASS_TYPE_ID = defineSecret('APPLE_WALLET_PASS_TYPE_ID');
const APPLE_WALLET_TEAM_ID = defineSecret('APPLE_WALLET_TEAM_ID');
const APPLE_WALLET_SIGNER_CERT_BASE64 = defineSecret('APPLE_WALLET_SIGNER_CERT_BASE64');
const APPLE_WALLET_SIGNER_KEY_BASE64 = defineSecret('APPLE_WALLET_SIGNER_KEY_BASE64');
const APPLE_WALLET_SIGNER_KEY_PASSPHRASE = defineSecret('APPLE_WALLET_SIGNER_KEY_PASSPHRASE');
const APPLE_WALLET_WWDR_CERT_BASE64 = defineSecret('APPLE_WALLET_WWDR_CERT_BASE64');
const WALLET_AUTH_SECRET = defineSecret('WALLET_AUTH_SECRET');
const WALLET_ACTION_SECRET = defineSecret('WALLET_ACTION_SECRET');

const PASS_SECRETS = [
  APPLE_WALLET_PASS_TYPE_ID,
  APPLE_WALLET_TEAM_ID,
  APPLE_WALLET_SIGNER_CERT_BASE64,
  APPLE_WALLET_SIGNER_KEY_BASE64,
  APPLE_WALLET_SIGNER_KEY_PASSPHRASE,
  APPLE_WALLET_WWDR_CERT_BASE64,
  WALLET_AUTH_SECRET,
  WALLET_ACTION_SECRET
];

function setNoStore(res) {
  res.set('Cache-Control', 'private, no-store');
}

async function requireFirebaseUser(req) {
  const match = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/);
  if (!match) throw new Error('UNAUTHENTICATED');
  try { return await admin.auth().verifyIdToken(match[1], true); }
  catch { throw new Error('UNAUTHENTICATED'); }
}

async function sendPassForClient(res, clientId) {
  const result = await generateSignedPass(admin.firestore(), admin, clientId);
  setNoStore(res);
  res.set('Content-Type', 'application/vnd.apple.pkpass');
  res.set('Content-Disposition', 'attachment; filename="MexiCard.pkpass"');
  res.status(200).send(result.buffer);
}

const downloadWalletPass = onRequest(
  { region: 'us-central1', invoker: 'public', cors: true, secrets: PASS_SECRETS },
  async (req, res) => {
    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'GET') return res.status(405).send('Method not allowed');
    try {
      const user = await requireFirebaseUser(req);
      const db = admin.firestore();
      const enrollment = (await db.collection('walletEnrollments').doc(user.uid).get()).data() || {};
      if (req.query.status === '1') {
        setNoStore(res);
        const devices = enrollment.enabled ? await db.collection('walletRegistrations').where('clientId', '==', user.uid).limit(1).get() : null;
        return res.json({ enabled: enrollment.enabled === true, installed: devices ? !devices.empty : false, promptVersion: enrollment.promptVersion || 0 });
      }
      if (!enrollment.enabled) return res.status(403).json({ error: 'A loyalty card invitation is not enabled for this account.' });
      return await sendPassForClient(res, user.uid);
    } catch (error) {
      console.error('downloadWalletPass failed:', error.message);
      const status = error.message === 'CLIENT_NOT_FOUND' ? 404 : error.message === 'UNAUTHENTICATED' ? 401 : 500;
      return res.status(status).json({ error: status === 500 ? 'Wallet pass is not configured yet' : error.message });
    }
  }
);

const walletPassWebService = onRequest(
  { region: 'us-central1', invoker: 'public', cors: false, secrets: PASS_SECRETS },
  async (req, res) => {
    const db = admin.firestore();
    const pathname = String(req.path || '').replace(/\/$/, '');
    try {
      let match = pathname.match(/^\/v1\/devices\/([^/]+)\/registrations\/([^/]+)\/([^/]+)$/);
      if (match && (req.method === 'POST' || req.method === 'DELETE')) {
        const [, deviceLibraryIdentifier, passTypeIdentifier, serialNumber] = match.map(decodeURIComponent);
        const passIdentity = await findPassBySerial(db, passTypeIdentifier, serialNumber);
        if (!passIdentity || !isAuthorizedPass(passIdentity, req.headers.authorization)) return res.status(401).send();
        if (req.method === 'DELETE') {
          await unregisterDevice(db, { deviceLibraryIdentifier, passIdentity });
          return res.status(200).send();
        }
        if (!await walletEnabled(db, passIdentity.clientId)) return res.status(403).send();
        if (!req.body || typeof req.body.pushToken !== 'string' || !req.body.pushToken) return res.status(400).send();
        const status = await registerDevice(db, admin, { deviceLibraryIdentifier, pushToken: req.body.pushToken, passIdentity });
        return res.status(status).send();
      }

      match = pathname.match(/^\/v1\/devices\/([^/]+)\/registrations\/([^/]+)$/);
      if (match && req.method === 'GET') {
        const [, deviceLibraryIdentifier, passTypeIdentifier] = match.map(decodeURIComponent);
        const result = await listUpdatedPasses(db, {
          deviceLibraryIdentifier,
          passTypeIdentifier,
          previousLastUpdated: req.query.passesUpdatedSince
        });
        return result ? res.status(200).json(result) : res.status(204).send();
      }

      match = pathname.match(/^\/v1\/passes\/([^/]+)\/([^/]+)$/);
      if (match && req.method === 'GET') {
        const [, passTypeIdentifier, serialNumber] = match.map(decodeURIComponent);
        const passIdentity = await findPassBySerial(db, passTypeIdentifier, serialNumber);
        if (!passIdentity || !isAuthorizedPass(passIdentity, req.headers.authorization)) return res.status(401).send();
        const modifiedAt = passIdentity.lastUpdatedAt && passIdentity.lastUpdatedAt.toDate
          ? passIdentity.lastUpdatedAt.toDate()
          : null;
        // Always return the current bundle: HTTP dates have only second precision,
        // while two booking changes can occur in the same second.
        const expectedToken = deriveAuthenticationToken(passIdentity.clientId, process.env.WALLET_AUTH_SECRET);
        const authHeader = `ApplePass ${expectedToken}`;
        if (!isAuthorizedPass(passIdentity, authHeader)) return res.status(401).send();
        if (modifiedAt) res.set('Last-Modified', modifiedAt.toUTCString());
        return await sendPassForClient(res, passIdentity.clientId);
      }

      if (pathname === '/v1/log' && req.method === 'POST') {
        const logs = req.body && Array.isArray(req.body.logs) ? req.body.logs.slice(0, 50) : [];
        logs.forEach(entry => console.warn('Apple Wallet log:', String(entry).slice(0, 1000)));
        return res.status(200).send();
      }

      return res.status(404).send();
    } catch (error) {
      console.error('walletPassWebService failed:', error);
      return res.status(500).send();
    }
  }
);

const resolveWalletAction = onRequest(
  { region: 'us-central1', invoker: 'public', cors: true, secrets: [WALLET_ACTION_SECRET] },
  async (req, res) => {
    if (req.method === 'OPTIONS') return res.status(204).send('');
    if (req.method !== 'POST') return res.status(405).send('Method not allowed');
    try {
      const payload = verifyActionToken(req.body && req.body.token, process.env.WALLET_ACTION_SECRET);
      if (payload.action === 'book') return res.json({ action: 'book' });
      if (!['reschedule', 'cancel'].includes(payload.action) || !payload.bookingId || !payload.clientId) {
        return res.status(400).json({ error: 'Invalid Wallet action' });
      }
      const bookingSnapshot = await admin.firestore().collection('bookings').doc(payload.bookingId).get();
      if (!bookingSnapshot.exists || bookingSnapshot.data().userId !== payload.clientId) {
        return res.status(404).json({ error: 'Booking not found' });
      }
      const booking = bookingSnapshot.data();
      return res.json({
        action: payload.action,
        booking: {
          bookingId: bookingSnapshot.id,
          name: booking.name || 'Client',
          timeSlot: booking.timeSlot || '',
          service: booking.service || 'Haircut'
        }
      });
    } catch (error) {
      const status = error.message === 'EXPIRED_ACTION_TOKEN' ? 410 : 401;
      return res.status(status).json({
        error: status === 410
          ? 'This Wallet link has expired. Open your latest card and try again.'
          : 'Invalid Wallet link'
      });
    }
  }
);

const adminWalletCard = onRequest(
  { region: 'us-central1', invoker: 'public', cors: true, secrets: PASS_SECRETS },
  async (req, res) => {
    setNoStore(res);
    if (req.method !== 'POST') return res.status(405).send('Method not allowed');
    try {
      const user = await requireFirebaseUser(req);
      if (user.admin !== true) return res.status(403).json({ error: 'Admin access required' });
      const { clientId, action } = req.body || {};
      if (typeof clientId !== 'string' || !clientId || clientId.includes('/') ||
          !['download', 'refresh', 'enrollment', 'message', 'status'].includes(action)) return res.status(400).json({ error: 'Invalid card request' });
      const db = admin.firestore();
      if (action === 'status') {
        const [enabled, installed, passDocument, settings] = await Promise.all([
          walletEnabled(db, clientId), hasPushRegistration(db, clientId),
          db.collection('walletPasses').doc(clientId).get(), db.collection('settings').doc('wallet').get()
        ]);
        const pass = passDocument.data() || {};
        return res.json({ enabled, installed, channel: enabled && installed && passDocument.exists && settings.data()?.enabled === true ? 'wallet' : 'sms',
          pushStatus: pass.lastPushStatus || 'none', acceptedDevices: pass.lastPushAcceptedDevices || 0 });
      }
      if (action === 'enrollment') return res.json(await setEnrollment(db, admin, clientId, req.body.enabled, user.uid));
      if (!await walletEnabled(db, clientId)) return res.status(403).json({ error: 'Enable the loyalty card invitation for this client first.' });
      if (action === 'message') return res.json(await queuePersonalMessage(db, admin, clientId, req.body.message, req.body.requestId, user.uid));
      if (action === 'download') return await sendPassForClient(res, clientId);
      const pass = await markPassUpdated(admin.firestore(), admin, clientId);
      if (!pass) return res.status(404).json({ error: 'This client has no card yet' });
      return res.json({ success: true, message: 'Card refresh queued. Check delivery status shortly.' });
    } catch (error) {
      const messages = { INVALID_ENROLLMENT: 'Choose on or off.', INVALID_MESSAGE: 'Enter a message between 1 and 240 characters.', INVALID_REQUEST_ID: 'Reload and try again.', WALLET_NOT_ENABLED: 'Enable this client first.', CARD_NOT_INSTALLED: 'This client needs to install their card first.', MESSAGE_TOO_SOON: 'Wait a minute before sending another message.', REQUEST_CONFLICT: 'This request was already used. Edit the message and try again.' };
      if (messages[error.message]) return res.status(error.message === 'MESSAGE_TOO_SOON' ? 429 : 400).json({ error: messages[error.message] });
      const status = error.message === 'UNAUTHENTICATED' ? 401 : error.message === 'CLIENT_NOT_FOUND' ? 404 : 500;
      console.error('adminWalletCard failed:', error.message);
      return res.status(status).json({ error: status === 500 ? 'Wallet service is unavailable. Check signing setup.' : error.message });
    }
  }
);

const syncWalletBooking = onDocumentWritten({
  region: 'us-central1', document: 'bookings/{bookingId}', retry: true
}, async event => {
  const before = event.data.before.data();
  const after = event.data.after.data();
  const type = bookingChangeType(before, after);
  if (!type) return;
  const bookingId = event.params.bookingId;
  for (const clientId of new Set([before?.userId, after?.userId].filter(Boolean))) {
    if (await walletEnabled(admin.firestore(), clientId)) await markPassUpdated(admin.firestore(), admin, clientId, { bookingId, notificationType: `${type}:${bookingId}` });
  }
});

const pushWalletPassUpdate = onDocumentUpdated({
  region: 'us-central1', document: 'walletPasses/{clientId}', retry: true,
  secrets: [APPLE_WALLET_SIGNER_CERT_BASE64, APPLE_WALLET_SIGNER_KEY_BASE64, APPLE_WALLET_SIGNER_KEY_PASSPHRASE]
}, async event => {
  if (event.data.before.data().updateTag === event.data.after.data().updateTag) return;
  if (await walletEnabled(admin.firestore(), event.params.clientId)) await pushPassUpdate(admin.firestore(), admin, event.params.clientId);
});

const sendWalletFrequencyReminders = onSchedule({
  region: 'us-central1', schedule: 'every day 09:00', timeZone: 'Australia/Brisbane',
  retryCount: 3, maxInstances: 1, timeoutSeconds: 540
}, async () => {
  const result = await sendFrequencyReminders(admin.firestore(), admin);
  console.info('Wallet frequency reminders queued:', result.queued);
});

module.exports = { sendWalletFrequencyReminders, downloadWalletPass, resolveWalletAction, walletPassWebService, pushWalletPassUpdate, adminWalletCard, syncWalletBooking };
