'use strict';

const crypto = require('crypto');
const { hashToken, safeEqual } = require('./security');

function registrationId(deviceLibraryIdentifier, passTypeIdentifier, serialNumber) {
  return crypto.createHash('sha256')
    .update(`${deviceLibraryIdentifier}:${passTypeIdentifier}:${serialNumber}`)
    .digest('hex');
}

async function getOrCreatePassIdentity(db, admin, { clientId, passTypeIdentifier, authenticationToken }) {
  const ref = db.collection('walletPasses').doc(clientId);
  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    if (snapshot.exists) {
      const existing = snapshot.data();
      // A new signing identity requires an explicit migration, not an invalid
      // pass signed with a certificate belonging to a different pass type.
      if (existing.passTypeIdentifier !== passTypeIdentifier) throw new Error('WALLET_PASS_IDENTITY_MISMATCH');
      return { id: snapshot.id, ...existing, authenticationToken };
    }
    const cursorRef = db.collection('walletMetadata').doc('updates');
    const cursor = await transaction.get(cursorRef);
    const updateTag = Number(cursor.data()?.value || 0) + 1;
    transaction.set(cursorRef, { value: updateTag });
    const identity = {
      clientId,
      serialNumber: crypto.randomUUID(),
      memberIdentifier: `MX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      passTypeIdentifier,
      authenticationTokenHash: hashToken(authenticationToken),
      updateTag,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
      lastPassDownloadedAt: null,
      lastBookingId: null,
      lastNotificationType: null,
      lastFrequencyReminderCycle: null
    };
    transaction.create(ref, identity);
    return { id: clientId, ...identity, authenticationToken };
  });
}

async function findPassBySerial(db, passTypeIdentifier, serialNumber) {
  const snapshot = await db.collection('walletPasses')
    .where('serialNumber', '==', serialNumber)
    .limit(1)
    .get();
  if (snapshot.empty) return null;
  const pass = { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
  return pass.passTypeIdentifier === passTypeIdentifier ? pass : null;
}

function isAuthorizedPass(passIdentity, authorizationHeader) {
  const match = String(authorizationHeader || '').match(/^ApplePass\s+(.+)$/);
  return Boolean(match && safeEqual(hashToken(match[1]), passIdentity.authenticationTokenHash));
}

async function markPassDownloaded(db, clientId, admin) {
  await db.collection('walletPasses').doc(clientId).set({
    lastPassDownloadedAt: admin.firestore.FieldValue.serverTimestamp()
  }, { merge: true });
}

async function markPassUpdated(db, admin, clientId, { bookingId = null, notificationType = null, reminderCycle = null } = {}) {
  const ref = db.collection('walletPasses').doc(clientId);
  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return null;
    const current = snapshot.data();
    if (reminderCycle && current.lastFrequencyReminderCycle === reminderCycle) return null;
    const cursorRef = db.collection('walletMetadata').doc('updates');
    const cursor = await transaction.get(cursorRef);
    const updateTag = Math.max(Number(cursor.data()?.value || 0), Number(current.updateTag || 0)) + 1;
    transaction.set(cursorRef, { value: updateTag });
    const update = {
      updateTag,
      lastPushStatus: 'queued',
      lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp()
    };
    if (bookingId) update.lastBookingId = bookingId;
    if (notificationType) update.lastNotificationType = notificationType;
    if (reminderCycle) update.lastFrequencyReminderCycle = reminderCycle;
    transaction.update(ref, update);
    return { ...current, ...update, id: snapshot.id };
  });
}

async function registerDevice(db, admin, { deviceLibraryIdentifier, pushToken, passIdentity }) {
  const id = registrationId(deviceLibraryIdentifier, passIdentity.passTypeIdentifier, passIdentity.serialNumber);
  const registrationRef = db.collection('walletRegistrations').doc(id);
  const existing = await registrationRef.get();
  const batch = db.batch();
  batch.set(db.collection('walletDevices').doc(deviceLibraryIdentifier), {
    pushToken,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    ...(existing.exists ? {} : { createdAt: admin.firestore.FieldValue.serverTimestamp() })
  }, { merge: true });
  batch.set(registrationRef, {
    deviceLibraryIdentifier,
    passTypeIdentifier: passIdentity.passTypeIdentifier,
    serialNumber: passIdentity.serialNumber,
    clientId: passIdentity.clientId,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    createdAt: admin.firestore.FieldValue.serverTimestamp()
  }, { merge: true });
  await batch.commit();
  return existing.exists ? 200 : 201;
}

async function unregisterDevice(db, { deviceLibraryIdentifier, passIdentity }) {
  const id = registrationId(deviceLibraryIdentifier, passIdentity.passTypeIdentifier, passIdentity.serialNumber);
  await db.collection('walletRegistrations').doc(id).delete();
  const remaining = await db.collection('walletRegistrations')
    .where('deviceLibraryIdentifier', '==', deviceLibraryIdentifier)
    .limit(1)
    .get();
  if (remaining.empty) await db.collection('walletDevices').doc(deviceLibraryIdentifier).delete();
}

async function listUpdatedPasses(db, { deviceLibraryIdentifier, passTypeIdentifier, previousLastUpdated }) {
  const registrations = await db.collection('walletRegistrations')
    .where('deviceLibraryIdentifier', '==', deviceLibraryIdentifier)
    .get();
  if (registrations.empty) return null;
  const clientIds = registrations.docs
    .map(doc => doc.data())
    .filter(registration => registration.passTypeIdentifier === passTypeIdentifier)
    .map(registration => registration.clientId);
  if (!clientIds.length) return null;
  const passSnapshots = await Promise.all(clientIds.map(clientId => db.collection('walletPasses').doc(clientId).get()));
  const previous = Number(previousLastUpdated || 0);
  const changed = passSnapshots
    .filter(snapshot => snapshot.exists && Number(snapshot.data().updateTag || 0) > previous)
    .map(snapshot => snapshot.data());
  if (!changed.length) return null;
  return {
    serialNumbers: changed.map(pass => pass.serialNumber),
    lastUpdated: String(Math.max(...changed.map(pass => Number(pass.updateTag || 0))))
  };
}

module.exports = {
  findPassBySerial,
  getOrCreatePassIdentity,
  isAuthorizedPass,
  listUpdatedPasses,
  markPassDownloaded,
  markPassUpdated,
  registerDevice,
  registrationId,
  unregisterDevice
};
