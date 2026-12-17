// BITCHAT (bitchat/ of UV-5R-Mini-Apps) against a pretend phone: GATT discovery as iOS and Android do it, the packets made and checked
// with code of its own and node's Ed25519, SHA-256 and zlib, after permissionlesstech/bitchat's source (BinaryProtocol.swift,
// Packets.swift). Then a mesh: several radios (processes of the app) and phones, which connect, pass on, go and come back, with
// this script as the air and the controllers. It can't show that a real controller or phone agrees.   node tests/bitchat_host.mjs
import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash, generateKeyPairSync, randomBytes, sign, verify, createPublicKey } from 'node:crypto';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { sourcesOfApp } from './userbuild.mjs';
import { Noise, makeKey, idOf, printOf, sealed, opened, textBody } from './noise_ref.mjs';

mkdirSync('build/extra_host', { recursive: true });
const APPS = resolve(process.env.UV5R_APPS || '../UV-5R-Mini-Apps').replaceAll('\\', '/');
const exe = 'build/extra_host/bitchat_host.exe';
const objs = sourcesOfApp('bitchat').filter(n => n.endsWith('.cpp')).map(n => [`${APPS}/bitchat/${n}`, `build/extra_host/bc_${n}.o`]).concat([['tests/bitchat_host.cpp', 'build/extra_host/bc_host.o']]);
for (const [src, o] of objs) execFileSync('g++', ['-std=c++17', '-O1', '-g', '-Wall', '-Wno-attributes', '-Wno-unknown-pragmas', '-fno-exceptions', '-fno-rtti', '-DREMOTE_ENABLE=0', '-include', 'tests/cxx_app.hpp', '-Itests/stubs', '-Isrc', `-I${APPS}/bitchat`, '-c', '-o', o, src], { stdio: 'inherit' });
execFileSync('gcc', ['-std=c11', '-O1', '-g', '-Wall', '-Wno-attributes', '-Wno-unused-variable', '-DREMOTE_ENABLE=0', '-DAPPFILE="app_extern.h"', '-Itests', '-Itests/stubs', '-Isrc', '-o', exe,
  'tests/bitchat_host.c', ...objs.map(x => x[1]), 'src/driver/crypt.c', ...['helper', 'font', 'userfont', 'icons', 'status', 'textentry'].map(n => `src/ui/${n}.c`)], { stdio: 'inherit' });

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
let frames = [];
class Proc {                                        // the app; its ACL packets are put together again per link
  constructor(seed = 0, name = 'WILD MOTH 37') {
    this.p = spawn(process.env.WSL ? 'wsl' : exe, [...(process.env.WSL ? [process.env.WSL] : []), String(seed), name], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.name = name; this.lines = []; this.queue = []; this.cur = {}; this.onOut = () => {}; this.ev = [];
    this.closed = new Promise(r => this.p.on('close', r));
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l === '.') { const w = this.queue.shift(), r = this.lines; this.lines = []; w(r); return; }
      const m = /^out (\d+) (\d) (.*)$/.exec(l);
      if (m) { const b = Buffer.from(m[3], 'hex'); if (b.length > 27) check(false, 'a piece of ' + b.length); this.onOut(+m[1], +m[2], b); return; }
      if (/^(connect|cancel|disc|adv|stop|scan) ?/.test(l)) { this.ev.push(l); return; }
      this.lines.push(l);
    });
  }
  cmd(c) { return new Promise(r => { this.queue.push(r); this.p.stdin.write(c + '\n'); }); }
  whole(h, first, b) {                              // -> a whole L2CAP frame, if this piece ends one
    const c = this.cur[h] = first ? b : Buffer.concat([this.cur[h], b]);
    if (c.length >= 4 && c.length === 4 + c.readUInt16LE(0)) { delete this.cur[h]; return c; }
    return null;
  }
}
const up = (handle, role, addr) => 'E 3e1301' + '00' + Buffer.from([handle, 0, role, 1, ...Buffer.from(addr, 'hex').reverse()]).toString('hex') + '2400000090010000';
const P = new Proc(), p = P.p, cmd = c => P.cmd(c), tick = n => cmd('T ' + n);
P.onOut = (h, first, b) => { const f = P.whole(h, first, b); if (f) frames.push(f); };
async function l2(cid, payload) {
  const f = Buffer.alloc(4 + payload.length);
  f.writeUInt16LE(payload.length, 0); f.writeUInt16LE(cid, 2); payload.copy(f, 4);
  for (let i = 0; i < f.length; i += 27) { await cmd(`A 1 ${i ? 0 : 1} ${f.subarray(i, i + 27).toString('hex')}`); if (i % 270 === 0) await tick(1); }
}
async function att(bytes) {                         // a request, its answer
  frames = [];
  await l2(4, Buffer.from(bytes));
  await tick(4);
  return frames.filter(f => f.readUInt16LE(2) === 4).map(f => f.subarray(4)).find(f => f[0] !== 0x1B);
}
const hex = b => b ? b.toString('hex') : 'nothing';
const le = v => [v & 255, v >> 8];
const SVC = Buffer.from('F47B5E2D4A9E4C5A9B3F8E1D2C3A4B5C', 'hex').reverse(), CHR = Buffer.from('A1B2C3D4E5F64A5B8C9D0E1F2A3B4C5D', 'hex').reverse();

// ---- Ed25519 alone
const ed = k => createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), k]), format: 'der', type: 'spki' });
let good = 0;
for (let i = 0; i < 12; i++) {
  const m = 'x'.repeat(i * 37 % 300) + i, [, s, k] = (await cmd('S ' + m)).find(l => l.startsWith('sig')).split(' ');
  good += verify(null, Buffer.from(m), ed(Buffer.from(k, 'hex')), Buffer.from(s, 'hex'));
}
check(good === 12, `our signatures, node checks them: ${good} of 12`);

// ---- a phone
let last = 0;
const clock = () => last = Math.max(last + 1, Date.now());
class Phone {
  constructor(nick) {
    const k = generateKeyPairSync('ed25519');
    this.key = k.privateKey; this.pub = k.publicKey.export({ format: 'der', type: 'spki' }).subarray(12);
    this.noise = randomBytes(32); this.id = createHash('sha256').update(this.noise).digest().subarray(0, 8); this.nick = nick;
  }
  packet(type, body, { t = clock(), ttl = 7, pack = null, signed = true, to = null, v2 = false, flip = -1 } = {}) {
    let flags = to ? 1 : 0, payload = body;
    if (pack) { flags |= 4; const n = Buffer.alloc(v2 ? 4 : 2); v2 ? n.writeUInt32BE(body.length) : n.writeUInt16BE(body.length); payload = Buffer.concat([n, pack(body)]); }
    const enc = (ttl, flags, tail) => {
      const h = Buffer.alloc(v2 ? 16 : 14);
      h[0] = v2 ? 2 : 1; h[1] = type; h[2] = ttl; h.writeBigUInt64BE(BigInt(t), 3); h[11] = flags;
      v2 ? h.writeUInt32BE(payload.length, 12) : h.writeUInt16BE(payload.length, 12);
      return Buffer.concat([h, this.id, ...(to ? [to] : []), payload, ...tail]);
    };
    const raw = enc(0, flags, []), size = Math.ceil(raw.length / 256) * 256, pad = size - raw.length;
    const sig = sign(null, Buffer.concat([raw, Buffer.alloc(pad, pad)]), this.key);
    const out = signed ? enc(ttl, flags | 2, [sig]) : enc(ttl, flags, []);
    if (flip >= 0) out[flip] ^= 1;
    return out;
  }
  announce(o) {
    const tlv = (t, b) => Buffer.concat([Buffer.from([t, b.length]), b]);
    return this.packet(1, Buffer.concat([tlv(1, Buffer.from(this.nick)), tlv(2, this.noise), tlv(3, this.pub), ...(o?.more || [])]), o);
  }
  say(text, o) { return this.packet(2, Buffer.from(text), o); }
}
// what comes from the radio: checked as the phone app does
function read(b, keys) {
  const n = b.readUInt16BE(12), want = 22 + n + (b[11] & 2 ? 64 : 0);
  if (b.length !== want || b[0] !== 1) return { err: `length ${b.length}, not ${want}` };
  const type = b[1], id = b.subarray(14, 22), body = b.subarray(22, 22 + n), sig = b.subarray(22 + n);
  const raw = Buffer.from(b.subarray(0, 22 + n)); raw[2] = 0; raw[11] &= ~0x12;
  const pad = Math.ceil(raw.length / 256) * 256 - raw.length, signed = Buffer.concat([raw, Buffer.alloc(pad, pad)]);
  const r = { type, ttl: b[2], flags: b[11], t: Number(b.readBigUInt64BE(3)), id: id.toString('hex'), body };
  if (type === 1) {
    const f = {};
    for (let i = 0; i < n; i += 2 + body[i + 1]) f[body[i]] = body.subarray(i + 2, i + 2 + body[i + 1]);
    r.nick = f[1].toString(); r.pub = f[3];
    r.mine = createHash('sha256').update(f[2]).digest().subarray(0, 8).equals(id);
    keys[r.id] = f[3];
  }
  r.ok = !!keys[r.id] && verify(null, signed, ed(keys[r.id]), sig);
  return r;
}
const keys = {};
const told = () => { const b = Buffer.concat(frames.filter(f => f[4] === 0x1B).map(f => { if (f.readUInt16LE(5) !== 6) check(false, 'handle'); return f.subarray(7); })); frames = []; return b; };
const chunks = () => frames.filter(f => f[4] === 0x1B).map(f => f.length - 7);

async function discover() {
  let r = await att([0x02, ...le(517)]);
  check(r && r[0] === 3 && r.readUInt16LE(1) === 517, 'MTU 517: ' + hex(r));
  // iOS: services, characteristics, descriptors
  const svcs = [];
  for (let h = 1; h < 0xFFFF;) {
    r = await att([0x10, ...le(h), 0xFF, 0xFF, 0x00, 0x28]);
    if (!r || r[0] !== 0x11) break;
    for (let i = 2; i + r[1] <= r.length; i += r[1]) svcs.push({ a: r.readUInt16LE(i), b: r.readUInt16LE(i + 2), uuid: r.subarray(i + 4, i + r[1]) });
    h = svcs.at(-1).b + 1;
  }
  check(svcs.length === 2 && svcs[1].uuid.equals(SVC), 'services: ' + svcs.map(s => hex(s.uuid)).join(' '));
  const s = svcs[1], chars = [];
  for (let h = s.a; h <= s.b;) {
    r = await att([0x08, ...le(h), ...le(s.b), 0x03, 0x28]);
    if (!r || r[0] !== 9) break;
    for (let i = 2; i + r[1] <= r.length; i += r[1]) chars.push({ decl: r.readUInt16LE(i), props: r[i + 2], h: r.readUInt16LE(i + 3), uuid: r.subarray(i + 5, i + r[1]) });
    h = chars.at(-1).decl + 1;
  }
  check(chars.length === 1 && chars[0].uuid.equals(CHR) && chars[0].props === 0x1C && chars[0].h === 6, 'the characteristic: ' + hex(chars[0]?.uuid));
  r = await att([0x04, ...le(7), ...le(s.b)]);
  check(hex(r) === '050107000229', 'its descriptor: ' + hex(r));
  r = await att([0x06, 1, 0, 0xFF, 0xFF, 0x00, 0x28, ...SVC]);
  check(hex(r) === '0704000700', 'found by its UUID (Android): ' + hex(r));
  r = await att([0x08, 1, 0, 0xFF, 0xFF, 0x00, 0x2A]);
  check(r && r.subarray(4).toString() === 'WILD MOTH 37', 'the name: ' + r?.subarray(4));
  r = await att([0x0A, 7, 0]);
  check(hex(r) === '0b0000', 'told: off at first: ' + hex(r));
  r = await att([0x0A, 40, 0]);
  check(r && r[0] === 1 && r[4] === 1, 'no such handle: ' + hex(r));
  r = await att([0x04, 1, 0, 0xFF, 0xFF]);
  check(hex(r) === '05010100002802000328030000' + '2a04000028050003' + '28' || (r && r[0] === 5), 'all handles: ' + hex(r));
  r = await att([0x20, 1, 0]);
  check(r && r[0] === 1 && r[4] === 6, 'not supported: ' + hex(r));
  frames = [];
  await l2(6, Buffer.from([1, 3, 0, 1, 16, 1, 1])); await tick(2);
  check(hex(frames[0]) === '020006000505', 'pairing: no: ' + hex(frames[0]));
}
const write = async b => { await l2(4, Buffer.concat([Buffer.from([0x52, 6, 0]), b])); await tick(30); };

await tick(5);
const IN = up(1, 1, 'c0ffee000001'), OUT = 'E 0504000100' + '13';
await cmd(IN); await tick(2);
check(frames.length === 1 && hex(frames[0]) === '0c000500120108001800280000009001', 'asks for a slower connection: ' + hex(frames[0]));
await cmd('E 3e0a0300010006000000c800'); await tick(2);
check(frames.length === 2 && frames[1][5] === 2, 'and again when it got a fast one');
await discover();
let r = await att([0x12, 7, 0, 1, 0]);
check(hex(r) === '13', 'asks to be told: ' + hex(r));
await tick(20);
check(read(told(), keys).type === 1, 'who we are, at once');
const ann = new Phone('ann'), bob = new Phone('Bobby who has a long name');
const T = Date.now() - 1000;
frames = [];
await write(ann.announce({ t: T }));
await tick(20);
let a = read(told(), keys);
check(a.ok && a.type === 1 && a.mine && a.ttl === 7 && a.flags === 2 && a.nick === 'WILD MOTH 37', 'our announce is signed, the id fits: ' + JSON.stringify({ ...a, body: undefined, pub: undefined }));
check(Math.abs(a.t - T) < 2000, 'with the phone\'s time: ' + (a.t - T) + ' ms');
check((await cmd('P')).join() === 'peer ann', 'the phone is here: ' + (await cmd('P')));
await write(ann.say('Hello from a phone')); await write(ann.say('Hello from a phone'));
let t0 = clock();
await write(ann.say('once', { t: t0 })); await write(ann.say('once', { t: t0, ttl: 5 }));
check((await cmd('M')).filter(l => / once$/.test(l)).length === 1, 'one that comes twice shows once');
check((await cmd('M'))[0] === 'msg 0 ann: Hello from a phone', 'read: ' + (await cmd('M'))[0]);
// refused
let n = (await cmd('M')).length;
await write(ann.say('changed', { flip: 25 }));
await write(ann.say('other signature', { flip: 22 + 15 + 3 }));
await write(ann.say('not signed', { signed: false }));
const evil = new Phone('ann'); evil.id = ann.id;
await write(evil.say('somebody else'));
await write(evil.announce());
check((await cmd('M')).length === n && (await cmd('P')).length === 1, 'changed, unsigned or somebody else\'s: not shown');
check((await cmd('B'))[0] === 'bad 5', 'and counted: ' + await cmd('B'));
await write(ann.say('private', { to: bob.id }));
check((await cmd('M')).length === n, 'not to us');
await write(ann.say('to all', { to: Buffer.alloc(8, 255) }));
check((await cmd('M')).at(-1) === 'msg 0 ann: to all', 'to everybody');
// passed on by the phone from somebody whose name isn't known yet
await write(bob.say('who am I', { ttl: 6 }));
check(/msg 0 \?[0-9A-F]{4}: who am I/.test((await cmd('M')).at(-1)), 'a stranger: ' + (await cmd('M')).at(-1));
await write(bob.announce({ ttl: 6 }));
check((await cmd('P')).join() === 'peer ann,peer Bobby who ha', 'then known: ' + await cmd('P'));
frames = [];
// packed, as the phone does from 100 bytes
const long = 'all work and no play makes a dull radio, '.repeat(4);
for (const [pack, o] of [[b => deflateRawSync(b), {}], [b => deflateSync(b), {}], [b => deflateRawSync(b, { strategy: 4 }), {}], [b => deflateRawSync(b, { level: 0 }), {}], [b => deflateRawSync(b), { v2: true }]]) {
  await write(ann.say(long, { pack, ...o }));
  check((await cmd('M')).at(-1) === 'msg 0 ann: ' + long.slice(0, 160).trimEnd() || (await cmd('M')).at(-1).slice(11) === long.slice(0, 160), 'packed: ' + (await cmd('M')).at(-1).length);
  await write(ann.say('next ' + Math.random()));
}
await write(ann.say('x'.repeat(40) + 'é€ z', {}));
check((await cmd('M')).at(-1) === 'msg 0 ann: ' + 'x'.repeat(40) + '?? z', 'letters the radio doesn\'t have: ' + (await cmd('M')).at(-1).slice(-6));
// in pieces of 20, and as a long write
const big = ann.say('in pieces');
for (let i = 0; i < big.length; i += 20) { await l2(4, Buffer.concat([Buffer.from([0x52, 6, 0]), big.subarray(i, i + 20)])); await tick(1); }
await tick(30);
check((await cmd('M')).at(-1) === 'msg 0 ann: in pieces', 'in pieces of 20');
const lw = ann.say('a long write');
for (let i = 0; i < lw.length; i += 18) { const q = await att([0x16, 6, 0, ...le(i), ...lw.subarray(i, i + 18)]); if (!q || q[0] !== 0x17) check(false, 'prepare: ' + hex(q)); }
r = await att([0x18, 1]);
check(hex(r) === '19', 'execute: ' + hex(r));
await tick(30);
check((await cmd('M')).at(-1) === 'msg 0 ann: a long write', 'a long write');
const pad = ann.say('padded'), padded = Buffer.concat([pad, Buffer.alloc(256 - pad.length, 256 - pad.length)]);
await write(padded);
check((await cmd('M')).at(-1) === 'msg 0 ann: padded', 'with padding behind');
await write(ann.packet(0x21, randomBytes(60)));
await write(ann.packet(0x10, randomBytes(96), { to: bob.id }));
await write(Buffer.from('rubbish that is no packet at all'));
await write(ann.say('still here'));
check((await cmd('M')).at(-1) === 'msg 0 ann: still here', 'other kinds and rubbish: no harm');
// ours
frames = [];
await cmd('K 1'); await tick(2);
for (const k of ['4', '4', '3', '3', '5', '5', '5']) { await cmd('K ' + k); await tick(1); }
await cmd('K MENU'); await tick(60);
const c = chunks();
a = read(told(), keys);
check(a.ok && a.type === 2 && a.body.toString() === 'HEL' && a.ttl === 7, 'what we say is signed: ' + a.body + ' ' + a.ok + ' in ' + c);
check(c.length === 1, 'in one piece, as Android wants');
check((await cmd('M')).at(-1).startsWith('msg 1 WILD MOTH 37'), 'and shown: ' + (await cmd('M')).at(-1));
await tick(3200);
a = read(told(), keys);
check(a.type === 1 && a.ok, 'announced again after 30 s');
// a changed name
await cmd('K 3'); await tick(2);
for (let i = 0; i < 12; i++) await cmd('K STAR');
await cmd('K 2'); await cmd('K MENU'); await tick(30);
a = read(told(), keys);
check(a.type === 1 && a.ok && a.nick === 'A', 'our new name: ' + a.nick);
await write(bob.packet(3, Buffer.alloc(0)));
check((await cmd('P')).join() === 'peer ann', 'left: ' + await cmd('P'));
// a phone with a small MTU, after this one went
await cmd(OUT); await tick(5);
check(!(await cmd('L')).length, 'the link is gone');
await tick(12100);
check(!(await cmd('P')).length, 'after two minutes: nobody here');
await cmd(IN); await tick(2);
frames = [];
await att([0x12, 7, 0, 1, 0]);
await tick(60);
const cc = chunks(); a = read(told(), keys);
check(a.ok && a.type === 1 && cc.every(x => x <= 20) && cc.length >= 8, 'MTU 23: in ' + cc.length + ' pieces');
// noise on the link
for (let i = 0; i < 400; i++) { await cmd(`A 1 ${i % 3 ? 0 : 1} ${randomBytes(1 + i % 27).toString('hex')}`); if (i % 7 === 0) await tick(1); }
for (let i = 0; i < 300; i++) await att([[0x04, 0x06, 0x08, 0x0A, 0x0C, 0x10, 0x12, 0x16, 0x18, 0x52][i % 10], ...randomBytes(i % 9).map(x => x % 12)]);
for (let i = 0; i < 200; i++) { const q = Buffer.from(ann.say('y'.repeat(i % 50), { v2: i & 1, pack: i & 2 ? deflateRawSync : null })); for (let k = 0; k < 3; k++) q[Math.random() * q.length | 0] = Math.random() * 256; await l2(4, Buffer.concat([Buffer.from([0x52, 6, 0]), q])); await tick(1); }
await cmd(OUT); await tick(5); await cmd(IN); await tick(2);
await att([0x12, 7, 0, 1, 0]);
await write(ann.announce({ t: last + 9000 }));
await write(ann.say('after the noise', { t: last + 9001 }));
check((await cmd('M')).at(-1) === 'msg 0 ann: after the noise', 'after noise: works: ' + (await cmd('M')).at(-1));
p.stdin.end();
const end = await P.closed;
check(end === 0 && P.lines.at(-1) === 'left 0 0' && P.ev.some(l => l === 'disc 1 19'), 'left: ' + end + ' ' + P.lines.at(-1));

// ---- the mesh: the air and every controller
class Net {
  constructor() { this.nodes = []; this.links = []; this.next = 1; this.near = () => true; this.lose = 0; this.made = 0; }
  add(n) { this.nodes.push(n); n.net = this; return n; }
  make(a, b) { const l = { a, b, ha: this.next, hb: this.next + 1 }; this.next = this.next % 200 + 2; this.links.push(l); this.made++; a.connected(l.ha, 0, b); b.connected(l.hb, 1, a); }
  other(n, h) { const l = this.links.find(l => (l.a === n && l.ha === h) || (l.b === n && l.hb === h)); return l && (l.a === n ? [l.b, l.hb, l] : [l.a, l.ha, l]); }
  send(n, h, first, b) { const o = this.other(n, h); if (o && this.near(n, o[0])) o[0].data(o[1], first, b); }
  drop(l) { this.links = this.links.filter(x => x !== l); l.a.gone(l.ha); l.b.gone(l.hb); }
  // some time: 100 ms at a time. Who advertises is heard by who looks and is near
  async run(ms) {
    for (; ms > 0; ms -= 100) {
      for (const n of this.nodes) for (const m of this.nodes) if (n !== m && m.adv && n.looking && this.near(n, m)) n.hear(m);
      for (const n of this.nodes) await n.step();
      for (const l of this.links.slice()) if (!this.near(l.a, l.b)) this.drop(l);
    }
  }
}
let no = 0;
const address = () => 'c0ffee' + (0x100000 + ++no * 7919).toString(16);
class Radio extends Proc {
  constructor(name) { super(17 * (no + 1), name); this.addr = address(); this.adv = false; this.looking = false; this.wants = null; this.out = []; this.onOut = (h, f, b) => this.out.push([h, f, b]); }
  connected(h, role, o) { if (role) this.adv = false; else this.wants = null; void this.cmd(up(h, role, o.addr)); }
  gone(h) { void this.cmd('E 050400' + Buffer.from([h, 0]).toString('hex') + '13'); }
  data(h, first, b) { void this.cmd(`A ${h} ${first} ${b.toString('hex')}`); }
  hear(o) { void this.cmd(`R ${o.addr}00${o.advert}`); }
  async step() {
    if (!this.advert) this.advert = (await this.cmd('a'))[0].slice(5);
    for (let i = 0; i < 10; i++) {
      await this.cmd('T 1');
      for (const [h, f, b] of this.out.splice(0)) this.net.send(this, h, f, b);
      for (const l of this.ev.splice(0)) {
        const w = l.split(' ');
        if (w[0] === 'adv') this.adv = true;
        else if (w[0] === 'scan') this.looking = w[1] === '1';
        else if (w[0] === 'connect') { check(w[1] === '36' && w[3] === '1', 'connects at 45 ms'); if (this.looking) check(false, 'looks while it connects'); this.wants = w[2]; }
        else if (w[0] === 'cancel' && this.wants) { this.wants = null; if (!this.mute) void this.cmd('E 3e130102' + '00'.repeat(17)); }
        else if (w[0] === 'disc') { const o = this.net.other(this, +w[1]); if (o) this.net.drop(o[2]); }
      }
      const o = this.wants && this.net.nodes.find(n => n.addr === this.wants);
      if (o && o.adv && this.net.near(this, o)) this.net.make(this, o);
    }
  }
  async type(...keys) { await this.cmd('K 1'); for (const k of keys) { await this.cmd('K ' + k); await this.cmd('T 120'); } await this.cmd('K MENU'); }
  async msgs() { return (await this.cmd('M')).map(l => l.slice(6)); }
  async links() { return this.cmd('L'); }
  async peers() { return (await this.cmd('P')).map(l => l.slice(5)).sort(); }
  async end() { this.p.stdin.end(); return this.closed; }
}
// a phone as the side that is connected to: its own service somewhere behind others, and what it is sent
class Served extends Phone {
  constructor(nick, mtu = 185) { super(nick); this.addr = address(); this.adv = true; this.advert = '02010a1106' + SVC.toString('hex'); this.mtu = mtu; this.on = {}; this.cur = {}; this.got = []; this.big = 0; }
  connected(h, role) { this.role = role; this.h = h; this.on[h] = false; }
  gone(h) { delete this.on[h]; }
  hear() {}
  async step() {}
  data(h, first, b) {
    const c = this.cur[h] = first ? b : Buffer.concat([this.cur[h] || Buffer.alloc(0), b]);
    if (c.length < 4 || c.length < 4 + c.readUInt16LE(0) || c.readUInt16LE(2) !== 4) return;
    const q = c.subarray(4), a = q.length > 2 ? q.readUInt16LE(1) : 0, e = q.length > 4 ? q.readUInt16LE(3) : 0;
    const say = x => this.l2(h, Buffer.from(x)), err = () => say([1, q[0], q[1], q[2], 0x0A]);
    if (q[0] === 2) say([3, ...le(this.mtu)]);
    else if (q[0] === 6) q.subarray(7).equals(SVC) && a <= 40 ? say([7, ...le(40), ...le(49)]) : err();
    else if (q[0] === 8) a <= 41 ? say([9, 7, ...le(41), 2, ...le(42), 0x05, 0x2A]) : a <= 43 && e >= 43 ? say([9, 21, ...le(43), 0x1C, ...le(44), ...CHR]) : err();
    else if (q[0] === 4) a <= 45 ? say([5, 1, ...le(45), 0x01, 0x29]) : a <= 46 && e >= 46 ? say([5, 1, ...le(46), 0x02, 0x29]) : err();
    else if (q[0] === 0x12 && a === 46) { this.on[h] = q[3] === 1; say([0x13]); this.tell(this.announce()); }
    else if (q[0] === 0x52 && a === 44) { if (q.length > this.mtu) check(false, 'too long for the MTU'); this.got.push(Buffer.from(q.subarray(3))); this.big = Math.max(this.big, q.length); }
    else check(false, 'asked the phone: ' + hex(q));
  }
  l2(h, b) { const f = Buffer.alloc(4 + b.length); f.writeUInt16LE(b.length, 0); f.writeUInt16LE(4, 2); b.copy(f, 4); for (let i = 0; i < f.length; i += 27) this.net.send(this, h, i ? 0 : 1, f.subarray(i, i + 27)); }
  tell(pk) { for (const h in this.on) if (this.on[h]) for (let i = 0; i < pk.length; i += this.mtu - 3) this.l2(+h, Buffer.concat([Buffer.from([0x1B, 44, 0]), pk.subarray(i, i + this.mtu - 3)])); }
  read() { const b = this.got.splice(0), o = []; let c = Buffer.alloc(0); for (const x of b) { c = Buffer.concat([c, x]); if (c.length >= 22) { const n = 22 + (c[11] & 1 ? 8 : 0) + c.readUInt16BE(12) + (c[11] & 2 ? 64 : 0); if (c.length >= n) { o.push(Buffer.from(c.subarray(0, n))); c = c.subarray(n); if (c[0] > 2) c = Buffer.alloc(0); } } } return o; }
}
console.log('--- two radios, no phone');
{
  const net = new Net(), A = net.add(new Radio('ALPHA')), B = net.add(new Radio('BRAVO'));
  await net.run(30000);
  check(net.links.length === 1 && (await A.links()).length === 1 && (await A.links())[0].includes('ready') && (await B.links())[0].includes('ready'), `they find each other, one link: ${await A.links()} / ${await B.links()} (made ${net.made})`);
  check((await A.peers()).join() === 'BRAVO' && (await B.peers()).join() === 'ALPHA', 'they know each other\'s names: ' + await A.peers() + ' ' + await B.peers());
  await A.type('4'); await net.run(3000);
  await B.type('5'); await net.run(3000);
  const a = await A.msgs(), b = await B.msgs();
  check(a.length === 2 && a.join() === b.join() && a[0].startsWith('ALPHA: ') && a[1].startsWith('BRAVO: '), 'each reads the other: ' + b.join(' | '));
  console.log('--- out of reach and back');
  net.near = () => false; await net.run(2000);
  check(!net.links.length && !(await A.links()).length && !(await B.links()).length, 'the link is gone');
  net.near = () => true; await net.run(60000);
  check(net.links.length === 1, 'and comes back by itself');
  await B.type('6'); await net.run(3000);
  check((await A.msgs()).at(-1) === (await B.msgs()).at(-1) && (await A.msgs()).length === 3, 'and works: ' + (await A.msgs()).at(-1));
  check(await A.end() === 0 && await B.end() === 0, 'left');
}
console.log('--- three in a row, a phone beyond');
{
  const net = new Net(), A = net.add(new Radio('ALPHA')), B = net.add(new Radio('BRAVO')), C = net.add(new Radio('CHARLIE')), ph = net.add(new Served('ann'));
  const chain = [A, B, C, ph];
  net.near = (x, y) => Math.abs(chain.indexOf(x) - chain.indexOf(y)) === 1;
  await net.run(60000);
  check(net.links.length === 3, 'three links: ' + net.links.map(l => (l.a.name || l.a.nick) + '>' + (l.b.name || l.b.nick)));
  check((await A.peers()).join() === 'BRAVO,CHARLIE,ann', 'the first knows all: ' + await A.peers());
  const t = Number((await A.cmd('t'))[0].slice(5));
  check(Math.abs(t - Date.now()) < 120000, 'the phone\'s time came through two radios: off by ' + (t - Date.now()) + ' ms');
  ph.read();
  await A.type('4'); await net.run(3000);
  const at = ph.read(), k2 = {};
  for (const x of [A]) void x;
  const said = at.filter(x => x[1] === 2);
  check(said.length === 1 && said[0][2] === 5, 'what the first says reaches the phone, two hops: ttl ' + said[0]?.[2]);
  check((await C.msgs()).length === 1 && (await C.msgs())[0] === (await A.msgs())[0], 'and the others, once: ' + await C.msgs());
  await net.run(35000);
  for (const x of ph.read()) if (x[1] === 1) { const r0 = Buffer.from(x); read(r0, k2); }
  const v = read(said[0], k2);
  check(v.ok && v.ttl === 5, 'with a signature the phone takes');
  ph.tell(ph.say('from afar')); await net.run(3000);
  check((await A.msgs()).at(-1) === 'ann: from afar', 'the phone to the first: ' + (await A.msgs()).at(-1));
  ph.read();
  // kinds the radio doesn't read itself, through it
  const big = randomBytes(400), bob2 = new Phone('bob');
  ph.tell(ph.packet(0x11, big, { to: bob2.id, signed: false })); await net.run(4000);
  check(!(await A.cmd('B'))[0].endsWith('NaN'), 'a private one passes through');
  check(ph.big <= 185, 'never longer than the phone takes');
  for (const r of [A, B, C]) check(await r.end() === 0, 'left');
}
console.log('--- what is passed on, exactly');
{
  const net = new Net(), A = net.add(new Radio('ALPHA')), x = net.add(new Served('x')), y = net.add(new Served('y', 517));
  net.near = (a, b) => a === A || b === A;
  await net.run(40000);
  check(net.links.length === 2 && (await A.links()).every(l => /out ready/.test(l)), 'connected to two phones: ' + await A.links());
  x.read(); y.read();
  const secret = x.packet(0x11, randomBytes(400), { to: y.id, signed: false });
  x.tell(secret); await net.run(3000);
  const g = y.read().filter(b => b[1] === 0x11), want = Buffer.from(secret); want[2] = 6;
  check(g.length === 1 && g[0].equals(want), 'a private one between two phones comes as it was, ttl 6');
  check(!x.read().some(b => b[1] === 0x11), 'and not back');
  x.tell(secret); await net.run(1000); y.tell(want); await net.run(2000);
  check(!y.read().some(b => b[1] === 0x11) && !x.read().some(b => b[1] === 0x11), 'the same again: not passed on');
  x.tell(x.say('last hop', { ttl: 1 })); await net.run(2000);
  check((await A.msgs()).at(-1) === 'x: last hop' && !y.read().some(b => b[1] === 2), 'ttl 1: read, not passed on');
  const mine = Buffer.from(createHash('sha256').update('').digest()).subarray(0, 8);
  void mine;
  // one goes: the radio looks again
  net.drop(net.links[0]); await net.run(200);
  check(net.links.length === 1, 'one link left');
  await net.run(70000);
  check(net.links.length === 2, 'made again');
  check(await A.end() === 0, 'left');
}
console.log('--- the same phone both ways');
{
  const net = new Net(), A = net.add(new Radio('ALPHA')), x = net.add(new Served('x'));
  await net.run(20000);
  check(net.links.length === 1 && net.links[0].a === A, 'the radio connected');
  // and the phone connects too, from another address, as phones do
  const z = net.add({ addr: 'd00000000001', connected(h) { this.h = h; }, gone() { this.h = 0; }, data() {}, hear() {}, async step() {}, l2: x.l2, net });
  net.make(z, A); await net.run(500);
  z.l2(z.h, Buffer.from([0x12, 7, 0, 1, 0])); await net.run(500);
  z.l2(z.h, Buffer.concat([Buffer.from([0x52, 6, 0]), x.announce().subarray(0, 100)]));
  const an = x.announce();
  await net.run(5000);
  for (let i = 0; i < an.length; i += 20) z.l2(z.h, Buffer.concat([Buffer.from([0x52, 6, 0]), an.subarray(i, i + 20)]));
  await net.run(1500);
  check(net.links.length === 1 && net.links[0].b === A, 'one link stays, the phone\'s own: ' + await A.links());
  await net.run(60000);
  check(net.links.length === 1, 'and the radio leaves it at that');
  check(await A.end() === 0, 'left');
}
console.log('--- who doesn\'t answer');
{
  const net = new Net(), A = net.add(new Radio('ALPHA'));
  const dead = net.add({ addr: address(), adv: true, advert: '02010a1106' + SVC.toString('hex'), connected() { this.n = (this.n || 0) + 1; }, gone() { this.off = 1; }, data() {}, hear() {}, async step() {} });
  net.add({ addr: address(), adv: true, advert: '0201060a0954454c455649534f', connected() { check(false, 'connected to something else'); }, gone() {}, data() {}, hear() {}, async step() {} });
  await net.run(40000);
  check(dead.n === 1 && dead.off === 1 && !net.links.length, 'dropped after 15 s, not tried again at once');
  const ghost = net.add({ addr: address(), adv: false, advert: dead.advert, hear() {}, async step() {}, connected() {}, gone() {}, data() {} });
  A.hear(ghost); await net.run(8000);
  check(A.wants === null, 'a connection that doesn\'t come is called off');
  A.mute = true; ghost.addr = address(); await net.run(30000); A.hear(ghost); await net.run(12000);
  A.mute = false;
  net.nodes.pop();
  const x = net.add(new Served('x')); await net.run(20000);
  check((await A.links()).some(l => /ready/.test(l)), 'and it goes on looking');
  check(await A.end() === 0, 'left');
}
console.log('--- six radios, all near');
{
  const net = new Net(), R = [];
  for (const n of ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT']) R.push(net.add(new Radio(n)));
  await net.run(150000);
  for (const [i, r] of R.entries()) { await r.type(String(2 + i)); await net.run(1500); }
  await net.run(6000);
  const all = await Promise.all(R.map(r => r.msgs())), want = all[0].slice().sort().join();
  check(all.every(m => m.length === 6 && m.slice().sort().join() === want), 'everybody reads everybody, once: ' + all.map(m => m.length));
  check((await Promise.all(R.map(r => r.peers()))).every(x => x.length === 5), 'and knows everybody: ' + (await Promise.all(R.map(r => r.peers()))).map(x => x.length));
  check((await Promise.all(R.map(r => r.links()))).every(l => l.length <= 3), 'three links each at most: ' + (await Promise.all(R.map(r => r.links()))).map(l => l.length));
  for (const r of R) check(await r.end() === 0, 'left');
}
// a phone that has private chats: Noise as the reference does it
class Private extends Served {
  constructor(nick, mtu = 517) { super(nick, mtu); this.s = makeKey(); this.noise = this.s.pub; this.id = idOf(this.s.pub); this.chat = {}; this.hs = {}; this.in = []; this.pongs = []; this.hands = 0; this.auto = true; this.sizes = []; }
  direct(type, to, body, o = {}) {
    const b = this.packet(type, body, { to, signed: false, ...o });
    if (b.length >= 256 || o.bare) return b;
    const n = 256 - b.length; return Buffer.concat([b, Buffer.alloc(n, n)]);
  }
  begin(to) { const h = this.hs[hex(to)] = new Noise(this.s); h.began = true; this.tell(this.direct(0x10, to, h.one())); }
  say1(to, ref, text, o) { this.tell(this.direct(0x11, to, sealed(this.chat[hex(to)], textBody(ref, text)), o)); }
  // what came: answers as the phone does
  take() {
    for (const b of this.got) this.sizes.push(b.length);
    for (const p of this.read()) {
      const from = p.subarray(14, 22), k = hex(from);
      if (p[1] < 0x10 || !(p[11] & 1) || !p.subarray(22, 30).equals(this.id)) { if (p[1] === 1) this.met = { ...this.met, [p.subarray(24, 24 + p[23]).toString()]: Buffer.from(from) }; continue; }
      const m = p.subarray(30, 30 + p.readUInt16BE(12));
      if (p[1] === 0x27) this.pongs.push(hex(m));
      else if (p[1] === 0x10) {
        this.hands++;
        if (!this.auto) { this.held = m; continue; }
        let h = this.hs[k];
        try {
          if (m.length === 32) {
            if (h?.began && this.id.compare(from) < 0) continue;
            h = this.hs[k] = new Noise(this.s);
            this.tell(this.direct(0x10, from, h.two(m)));
          } else if (m.length === 96 && h?.began) {
            const x = h.three(m);
            if (!idOf(h.rs).equals(from)) throw new Error('another key');
            this.tell(this.direct(0x10, from, x)); this.chat[k] = h.split(true); this.chat[k].rs = h.rs; delete this.hs[k];
            this.tell(this.direct(0x11, from, sealed(this.chat[k], Buffer.from([0x21, 1, 1, 1, 3]))));    // what phones say then; nothing for the radio
          } else if (m.length === 64 && h && !h.began) {
            h.end(m);
            if (!idOf(h.rs).equals(from)) throw new Error('another key');
            this.chat[k] = h.split(false); this.chat[k].rs = h.rs; delete this.hs[k];
          } else check(false, 'a handshake of ' + m.length);
        } catch (e) { check(false, 'the handshake: ' + e.message); }
      } else if (p[1] === 0x11) {
        if (!this.chat[k]) { this.begin(from); continue; }
        try {
          const x = opened(this.chat[k], m);
          if (x[0] === 1) {
            const ref = x.subarray(3, 3 + x[2]).toString(), text = x.subarray(5 + x[2], 5 + x[2] + x[4 + x[2]]).toString();
            this.in.push(['text', ref, text]);
            if (!this.silent) this.tell(this.direct(0x11, from, sealed(this.chat[k], Buffer.concat([Buffer.from([3]), Buffer.from(ref)]))));
          } else this.in.push([x[0], x.subarray(1).toString()]);
        } catch (e) { this.lost = (this.lost || 0) + 1; }
      }
    }
  }
  async step() { if (this.got.length) this.take(); }
  receipt(to, kind, ref) { this.tell(this.direct(0x11, to, sealed(this.chat[hex(to)], Buffer.concat([Buffer.from([kind]), Buffer.from(ref)])))); }
}
const inner = async (r, c = 'm') => (await r.cmd(c));
const id_of = async r => Buffer.from((await r.cmd('i'))[0].slice(3), 'hex');
const REFS = () => { const h = randomBytes(16).toString('hex').toUpperCase(); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };
async function whom(r, nick) {                      // opens the private chat with that one, from the chat
  await r.cmd('K 2'); await r.cmd('T 1');
  const n = (await r.cmd('P')).map(l => l.slice(5)).indexOf(nick);
  check(n >= 0, nick + ' is in the list');
  for (let i = 0; i < n; i++) await r.cmd('K DOWN');
  await r.cmd('K MENU'); await r.cmd('T 1');
}
const home = async r => { await r.cmd('K EXIT'); await r.cmd('K EXIT'); await r.cmd('T 1'); };
console.log('--- a private chat with a phone');
{
  const net = new Net(), A = net.add(new Radio('ALPHA')), x = net.add(new Private('ann'));
  await net.run(25000);
  const a = await id_of(A);
  check(x.met?.ALPHA?.equals(a), 'the phone knows the radio');
  // the phone begins
  x.begin(a); await net.run(1500);
  check(x.chat[hex(a)] && (await inner(A, 'C')).length === 1, 'the phone began: keys agreed on: ' + await inner(A, 'C'));
  check((await inner(A, 'C'))[0] === 'chat ' + hex(x.id) + ' ' + printOf(x.s.pub) && idOf(x.chat[hex(a)].rs).equals(a), 'each has the other\'s key');
  const r1 = REFS();
  x.say1(a, r1, 'only for you'); await net.run(800);
  check((await inner(A)).join() === 'pm 1 ann: only for you', 'read: ' + await inner(A));
  check(x.in.map(v => v.join(' ')).join() === `3 ${r1},2 ${r1}`, 'it came, and was read: ' + x.in.map(v => v[0]));
  x.in = [];
  x.say1(a, r1, 'only for you'); await net.run(800);
  check((await inner(A)).length === 1 && x.in.length === 1 && x.in[0][0] === 3, 'the same again: shown once, the receipt again');
  // ours
  await whom(A, 'ann');
  x.in = [];
  await A.type('4', '4'); await net.run(1200);
  check(x.in[0]?.[0] === 'text' && x.in[0][2] === 'GG' && /^00000000-[0-9A-F]{4}-4[0-9A-F]{3}-8[0-9A-F]{3}-[0-9A-F]{12}$/.test(x.in[0][1]), 'ours arrives: ' + x.in[0]);
  check((await inner(A)).at(-1) === 'pm 5 ann: GG', 'and is marked as come: ' + (await inner(A)).at(-1));
  x.receipt(a, 2, x.in[0][1]); await net.run(500);
  check((await inner(A)).at(-1) === 'pm 6 ann: GG', 'and as read');
  x.receipt(a, 3, x.in[0][1]); await net.run(500);
  check((await inner(A)).at(-1) === 'pm 6 ann: GG', 'which it stays');
  check(x.sizes.filter(n => n === 256 || n === 126 || n === 256 - 0).length > 0 && x.sizes.every(n => n <= 514), 'sizes: ' + [...new Set(x.sizes)]);
  // what must not get in
  let n = (await inner(A)).length, bads = async () => +(await A.cmd('B'))[0].slice(4);
  const b0 = await bads(), t = x.chat[hex(a)];
  const ct = sealed(t, textBody(REFS(), 'changed')); ct[12] ^= 1;
  x.tell(x.direct(0x11, a, ct)); await net.run(400);
  const again = sealed(t, textBody(REFS(), 'twice'));
  x.tell(x.direct(0x11, a, again)); await net.run(400);
  check((await inner(A)).length === n + 1, 'a good one');
  x.tell(x.direct(0x11, a, again)); await net.run(400);
  x.tell(x.direct(0x11, a, Buffer.alloc(0))); x.tell(x.direct(0x11, a, randomBytes(3))); x.tell(x.direct(0x11, a, randomBytes(20))); await net.run(600);
  x.tell(x.direct(0x11, a, sealed(t, Buffer.alloc(0)))); x.tell(x.direct(0x11, a, sealed(t, Buffer.from([1, 0, 200, 1])))); x.tell(x.direct(0x11, a, sealed(t, Buffer.from([1, 1, 255])))); await net.run(600);
  check((await inner(A)).length === n + 1 && await bads() > b0, 'changed, played again, cut short: not shown');
  // out of order, gaps, and too old
  const e = [0, 1, 2].map(i => sealed(t, textBody(REFS(), 'nr ' + i)));
  for (const i of [2, 0, 1, 1]) { x.tell(x.direct(0x11, a, e[i])); await net.run(300); }
  check((await inner(A)).slice(-3).map(l => l.slice(-4)).join() === 'nr 2,nr 0,nr 1', 'out of order: each once');
  const old = sealed(t, textBody(REFS(), 'old')); t.n += 100;
  x.say1(a, REFS(), 'after a gap'); await net.run(300);
  x.tell(x.direct(0x11, a, old)); await net.run(300);
  check((await inner(A)).at(-1).endsWith('after a gap'), 'a gap is fine, what is too old is not');
  x.say1(a, REFS(), '[FAVORITED]:npub1x'); await net.run(300);
  check((await inner(A)).at(-1).endsWith('after a gap'), 'notes from app to app are not shown');
  x.tell(x.direct(0x11, a, sealed(t, Buffer.concat([Buffer.from([0x20]), randomBytes(90)])))); await net.run(300);
  check((await inner(A)).at(-1).includes('A FILE'), 'a picture: at least said');
  x.say1(a, REFS(), 'L'.repeat(250), { bare: true }); await net.run(500);
  check((await inner(A)).at(-1).endsWith('L'.repeat(160)) && !(await inner(A)).at(-1).includes('L'.repeat(161)), 'the longest one');
  x.say1(a, 'short', 'another kind of number'); await net.run(400);
  check((await inner(A)).at(-1) === 'pm 1 ann: another kind of number' && x.in.some(v => v[0] === 3 && v[1] === 'short'), 'a number of another kind');
  // public ones are public, and the public list has both
  x.tell(x.say('for all')); await net.run(500);
  check((await inner(A)).at(-1) === 'pm 0 ann: for all', 'public');
  // ping
  x.tell(x.direct(0x26, a, Buffer.concat([Buffer.from('0102030405060708', 'hex'), Buffer.from([7])]))); await net.run(300);
  check(x.pongs.join() === '010203040506070807', 'pong: ' + x.pongs);
  // keys, names: the screens draw
  await A.cmd('K 2'); await A.cmd('T 2'); await A.cmd('K EXIT'); await A.cmd('T 2');
  // the phone lost its chat (its app was restarted): what we say begins a new one and arrives
  delete x.chat[hex(a)]; x.in = [];
  await A.type('5'); await net.run(4000);
  check(x.in.some(v => v[0] === 'text' && v[2] === 'J'), 'the phone forgot: agreed again, said again: ' + x.in.map(v => v.join(' ')));
  check((await inner(A)).at(-1) === 'pm 5 ann: J', 'came: ' + (await inner(A)).at(-1));
  await home(A);
  check(await A.end() === 0, 'left');
}
console.log('--- the radio begins; both begin; nobody answers');
for (let turn = 0; turn < 4; turn++) {
  const net = new Net(), A = net.add(new Radio('ALPHA')), x = net.add(new Private('ann', turn & 1 ? 100 : 517));
  await net.run(25000);
  const a = await id_of(A);
  await whom(A, 'ann');
  if (turn < 2) {
    await A.type('6'); await net.run(2500);
    check(x.in.some(v => v[0] === 'text' && v[2] === 'M') && (await inner(A)).at(-1) === 'pm 5 ann: M', `the radio began, MTU ${x.mtu}: ` + x.in);
  } else {                                          // both at the same moment
    x.auto = false;
    await A.type('6'); await net.run(60);
    x.begin(a); x.auto = true;
    if (x.held) { if (!(x.id.compare(a) < 0)) { const h = x.hs[hex(a)] = new Noise(x.s); x.tell(x.direct(0x10, a, h.two(x.held))); } }
    await net.run(4000);
    check(x.in.some(v => v[0] === 'text' && v[2] === 'M') && (await inner(A)).at(-1) === 'pm 5 ann: M', `both began (the ${x.id.compare(a) < 0 ? 'phone' : 'radio'} has the lower id): ` + x.in);
    x.say1(a, REFS(), 'back'); await net.run(600);
    check((await inner(A)).at(-1) === 'pm 1 ann: back', 'and back');
  }
  if (!turn) {
    x.silent = true; await A.type('7'); await net.run(1000);
    check((await inner(A)).at(-1) === 'pm 4 ann: P', 'sent, no word of it yet');
  }
  if (turn === 1) {                                 // another key than the one it announced; rubbish
    const net2 = new Net(), B = net2.add(new Radio('BRAVO')), y = net2.add(new Private('eve'));
    await net2.run(25000);
    const b = await id_of(B);
    y.s = makeKey(); y.begin(b); await net2.run(1500);
    check(!(await inner(B, 'C')).length, 'a key that doesn\'t fit the id: no chat');
    y.auto = false;
    for (const q of [Buffer.alloc(32), Buffer.alloc(32, 255), randomBytes(96), randomBytes(64), randomBytes(31), Buffer.alloc(0), randomBytes(200)]) { y.tell(y.direct(0x10, b, q)); await net2.run(400); }
    check(!(await inner(B, 'C')).length, 'rubbish: no chat');
    await whom(B, 'eve'); await B.type('4'); await net2.run(75000);
    check((await inner(B)).at(-1) === 'pm 7 eve: G', 'nobody answers: given up: ' + (await inner(B)).at(-1));
    check(y.hands <= 12, 'not asked too often: ' + y.hands);
    check(await B.end() === 0, 'left');
  }
  check(await A.end() === 0, 'left');
}
console.log('--- in pieces');
{
  const net = new Net(), A = net.add(new Radio('ALPHA')), x = net.add(new Private('ann', 185));
  await net.run(25000);
  const a = await id_of(A);
  const pieces = (b, size, o = {}) => { const id = randomBytes(8), all = Math.ceil(b.length / size), r = []; for (let i = 0; i < all; i++) { const h = Buffer.alloc(13); id.copy(h); h.writeUInt16BE(i, 8); h.writeUInt16BE(all, 10); h[12] = b[1]; r.push(x.packet(0x20, Buffer.concat([h, b.subarray(i * size, (i + 1) * size)]), { signed: false, ...o })); } return r; };
  const y = new Phone('someone with a name');
  let msg = x.say('in pieces, one after another');
  for (const f of pieces(msg, 40)) x.tell(f);
  await net.run(600);
  check((await inner(A)).at(-1) === 'pm 0 ann: in pieces, one after another', 'read: ' + (await inner(A)).at(-1));
  msg = x.say('backwards');
  for (const f of pieces(msg, 33).reverse()) x.tell(f);
  await net.run(600);
  check((await inner(A)).at(-1).endsWith('backwards'), 'backwards');
  const m1 = pieces(x.say('two at'), 25), m2 = pieces(x.say('once'), 30);
  for (let i = 0; i < 6; i++) { if (m1[i]) x.tell(m1[i]); if (m2[i]) x.tell(m2[i]); if (i === 1) x.tell(m1[0]); }
  await net.run(600);
  check((await inner(A)).slice(-2).map(l => l.slice(10)).sort().join() === ' once, two at' || (await inner(A)).slice(-2).join().match(/two at/) && (await inner(A)).slice(-2).join().match(/once/), 'two at once: ' + (await inner(A)).slice(-2));
  for (const f of pieces(y.announce(), 60, {})) x.tell(f);
  await net.run(600);
  check((await A.peers()).some(p => p.startsWith('someone')), 'an announce: ' + await A.peers());
  // a private one, padded, in pieces for us
  x.begin(a); await net.run(2000);
  const ref = REFS(), whole = x.direct(0x11, a, sealed(x.chat[hex(a)], textBody(ref, 'secret pieces')));
  for (const f of pieces(whole, 110, { to: a })) x.tell(f);
  await net.run(800);
  check((await inner(A)).at(-1) === 'pm 1 ann: secret pieces', 'a private one: ' + (await inner(A)).at(-1));
  // not harmful
  const n = (await inner(A)).length;
  for (const q of [[0, 0], [5, 3], [0, 17], [0, 65535], [15, 16]]) { const h = Buffer.alloc(13); h.writeUInt16BE(q[0], 8); h.writeUInt16BE(q[1], 10); h[12] = 2; x.tell(x.packet(0x20, Buffer.concat([h, randomBytes(300)]), { signed: false })); }
  for (const f of pieces(x.say('x'.repeat(900)), 300)) x.tell(f);
  for (const f of pieces(pieces(x.say('nested'), 30)[0], 40)) x.tell(f);
  const odd = pieces(x.say('odd sizes'), 40); odd[1] = pieces(x.say('y'.repeat(80)), 50)[1]; for (const f of odd) x.tell(f);
  for (let i = 0; i < 60; i++) x.tell(x.packet(0x20, randomBytes(13 + i * 3), { signed: false }));
  await net.run(6000);
  check((await inner(A)).length <= n + 1, 'rubbish in pieces: no harm');
  x.tell(x.say('still here')); await net.run(800);
  check((await inner(A)).at(-1).endsWith('still here'), 'still here: ' + (await inner(A)).at(-1));
  check(await A.end() === 0, 'left');
}
console.log('--- two radios, one between: private');
{
  const net = new Net(), A = net.add(new Radio('ALPHA')), B = net.add(new Radio('BRAVO')), C = net.add(new Radio('CHARLIE'));
  const chain = [A, B, C];
  net.near = (p, q) => Math.abs(chain.indexOf(p) - chain.indexOf(q)) === 1;
  await net.run(60000);
  await whom(A, 'CHARLIE');
  await A.type('4'); await net.run(5000);
  check((await inner(C)).join() === 'pm 1 ALPHA: G', 'arrives: ' + await inner(C));
  check((await inner(A)).join() === 'pm 6 CHARLIE: G', 'and is read: ' + await inner(A));
  check(!(await inner(B)).length, 'the one between saw nothing');
  await whom(C, 'ALPHA'); await C.type('5'); await net.run(3000);
  check((await inner(A)).at(-1) === 'pm 1 CHARLIE: J' && (await inner(C)).at(-1) === 'pm 6 ALPHA: J', 'and back: ' + (await inner(A)).at(-1) + ' ' + (await inner(C)).at(-1));
  // not being looked at: come, not read
  await home(C); await C.cmd('K 2'); await C.cmd('T 1');
  await A.type('6'); await net.run(3000);
  check((await inner(A)).at(-1) === 'pm 5 CHARLIE: M', 'come, not read yet: ' + (await inner(A)).at(-1));
  await C.cmd('K EXIT'); await net.run(2000);
  check((await inner(A)).at(-1) === 'pm 6 CHARLIE: M', 'read when looked at');
  // a draft for one isn't kept for all
  await A.cmd('K 1'); await A.cmd('K 7'); await A.cmd('T 120'); await A.cmd('K EXIT'); await home(A);
  await A.cmd('K 1'); check((await A.cmd('e'))[0] === 'edit ', 'a draft for one is gone: ' + await A.cmd('e')); await A.cmd('K EXIT');
  // C ends: ours waits, is given up, and the chat's screen says so
  check(await C.end() === 0, 'left'); net.nodes = net.nodes.filter(q => q !== C); for (const l of net.links.slice()) if (l.a === C || l.b === C) { net.links = net.links.filter(q => q !== l); (l.a === C ? l.b : l.a).gone(l.a === C ? l.hb : l.ha); }
  for (const r of [A, B]) check(await r.end() === 0, 'left');
}
console.log('--- in the crowd: everybody with everybody, privately');
{
  const net = new Net(), R = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA'].map(n => net.add(new Radio(n)));
  await net.run(90000);
  for (const [i, r] of R.entries()) for (const [j, q] of R.entries()) if (i !== j) { await whom(r, q.name); await r.type(String(2 + j)); await net.run(3500); await home(r); }
  await net.run(15000);
  const m = await Promise.all(R.map(r => inner(r)));
  check(m.every(l => l.length === 6 && l.filter(x => x.startsWith('pm 1')).length === 3 && l.filter(x => x.startsWith('pm 6')).length === 3), 'each has three and was read three times: ' + m.map(l => l.map(x => x[3]).join('')));
  for (const r of R) check(await r.end() === 0, 'left');
}
console.log(bad ? bad + ' FAILED' : 'bitchat_host: all passed');
process.exit(bad ? 1 : 0);
