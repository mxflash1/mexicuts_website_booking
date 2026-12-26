'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDownloadHandler } = require('./download');
const { createActionToken, verifyActionToken } = require('./security');
const secret = 'test-secret-at-least-thirty-two-characters';
function setup() {
  const state = { enabled: true, time: 1000000, sent: [], installed: false };
  const handler = createDownloadHandler({
    requireUser: async req => { if (req.headers.authorization !== 'Bearer valid') throw Error('UNAUTHENTICATED'); return {uid:'harvey'}; },
    getEnrollment: async uid => { assert.equal(uid,'harvey'); return {enabled:state.enabled}; },
    isInstalled: async () => state.installed,
    sendPass: async (res, uid) => { state.sent.push(uid); res.set('Content-Type','application/vnd.apple.pkpass');return res.send(Buffer.from('PK')); },
    getSecret: () => secret, now: () => state.time
  });
  state.request = async (query={}, auth=true) => {
    const res={code:200,headers:{},set(k,v){this.headers[k]=v;return this;},status(code){this.code=code;return this;},json(body){this.body=body;return this;},send(body){this.body=body;return this;}};
    await handler({method:'GET',query,headers:auth?{authorization:'Bearer valid'}:{}},res);return res;
  };
  return state;
}
test('authenticated preparation returns a scoped ticket, then direct navigation returns pass bytes',async()=>{
 const h=setup(), prepared=await h.request({prepare:'1'});
 assert.equal(prepared.code,200);assert.equal(h.sent.length,0);
 assert.throws(()=>verifyActionToken(prepared.body.token,secret,h.time));
 const pass=await h.request({ticket:prepared.body.token},false);
 assert.equal(pass.headers['Content-Type'],'application/vnd.apple.pkpass');assert.ok(Buffer.isBuffer(pass.body));
 assert.equal(pass.headers['Cache-Control'],'private, no-store');assert.equal(pass.headers['Referrer-Policy'],'no-referrer');
 assert.deepEqual(h.sent,['harvey']);
});
test('anonymous preparation, tampered, expired and booking-action tickets cannot download',async()=>{
 const h=setup();assert.equal((await h.request({prepare:'1'},false)).code,401);
 const {body:{token}}=await h.request({prepare:'1'});
 for(const ticket of [token+'x','',createActionToken({clientId:'harvey',action:'book',exp:2000},secret)]) assert.equal((await h.request({ticket},false)).code,401);
 h.time+=120000;assert.equal((await h.request({ticket:token},false)).code,401);assert.equal(h.sent.length,0);
});
test('revoking enrollment blocks preparation and redemption of an existing ticket',async()=>{
 const h=setup();const {body:{token}}=await h.request({prepare:'1'});h.enabled=false;
 assert.equal((await h.request({prepare:'1'})).code,403);assert.equal((await h.request({ticket:token},false)).code,403);assert.equal(h.sent.length,0);
});
test('status remains authenticated and a download alone is not an installation',async()=>{
 const h=setup();await h.request();assert.equal((await h.request({status:'1'})).body.installed,false);
 assert.equal((await h.request({status:'1'},false)).code,401);
 h.installed=true;assert.equal((await h.request({status:'1'})).body.installed,true);
});
