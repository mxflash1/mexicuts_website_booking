'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {parseHTML}=require('linkedom');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function setup() {
 const {document,window}=parseHTML('<html><body><section id="walletPassSection" hidden><button id="downloadWalletPassBtn"></button><p id="walletPassStatus"></p></section></body></html>');
 const navigations=[];window.location={assign:url=>navigations.push(url)};
 const memory=new Map();let authHandler,snapshotHandler,authUser=null,response={enabled:true,installed:false};
 const calls=[];
 const timers=new Map();let timerId=0;
 const context={document,window,console,setTimeout:(fn,ms)=>{timers.set(++timerId,{fn,ms});return timerId;},clearTimeout:id=>timers.delete(id),URL:{createObjectURL:()=>"blob:test",revokeObjectURL:()=>{}},sessionStorage:{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)},
  firebase:{apps:[{}],app:()=>({options:{projectId:'test'}}),auth:()=>({get currentUser(){return authUser;},onAuthStateChanged:fn=>{authHandler=fn;}}),firestore:()=>({collection:()=>({doc:()=>({onSnapshot:fn=>{snapshotHandler=fn;return ()=>{};}})})})},
  fetch:async(url,options)=>{calls.push({url,options});return typeof response==='function'?response():{ok:true,json:async()=>url.includes("prepare=1")?{token:"test-ticket"}:response};}};
 vm.runInNewContext(fs.readFileSync(require.resolve('./wallet-pass.js'),'utf8'),context);
 const dialog=document.querySelector('dialog');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;dialog.dispatchEvent(new window.Event('close'));};
 return {document,window,dialog,calls,timers,navigations,setResponse:r=>response=r,signin:uid=>{authUser=uid?{uid,getIdToken:async()=>uid+'-token'}:null;authHandler(authUser);},enroll:async data=>{await snapshotHandler({data:()=>data});await flush();}};
}
test('unselected clients never see a card or popup and make no pass request',async()=>{
 const h=setup();h.signin('c1');await h.enroll(undefined);
 assert.equal(h.document.getElementById('walletPassSection').hidden,true);assert.ok(!h.dialog.open);assert.equal(h.calls.length,0);
});
test('enabled client gets invitation; not-now dismisses this version and re-inviting restores it',async()=>{
 const h=setup();h.signin('c1');await h.enroll({enabled:true,promptVersion:1});assert.equal(h.dialog.open,true);
 h.dialog.close();h.signin('c1');await h.enroll({enabled:true,promptVersion:1});assert.equal(h.dialog.open,false);
 await h.enroll({enabled:false,promptVersion:1});assert.equal(h.document.getElementById('walletPassSection').hidden,true);
 await h.enroll({enabled:true,promptVersion:2});assert.equal(h.dialog.open,true);
});
test('installed cards do not prompt, and signing out cancels an in-flight invitation',async()=>{
 const h=setup();h.setResponse({enabled:true,installed:true});h.signin('c1');await h.enroll({enabled:true,promptVersion:1});assert.ok(!h.dialog.open);
 let finish;h.setResponse(()=>new Promise(r=>{finish=r;}));const pending=h.enroll({enabled:true,promptVersion:1});await flush();h.signin(null);finish({ok:true,json:async()=>({enabled:true,installed:false})});await pending;
 assert.ok(!h.dialog.open);assert.equal(h.document.getElementById('walletPassSection').hidden,true);
});

test('download waits for confirmed installation; returning from Wallet shows Done',async()=>{
 const h=setup();h.signin('c1');await h.enroll({enabled:true,promptVersion:1});
 assert.equal(h.dialog.querySelector('[data-wallet-add] img').getAttribute('src'),'/images/add-to-apple-wallet.svg');
 assert.equal(h.dialog.querySelector('.wallet-invitation__brand').getAttribute('src'),'/images/logo_open.png');
 h.dialog.querySelector('[data-wallet-add]').click();await flush();
 assert.equal(h.navigations[0],'https://us-central1-test.cloudfunctions.net/downloadWalletPass?ticket=test-ticket');
 assert.ok(h.calls.some(c=>c.url.endsWith('?prepare=1')&&c.options.headers.Authorization==='Bearer c1-token'));
 assert.equal(h.dialog.dataset.state,'waiting');assert.equal(h.dialog.querySelector('[data-wallet-close]').textContent,'Close');
 assert.ok([...h.timers.values()].some(t=>t.ms===2000));
 h.setResponse({enabled:true,installed:true});h.window.dispatchEvent(new h.window.Event('focus'));await flush();
 assert.equal(h.dialog.dataset.state,'done');assert.equal(h.dialog.open,true);
 assert.equal(h.dialog.querySelector('[data-wallet-close]').textContent,'Done');
 assert.equal(h.dialog.querySelector('[data-wallet-add]').hidden,true);
 assert.ok(![...h.timers.values()].some(t=>t.ms===2000));
});
test('manual installation check confirms a card and disabling cancels pending polling',async()=>{
 const h=setup();h.signin('c1');await h.enroll({enabled:true,promptVersion:1});
 h.dialog.querySelector('[data-wallet-add]').click();await flush();
 h.dialog.querySelector('[data-wallet-check]').click();await flush();assert.equal(h.dialog.dataset.state,'waiting');
 await h.enroll({enabled:false});assert.equal(h.dialog.open,false);
 assert.ok(![...h.timers.values()].some(t=>t.ms===2000));
 const calls=h.calls.length;h.window.dispatchEvent(new h.window.Event('focus'));await flush();assert.equal(h.calls.length,calls);
});

test('signing out during preparation prevents a pass navigation', async()=>{
 const h=setup();h.signin('c1');await h.enroll({enabled:true});
 let finish;h.setResponse(()=>new Promise(resolve=>{finish=resolve;}));
 h.dialog.querySelector('[data-wallet-add]').click();await flush();h.signin(null);
 finish({ok:true,json:async()=>({token:'stale-ticket'})});await flush();
 assert.equal(h.navigations.length,0);
});
test('preparation errors leave the card retryable without navigating', async()=>{
 const h=setup();h.signin('c1');await h.enroll({enabled:true});
 h.setResponse(()=>({ok:false,json:async()=>({error:'Try again'})}));
 h.dialog.querySelector('[data-wallet-add]').click();await flush();
 assert.equal(h.navigations.length,0);assert.equal(h.dialog.querySelector('[data-wallet-add]').disabled,false);
 assert.equal(h.document.getElementById('walletPassStatus').textContent,'Try again');
});
