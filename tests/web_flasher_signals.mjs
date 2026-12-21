// The web flasher and DTR/RTS (issue 167): a cable whose radio answers only with DTR and RTS on. The flasher asks with them
// off first, then turns them on half-way through the wait for an answer, and says which key the radio's update mode is on.
// usage: node tests/web_flasher_signals.mjs
import assert from 'node:assert/strict';
import { flashRadio, frame, CMD_BAUD, APP_BAUD } from '../web/lib/flasher.js';

// the smallest image flashRadio accepts is not needed: it fails before the ping only on a bad image, so use the cancelled hook
function fakeLink(answerWith) {
  const l = { baud: APP_BAUD, on: false, calls: [], sent: 0, pending: [] };
  l.read = async ms => { await new Promise(r => setTimeout(r, Math.min(ms, 20))); const o = l.pending.splice(0); return Uint8Array.from(o.flatMap(p => [...p])); };
  l.write = async () => { l.sent++; if (l.on && answerWith) l.pending.push(frame(CMD_BAUD)); };
  l.setBaud = async b => { l.baud = b; };
  if (answerWith !== 'nosignals') l.setSignals = async on => { l.calls.push(on); l.on = on; };
  return l;
}
import { readFileSync, existsSync } from 'node:fs';
const img = process.argv[2] || 'build/open-uv5r-mini.ufw';
if (!existsSync(img)) { console.log('web_flasher_signals: skipped, needs ' + img + ' (make ufw)'); process.exit(0); }
const image = new Uint8Array(readFileSync(img));

async function run(link, extra = {}) {
  const lines = []; let cancel = false;
  const res = await flashRadio(link, image, { log: s => { lines.push(s); if (s.startsWith('Radio in update mode answered')) cancel = true; }, cancelled: () => cancel, pingTotal: 3, ...extra })
    .catch(e => [false, e.message]);
  return { lines, res };
}
let a = await run(fakeLink(true), { updateKey: 'PTT-B' });
assert.deepEqual(a.lines.filter(l => /Pinging/.test(l)).length, 1);
assert.ok(/hold PTT-B and =/.test(a.lines.find(l => /Pinging/.test(l))), 'V1.0 is told PTT-B');
assert.ok(a.lines.some(l => /DTR and RTS on/.test(l)), 'signals turned on after no answer');
assert.ok(a.lines.some(l => /Radio in update mode answered/.test(l)), 'then the radio answered');
const b = fakeLink(true); b.on = true;                                    // answers at once: nothing is turned on
a = await run(b);
assert.ok(/hold PTT-A and =/.test(a.lines.find(l => /Pinging/.test(l))), 'default key is PTT-A');
assert.deepEqual(b.calls, [], 'a cable that answers is left alone');
a = await run(fakeLink('nosignals'));                                     // a link without setSignals (the emulated cable)
assert.ok(a.res[1].startsWith('No radio in update mode answered'));
console.log('web_flasher_signals: DTR/RTS asked off first, on after half the wait; PTT-B shown for V1.0; passed');
