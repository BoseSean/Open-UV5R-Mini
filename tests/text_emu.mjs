// TEXT and AES TEXT (of UV-5R-Mini-Apps, built as the page does it) in the built image in the emulator: what goes into the modem's FIFO, what
// comes out of it, replies, sending again, the K5 packets; the AES block's model in emu/aes.py, checked here with node's AES.
//   make ufw ...; node tests/text_emu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createCipheriv } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { buildExtra, extImage } from './userbuild.mjs';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); return ok; };
const FILE = 'build/tmp/text_ext.bin';

// ------------------------------------------------------------------ the packets, written here a second time
const lfsr = p => { let l = 0xA5; return Buffer.from(p).map(b => { const v = b ^ l; l = (l << 1 ^ (l & 0x80 ? 0x1D : 0)) & 255; return v; }); };
const sum = p => p.subarray(0, 29).reduce((a, b) => a + b & 255, 0x5A);
function seal5(from, id, part, total, body) {
  const p = Buffer.alloc(32);
  p.set([0xB5, from, id, part << 4 | total]);
  Buffer.from(body).copy(p, 4);
  p[29] = sum(p); p[30] = p[31] = 0x55;
  return lfsr(p).toString('hex');
}
function open5(hex) {
  const p = lfsr(Buffer.from(hex, 'hex'));
  if (p[0] !== 0xB5 || p[29] !== sum(p) || p[30] !== 0x55 || p[31] !== 0x55) return null;
  return { from: p[1], id: p[2], part: p[3] >> 4, total: p[3] & 15, to: p[4], re: p[5], text: p.subarray(4, 29).toString('latin1').replace(/\0.*$/s, '') };
}
const ecb = (k, b) => { const c = createCipheriv('aes-128-ecb', k, null); c.setAutoPadding(false); return Buffer.concat([c.update(b), c.final()]); };
const xor = (a, b) => Buffer.from(a.map((v, i) => v ^ b[i]));
function keys(phrase, room = 0) {
  const p = Buffer.alloc(16); p.write(phrase);
  let h = Buffer.from('OPEN-UV5R TEXT 1');
  for (let i = 0; i < 20000; i++) h = xor(h, ecb(p, h));
  const n = v => { const b = Buffer.alloc(16); b[14] = room; b[15] = v; return b; };
  return { enc: ecb(h, n(1)), mac: ecb(h, n(2)) };
}
const twice = b => { const v = (BigInt('0x' + b.toString('hex')) << 1n) ^ (b[0] & 0x80 ? 0x87n : 0n); return Buffer.from((v & (1n << 128n) - 1n).toString(16).padStart(32, '0'), 'hex'); };
function cmac(k, m) {
  let x = Buffer.alloc(16), s = twice(ecb(k, x)), i = 0;
  for (; m.length - i > 16; i += 16) x = ecb(k, xor(x, m.subarray(i, i + 16)));
  let b = Buffer.alloc(16); m.copy(b, 0, i);
  if (m.length - i < 16) { b[m.length - i] = 0x80; s = twice(s); }
  return ecb(k, xor(xor(x, b), s));
}
const ctr = (k, p, at, n) => { for (let i = 0; i < n; i += 16) { const c = Buffer.alloc(16); p.copy(c, 0, 4, 9); p.copy(c, 5, 1, 4); c[15] = 1 + i / 16; const s = ecb(k, c); for (let j = i; j < Math.min(n, i + 16); j++) p[at + j] ^= s[j - i]; } };
function sealA(k, from, id, part, total, body, nonce = [1, 2, 3, 4, 5]) {
  const p = Buffer.alloc(32);
  p.set([0xC5, from, id, part << 4 | total, ...nonce]);
  Buffer.from(body).copy(p, 9);
  ctr(k.enc, p, 9, 17);
  cmac(k.mac, p.subarray(0, 26)).copy(p, 26, 0, 6);
  return lfsr(p).toString('hex');
}
function openA(k, hex) {
  const p = lfsr(Buffer.from(hex, 'hex'));
  if (p[0] !== 0xC5 || !cmac(k.mac, p.subarray(0, 26)).subarray(0, 6).equals(p.subarray(26, 32))) return null;
  ctr(k.enc, p, 9, 17);
  return { from: p[1], id: p[2], part: p[3] >> 4, total: p[3] & 7, relay: !!(p[3] & 8), to: p[9], re: p[10], kind: p[11], body: p.subarray(12, 26), nonce: p.subarray(4, 9).toString('hex'), text: p.subarray(9, 26).toString('latin1').replace(/\0.*$/s, '') };
}

class Emu extends LineLink {
  constructor(ext, more = []) {
    super();
    this.air = []; this.text = []; this.at = 0;
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--calib', '--ext', ext, ...more], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('#fsk ')) { const [, f, pa, hex, r72, ms] = l.split(' '); this.air.push({ f: +f, pa: +pa, hex, r72: +r72, ms: +ms }); return; }
      if (l.startsWith('#text ')) this.text.push(l.slice(6));
      if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) for (let i = 0; i < 20; i++) await this.cmd('ping'); }
  async until(f, ms, why) { const t = await this.up(); while (!f() && await this.up() - t < ms) for (let i = 0; i < 10; i++) await this.cmd('ping'); return check(!!f(), why); }
  async key(k) { await this.cmd(`key ${k} 70`); await this.wait(200); }
  async digits(t) { await this.key('#'); for (const c of t) await this.key(c); }
  hear(hex) { this.p.stdin.write(`FSK ${hex}\n`); }
  async rows() { const out = []; for (const s of (await readConf(this)).sections) out.push(...await readSection(this, s.id)); return out; }
  async set(n, what) { const r = (await this.rows()).find(x => x.name === n), o = await readOptions(this, r); await putSetting(this, r.id, o.indexOf(what)); }
  async home() { for (let i = 0; i < 5 && !(await this.state()).includes('screen MAIN'); i++) await this.key('EXIT'); }
  async row(n) { return (await this.rows()).find(x => x.name === n); }
  async keep(file) { this.p.stdin.write(`EXT ${file}\n\n`); await this.cmd('ping'); await this.cmd('ping'); }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}
const crc = b => { let c = 0; for (const x of b) { c ^= x << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? c << 1 ^ 0x1021 : c << 1) & 0xFFFF; } return c; };
const ext = Buffer.alloc(0x200000, 255), rec = Buffer.alloc(66, 0);
for (const at of [0, 32]) rec.set([1, 4, 5, 5, 2, 0, 0, 0], at);
rec.writeUInt16LE(crc(rec.subarray(0, 64)), 64);
rec.copy(ext, 0x8010);
mkdirSync('build/tmp', { recursive: true });
// TEXT is an app of the apps repo since 1.0.18: on the shelf, as the Apps page puts it there
extImage([await buildExtra('text')], FILE, ext, true);   // with its data sectors: the list is kept there

const r = new Emu(FILE);
await r.cmd('ping');
await r.cmd('events 1');
for (const x of await r.rows()) if (x.name === 'WATCH MODE') await putSetting(r, x.id, 1);
let me = (await r.row('RADIO NAME')).value;
check(/^[A-Z]{4} [A-Z]{4} [1-9]\d$/.test(me), 'the radio has a name: ' + me);
await r.key('MENU');                     // MENU, SYSTEM (the last before ABOUT), RADIO NAME
await r.key('UP'); await r.key('UP');
await r.key('MENU');
for (let i = 0; i < 16; i++) await r.key('DOWN');   // 16: MIC GAIN is the second row of SYSTEM, under VOLUME, and AWAKE LED is under CHG SLEEP
await r.key('MENU');
for (let i = 0; i < 12; i++) await r.key('*');
await r.key('2');
await r.digits('45');
await r.key('MENU');
me = (await r.row('RADIO NAME')).value;
check(me === 'A45', 'typed on the radio: ' + me);
await r.key('MENU');
await r.key('1');
await r.key('EXIT');
check((await r.row('RADIO NAME')).value === 'A45', 'EXIT drops what was typed');
await r.home();
for (const c of '145520') await r.key(c);
await r.wait(1700);                         // three decimals finish after a pause
await r.set('LAMP PRESS', 'TEXT');
await r.key('LAMP');
check((await r.state()).includes('app TEXT'), 'open: ' + await r.state());

// --- 5RM, sent and answered
await r.key('1');
await r.digits('4711');
await r.key('MENU');
await r.until(() => r.air.length, 5000, 'sent');
let k = open5(r.air[0].hex);
check(k && k.text === me + ':4711' && k.total === 1 && k.part === 0 && k.from, '5RM packet: ' + JSON.stringify(k));
check(r.air[0].f === 14552000, 'on the frequency, not the receiver\'s: ' + r.air[0].f);
r.hear(seal5(77, k.id, 0, 0, [k.from, k.id]));
await r.until(() => r.text.includes('DELIVERED'), 4000, 'the reply: delivered');
let n = r.air.length;
await r.wait(3500);
check(r.air.length === n, 'not sent again');

// --- received: answered, shown once
r.hear(seal5(77, 9, 0, 1, 'HELLO from a friend'));
await r.until(() => r.air.length > n, 4000, 'answered');
let a = open5(r.air.at(-1).hex);
check(a && a.total === 0 && a.to === 77 && a.re === 9 && a.from === k.from, 'the answer: ' + JSON.stringify(a));
check(r.text.includes('HELLO FROM A FRIEND'), 'shown: ' + r.text.join(' | '));
n = r.air.length;
const shown = r.text.length;
r.hear(seal5(77, 9, 0, 1, 'HELLO from a friend'));
await r.until(() => r.air.length > n, 4000, 'again: answered again');
check(r.text.length === shown, 'not shown again');

// --- two parts, the second first; a broken one; another's reply
n = r.air.length;
r.hear(seal5(78, 1, 1, 2, 'fghij'));
await r.wait(600);
check(r.air.length === n, 'one part of two: no answer');
r.hear(seal5(78, 1, 0, 2, 'ABCDEABCDEABCDEABCDEABCDE'));
await r.until(() => r.text.includes('ABCDEABCDEABCDEABCDEABCDEFGHIJ'), 4000, 'two parts: ' + r.text.at(-1));
await r.until(() => r.air.length === n + 1, 4000, 'answered');
n = r.air.length;
r.hear(seal5(78, 2, 0, 1, 'X').replace(/^../, '00'));
await r.wait(1500);
check(r.air.length === n, 'a broken one: nothing');

// --- not answered: eight times, other receive offsets, then it gives up
await r.key('2');
await r.key('MENU');                     // OK
await r.until(() => r.text.includes('FAILED'), 40000, 'no answer: given up');
check(r.air.length - n === 8 && r.air.slice(n).every(x => x.hex === r.air[n].hex), 'sent 8 times: ' + (r.air.length - n));
check(open5(r.air[n].hex).text === me + ':OK', 'a ready message');

// --- K5, without the name
await r.key('*');
await r.key('3');
n = r.air.length;
await r.key('1');
await r.digits('73');
await r.key('MENU');
await r.until(() => r.air.length > n, 5000, 'K5: sent');
check(r.air[n].hex === Buffer.concat([Buffer.from('73'), Buffer.alloc(70)]).toString('hex'), 'K5: 72 bytes');
r.hear(Buffer.concat([Buffer.from('Hi there'), Buffer.alloc(64)]).toString('hex'));
await r.until(() => r.text.includes('HI THERE'), 4000, 'K5: received');
n = r.text.length;
r.hear(Buffer.alloc(72, 0x81).toString('hex'));
await r.wait(1500);
check(r.text.length === n, 'K5: rubbish is not shown');
await r.key('*');
await r.home();

// --- the list in the app's 256 bytes of the external flash (app/appdata.c): saved when it is left, loaded at the next start
// a record: 'ADA1', its number, the app's key ('TXM1'), CRC, length, spare, then the bytes; the newest is the one
function kept(file) {
  const f = readFileSync(file);
  let best = null;
  for (let at = 0x100000; at < f.length; at += 0x1000)
    if (f.toString('latin1', at, at + 4) === 'ADA1' && f.toString('latin1', at + 8, at + 12) === 'TXM1' && (!best || f.readUInt32LE(at + 4) - best.seq > 0))
      best = { seq: f.readUInt32LE(at + 4), b: f.subarray(at + 20, at + 20 + f.readUInt16LE(at + 16)) };
  if (!best) return null;
  const out = [];
  for (let i = 0, at = 1; i < best.b[0]; i++, at += 3 + best.b[at + 2])
    out.push({ state: best.b[at] & 127, fresh: !!(best.b[at] & 128), text: best.b.toString('latin1', at + 3, at + 3 + best.b[at + 2]) });
  return out;
}
const KEPT = 'build/tmp/text_kept.bin';
await r.keep(KEPT);
let list = kept(KEPT);
const want = ['HI THERE', '73', me + ':OK', 'ABCDEABCDEABCDEABCDEABCDEFGHIJ', 'HELLO FROM A FRIEND', me + ':4711'];
check(list && list.map(m => m.text).join('|') === want.join('|'), 'kept when left: ' + JSON.stringify(list));
check(list && list.map(m => m.state).join() === '0,2,4,0,0,3', 'with what became of each: ' + list?.map(m => m.state));
r.end();
check(r.air[0].pa >> 8 === 100, `power: TEXT the side's: ${r.air[0].pa >> 8}`);

const t = new Emu(KEPT, ['--texts']);
await t.cmd('ping');
await t.set('LAMP PRESS', 'TEXT');
t.text = [];
await t.key('LAMP');
check((await t.state()).includes('app TEXT'), 'a new start: open');
await t.wait(500);
check(want.slice(0, 5).every(w => t.text.some(x => x.includes(w.slice(0, 18)))), 'the list is back: ' + t.text.filter(x => / 1 /.test(x)).join(' | '));
await t.key('0');                        // cleared, and left: nothing kept
await t.home();
await t.keep(KEPT);
list = kept(KEPT);
check(list && list.length === 0, 'cleared: ' + JSON.stringify(list));
t.end();

// ------------------------------------------------------------------ AES TEXT
const app = await buildExtra('aestext');
console.log(`      AES TEXT: ${app.size} bytes`);
// memory channel 1, the app's: a repeater channel (receive 145.520, transmit 144.920), the side meanwhile on UHF
const CH = Buffer.alloc(32);
CH.set([0x00, 0x20, 0x55, 0x14, 0x00, 0x20, 0x49, 0x14, 0, 0, 0, 0, 0, 0, 0, 0, 0xFF, 0xFF, 0xFF, 0xFF]);
CH.write('AES', 20);
const CH_TX = 14492000;
async function start(file, env = {}) {
  Object.assign(process.env, env);
  const base = readFileSync(file);
  CH.copy(base, 0);
  extImage([app], file, base);
  const e = new Emu(file);
  await e.cmd('ping');
  await e.cmd('events 1');
  for (const x of await e.rows()) if (x.name === 'WATCH MODE') await putSetting(e, x.id, 1);
  if ((await e.state()).includes(' MR ')) await e.key('VM');      // the memory is not empty any more: to the VFO
  for (const c of '435000') await e.key(c);
  await e.wait(1700);
  await e.set('A/B HOLD', 'AES TEXT');
  return e;
}
async function open(e) {
  await e.cmd('key AB 900');
  await e.wait(1300);
  check((await e.state()).includes('app AES_TEXT'), 'AES: open: ' + await e.state());
}
let q = await start(FILE);
await putSetting(q, (await q.row('RADIO NAME')).id, 'TESTER');
check((await q.row('RADIO NAME')).value === 'TESTER', 'a new name');
await open(q);
n = q.air.length;
await q.key('1');
await q.key('MENU');
await q.key('*');                        // the warning read
await q.key('MENU');                     // the memory channel; then, no server yet, it asks for a password
await q.digits('12345');
await q.key('MENU');                     // too short
await q.key('6');                        // TEXT_Start: letters again
await q.key('*');
await q.digits('678');
await q.key('MENU');
await q.wait(800);
await q.key('MENU');                     // SERVER 1
await q.key('0');                        // its channel 0
check(q.air.length === n, 'AES: nothing sent before that');
const K = keys('12345678'), K7 = keys('12345678', 7), B2 = keys('87654321', 2);
await q.key('1');
await q.digits('0123456789012345678');
await q.key('MENU');
if (await q.until(() => q.air.length > n + 1, 8000, 'AES: sent, two parts')) {
  const p = q.air.slice(n, n + 2).map(x => openA(K, x.hex));
  check(p[0] && p[1] && p[0].text + p[1].text === 'TESTER:0123456789012345678', 'AES: node reads it, with the radio\'s name: ' + JSON.stringify(p));
  check(p[0] && p[0].nonce !== p[1].nonce && p[0].total === 2, 'AES: each part its own random bytes');
  check(q.air.slice(n).every(x => x.f === CH_TX), 'AES: sent on the transmit frequency of the channel, not the side: ' + q.air.slice(n).map(x => x.f));
  check(!q.air.slice(n).some(x => Buffer.from(x.hex, 'hex').includes('0123') || lfsr(Buffer.from(x.hex, 'hex')).includes('0123')), 'AES: not in clear');
  q.hear(sealA(B2, 9, 1, 0, 0, [p[0].from, p[0].id]));   // another password
  await q.wait(1200);
  check(!q.text.slice(-1).includes('DELIVERED'), 'AES: a reply under another key counts for nothing');
  q.hear(sealA(K7, 9, 1, 0, 0, [p[0].from, p[0].id]));   // another channel
  await q.wait(1200);
  check(!q.text.slice(-1).includes('DELIVERED'), 'AES: nor one in another channel');
  q.hear(sealA(K, 9, 1, 0, 0, [p[0].from, p[0].id, 0, ...Buffer.from('BOB')]));
  await q.wait(700);
  check(q.text.at(-1) !== 'DELIVERED', 'AES: others may still answer');
  q.hear(sealA(K, 8, 1, 0, 0, [p[0].from, p[0].id, 0, ...Buffer.from('AMY')]));
  await q.wait(400);
  await q.until(() => q.text.at(-1) === 'DELIVERED', 12000, 'AES: the replies under ours: delivered');
  n = q.air.length;
  q.hear(sealA(K, 9, 2, 0, 1, 'secret'));
  await q.until(() => q.text.at(-1) === 'SECRET', 4000, 'AES: received');
  await q.until(() => q.air.length > n, 4000, 'AES: answered');
  a = openA(K, q.air.at(-1).hex);
  check(a && a.total === 0 && a.to === 9 && a.re === 2 && a.body.subarray(0, 7).toString('latin1') === 'TESTER\0', 'AES: the answer, with the name: ' + JSON.stringify(a));
  // one passed on by another: shown once, not answered
  n = q.air.length;
  q.hear(sealA(K, 7, 40, 0, 9, 'EVE:OLD'));
  await q.until(() => q.text.at(-1) === 'EVE:OLD', 4000, 'AES: one passed on is taken');
  await q.wait(2500);
  check(q.air.length === n, 'AES: and not answered');
  // somebody has only that one and 'secret': ours is passed on
  q.hear(sealA(K, 6, 50, 0, 0, [0, 0, 1, 9, 2, 7, 40]));
  await q.until(() => q.air.length >= n + 2, 12000, 'AES: what somebody misses is passed on');
  const w = q.air.slice(n, n + 2).map(x => openA(K, x.hex));
  check(w.every(x => x && x.relay && x.from === p[0].from && x.id === p[0].id && x.total === 2) && w[0].text + w[1].text === p[0].text + p[1].text, 'AES: as it was: ' + JSON.stringify(w.map(x => x && x.text)));
  await q.wait(4000);
  check(q.air.length === n + 2, 'AES: once, and nothing else');
  // 4: we ask, saying what we have
  await q.key('4');
  await q.until(() => q.air.length > n + 2, 4000, 'AES: 4 asks');
  a = openA(K, q.air.at(-1).hex);
  check(a && a.total === 0 && a.kind === 1 && a.body.subarray(0, 6).equals(Buffer.from([7, 40, 9, 2, p[0].from, p[0].id])), 'AES: with what we have: ' + a?.body.toString('hex'));
  const low = q.air.at(-1).pa;
  check(low >> 8 === 40, 'AES: low power at first: ' + (low >> 8));
  check(q.air.at(-1).r72 === 4646 && q.air.at(-1).ms >= 500 && q.air.at(-1).ms < 1200, `AES: 450 baud, half a second of carrier first: ${q.air.at(-1).r72} ${q.air.at(-1).ms}`);
  // another channel of the server, not the open one: read and answered under its own key
  n = q.air.length;
  q.hear(sealA(K7, 9, 60, 0, 1, 'BOB:IN SEVEN'));
  await q.until(() => q.text.at(-1) === 'BOB:IN SEVEN', 4000, 'AES: another channel is followed');
  await q.until(() => q.air.length > n, 4000, 'AES: answered');
  check(!!openA(K7, q.air.at(-1).hex) && !openA(K, q.air.at(-1).hex), 'AES: under that channel\'s key');
  // a server that was not joined
  n = q.text.length;
  q.hear(sealA(B2, 9, 61, 0, 1, 'SAM:NOT YET'));
  await q.wait(1500);
  check(q.text.length === n, 'AES: a server we are not in is not read');
  // * goes to the unread one: what is typed there goes into channel 7
  n = q.air.length;
  await q.key('*');
  await q.key('1');
  await q.digits('7');
  await q.key('MENU');
  await q.until(() => q.air.length > n, 6000, 'AES: sent there');
  a = openA(K7, q.air[n].hex);
  check(a?.text === 'TESTER:7', 'AES: * goes to the channel with the new message: ' + a?.text);
  q.hear(sealA(K7, 9, 1, 0, 0, [a.from, a.id, 0, ...Buffer.from('BOB')]));
  await q.until(() => q.text.at(-1) === 'DELIVERED', 8000, 'AES: delivered');
  // settings: speed, power; kept but for the power
  await q.key('3');
  await q.key('MENU');                     // 1200 baud
  await q.key('DOWN');
  await q.key('MENU');                     // high
  await q.key('EXIT');
  n = q.air.length;
  q.hear(sealA(K7, 9, 62, 0, 1, 'BOB:FAST'));
  await q.until(() => q.air.length > n, 4000, 'AES: answered');
  check(q.air.at(-1).r72 === 12389 && q.air.at(-1).pa >> 8 === 100, `AES: 1200 baud, high power: ${q.air.at(-1).r72} ${q.air.at(-1).pa >> 8}`);
  // a message as long as they get: five parts
  n = q.air.length;
  await q.key('1');
  await q.digits('1234567890'.repeat(6) + '1234');
  await q.key('MENU');
  await q.until(() => q.air.length >= n + 5, 15000, 'AES: a long one');
  const L = q.air.slice(n, n + 5).map(x => openA(K7, x.hex));
  check(L.every((x, i) => x && x.part === i && x.total === 5) && L.map(x => x.text).join('') === 'TESTER:' + '1234567890'.repeat(6) + '1234', 'AES: five parts: ' + L.map(x => x?.text).join(''));
  await q.key('EXIT');                     // stop it
  await q.until(() => q.text.at(-1) === 'FAILED', 8000, 'AES: stopped');
  // the second server
  await q.key('EXIT');
  await q.key('EXIT');                     // the list: one server, then JOIN
  await q.key('DOWN');
  await q.key('MENU');
  await q.digits('87654321');
  await q.key('MENU');
  await q.wait(800);
  for (let i = 0; i < 8; i++) await q.key('*');       // the name: another one
  await q.digits('2');
  await q.key('MENU');
  n = q.air.length;
  q.hear(sealA(B2, 9, 70, 0, 1, 'SAM:HELLO'));
  await q.until(() => q.text.at(-1) === 'SAM:HELLO', 4000, 'AES: the second server is followed');
  await q.until(() => q.air.length > n, 4000, 'AES: answered');
  check(!!openA(B2, q.air.at(-1).hex), 'AES: under its key');
  n = q.air.length;
  q.hear(sealA(K, 9, 71, 0, 1, 'BOB:AND THIS'));
  await q.until(() => q.text.at(-1) === 'BOB:AND THIS', 4000, 'AES: and the first one still');
  await q.until(() => q.air.length > n, 4000, 'AES: answered');
  const m = Buffer.from(sealA(K, 9, 3, 0, 1, 'changed'), 'hex');
  m[12] ^= 1;
  n = q.text.length;
  q.hear(m.toString('hex'));
  await q.wait(1500);
  check(q.text.length === n, 'AES: a changed packet is thrown away');
  // as on the air: the packet comes with a signal that has opened the squelch
  await q.wait(3000);
  q.p.stdin.write('RX 1\n\n');
  await q.wait(600);
  n = q.air.length;
  q.hear(sealA(K, 9, 72, 0, 1, 'BOB:ON AIR'));
  const af = (await q.cmd('bk 47'))[0];
  check((parseInt(af.split('=')[1], 16) >> 8 & 15) === 0, 'AES: the speaker stays off under the signal: ' + af);
  await q.until(() => q.text.at(-1) === 'BOB:ON AIR', 4000, 'AES: received while the signal is there');
  await q.wait(2000);
  check(q.air.length === n, 'AES: no answer over a signal');
  q.p.stdin.write('RX 0\n\n');
  await q.until(() => q.air.length > n, 6000, 'AES: answered once it is gone');
  // somebody on the channel: nothing goes out until it is clear
  await q.wait(3000);
  q.p.stdin.write('RX 1\n\n');
  await q.wait(500);
  n = q.air.length;
  await q.key('0');                        // the open server's channel 0
  await q.key('1');
  await q.digits('9');
  await q.key('MENU');
  await q.wait(7000);
  check(q.air.length === n, 'AES: a busy channel: nothing sent, even after 7 s: ' + (q.air.length - n));
  q.p.stdin.write('RX 0\n\n');
  await q.until(() => q.air.length > n, 6000, 'AES: clear again: sent');
  check(q.air.slice(n).every(x => x.f === CH_TX), 'AES: on the channel');
  await q.key('EXIT');                     // stop sending it
  await q.wait(1500);
}
await q.home();
check((await q.state()).includes('screen MAIN'), 'back on the main screen');
check((await q.state()).includes('freq 435.000'), 'AES: the side has its own frequency back: ' + await q.state());
await q.keep('build/tmp/text_ext2.bin');
const at = readFileSync('build/tmp/text_ext2.bin');
check(at.subarray(0xA800, 0xA807).toString('latin1') === 'TESTER\0' && at[0xA820] === 0xA5 && at[0xA840] === 0xA5 && at[0xA860] === 0xFF, 'the name and both servers are in the flash');
check(!at.includes('12345678') && !at.includes('87654321'), 'no password in it');
q.end();

// switched off and on again: still in both, at that speed, with low power; then one is left
q = await start('build/tmp/text_ext2.bin');
check((await q.row('RADIO NAME')).value === 'TESTER', 'the name after a restart');
await open(q);
await q.key('*');
n = q.air.length;
q.hear(sealA(B2, 9, 80, 0, 1, 'SAM:AGAIN'));
await q.until(() => q.text.at(-1) === 'SAM:AGAIN', 4000, 'AES: after a restart: the second server');
await q.until(() => q.air.length > n, 4000, 'AES: answered');
check(q.air.at(-1).r72 === 12389 && q.air.at(-1).pa >> 8 === 40, `AES: the speed kept, the power low again: ${q.air.at(-1).r72} ${q.air.at(-1).pa >> 8}`);
await q.key('DOWN');
await q.key('0');
await q.key('EXIT');                     // no
await q.key('0');
await q.key('MENU');                     // leave the second
n = q.text.length;
q.hear(sealA(B2, 9, 81, 0, 1, 'SAM:GONE?'));
await q.wait(1500);
check(q.text.length === n, 'AES: left: not read any more');
q.hear(sealA(K, 9, 82, 0, 1, 'BOB:STILL'));
await q.until(() => q.text.at(-1) === 'BOB:STILL', 4000, 'AES: the other one is');
await q.wait(1500);
await q.home();
await q.keep('build/tmp/text_ext3.bin');
const left = readFileSync('build/tmp/text_ext3.bin');
check(left[0xA820] === 0xA5 && left.subarray(0xA840, 0xA860).every(v => v === 255) && left.subarray(0xA800, 0xA807).toString('latin1') === 'TESTER\0', 'its key is gone from the flash, the rest is there');
q.end();

// an AES block that gives a wrong answer: the app does nothing
process.env.EMU_AES_BAD = '1';
const b = new Emu('build/tmp/text_ext2.bin');
await b.cmd('ping');
await b.set('LAMP PRESS', 'AES TEXT');
await b.key('LAMP');
check((await b.state()).includes('app AES_TEXT'), 'a broken AES block: open');
await b.key('*');
await b.digits('12345678');
await b.key('MENU');
await b.key('1');
await b.digits('5');
await b.key('MENU');
await b.wait(2000);
check(!b.air.length, 'a broken AES block: nothing is sent');
await b.home();
check((await b.state()).includes('screen MAIN'), 'and EXIT leaves');
b.end();
console.log(bad ? bad + ' FAILED' : 'text_emu: all passed');
process.exit(bad ? 1 : 0);
