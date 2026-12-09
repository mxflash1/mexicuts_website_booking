'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const stats = require('./wrapped-stats');
const now = Date.parse('2026-12-03T12:00:00+10:00');
const booking = (day, status = 'approved') => ({timeSlot: `${day} 10:00 AM`, status});
test('visits are unique approved past Brisbane days in 2026, including legacy status', () => {
  const result = stats.summarize([
    booking('2026-01-01'), booking('2026-01-01'), booking('2026-01-15'),
    booking('2026-02-01', 'pending'), booking('2026-03-01', 'rejected'),
    booking('2026-04-01', 'cancelled'), booking('2026-12-20'), booking('2025-12-31'),
    booking('2026-02-31'), booking('2026-13-01'), {timeSlot:'broken'},
    {timeSlot:'2026-01-29 10:00 AM'}, booking('2027-01-01')
  ], now);
  assert.equal(result.visits, 3); assert.equal(result.averageDays, 14);
  assert.equal(result.monthly[0], 3); assert.equal(result.firstVisit, '2026-01-01');
});
test('zero and one visit never produce an invented frequency', () => {
  assert.equal(stats.summarize([], now).averageDays, null);
  assert.equal(stats.summarize([booking('2026-01-01')], now).averageDays, null);
});
test('noon, midnight and future times use Brisbane, not browser timezone', () => {
  assert.equal(stats.parseSlot('2026-12-03 12:00 AM').time, Date.parse('2026-12-02T14:00:00Z'));
  assert.equal(stats.parseSlot('2026-12-03 12:00 PM').time, now);
  assert.equal(stats.summarize([{timeSlot:'2026-12-03 12:01 PM'}], now).visits, 0);
  assert.equal(stats.parseSlot('2026-01-01 00:30 AM'), null);
});
test('availability expires at exactly seven days and rejects absent/future state', () => {
  const state = {firstSeenAt:{toMillis:()=>now}};
  assert.ok(stats.available(state, now));
  assert.ok(stats.available(state, now + stats.WEEK - 1));
  assert.equal(stats.available(state, now + stats.WEEK), false);
  assert.equal(stats.available(state, now - 1), false);
  assert.equal(stats.available(null, now), false);
});
function harness(saved, bookings = [booking('2026-01-01'), booking('2026-01-15')]) {
  const {document,window} = parseHTML(fs.readFileSync(require.resolve('../index.html'),'utf8'));
  const dialog = document.getElementById('wrappedDialog');
  let shows=0, reads=0, writes=0, callback, gate=null;
  dialog.showModal = () => {dialog.open=true; shows++;};
  dialog.close = () => {dialog.open=false;dialog.dispatchEvent(new window.Event('close'));};
  const profile = {wrapped2026:saved};
  const ref = {get:async()=>({exists:true,data:()=>profile})};
  const auth = {currentUser:{uid:'customer-a'}};
  const db = {collection(name){
    if(name==='users')return {doc(uid){assert.equal(uid,'customer-a');return ref;}};
    if(name==='leaderboardPublic')return {doc(uid){assert.equal(uid,'customer-a');return {get:async()=>({exists:true,data:()=>({position:3})})};}};
    assert.equal(name,'bookings');
    return {where(field,op,uid) {
      assert.deepEqual([field,op,uid],['userId','==','customer-a']);
      return {async get() { reads++; if(gate) await gate; return {docs:bookings.map(data=>({data:()=>data}))}; }};
    }};
  }, async runTransaction(fn){return fn({get:ref.get,update(_,data){writes++;Object.assign(profile,data);}});}};
  class Clock extends Date { static now(){return now;} }
  const context={window,document,Date:Clock,Intl,console:{warn(){}},setTimeout(fn){callback=fn;return 1;},clearTimeout(){},firebase:{firestore:{FieldValue:{serverTimestamp:()=>now}}}};
  window.MexiWrappedStats = {...stats,available:(state)=>stats.available(state,now),summarize:(bookings)=>stats.summarize(bookings,now)};
  window.authManager={db,auth};
  vm.runInNewContext(fs.readFileSync(require.resolve('./wrapped.js'),'utf8'),context);
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  return {document,dialog,profile,auth,get shows(){return shows;},get reads(){return reads;},get writes(){return writes;},
    gate(value){gate=value;},flush,expire(){callback();},
    async login(){window.dispatchEvent(new window.CustomEvent('mexicuts:auth-ready',{detail:{uid:'customer-a'}}));await flush();},
    logout(){auth.currentUser=null;window.dispatchEvent(new window.CustomEvent('mexicuts:auth-changed',{detail:null}));}
  };
}
test('first sign-in opens once, stores recap, supports navigation, and leaves reopen button',async()=>{
  const h=harness();await h.login();
  assert.equal(h.shows,1);assert.equal(h.writes,1);assert.equal(h.profile.wrapped2026.recap.visits,2);
  assert.equal(h.profile.wrapped2026.recap.rank,3);
  assert.match(h.document.querySelector('[data-wrapped-copy]').textContent,/Ranked #3/);
  assert.match(h.document.getElementById('wrappedTitle').textContent,/2 visits/);
  h.document.querySelector('[data-wrapped-next]').click();
  assert.match(h.document.getElementById('wrappedTitle').textContent,/Every 2\nweeks/);
  h.document.querySelector('[data-wrapped-close]').click();assert.equal(h.dialog.open,false);
  assert.equal(h.document.getElementById('wrappedButton').hidden,false);
  h.document.getElementById('wrappedButton').click();assert.equal(h.shows,2);
  h.logout();assert.equal(h.dialog.open,false);assert.equal(h.document.getElementById('wrappedButton').hidden,true);
});
test('returning accounts reuse saved snapshot, do not auto-open or reread bookings',async()=>{
  const h=harness({firstSeenAt:now-86400000,recap:stats.summarize([booking('2026-01-01'),booking('2026-01-15')],now)});
  await h.login();assert.equal(h.shows,0);assert.equal(h.reads,0);assert.equal(h.writes,0);
  assert.equal(h.document.getElementById('wrappedButton').hidden,false);
  h.expire();assert.equal(h.document.getElementById('wrappedButton').hidden,true);
});
test('expired recaps cannot restart on sign-in',async()=>{
  const h=harness({firstSeenAt:now-stats.WEEK,recap:stats.summarize([booking('2026-01-01'),booking('2026-01-15')],now)});
  await h.login();assert.equal(h.shows,0);assert.equal(h.reads,0);assert.equal(h.writes,0);
  assert.equal(h.document.getElementById('wrappedButton').hidden,true);
});
test('zero eligible visits do not consume the first-view window',async()=>{
  const h=harness(undefined,[]);await h.login();assert.equal(h.writes,0);assert.equal(h.shows,0);
});
test('sign-out while history loads never reveals or persists the previous customer recap',async()=>{
  const h=harness();let release;h.gate(new Promise(resolve=>{release=resolve;}));
  await h.login();h.logout();release();await h.flush();assert.equal(h.writes,0);assert.equal(h.shows,0);
  assert.equal(h.document.getElementById('wrappedButton').hidden,true);
});

test('one visit and repeated same-day bookings are not eligible',async()=>{
  for(const records of [[booking('2026-01-01')],[booking('2026-01-01'),booking('2026-01-01')]]) {
    const h=harness(undefined,records);await h.login();assert.equal(h.writes,0);assert.equal(h.shows,0);
    assert.equal(h.document.getElementById('wrappedButton').hidden,true);
  }
});
test('customer page removes leaderboard mount and script; admin keeps its leaderboard',()=>{
  const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
  assert.doesNotMatch(html,/id="leaderboard"|src="js\/leaderboard.js"/);
  const admin=fs.readFileSync(require.resolve('../admin_mxcts2010.html'),'utf8');
  assert.match(admin,/id="adminLeaderboardList"/);assert.match(admin,/loadAdminLeaderboard/);
});

test('sharing is a single labelled icon with no preview or download UI',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 assert.match(html,/data-wrapped-share aria-label="Share Wrapped"/);
 assert.doesNotMatch(html,/data-wrapped-download|data-wrapped-share-preview|Preview share image/);
});
