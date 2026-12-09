'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { deriveBookingState } = require('./booking-state');
const { buildStoreCardModel } = require('./pass-model');

const base = {
  client: { name: 'Alex Client' },
  passIdentity: {
    passTypeIdentifier: 'pass.au.mexicuts.client', serialNumber: 'serial-1', authenticationToken: 'secret', memberIdentifier: 'MX-1234'
  },
  configuration: {
    teamIdentifier: 'TEAM123', webServiceURL: 'https://example.com/wallet', defaultBarber: 'Matias', location: 'Peregian Springs', showVisitCount: true
  }
};

test('upcoming Store Card exposes client, appointment, barber, member and secure action fields', () => {
  const bookingState = deriveBookingState([
    { id: 'booking-1', timeSlot: '2026-09-18 02:30 PM', status: 'approved', barber: 'Matias' }
  ], new Date('2026-08-26T00:00:00+10:00'));
  const model = buildStoreCardModel({
    ...base,
    bookingState,
    actions: [
      { type: 'reschedule', bookingId: 'booking-1', url: 'https://example.com/?walletAction=opaque-one' },
      { type: 'cancel', bookingId: 'booking-1', url: 'https://example.com/?walletAction=opaque-two' }
    ]
  });
  assert.ok(model.storeCard);
  assert.equal(model.eventTicket, undefined);
  assert.equal(model.storeCard.headerFields[0].value, 'Alex Client');
  assert.equal(model.storeCard.primaryFields[0].label, 'NEXT APPOINTMENT');
  assert.equal(model.storeCard.secondaryFields[0].label, 'TIME');
  assert.deepEqual(model.storeCard.backFields.filter(field => field.key.startsWith('action-')).map(field => field.key), ['action-reschedule', 'action-cancel']);
  assert.equal(JSON.stringify(model).includes('booking-1'), false);
});

test('no-upcoming Store Card shows last appointment and keeps due messaging off the front', () => {
  const bookingState = deriveBookingState([
    { id: 'booking-0', timeSlot: '2026-08-01 09:00 AM', status: 'approved' }
  ], new Date('2026-08-26T00:00:00+10:00'));
  const model = buildStoreCardModel({
    ...base,
    bookingState,
    actions: [{ type: 'book', url: 'https://example.com/?walletAction=opaque' }],
    notificationState: { value: 'frequency:cycle-1', changeMessage: "Looks like it's about time for your next cut." }
  });
  assert.equal(model.storeCard.primaryFields[0].label, 'LAST APPOINTMENT');
  assert.equal(model.storeCard.backFields.some(field => field.key === 'action-book'), true);
  const front = JSON.stringify({
    headerFields: model.storeCard.headerFields,
    primaryFields: model.storeCard.primaryFields,
    secondaryFields: model.storeCard.secondaryFields,
    auxiliaryFields: model.storeCard.auxiliaryFields
  });
  assert.equal(front.includes('about time'), false);
  assert.equal(model.storeCard.backFields.find(field => field.key === 'notification-state').changeMessage.includes('next cut'), true);
});

test('first personal message updates an existing change-message field',()=>{
 const context={...base,bookingState:{kind:'no-upcoming',completedAppointments:[]},actions:[]};
 const original=buildStoreCardModel(context).storeCard.backFields.find(f=>f.key==='personal-message');
 const updated=buildStoreCardModel({...context,passIdentity:{...base.passIdentity,personalMessageText:'See you soon',personalMessageSentMs:100000}}).storeCard.backFields.find(f=>f.key==='personal-message');
 assert.equal(original.changeMessage,'%@');assert.equal(updated.changeMessage,'%@');assert.notEqual(original.value,updated.value);assert.match(updated.value,/See you soon/);
});


test('MexiCard keeps status-only updates silent before and after booking', () => {
 const empty={kind:'no-upcoming',completedAppointments:[]};
 const upcoming=deriveBookingState([{id:'b1',timeSlot:'2026-12-13 12:30 PM',status:'approved'}],new Date('2026-12-09T00:00:00Z'));
 for(const bookingState of [empty,upcoming]) {
  const model=buildStoreCardModel({...base,bookingState,actions:[]});
  assert.equal(model.description,'MexiCard');
  assert.equal(model.backgroundColor,'rgb(0, 0, 0)');
  const front=[...model.storeCard.primaryFields,...model.storeCard.secondaryFields];
  assert.equal(front.some(field=>field.changeMessage),false);
  assert.equal(model.organizationName,'MexiCard');
  assert.equal(model.storeCard.backFields.find(field=>field.key==='notification-state').changeMessage,undefined);
 }
});


test('generated model is accepted by the production pass packager', () => {
 const {PKPass}=require('passkit-generator');
 const model=buildStoreCardModel({...base,passIdentity:{...base.passIdentity,authenticationToken:'0123456789abcdef'},bookingState:{kind:'no-upcoming',completedAppointments:[]},actions:[]});
 const pass=new PKPass({'pass.json':Buffer.from(JSON.stringify(model))});
 assert.equal(pass.type,'storeCard');
});
