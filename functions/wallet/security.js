'use strict';

const crypto = require('crypto');

function deriveAuthenticationToken(clientId, secret) {
  if (!secret || secret.length < 32) throw new Error('WALLET_AUTH_SECRET must be at least 32 characters');
  return crypto.createHmac('sha256', secret).update(`wallet-pass:${clientId}`).digest('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function createActionToken(payload, secret) {
  if (!secret || secret.length < 32) throw new Error('WALLET_ACTION_SECRET must be at least 32 characters');
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

function verifyActionToken(token, secret, now = Date.now()) {
  const [encoded, signature, extra] = String(token || '').split('.');
  if (!encoded || !signature || extra) throw new Error('INVALID_ACTION_TOKEN');
  const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  if (!safeEqual(signature, expected)) throw new Error('INVALID_ACTION_TOKEN');
  const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  if (!payload.exp || payload.exp <= Math.floor(now / 1000)) throw new Error('EXPIRED_ACTION_TOKEN');
  return payload;
}

module.exports = {
  createActionToken,
  deriveAuthenticationToken,
  hashToken,
  safeEqual,
  verifyActionToken
};
