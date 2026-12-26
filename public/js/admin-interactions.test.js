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
  const records = { bookings: new Map(), users: new Map(), bookedSlots: new Map() };
  const calls = { writes: [], reads: [], requests: [], reloads: 0, timers: [] };
  let writeGate = null, fetchGate = null;
  const snapshot = docs => ({ docs, empty: !docs.length, size: docs.length, forEach: fn => docs.forEach(fn) });
  const db = { collection(name) {
    const filters=[];
    const query={where(...filter){filters.push(filter);return query;},async get(){calls.reads.push(name);return snapshot([...records[name]||[]].filter(([id,data])=>filters.every(([field,op,val])=>op==='in'?val.includes(data[field]):data[field]===val)).map(([id,data])=>({id,ref:query.doc(id),data:()=>({...data})})));},doc(id='new-booking'){return {id, async set(data){calls.writes.push({name,id,data});if(writeGate)await writeGate.promise;records[name].set(id,{...data});}, async get(){const data=records[name]?.get(id);return {exists:!!data,data:()=>data};},async update(data){calls.writes.push({name,id,data});if(writeGate)await writeGate.promise;Object.assign(records[name].get(id),data);},async delete(){calls.writes.push({name,id,deleted:true});if(writeGate)await writeGate.promise;records[name]?.delete(id);}};}};return query;
  }};
  db.runTransaction = async callback => {
    const writes = [];
    await callback({get: ref => ref.get(), update: (ref,data) => writes.push(() => ref.update(data))});
    await Promise.all(writes.map(write => write()));
  };
  const sandbox={document,console:{log(){},warn(){},error(){}},Intl,Date,Map,Set,Promise,URLSearchParams,db,innerWidth:390,innerHeight:844,isAdmin:true,
    setTimeout(fn,ms){calls.timers.push({fn,ms});return calls.timers.length;},clearTimeout(){},requestAnimationFrame(){},
    location:{search:'',reload(){calls.reloads++;}},addEventListener(){},
    fetch:async(url,options)=>{calls.requests.push({url,options});if(fetchGate)return fetchGate.promise;return {ok:true,text:async()=>'{"success":true}',json:async()=>({success:true,rows:[]})};},
    firebaseConfigManager:{loadConfig:async()=>({projectId:'test'})},
    firebase:{initializeApp(){},firestore:()=>db,auth:()=>({currentUser:{getIdToken:async()=> 'test-token'}})},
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
test('client approval removes pending row and refreshes ownership without reloading clients',async()=>{
 const h=setup(['admin-clients.js']);h.records.users.set('c1',{name:'Test',accountStatus:'pending'});await h.run('loadClients()');await h.run('loadPendingClients()');
 const gate=deferred();h.gateWrites(gate);const action=h.run("approveClient('c1')");assert.match(h.document.getElementById('pendingClientsList').textContent,/Approving client/);
 await h.run("approveClient('c1')");await flush();assert.equal(h.calls.writes.length,1);gate.resolve();await action;
 assert.equal(h.document.querySelector('#pendingClientsList [data-client-id]'),null);assert.match(h.document.querySelector('#clientsList [data-client-status]').textContent,/approved/);assert.equal(h.calls.reads.filter(name=>name==='users').length,2);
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

test('no-show clears payments immediately and after reload while preserving the booking and payment fields', async()=>{
 const h=setup(['admin-payments.js','admin-redesign.js']);h.records.bookings.set('b1',{...booking(),paymentStatus:'pending',paymentMethod:'cash'});await h.run('loadPendingPayments()');
 const action=h.run("AdminPresentation.toggleNoShow('b1')");assert.match(h.document.querySelector('[data-payment-id]').textContent,/Updating attendance/);await flush();
 await h.run("AdminPresentation.toggleNoShow('b1')");assert.equal(h.calls.writes.length,0);h.document.getElementById('confirmOk').onclick();await action;
 assert.equal(h.calls.writes.length,1);assert.deepEqual(Object.keys(h.calls.writes[0].data).sort(),['attendanceBeforeNoShow','attendanceStatus']);assert.equal(h.records.bookings.get('b1').paymentStatus,'pending');assert.equal(h.records.bookings.get('b1').status,'approved');assert.equal(h.records.bookings.get('b1').attendanceStatus,'no-show');assert.equal(h.records.bookings.get('b1').paymentMethod,'cash');assert.equal(h.document.querySelector('[data-payment-id]'),null);assert.equal(h.document.getElementById('pendingPaymentsCount').textContent,'0');
 await h.run('loadPendingPayments()');assert.equal(h.document.querySelector('[data-payment-id]'),null);assert.match(h.document.getElementById('pendingPaymentsList').textContent,/No outstanding booking payments/);
 const undo=h.run("AdminPresentation.toggleNoShow('b1')");await flush();h.document.getElementById('confirmOk').onclick();await undo;assert.equal(h.records.bookings.get('b1').attendanceStatus,null);await h.run('loadPendingPayments()');assert.ok(h.document.querySelector('[data-payment-id]'));
});
test('no-show cancellation and failed writes preserve attendance and allow retry',async()=>{
 const h=setup(['admin-payments.js','admin-redesign.js']);h.records.bookings.set('b1',booking());await h.run('loadPendingPayments()');const cancel=h.run("AdminPresentation.toggleNoShow('b1')");await flush();h.document.getElementById('confirmCancel').onclick();await cancel;assert.equal(h.calls.writes.length,0);
 const gate=deferred();h.gateWrites(gate);const action=h.run("AdminPresentation.toggleNoShow('b1')");await flush();h.document.getElementById('confirmOk').onclick();await flush();gate.reject(Error('Offline'));await action;assert.equal(h.records.bookings.get('b1').attendanceStatus,undefined);assert.equal(h.document.querySelector('[data-payment-id] button').disabled,false);
});


test('sheet reconciliation distinguishes matches, missing records, duplicates and conflicts',()=>{
 const h=setup(['admin-payments.js']);
 h.context.rows=[{who:' Test  Client ',whenCut:'1 December 2026',amount:'$20'}];
 h.context.bookings=[{name:'test client',timeSlot:'2026-12-01 12:00 PM',price:20,status:'approved'}];
 assert.equal(h.run('reconcilePaymentRows(rows,bookings)[0].matchStatus'),'matched');
 assert.equal(h.run('reconcilePaymentRows(rows,[])[0].matchStatus'),'missing');
 assert.equal(h.run("reconcilePaymentRows(rows,[{...bookings[0],attendanceStatus:'no-show'}])[0].matchStatus"),'no-show');
 assert.equal(h.run("reconcilePaymentRows(rows,[...bookings,{...bookings[0],attendanceStatus:'no-show'}])[0].matchStatus"),'review');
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
 h.records.bookings.set('absent',{...booking(),attendanceStatus:'no-show'});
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
 h.records.bookings.get('b1').attendanceStatus='no-show';await h.run('loadUnmatchedSheetRows()');assert.doesNotMatch(el.textContent,/Test client/);
 delete h.records.bookings.get('b1').attendanceStatus;
 h.records.bookings.get('b1').paymentStatus='paid';await h.run('loadUnmatchedSheetRows()');
 assert.match(el.textContent,/Needs review/);
 assert.equal(el.querySelector('.list-card').querySelector('button'),null);
 h.context.db={collection(){throw Error('Offline');}};await h.run('loadUnmatchedSheetRows()');
 assert.match(el.textContent,/Couldn't load sheet rows/);assert.equal(el.querySelector('button'),null);
});




test('client wallet errors are visible and controls recover without claiming installation', async () => {
 const h=setup(['admin-clients.js']);
 h.run("showClientModal({id:'c1',name:'Test',phone:'0400000000'},[],{unavailable:true})");
 const panel=h.document.querySelector('.wallet-connection');
 assert.match(panel.textContent,/Status unavailable/);
 assert.equal(panel.querySelector('[data-wallet-action="refresh"]'),null);
 const button=panel.querySelector('[data-wallet-action="download"]');
 h.context.walletPanel=panel;h.context.walletButton=button;
 await h.run("manageClientWallet('c1',walletButton,walletPanel)");
 assert.equal(button.disabled,true);
 assert.notEqual(panel.querySelector('.wallet-action-status').textContent,'Preparing…');
});

test('admin wallet refresh uses authenticated client ID and reports queued, not delivered', async () => {
 const h=setup(['admin-clients.js']);
 h.run("firebase.auth=()=>({currentUser:{getIdToken:async()=> 'test-token'}}); firebase.app=()=>({options:{projectId:'test'}})");
 h.run("showClientModal({id:'c1',name:'Test',phone:'0400000000'},[],{serialNumber:'pass1',registeredDeviceCount:1,invitationEnabled:true})");
 const panel=h.document.querySelector('.wallet-connection');
 h.context.walletPanel=panel;h.context.walletButton=panel.querySelector('[data-wallet-action="refresh"]');
 await h.run("manageClientWallet('c1',walletButton,walletPanel)");
 const request=h.calls.requests[0];
 assert.deepEqual(JSON.parse(request.options.body),{clientId:'c1',action:'refresh'});
 assert.equal(request.options.headers.Authorization,'Bearer test-token');
 assert.match(panel.querySelector('.wallet-action-status').textContent,/queued/);
});

test('editing a client still opens the edit form without a wallet panel', async () => {
 const h=setup(['admin-clients.js']);h.records.users.set('c1',{name:'Test',phone:'0400000000'});
 await h.run("editClient('c1')");
 assert.ok(h.document.getElementById('editClientForm'));
 assert.equal(h.document.querySelector('#editClientModal .wallet-connection'),null);
});

test('each client has an independent invitation switch and messaging stays disabled until installed',async()=>{
 const h=setup(['admin-clients.js']);h.run("firebase.auth=()=>({currentUser:{getIdToken:async()=> 'test-token'}}); firebase.app=()=>({options:{projectId:'test'}})");
 h.run("showClientModal({id:'c1',name:'Test',phone:'0400000000'},[],{invitationEnabled:false,registeredDeviceCount:0})");
 const panel=h.document.querySelector('.wallet-connection'),toggle=panel.querySelector('[data-wallet-action="enrollment"]');
 assert.equal(toggle.getAttribute('aria-checked'),'false');assert.equal(panel.querySelector('[data-wallet-action="message"]').disabled,true);
 h.context.walletPanel=panel;h.context.walletButton=toggle;
 const gate=deferred();h.gateFetch(gate);const task=h.run("manageClientWallet('c1',walletButton,walletPanel)");await flush();
 assert.deepEqual(JSON.parse(h.calls.requests[0].options.body),{clientId:'c1',action:'enrollment',enabled:true});
 gate.resolve({ok:true,json:async()=>({enabled:true,promptVersion:1})});await task;
 assert.equal(toggle.getAttribute('aria-checked'),'true');assert.equal(panel.querySelector('[data-wallet-action="download"]').disabled,false);assert.equal(panel.querySelector('[data-wallet-action="message"]').disabled,true);
});

for (const storedId of [undefined, 'stale-profile-id']) {
 test(`client detail message button sends document ID when profile ID is ${storedId}`,async()=>{
  const h=setup(['admin-clients.js']);
  h.records.users.set('c1',{name:'Test',...(storedId ? {id:storedId} : {})});
  h.records.walletEnrollments=new Map([['c1',{enabled:true}]]);
  h.records.walletPasses=new Map([['c1',{serialNumber:'pass1'}]]);
  h.records.walletRegistrations=new Map([['device1',{clientId:'c1'}]]);
  h.run("firebase.auth=()=>({currentUser:{getIdToken:async()=> 'test-token'}}); firebase.app=()=>({options:{projectId:'test'}}); crypto={randomUUID:()=> '12345678-1234-1234-1234-123456789012'}");
  await h.run("viewClientDetails('c1')");
  const panel=h.document.querySelector('.wallet-connection');
  panel.querySelector('#walletPersonalMessage').value='See you soon';
  panel.querySelector('[data-wallet-action="message"]').click();await flush();
  assert.equal(h.calls.requests.length,1);
  assert.deepEqual(JSON.parse(h.calls.requests[0].options.body),{clientId:'c1',action:'message',message:'See you soon',requestId:'12345678-1234-1234-1234-123456789012'});
  assert.match(panel.querySelector('.wallet-action-status').textContent,/queued/);
 });
}

test('delivery check refreshes the routing state without sending a message',async()=>{
 const h=setup(['admin-clients.js']);h.run("firebase.auth=()=>({currentUser:{getIdToken:async()=> 'test-token'}}); firebase.app=()=>({options:{projectId:'test'}})");
 h.run("showClientModal({id:'c1',name:'Test'},[],{invitationEnabled:true,registeredDeviceCount:1})");
 const panel=h.document.querySelector('.wallet-connection');const gate=deferred();h.gateFetch(gate);
 panel.querySelector('[data-wallet-action="status"]').click();await flush();
 assert.deepEqual(JSON.parse(h.calls.requests[0].options.body),{clientId:'c1',action:'status'});
 gate.resolve({ok:true,json:async()=>({enabled:true,installed:false,channel:'sms',pushStatus:'no-devices'})});await flush();
 assert.match(panel.querySelector('.wallet-action-status').textContent,/use SMS/);
 assert.equal(panel.querySelector('[data-wallet-action="message"]').disabled,true);
 assert.equal(panel.querySelector('[data-wallet-action="status"]').disabled,false);
});

async function manualBookingHarness() {
 const h=setup(['admin.js']);
 h.el=id=>h.document.getElementById(id);
 // Linkedom does not implement native select assignment or form.reset().
 for(const id of ['manualClientMode','manualClientSelect','manualTime']) {
  const select=h.el(id);
  Object.defineProperty(select,'value',{configurable:true,get(){return this.querySelector('option[selected]')?.getAttribute('value') || '';},set(value){for(const option of this.querySelectorAll('option'))option.toggleAttribute('selected',option.getAttribute('value')===value);}});
 }
 h.el('manualClientMode').value='manual';
 h.el('manualBookingForm').reset=()=>{for(const el of h.el('manualBookingForm').querySelectorAll('input,textarea'))el.value='';};
 h.run('firebase.firestore.FieldValue={serverTimestamp:()=>123}');
 h.start();await flush();
 h.existing=async()=>{h.el('manualClientMode').value='existing';await h.el('manualClientMode').onchange();};
 h.select=id=>{h.el('manualClientSelect').value=id;h.el('manualClientSelect').onchange();};
 h.submit=()=>{h.el('manualDate').value='2027-02-01';h.el('manualTime').value='10:15 AM';return h.el('manualBookingForm').onsubmit({preventDefault(){}});};
 return h;
}

test('existing-client booking links exact document ID, even with shared phone and stale profile id',async()=>{
 const h=await manualBookingHarness();
 h.records.users.set('other',{name:'Other client',phone:'0400000000'});
 h.records.users.set('chosen',{name:'Chosen client',phone:'0400000000',email:'chosen@example.test',id:'wrong-id'});
 await h.existing();h.select('chosen');
 assert.equal(h.el('manualName').value,'Chosen client');assert.equal(h.el('manualPhone').readOnly,true);
 await h.submit();
 const saved=h.records.bookings.get('new-booking');
 assert.equal(saved.userId,'chosen');assert.equal(saved.name,'Chosen client');assert.equal(saved.status,'approved');
 assert.equal(saved.timeSlot,'2027-02-01 10:15 AM');assert.equal(h.records.bookedSlots.size,1);
 assert.equal(h.records.users.get('chosen').bookingCount,1);assert.equal(h.context.calendar.events.get('new-booking').title,'Chosen client');
 assert.equal(h.el('manualClientMode').value,'manual');assert.equal(h.el('manualClientPicker').hidden,true);assert.equal(h.el('manualName').readOnly,false);
});

test('client search matches names, email and phone digits and clears old identity',async()=>{
 const h=await manualBookingHarness();
 h.records.users.set('c1',{name:'Alex <script>',phone:'0400 123 456',email:'alex@example.test'});
 h.records.users.set('c2',{name:'Alex Smith',phone:'0411111111',email:'smith@example.test'});
 await h.existing();assert.equal(h.el('manualClientSelect').options.length,3);
 assert.equal(h.el('manualClientSelect').querySelector('script'),null);
 for(const search of ['EXAMPLE.TEST','0400123','<script>']){
  h.select('c1');h.el('manualClientSearch').value=search;h.el('manualClientSearch').oninput();
  assert.equal(h.el('manualName').value,'');assert.equal(h.el('manualClientSelect').value,'');
  assert.ok([...h.el('manualClientSelect').options].some(option=>option.value==='c1'));
 }
 h.el('manualClientSearch').value='unknown';h.el('manualClientSearch').oninput();
 assert.match(h.el('manualClientStatus').textContent,/No matching/);
 await h.submit();assert.equal(h.calls.writes.length,0);assert.match(h.el('manualBookingForm').textContent,/Select an existing client/);
});

test('switching back to manual entry restores draft and preserves phone-based linking',async()=>{
 const h=await manualBookingHarness();h.el('manualName').value='Walk-in';h.el('manualPhone').value='0499999999';
 h.records.users.set('c1',{name:'Selected',phone:'0400000000'});
 h.records.users.set('manual',{name:'Walk-in',phone:'0499999999'});
 await h.existing();h.select('c1');h.el('manualClientMode').value='manual';h.el('manualClientMode').onchange();
 assert.equal(h.el('manualName').value,'Walk-in');assert.equal(h.el('manualPhone').readOnly,false);
 await h.submit();assert.equal(h.records.bookings.get('new-booking').userId,'manual');
});

test('manual guest booking still works without a matching account',async()=>{
 const h=await manualBookingHarness();h.el('manualName').value='Guest';h.el('manualPhone').value='0400000000';
 await h.submit();assert.equal(h.records.bookings.get('new-booking').userId,undefined);
});

test('existing client is reread before save and deleted accounts cannot become guest bookings',async()=>{
 const h=await manualBookingHarness();h.records.users.set('c1',{name:'Before',phone:'0400000000'});
 await h.existing();h.select('c1');h.records.users.delete('c1');await h.submit();
 assert.equal(h.calls.writes.length,0);assert.match(h.el('manualBookingForm').textContent,/no longer exists/);
 h.records.users.set('c1',{name:'After',phone:'0411111111'});await h.submit();
 assert.equal(h.records.bookings.get('new-booking').name,'After');assert.equal(h.records.bookings.get('new-booking').phone,'0411111111');
});

test('client without phone can receive booking-only contact details without changing account',async()=>{
 const h=await manualBookingHarness();h.records.users.set('c1',{name:'No phone'});
 await h.existing();h.select('c1');assert.equal(h.el('manualPhone').readOnly,false);
 await h.submit();assert.equal(h.calls.writes.length,0);
 h.el('manualPhone').value='0400000000';await h.submit();
 assert.equal(h.records.bookings.get('new-booking').userId,'c1');assert.equal(h.records.users.get('c1').phone,undefined);
});

test('client-list failure supports retry; late loading cannot overwrite manual details',async()=>{
 const h=await manualBookingHarness();const db=h.context.db;
 h.context.db={collection(){throw Error('offline');}};await h.existing();
 assert.equal(h.el('manualClientRetry').hidden,false);assert.equal(h.el('manualClientSelect').disabled,true);
 h.context.db=db;h.records.users.set('c1',{name:'Test',phone:'0400000000'});
 await h.el('manualClientReload').onclick();assert.equal(h.el('manualClientRetry').hidden,true);assert.equal(h.el('manualClientSelect').disabled,false);
 const gate=deferred();h.context.db={collection:()=>({get:()=>gate.promise})};
 const loading=h.el('manualClientReload').onclick();
 h.el('manualClientMode').value='manual';h.el('manualClientMode').onchange();h.el('manualName').value='Draft';
 gate.resolve({docs:[{id:'late',data:()=>({name:'Late'})}]});await loading;
 assert.equal(h.el('manualName').value,'Draft');assert.equal(h.el('manualClientPicker').hidden,true);
});

test('empty client list cannot create an unlinked existing-client booking',async()=>{
 const h=await manualBookingHarness();await h.existing();assert.match(h.el('manualClientStatus').textContent,/No clients yet/);
 await h.submit();assert.equal(h.calls.writes.length,0);
});

test('repeated submission creates only one booking while the selected account is being saved',async()=>{
 const h=await manualBookingHarness();h.records.users.set('c1',{name:'Test',phone:'0400000000'});
 await h.existing();h.select('c1');const gate=deferred();h.gateWrites(gate);
 const first=h.submit();await flush();await h.submit();
 assert.equal(h.calls.writes.filter(call=>call.name==='bookings').length,1);
 gate.resolve();await first;
 assert.equal(h.records.bookings.size,1);assert.equal(h.records.bookedSlots.size,1);
});

test('untrusted profile fields render as text and cannot inject inline admin actions', async()=>{
 const h=setup(['admin-clients.js']);
 const payload="\\');globalThis.profileInjected=true;//&#39;<img src=x onerror=alert(1)>";
 h.context.malicious=payload;
 h.run('displayClients([{id:"c1",name:malicious,phone:malicious,accountStatus:malicious,bookingCount:malicious}])');
 assert.equal(h.document.querySelector('#clientsList img'),null);
 assert.ok(h.document.querySelector('#clientsList').textContent.includes(payload));
 h.context.deleteClient=(id,name)=>{assert.equal(id,'c1');assert.equal(name,payload);};
 h.run(h.document.querySelector('#clientsList .btn-danger').getAttribute('onclick'));
 assert.equal(h.context.profileInjected,undefined);
});
test('payment requests attach the signed-in Firebase token',async()=>{
 const h=setup(['admin-payments.js']);await h.run('paymentRequest("https://example.test", {})');
 assert.equal(h.calls.requests[0].options.headers.Authorization,'Bearer test-token');
});

test('cards and View agree before approval and approval links only verified guest matches', async()=>{
 const h=setup(['admin-clients.js']);
 h.records.users.set('c1',{name:'Test Client',phone:'0400000000',bookingCount:0,accountStatus:'pending'});
 h.records.bookings.set('owned',{...booking(),userId:'c1'});
 h.records.bookings.set('guest',{...booking(),phone:'+61400000000'});
 h.records.bookings.set('other',{...booking(),userId:'c2'});
 h.records.bookings.set('family',booking('Different Name'));
 await h.run('loadClients()');
 const summary=()=>h.document.querySelector('[data-booking-summary]').textContent;
 assert.equal(summary(),'2 bookings · 1 unlinked');
 await h.run("viewClientDetails('c1')");
 assert.match(h.document.getElementById('clientDetailsModal').textContent,/2\s*Total bookings · 1 unlinked/);
 assert.equal(h.calls.writes.length,0);
 h.context.confirm=()=>false;
 await h.run("approveClient('c1')");
 assert.equal(h.records.users.get('c1').bookingCount,1);
 assert.equal(h.records.bookings.get('guest').userId,undefined);
 assert.equal(h.document.querySelector('[data-link-guests]').hidden,false);
 h.context.confirm=()=>true;
 h.context.firebase.firestore.FieldValue={serverTimestamp:()=>123};
 await h.run("setClientStatus('c1','approved',true)");
 assert.equal(summary(),'2 bookings');
 assert.equal(h.records.users.get('c1').bookingCount,2);
 assert.equal(h.records.bookings.get('guest').userId,'c1');
 assert.equal(h.records.bookings.get('other').userId,'c2');
 assert.equal(h.records.bookings.get('family').userId,undefined);
 await h.run("approveClient('c1')");
 assert.equal(h.calls.writes.filter(w=>w.name==='bookings').length,1);
});

test('approval aborts when another account claims a guest booking during review', async()=>{
 const h=setup(['admin-clients.js']);
 h.records.users.set('c1',{name:'Test Client',phone:'0400000000',accountStatus:'pending'});
 h.records.bookings.set('guest',booking());
 h.context.confirm=()=>{h.records.bookings.get('guest').userId='other';return true;};
 await h.run("approveClient('c1')");
 assert.equal(h.calls.writes.length,0);
 assert.match(h.document.getElementById('adminActionNotice').textContent,/Bookings changed/);
});
