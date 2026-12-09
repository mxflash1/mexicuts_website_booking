'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { routeClientNotification } = require('./notification-routing');
const { pushPassUpdate } = require('./push-service');
const { markPassUpdated, listUpdatedPasses } = require('./repository');

const { database, admin, initial } = require('./test-support');

test('installed cards queue updates without SMS and retain the notification reason', async () => {
  const h = database(initial); let sms = 0;
  const result = await routeClientNotification(h.db, admin, { userId: 'c1' }, 'b1', 'appointment-24h', async () => { sms++; });
  assert.equal(sms, 0); assert.equal(result.channel, 'wallet'); assert.equal(result.status, 'queued');
  assert.equal(h.data.get('walletPasses/c1').lastNotificationType, 'appointment-24h:b1');
});

test('missing installations, missing identities, guests and disabled rollout use SMS', async () => {
  for (const condition of ['registration', 'identity', 'guest', 'disabled', 'not-invited']) {
    const h = database(initial); let sms = 0;
    if (condition === 'not-invited') h.data.delete('walletEnrollments/c1');
    if (condition === 'registration') h.data.delete('walletRegistrations/r1');
    if (condition === 'identity') h.data.delete('walletPasses/c1');
    if (condition === 'disabled') h.data.set('settings/wallet', { enabled: false });
    const result = await routeClientNotification(h.db, admin, condition === 'guest' ? {} : { userId: 'c1' }, 'b1', 'booking-confirmation', async () => { sms++; return { sid: 'sms1' }; });
    assert.equal(sms, 1); assert.equal(result.channel, 'sms');
  }
});

test('APNs acceptance is recorded as acceptance, never device delivery', async () => {
  const h = database(initial);
  const result = await pushPassUpdate(h.db, admin, 'c1', async (token, topic) => {
    assert.equal(token, 'token'); assert.equal(topic, 'pass.test'); return { accepted: true };
  });
  assert.equal(result.accepted, 1); assert.equal(h.data.get('walletPasses/c1').lastPushStatus, 'accepted');
});

test('invalid tokens remove registrations; transient failures remain retryable', async () => {
  const h = database(initial);
  await pushPassUpdate(h.db, admin, 'c1', async () => ({ invalid: true }));
  assert.equal(h.data.has('walletRegistrations/r1'), false);
  const next = database(initial);
  await assert.rejects(pushPassUpdate(next.db, admin, 'c1', async () => { throw Error('503'); }), /WALLET_PUSH_FAILED/);
  assert.equal(next.data.has('walletRegistrations/r1'), true);
  assert.equal(next.data.get('walletPasses/c1').lastPushStatus, 'failed');
});

test('invalid response for an old token does not delete a rotated registration', async () => {
  const h = database(initial);
  await pushPassUpdate(h.db, admin, 'c1', async () => {
    h.data.set('walletDevices/d1', { pushToken: 'new-token' }); return { invalid: true };
  });
  assert.equal(h.data.has('walletRegistrations/r1'), true);
});

test('a shared update cursor does not miss a slower-changing pass on the same device', async () => {
  const h = database({ ...initial,
    'walletMetadata/updates': { value: 100 },
    'walletPasses/c2': { clientId: 'c2', passTypeIdentifier: 'pass.test', updateTag: 100, serialNumber: 's2' },
    'walletRegistrations/r2': { clientId: 'c2', deviceLibraryIdentifier: 'd1', passTypeIdentifier: 'pass.test' }
  });
  await markPassUpdated(h.db, admin, 'c1');
  const changed = await listUpdatedPasses(h.db, { deviceLibraryIdentifier: 'd1', passTypeIdentifier: 'pass.test', previousLastUpdated: '100' });
  assert.deepEqual(changed.serialNumbers, ['s1']); assert.equal(changed.lastUpdated, '101');
});

test('orphaned registrations and empty push tokens keep appointment SMS', async () => {
 for (const missing of [true, false]) {
  const h=database(initial);let sms=0;
  if(missing)h.data.delete('walletDevices/d1');else h.data.set('walletDevices/d1',{pushToken:''});
  const result=await routeClientNotification(h.db,admin,{userId:'c1'},'b1','appointment-24h',async()=>{sms++;return {sid:'sms1'};});
  assert.equal(result.channel,'sms');assert.equal(sms,1);assert.equal(h.data.get('walletPasses/c1').updateTag,2);
 }
});
test('a valid second device still receives Wallet routing without SMS', async () => {
 const h=database(initial);h.data.delete('walletDevices/d1');
 h.data.set('walletRegistrations/r2',{clientId:'c1',deviceLibraryIdentifier:'d2'});h.data.set('walletDevices/d2',{pushToken:'new-token'});
 const result=await routeClientNotification(h.db,admin,{userId:'c1'},'b1','booking-confirmation',async()=>{throw Error('Unexpected SMS');});
 assert.equal(result.channel,'wallet');
});
