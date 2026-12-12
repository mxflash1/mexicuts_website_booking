'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createAdminOnRequest } = require('./admin-access');
for (const scenario of [
  { name: 'missing', token: '', status: 401 },
  { name: 'invalid or revoked', token: 'bad', error: true, status: 401 },
  { name: 'customer', token: 'ok', claims: { uid: 'customer' }, status: 403 },
  { name: 'truthy fake admin', token: 'ok', claims: { admin: 'true' }, status: 403 },
  { name: 'admin', token: 'ok', claims: { admin: true }, status: 200 }
]) test(`privileged endpoint rejects unauthorized effects: ${scenario.name}`, async () => {
  let effects = 0, checked = 0;
  const wrap = createAdminOnRequest((options, handler) => handler, () => ({
    async verifyIdToken(token, revoked) {
      checked++; assert.equal(token, scenario.token); assert.equal(revoked, true);
      if (scenario.error) throw Error('revoked'); return scenario.claims;
    }
  }));
  const handler = wrap({}, () => { effects++; });
  const res = { code: 200, set() {}, status(c) { this.code = c; return this; }, json() {}, send() {} };
  await handler({ method: 'POST', headers: { authorization: scenario.token ? `Bearer ${scenario.token}` : '' } }, res);
  assert.equal(res.code, scenario.status); assert.equal(effects, scenario.status === 200 ? 1 : 0);
  assert.equal(checked, scenario.token ? 1 : 0);
});
test('all payment, diagnostic and maintenance exports use the admin guard', () => {
  const source = fs.readFileSync(require.resolve('./index.js'), 'utf8');
  for (const name of ['rebuildBookedSlots','sendBookingEmail','sendTestSMS','testGoogleSheetsBackup','testPaymentSheetAdd','updatePaymentStatus','listSheetUnsettledRows','confirmSheetRow','deletePaymentSheetRow','deletePaymentBooking','clearAllPendingPayments','fixMissingUserDocuments','fixUserNames','fixBookingCounts','debugBooking','updateFrequencyStatsNow']) {
    assert.match(source, new RegExp(`exports\\.${name} = adminOnRequest\\(`));
  }
});
test('preflight never runs privileged work', async () => {
  const handler = createAdminOnRequest((_, h) => h, () => { throw Error('auth called'); })({}, () => { throw Error('effect'); });
  const res = {set(){},status(code){assert.equal(code,204);return this;},send(){}};
  await handler({method:'OPTIONS',headers:{}},res);
});
test('owner email knowledge cannot self-grant admin and revoked tokens are checked', async () => {
  const vm = require('node:vm'), crypto = require('node:crypto');
  const source = fs.readFileSync(require.resolve('./index.js'), 'utf8');
  const block = source.slice(source.indexOf('exports.promoteSelfToAdmin ='), source.indexOf('// HTTP endpoint to delete a user completely'));
  let writes = 0;
  const ctx = { exports: {}, onRequest: (_, handler) => handler, crypto, console: {warn(){},error(){}},
    OWNER_EMAIL_SHA256: crypto.createHash('sha256').update('owner@example.test').digest('hex'),
    admin: { auth: () => ({ async verifyIdToken(token, revoked) { assert.equal(revoked,true); return {uid:'attacker',email:'owner@example.test'}; }, async getUser(){ writes++; } }) }
  };
  vm.runInNewContext(block,ctx);
  const res = {set(){},status(code){this.code=code;return this;},json(){},send(){}};
  await ctx.exports.promoteSelfToAdmin({method:'POST',body:{idToken:'token'}},res);
  assert.equal(res.code,403);assert.equal(writes,0);
});
test('production function module loads with the installed Firebase SDK', () => {
  const { spawnSync } = require('node:child_process');
  const result = spawnSync(process.execPath, ['-e', 'const f=require("./index.js"); if(typeof f.updatePaymentStatus!=="function" || typeof f.downloadWalletPass!=="function") process.exit(1)'], { cwd: __dirname, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});
