const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {parseHTML} = require('linkedom');
function harness() {
  const {document} = parseHTML('<div id="cancellationModal"><p id="cancellationMessage"></p><button id="cancelNoBtn">Keep booking</button><button id="cancelYesBtn">Cancel booking</button></div>');
  const source = fs.readFileSync(require.resolve('./booking.js'), 'utf8');
  let finish, calls = 0;
  const sandbox = {document, console: {log() {}, error() {}}, performCancellation: () => {calls++; return new Promise(resolve => {finish=resolve;});}};
  vm.runInNewContext(source.slice(source.indexOf('function showCancellationModal('), source.indexOf('// Perform the actual cancellation')), sandbox);
  sandbox.showCancellationModal('b1', 'Test Client');
  return {document, sandbox, get calls(){return calls;}, finish: result => finish(result)};
}
test('cancellation immediately animates, blocks repeat taps and closes only after success', async () => {
  const h=harness(), yes=h.document.getElementById('cancelYesBtn'), no=h.document.getElementById('cancelNoBtn'), modal=h.document.getElementById('cancellationModal');
  const pending=yes.onclick();
  assert.equal(yes.disabled,true); assert.equal(no.disabled,true);
  assert.equal(yes.getAttribute('aria-busy'),'true');
  assert.ok(yes.querySelector('.booking-action-spinner'));
  assert.equal(modal.style.display,'flex');
  await yes.onclick(); h.sandbox.showCancellationModal('b2','Another Client');
  assert.equal(h.calls,1);
  h.finish(true); await pending;
  assert.equal(modal.style.display,'none'); assert.equal(yes.disabled,false);
  assert.equal(yes.textContent,'Cancel booking');
});
test('failed cancellation retains the dialog and restores retry controls', async () => {
 const h=harness(), yes=h.document.getElementById('cancelYesBtn');
 const pending=yes.onclick(); h.finish(false); await pending;
 assert.equal(h.document.getElementById('cancellationModal').style.display,'flex');
 assert.match(h.document.getElementById('cancellationMessage').textContent,/try again/);
 assert.equal(yes.disabled,false); assert.equal(yes.hasAttribute('aria-busy'),false);
 const retry=yes.onclick(); assert.equal(h.calls,2); h.finish(true); await retry;
});
