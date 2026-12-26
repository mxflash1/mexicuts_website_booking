'use strict';

const http2 = require('node:http2');

// Wallet uses the pass signing certificate, the production APNs endpoint and {}.
function sendWalletPush(pushToken, passTypeIdentifier, environment = process.env) {
  return new Promise((resolve, reject) => {
    const session = http2.connect('https://api.push.apple.com', {
      cert: Buffer.from(environment.APPLE_WALLET_SIGNER_CERT_BASE64 || '', 'base64'),
      key: Buffer.from(environment.APPLE_WALLET_SIGNER_KEY_BASE64 || '', 'base64'),
      passphrase: environment.APPLE_WALLET_SIGNER_KEY_PASSPHRASE || undefined
    });
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      session.destroy();
      if (error) reject(error); else resolve(result);
    };
    const timer = setTimeout(() => finish(new Error('APNS_TIMEOUT')), 15000);
    session.on('error', error => finish(error));
    const request = session.request({
      ':method': 'POST', ':path': `/3/device/${encodeURIComponent(pushToken)}`,
      'apns-topic': passTypeIdentifier, 'apns-priority': '5',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + 86400), 'content-type': 'application/json'
    });
    let status;
    let body = '';
    request.on('response', headers => { status = headers[':status']; });
    request.on('data', chunk => { body += chunk; });
    request.on('error', error => finish(error));
    request.on('end', () => {
      let reason;
      try { reason = JSON.parse(body).reason; } catch {}
      if (status === 200) return finish(null, { accepted: true });
      if (status === 410 || reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic') {
        return finish(null, { accepted: false, invalid: true });
      }
      finish(new Error(`APNS_${status || 'FAILED'}:${reason || 'unknown'}`));
    });
    request.end('{}');
  });
}

async function pushPassUpdate(db, admin, clientId, send = sendWalletPush) {
  const passRef = db.collection('walletPasses').doc(clientId);
  const pass = (await passRef.get()).data();
  if (!pass) return { accepted: 0, registered: 0 };
  const registrations = await db.collection('walletRegistrations').where('clientId', '==', clientId).get();
  let accepted = 0;
  let failed = 0;
  for (const registration of registrations.docs) {
    const data = registration.data();
    const deviceRef = db.collection('walletDevices').doc(data.deviceLibraryIdentifier);
    const device = (await deviceRef.get()).data();
    if (!device?.pushToken) continue;
    try {
      const result = await send(device.pushToken, pass.passTypeIdentifier);
      if (result.accepted) accepted++;
      if (result.invalid) {
        // Remove only this registration if the token has not rotated meanwhile.
        await db.runTransaction(async tx => {
          const current = await tx.get(deviceRef);
          if (current.data()?.pushToken === device.pushToken) tx.delete(registration.ref);
        });
      }
    } catch { failed++; }
  }
  await passRef.update({
    lastPushStatus: failed ? 'failed' : accepted ? 'accepted' : 'no-devices',
    lastPushAcceptedDevices: accepted,
    lastPushAt: admin.firestore.FieldValue.serverTimestamp()
  });
  if (failed) throw new Error('WALLET_PUSH_FAILED');
  return { accepted, registered: registrations.size };
}

module.exports = { sendWalletPush, pushPassUpdate };
