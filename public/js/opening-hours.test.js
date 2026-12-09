const test = require('node:test');
const assert = require('node:assert/strict');
const AvailabilityManager = require('./availability-utils');
const hours = require('./opening-hours');
test('Brisbane today and Monday weeks do not depend on browser timezone', () => {
  assert.equal(hours.todayKey(new Date('2026-12-06T14:01:00Z')), '2026-12-07');
  assert.equal(hours.monday('2026-12-13'), '2026-12-07');
  assert.equal(hours.addDays('2026-12-28', 7), '2027-01-04');
  assert.equal(hours.weekLabel('2026-12-07'), '7–13 December 2026');
  assert.equal(hours.weekLabel('2026-12-28'), '28 Dec 2026 – 3 Jan 2027');
});
test('opening strip respects dated overrides, whole-day closures and invalid hours', () => {
  const manager = new AvailabilityManager();
  manager.config = {businessHours: {Tuesday: {enabled:true,startTime:'09:15',endTime:'16:00'}, Wednesday:{enabled:true,startTime:'09:15',endTime:'16:00'}},dateOverrides: {'2026-12-09':{enabled:false},'2026-12-13':{enabled:true,startTime:'11:00',endTime:'18:00'},'2026-12-14':{enabled:true,startTime:'bad',endTime:'18:00'}},blockedDates:{'2026-12-15':true}};
  assert.equal(hours.dayState(manager,'2026-12-08').label,'9:15 am – 4:00 pm');
  assert.equal(hours.dayState(manager,'2026-12-09').open,false);
  assert.equal(hours.dayState(manager,'2026-12-13').label,'11:00 am – 6:00 pm');
  assert.equal(hours.dayState(manager,'2026-12-14').open,false);
  assert.equal(hours.dayState(manager,'2026-12-15').open,false);
  assert.equal(hours.dayState(manager,'2026-12-12').open,false);
});

function bookingHarness() {
  const fs = require('node:fs'), vm = require('node:vm');
  const {parseHTML} = require('linkedom');
  const {document, window} = parseHTML(fs.readFileSync(require.resolve('../index.html'),'utf8'));
  window.HTMLElement.prototype.focus = function () {};
  const subscriptions = {};
  const db = {collection(name) { const query = {doc() { return query; },onSnapshot(next,error) {subscriptions[name]={next,error};}}; return query; }};
  const RealDate = Date;
  class FixedDate extends RealDate {constructor(...args){super(...(args.length ? args : ['2026-12-07T02:00:00Z']));} static now(){return new RealDate('2026-12-07T02:00:00Z').getTime();}}
  const sandbox = {document, CustomEvent:window.CustomEvent, Date:FixedDate, Intl, console, AvailabilityManager};
  sandbox.window = sandbox;
  vm.runInNewContext(fs.readFileSync(require.resolve('./opening-hours'),'utf8'),sandbox);
  const manager = new AvailabilityManager();
  sandbox.MexiOpeningHours.mount(db,manager);
  sandbox.MexiOpeningHours.connectBooking(document.getElementById('bookingForm'),manager,db);
  const config = {settings:{timeFormat:'12hour'},businessHours:{Tuesday:{enabled:true,startTime:'09:15',endTime:'11:00',slotDuration:45}},dateOverrides:{'2026-12-13':{enabled:true,startTime:'11:00',endTime:'13:00',slotDuration:45}}};
  const sendHours = () => subscriptions.settings.next({exists:true,data:()=>config});
  const sendBooked = (slots=[]) => subscriptions.bookedSlots.next({docs:slots.map(timeSlot=>({data:()=>({timeSlot})}))});
  const click = selector => {const element=document.querySelector(selector);assert.ok(element,selector);element.dispatchEvent(new window.Event('click'));};
  return {document,subscriptions,config,sendHours,sendBooked,click,value:()=>document.getElementById('timeSlotHidden').value,status:()=>document.querySelector('[data-hours-slot-status]').textContent};
}
test('calendar date clicks show slots immediately and clear a time from another date or a closed day', () => {
  const h=bookingHarness();h.sendHours();assert.match(h.status(),/Loading available times/);h.sendBooked();
  assert.equal(h.document.querySelectorAll('#timeSlots button').length,3);
  h.click('#timeSlots button:not([disabled])');assert.match(h.value(),/^2026-12-08 /);
  h.click('[data-date="2026-12-13"]');assert.equal(h.value(),'');assert.match(h.document.querySelector('#timeSlots button').dataset.slot,/^2026-12-13 /);
  h.click('#timeSlots button:not([disabled])');assert.match(h.value(),/^2026-12-13 /);
  h.click('[data-date="2026-12-09"]');assert.equal(h.value(),'');assert.equal(h.document.querySelectorAll('#timeSlots button').length,0);assert.match(h.status(),/Closed/);
  assert.equal(h.document.querySelector('[data-hours-book]'),null);
  assert.equal(h.document.querySelector('#bookingDate'),null);
});
test('booking and hours updates revoke stale selections and expose fully booked/error states', () => {
  const h=bookingHarness();h.sendHours();h.sendBooked();h.click('#timeSlots button:not([disabled])');const selected=h.value();
  h.sendBooked([selected]);assert.equal(h.value(),'');assert.equal(h.document.querySelector(`[data-slot="${selected}"]`).disabled,true);
  const all=[...h.document.querySelectorAll('#timeSlots button')].map(button=>button.dataset.slot);h.sendBooked(all);assert.match(h.status(),/No available times/);
  h.sendBooked();h.click('#timeSlots button:not([disabled])');h.config.dateOverrides['2026-12-08']={enabled:false};h.sendHours();assert.equal(h.value(),'');assert.equal(h.document.querySelectorAll('#timeSlots button').length,0);
  h.click('[data-date="2026-12-13"]');h.click('#timeSlots button:not([disabled])');h.subscriptions.bookedSlots.error(new Error('offline'));assert.equal(h.value(),'');assert.match(h.status(),/could not be loaded/);
});
