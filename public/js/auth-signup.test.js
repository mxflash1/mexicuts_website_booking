'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

test('signup creates a pending profile without reading or claiming guest bookings', async () => {
  const user = { uid: 'new', email: '0400000000@mexicuts.local' };
  const context = { window: {}, firebase: { firestore: { FieldValue: { serverTimestamp: () => 123 } } } };
  vm.runInNewContext(fs.readFileSync(require.resolve('./auth.js'), 'utf8'), context);
  const manager = Object.create(context.window.AuthManager.prototype);
  const reads = [];
  let profile;
  manager.updateUI = () => {};
  manager.db = { collection(name) {
    reads.push(name);
    return { doc: () => ({
      get: async () => ({ exists: !!profile, data: () => profile }),
      set: async data => { profile = data; }
    }) };
  } };
  manager.auth = { async createUserWithEmailAndPassword() {
    await manager.handleAuthStateChange(user);
    return { user };
  } };
  const result = await manager.signUp('+61400000000', 'test-password', 'Test Client');
  assert.equal(result.success, true);
  assert.deepEqual([...new Set(reads)], ['users']);
  assert.equal(profile.accountStatus, 'pending');
  assert.equal(profile.name, 'Test Client');
  assert.equal(manager.currentUser.uid, 'new');
  assert.equal(manager.currentUser.bookingCount, 0);
});
