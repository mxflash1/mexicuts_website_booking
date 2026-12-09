'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createActionToken,
  deriveAuthenticationToken,
  hashToken,
  verifyActionToken
} = require('./security');

const secret = 'a-secure-test-secret-that-is-longer-than-32-characters';

test('derives a stable Wallet token without exposing the client ID', () => {
  const first = deriveAuthenticationToken('firebase-client-id', secret);
  const second = deriveAuthenticationToken('firebase-client-id', secret);
  assert.equal(first, second);
  assert.equal(first.includes('firebase-client-id'), false);
  assert.equal(hashToken(first).length, 64);
});

test('action tokens are purpose-bound, tamper-evident, and expiring', () => {
  const token = createActionToken({
    clientId: 'client-1', bookingId: 'booking-1', action: 'cancel', exp: 2000
  }, secret);
  const payload = verifyActionToken(token, secret, 1000 * 1000);
  assert.equal(payload.action, 'cancel');
  assert.throws(() => verifyActionToken(`${token}x`, secret, 1000 * 1000), /INVALID_ACTION_TOKEN/);
  assert.throws(() => verifyActionToken(token, secret, 3000 * 1000), /EXPIRED_ACTION_TOKEN/);
});
