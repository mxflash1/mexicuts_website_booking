'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { getOrCreatePassIdentity } = require('./repository');
const { database, admin, initial } = require('./test-support');

test('an existing pass cannot be signed with a different pass-type configuration', async () => {
  const { db, data } = database(initial);
  const before = structuredClone(data.get('walletPasses/c1'));
  await assert.rejects(getOrCreatePassIdentity(db, admin, {
    clientId: 'c1', passTypeIdentifier: 'pass.new', authenticationToken: 'auth'
  }), /WALLET_PASS_IDENTITY_MISMATCH/);
  assert.deepEqual(data.get('walletPasses/c1'), before);
  assert.equal(data.has('walletMetadata/updates'), false);
});

test('the matching configuration retains the issued serial and member identity', async () => {
  const { db, data } = database(initial);
  data.get('walletPasses/c1').memberIdentifier = 'MX-MEMBER';
  const pass = await getOrCreatePassIdentity(db, admin, {
    clientId: 'c1', passTypeIdentifier: 'pass.test', authenticationToken: 'auth'
  });
  assert.equal(pass.serialNumber, 's1');
  assert.equal(pass.memberIdentifier, 'MX-MEMBER');
  assert.equal(pass.authenticationToken, 'auth');
});
