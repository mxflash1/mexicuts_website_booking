'use strict';
const test=require('node:test'),assert=require('node:assert/strict');const {canAccessBooking}=require('./customer-access');
test('phone knowledge never grants access to an account booking',()=>{const b={userId:'owner',phone:'0400000000'};assert.equal(canAccessBooking(b,null,false,b.phone),false);assert.equal(canAccessBooking(b,{uid:'other'},false,b.phone),false);assert.equal(canAccessBooking(b,{uid:'owner'},false,b.phone),true);assert.equal(canAccessBooking(b,null,true,b.phone),true);});
test('legacy guest fallback still requires a matching nonempty phone',()=>{const b={phone:'0400000000'};assert.equal(canAccessBooking(b,null,false,'+61400000000'),true);assert.equal(canAccessBooking(b,null,false,'0400000001'),false);assert.equal(canAccessBooking({},null,false,''),false);});
