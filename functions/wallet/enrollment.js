'use strict';
const crypto = require('node:crypto');

async function walletEnabled(db, clientId) {
  if (!clientId) return false;
  return (await db.collection('walletEnrollments').doc(clientId).get()).data()?.enabled === true;
}

async function hasPushRegistration(db, clientId) {
  if (!clientId) return false;
  const registrations = await db.collection('walletRegistrations').where('clientId', '==', clientId).get();
  for (const registration of registrations.docs) {
    const deviceId = registration.data().deviceLibraryIdentifier;
    if (!deviceId) continue;
    const device = (await db.collection('walletDevices').doc(deviceId).get()).data();
    if (typeof device?.pushToken === 'string' && device.pushToken.trim()) return true;
  }
  return false;
}

async function setEnrollment(db, admin, clientId, enabled, actor) {
  if (typeof enabled !== 'boolean') throw Error('INVALID_ENROLLMENT');
  const ref = db.collection('walletEnrollments').doc(clientId);
  return db.runTransaction(async tx => {
    const [client, previous] = await Promise.all([tx.get(db.collection('users').doc(clientId)), tx.get(ref)]);
    if (!client.exists) throw Error('CLIENT_NOT_FOUND');
    const old = previous.data() || {};
    const data = { enabled, promptVersion: Number(old.promptVersion || 0) + (enabled && !old.enabled ? 1 : 0),
      updatedBy: actor, updatedAt: admin.firestore.FieldValue.serverTimestamp() };
    tx.set(ref, data, { merge: true });
    return { enabled, promptVersion: data.promptVersion };
  });
}

async function queuePersonalMessage(db, admin, clientId, text, requestId, actor, now = Date.now()) {
  if (typeof text !== 'string' || !text.trim() || text.trim().length > 240 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw Error('INVALID_MESSAGE');
  if (typeof requestId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(requestId)) throw Error('INVALID_REQUEST_ID');
  const receipt = db.collection('walletMessages').doc(crypto.createHash('sha256').update(clientId+':'+requestId).digest('hex'));
  const passRef = db.collection('walletPasses').doc(clientId);
  return db.runTransaction(async tx => {
    const [enrollment, pass, existing, cursor, registrations] = await Promise.all([
      tx.get(db.collection('walletEnrollments').doc(clientId)), tx.get(passRef), tx.get(receipt),
      tx.get(db.collection('walletMetadata').doc('updates')),
      tx.get(db.collection('walletRegistrations').where('clientId', '==', clientId).limit(1))
    ]);
    if (existing.exists) {
      if (existing.data().text !== text.trim()) throw Error('REQUEST_CONFLICT');
      return { queued: true, duplicate: true };
    }
    if (enrollment.data()?.enabled !== true) throw Error('WALLET_NOT_ENABLED');
    if (!pass.exists || registrations.empty) throw Error('CARD_NOT_INSTALLED');
    if (now - Number(pass.data().personalMessageSentMs || 0) < 60000) throw Error('MESSAGE_TOO_SOON');
    const updateTag = Math.max(Number(cursor.data()?.value || 0), Number(pass.data().updateTag || 0)) + 1;
    tx.set(db.collection('walletMetadata').doc('updates'), { value: updateTag });
    tx.update(passRef, { updateTag, lastPushStatus: 'queued', personalMessageText: text.trim(), personalMessageSentMs: now,
      lastUpdatedAt: admin.firestore.FieldValue.serverTimestamp() });
    tx.set(receipt, { clientId, text: text.trim(), actor, queuedAt: admin.firestore.FieldValue.serverTimestamp(), updateTag });
    return { queued: true, duplicate: false };
  });
}
module.exports = { hasPushRegistration, walletEnabled, setEnrollment, queuePersonalMessage };
