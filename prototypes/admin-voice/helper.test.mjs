import test from 'node:test';
import assert from 'node:assert/strict';
import {decode, voiceBooking, validatePlan} from './model.mjs';
import {buildContext} from './helper.mjs';
const now = new Date('2030-12-01T00:00:00Z');
const availability = {dateOverrides:{'2030-12-03':{enabled:true,startTime:'09:00',endTime:'12:00',slotDuration:30}}};
const fields = {name:{stringValue:'Example Client'},phone:{stringValue:' 0400000000 '},timeSlot:{stringValue:'2030-12-03 09:00 AM'},status:{stringValue:'pending'},service:{stringValue:'Fade'},price:{integerValue:'20'},privateNote:{stringValue:'not context'}};
test('stored phone survives Firestore decode, snapshot and interpreter context',()=>{
 const booking=voiceBooking('one',decode({mapValue:{fields}}));
 const context=buildContext('Book this client again',[],{bookings:[booking],availability},now);
 assert.equal(context.bookings[0].phone,'0400000000');
 assert.equal(context.bookings[0].privateNote,undefined);
 assert.deepEqual(context.capabilities,['accept','create','cash']);
 assert.equal(validatePlan({kind:'accept',bookingIds:['one']},{bookings:context.bookings}).kind,'accept');
 assert.equal(validatePlan({kind:'create',bookingIds:[],appointment:{name:booking.name,phone:context.bookings[0].phone,service:'Fade',price:20,date:'2030-12-03',time:'09:30 AM'}},{bookings:context.bookings,availability}).appointment.phone,'0400000000');
});
test('duplicate-name contacts retain distinct phones for disambiguation',()=>{
 const context=buildContext('Book Example Client',[],{bookings:[voiceBooking('one',{name:'Example Client',phone:'0400000000'}),voiceBooking('two',{name:'Example Client',phone:'0411111111'})],availability},now);
 assert.deepEqual(context.bookings.map(b=>b.phone),['0400000000','0411111111']);
});
test('missing contact stays missing rather than borrowing a different booking phone',()=>{
 const context=buildContext('Book again',[],{bookings:[voiceBooking('one',{name:'Example Client'}),voiceBooking('two',{name:'Other Client',phone:'0400000000'})],availability},now);
 assert.equal(context.bookings[0].phone,'');
});

test("Metricool grants only the known reads and keeps the background feed narrow", async () => {
  const {metricoolTools} = await import("./helper.mjs");
  const tools = source => [...metricoolTools(source).matchAll(/"metricool\.([^"]+)"/g)].map(m => m[1]).sort();
  assert.deepEqual(tools(true), ["getAnalyticsDataByMetrics", "getScheduledPosts"]);
  assert.deepEqual(tools("metricool"), [
    "getAnalyticsAvailableMetrics", "getAnalyticsDataByMetrics", "getBestTimeToPostByNetwork",
    "getBrandSettings", "getBrandTags", "getConnectionsUrl", "getLibraryPost",
    "getLibraryPostAssignableUsers", "getLibraryPostStates", "getLibraryPosts", "getScheduledPosts",
  ]);
});
