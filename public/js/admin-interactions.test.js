'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return {promise,resolve,reject}; };
const flush = () => new Promise(resolve => setImmediate(resolve));
function setup(files) {
  const {document, window} = parseHTML(fs.readFileSync(require.resolve('../admin_mxcts2010.html'), 'utf8'));
  const records = { bookings: new Map(), users: new Map() };
  const calls = { writes: [], reads: [], requests: [], reloads: 0, timers: [] };
  let writeGate = null, fetchGate = null;
  const snapshot = docs => ({ docs, empty: !docs.length, size: docs.length, forEach: fn => docs.forEach(fn) });
  const db = { collection(name) {
    const filters=[];
    const query={where(...filter){filters.push(filter);return query;},async get(){calls.reads.push(name);return snapshot([...records[name]||[]].filter(([id,data])=>filters.every(([field,op,val])=>op==='in'?val.includes(data[field]):data[field]===val)).map(([id,data])=>({id,data:()=>({...data})})));},doc(id){return {id, async get(){const data=records[name]?.get(id);return {exists:!!data,data:()=>data};},async update(data){calls.writes.push({name,id,data});if(writeGate)await writeGate.promise;Object.assign(records[name].get(id),data);},async delete(){calls.writes.push({name,id,deleted:true});if(writeGate)await writeGate.promise;records[name]?.delete(id);}};}};return query;
  }};
  const sandbox={document,console:{log(){},warn(){},error(){}},Intl,Date,Map,Set,Promise,URLSearchParams,db,innerWidth:390,innerHeight:844,isAdmin:true,
    setTimeout(fn,ms){calls.timers.push({fn,ms});return calls.timers.length;},clearTimeout(){},requestAnimationFrame(){},
    location:{search:'',reload(){calls.reloads++;}},addEventListener(){},
    fetch:async(url,options)=>{calls.requests.push({url,options});if(fetchGate)return fetchGate.promise;return {ok:true,text:async()=>'{"success":true}',json:async()=>({success:true,rows:[]})};},
    firebaseConfigManager:{loadConfig:async()=>({projectId:'test'})},
    firebase:{initializeApp(){},firestore:()=>db},
    AdminAvailabilityManager:class{constructor(){this.config={businessHours:{},blockedTimes:{}};}async loadConfig(){}generateAdminForm(){return '';}setupEventListeners(){}initializeBlockedDates(){}initializeBlockedTimes(){}isDateBlocked(){return false;}getHoursForDate(){return {enabled:false};}},
    FullCalendar:{Calendar:class {constructor(el,options){this.events=new Map(options.events.filter(e=>e.id).map(e=>[e.id,e]));sandbox.calendar=this;}render(){}getEventById(id){return this.events.has(id)?{remove:()=>this.events.delete(id)}:null;}addEvent(event){this.events.set(event.id,event);}}}
  };
  sandbox.window=sandbox;const context=vm.createContext(sandbox);
  for(const file of ['admin-actions.js',...files])vm.runInContext(fs.readFileSync(require.resolve('./'+file),'utf8'),context,{filename:file});
  return {document,window,context,records,calls,run:code=>vm.runInContext(code,context),gateWrites:gate=>{writeGate=gate;},gateFetch:gate=>{fetchGate=gate;},start:()=>document.dispatchEvent(new window.Event('DOMContentLoaded'))};
}
function booking(name='Test client'){const day=new Date(Date.now()-86400000).toISOString().slice(0,10);return {name,phone:'0400000000',timeSlot:day+' 12:00 PM',status:'approved',price:20};}

test('payment shows immediate feedback, one write/request for repeated taps, and no success dialog',async()=>{
 const h=setup(['admin-payments.js']);h.records.bookings.set('b1',booking());await h.run('loadPendingPayments()');
 const gate=deferred();h.gateWrites(gate);const before=performance.now();const action=h.run("setPaymentMethod('b1','cash')");
 assert.match(h.document.querySelector('[data-payment-id]').textContent,/Saving payment method/);assert.ok(performance.now()-before<100);
 await h.run("setPaymentMethod('b1','card')");await flush();assert.equal(h.calls.writes.length,1);assert.equal(h.calls.requests.length,0);
 assert.equal(h.document.querySelector('[data-payment-id] button').disabled,true);
 gate.resolve();await action;assert.equal(h.calls.requests.length,1);assert.match(h.document.querySelector('[data-payment-id]').textContent,/Mark as paid/);assert.equal(h.calls.reads.length,1);assert.equal(h.calls.reloads,0);
});
test('failed payment stays visible, unlocks controls, and permits a deliberate retry',async()=>{
 const h=setup(['admin-payments.js']);h.records.bookings.set('b1',booking());await h.run('loadPendingPayments()');
 const gate=deferred();h.gateFetch(gate);const action=h.run("setPaymentMethod('b1','cash')");await flush();gate.reject(new Error('Network unavailable'));await action;
 assert.match(h.document.querySelector('[data-payment-id]').textContent,/Network unavailable/);assert.equal(h.document.querySelector('[data-payment-id] button').disabled,false);
 h.gateFetch(null);await h.run("setPaymentMethod('b1','cash')");assert.match(h.document.querySelector('[data-payment-id]').textContent,/Mark as paid/);
});
test('payment confirmation is single-use and does not reread the booking',async()=>{
 const h=setup(['admin-payments.js']);h.records.bookings.set('b1',{...booking(),paymentMethod:'cash'});await h.run('loadPendingPayments()');
 const gate=deferred();h.gateFetch(gate);const action=h.run("confirmPaymentReceived('b1')");await h.run("confirmPaymentReceived('b1')");
 h.document.getElementById('confirmOk').onclick();await flush();assert.equal(h.calls.requests.length,1);assert.match(h.document.querySelector('[data-payment-id]').textContent,/Confirming payment/);
 gate.resolve({ok:true,text:async()=>'{"success":true}'});await action;assert.equal(h.document.querySelector('[data-payment-id]'),null);assert.equal(h.calls.reads.length,1);
});
test('cancelled deletion performs no request and unlocks the row',async()=>{
 const h=setup(['admin-payments.js']);h.records.bookings.set('b1',booking());await h.run('loadPendingPayments()');
 const action=h.run("deleteBookingPayment('b1','Test')");h.document.getElementById('confirmCancel').onclick();await action;
 assert.equal(h.calls.requests.length,0);assert.match(h.document.querySelector('[data-payment-id]').textContent,/not deleted/);assert.equal(h.document.querySelector('[data-payment-id] button').disabled,false);
});
test('edited price is saved before payment method without blur-triggered submission',async()=>{
 const h=setup(['admin-payments.js']);h.records.bookings.set('b1',booking());await h.run('loadPendingPayments()');
 const input=h.document.getElementById('price-b1');assert.equal(input.getAttribute('onchange'),null);input.value='35';await h.run("setPaymentMethod('b1','cash')");
 assert.equal(h.calls.writes[0].data.price,35);assert.equal(h.records.bookings.get('b1').price,35);
});
test('client approval removes pending row and updates client list without another read',async()=>{
 const h=setup(['admin-clients.js']);h.records.users.set('c1',{name:'Test',accountStatus:'pending'});await h.run('loadClients()');await h.run('loadPendingClients()');
 const gate=deferred();h.gateWrites(gate);const action=h.run("approveClient('c1')");assert.match(h.document.getElementById('pendingClientsList').textContent,/Approving client/);
 await h.run("approveClient('c1')");assert.equal(h.calls.writes.length,1);gate.resolve();await action;
 assert.equal(h.document.querySelector('#pendingClientsList [data-client-id]'),null);assert.match(h.document.querySelector('#clientsList [data-client-status]').textContent,/approved/);assert.equal(h.calls.reads.length,2);
});
test('two booking approvals can finish independently, with no reload or follow-up collection read',async()=>{
 const h=setup(['admin.js']);h.records.bookings.set('b1',{...booking(),status:'pending'});h.records.bookings.set('b2',{...booking(),status:'pending'});h.start();await flush();await h.run('loadPendingBookings()');
 const initialReads=h.calls.reads.length;const gate=deferred();h.gateWrites(gate);
 const first=h.run("approvePendingBooking('b1')");const second=h.run("approvePendingBooking('b2')");await h.run("approvePendingBooking('b1')");
 assert.equal(h.calls.writes.length,2);assert.match(h.document.getElementById('pendingBookingsList').textContent,/Accepting booking/);gate.resolve();await Promise.all([first,second]);
 assert.equal(h.calls.reloads,0);assert.equal(h.calls.reads.length,initialReads);assert.equal(h.context.calendar.events.size,2);assert.equal(h.document.querySelector('[data-pending-booking]'),null);
 assert.equal(h.calls.timers.some(t=>t.ms===800),false);
});
test('client detail loading appears synchronously and closing prevents a late response reopening it',async()=>{
 const h=setup(['admin-clients.js']);h.records.users.set('c1',{name:'Test'});const action=h.run("viewClientDetails('c1')");
 assert.match(h.document.getElementById('clientDetailsModal').textContent,/Loading client details/);h.run('closeClientModal()');await action;assert.equal(h.document.getElementById('clientDetailsModal'),null);
});

test('sheet reconciliation distinguishes matches, missing records, duplicates and conflicts',()=>{
 const h=setup(['admin-payments.js']);
 h.context.rows=[{who:' Test  Client ',whenCut:'1 December 2026',amount:'$20'}];
 h.context.bookings=[{name:'test client',timeSlot:'2026-12-01 12:00 PM',price:20,status:'approved'}];
 assert.equal(h.run('reconcilePaymentRows(rows,bookings)[0].matchStatus'),'matched');
 assert.equal(h.run('reconcilePaymentRows(rows,[])[0].matchStatus'),'missing');
 assert.equal(h.run('reconcilePaymentRows([...rows,...rows],bookings)[0].matchStatus'),'review');
 assert.equal(h.run('reconcilePaymentRows(rows,[...bookings,...bookings])[0].matchStatus'),'review');
 assert.equal(h.run("reconcilePaymentRows(rows,[{...bookings[0],paymentStatus:'paid'}])[0].matchStatus"),'review');
 assert.equal(h.run("reconcilePaymentRows(rows,[{...bookings[0],price:25}])[0].matchStatus"),'review');
 assert.equal(h.run("reconcilePaymentRows([{...rows[0],whenCut:'invalid'}],bookings)[0].matchStatus"),'review');
});
test('outstanding bookings older than 30 days remain visible; future and settled bookings do not',async()=>{
 const h=setup(['admin-payments.js']);
 h.records.bookings.set('old',{...booking(),timeSlot:'2020-01-01 12:00 PM'});
 h.records.bookings.set('future',{...booking(),timeSlot:'2099-01-01 12:00 PM'});
 h.records.bookings.set('paid',{...booking(),paymentStatus:'paid',paymentMethod:'cash'});
 await h.run('loadPendingPayments()');
 assert.equal(h.document.querySelectorAll('[data-payment-id]').length,1);
 assert.equal(h.document.querySelector('[data-payment-id]').dataset.paymentId,'old');
});
test('sheet UI hides verified matches, labels conflicts, and fails closed on database errors',async()=>{
 const h=setup(['admin-payments.js']);
 h.records.bookings.set('b1',{name:'Test client',timeSlot:'2026-12-01 12:00 PM',price:20,status:'approved'});
 h.context.fetch=async()=>({ok:true,json:async()=>({success:true,rows:[{who:'Test client',whenCut:'1 December 2026',amount:'$20'},{who:'Missing client',whenCut:'2 December 2026',amount:'$20'}]})});
 await h.run('loadUnmatchedSheetRows()');
 const el=h.document.getElementById('unmatchedSheetRowsList');
 assert.doesNotMatch(el.textContent,/Test client/);assert.match(el.textContent,/Missing client/);assert.match(el.textContent,/No matching booking/);
 h.records.bookings.get('b1').paymentStatus='paid';await h.run('loadUnmatchedSheetRows()');
 assert.match(el.textContent,/Needs review/);
 assert.equal(el.querySelector('.list-card').querySelector('button'),null);
 h.context.db={collection(){throw Error('Offline');}};await h.run('loadUnmatchedSheetRows()');
 assert.match(el.textContent,/Couldn't load sheet rows/);assert.equal(el.querySelector('button'),null);
});
