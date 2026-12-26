'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { database, admin, initial } = require('./test-support');
const { walletEnabled, setEnrollment, queuePersonalMessage } = require('./enrollment');
const { buildStoreCardModel } = require('./pass-model');

test('invitation defaults off and cannot be enabled through the user profile', async () => {
 const h=database({'users/c1':{walletEnabled:true}});
 assert.equal(await walletEnabled(h.db,'c1'),false);
 const on=await setEnrollment(h.db,admin,'c1',true,'owner');
 assert.equal(on.enabled,true);assert.equal(on.promptVersion,1);
 await setEnrollment(h.db,admin,'c1',false,'owner');
 assert.equal(await walletEnabled(h.db,'c1'),false);
 assert.equal((await setEnrollment(h.db,admin,'c1',true,'owner')).promptVersion,2);
 await assert.rejects(setEnrollment(h.db,admin,'missing',true,'owner'),/CLIENT_NOT_FOUND/);
});

test('personal messages require invitation and installation', async () => {
 for(const missing of ['walletEnrollments/c1','walletRegistrations/r1','walletPasses/c1']) {
  const h=database(initial);h.data.delete(missing);
  await assert.rejects(queuePersonalMessage(h.db,admin,'c1','See you soon','request-1234567890','owner',100000),/WALLET_NOT_ENABLED|CARD_NOT_INSTALLED/);
 }
});

test('messages bump the card once, preserve booking notices and enforce rate and length limits', async () => {
 const h=database(initial);h.data.get('walletPasses/c1').lastNotificationType='appointment-24h:b1';
 await queuePersonalMessage(h.db,admin,'c1','Hello Matias','request-1234567890','owner',100000);
 const tag=h.data.get('walletPasses/c1').updateTag;
 const repeated=await queuePersonalMessage(h.db,admin,'c1','Hello Matias','request-1234567890','owner',100001);
 assert.equal(repeated.duplicate,true);assert.equal(h.data.get('walletPasses/c1').updateTag,tag);
 assert.equal(h.data.get('walletPasses/c1').lastNotificationType,'appointment-24h:b1');
 await assert.rejects(queuePersonalMessage(h.db,admin,'c1','Changed text','request-1234567890','owner',200000),/REQUEST_CONFLICT/);
 await assert.rejects(queuePersonalMessage(h.db,admin,'c1','Hi','request-1234567891','owner',100001),/MESSAGE_TOO_SOON/);
 await assert.rejects(queuePersonalMessage(h.db,admin,'c1','x'.repeat(241),'request-1234567892','owner',200000),/INVALID_MESSAGE/);
});


test('personal message stays on the card alongside the normal appointment notification',()=>{
 const model=buildStoreCardModel({client:{name:'Test'},passIdentity:{memberIdentifier:'MX-1',personalMessageText:'Thanks for visiting',personalMessageSentMs:100000},bookingState:{kind:'no-upcoming',completedAppointments:[]},actions:[],configuration:{},notificationState:{value:'Appointment confirmed',changeMessage:'%@'}});
 const fields=model.storeCard.backFields;
 assert.match(fields.find(f=>f.key==='personal-message').value,/Thanks for visiting/);
 assert.equal(fields.find(f=>f.key==='personal-message').changeMessage,'%@');
 assert.equal(fields.find(f=>f.key==='notification-state').value,'Appointment confirmed');
});
