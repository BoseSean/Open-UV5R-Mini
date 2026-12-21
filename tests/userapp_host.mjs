// Apps of people's own (web/lib/userapp.js): the examples built with the site's WebAssembly toolchain as the page does it, what
// goes wrong said clearly, and the places they get. With --emu: HELLO put into the built image in the emulator and used.
//   node tests/userapp_host.mjs [--site build/site] [--emu]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createCipheriv, createHash, createHmac, createPrivateKey, createPublicKey, diffieHellman, sign } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { baseFS, compile, link } from '../web/lib/buildcore.js';
import { SDK_LIBS, BUILTINS } from '../web/lib/plan.js';
import { hasNeeds, buildUser, forShelf, place, pickId, siteSlots, versionOf, nameOf, complaints, unitsOf } from '../web/lib/userapp.js';
import { splitFiles, joinFiles, sourcesOf } from '../web/lib/appfiles.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { APPS } from '../web/lib/appinfo.js';
import { entry, ourRows, fetchOurs, sumOf, OURS } from '../web/lib/ours.js';
import { withApp } from '../web/lib/ownbuild.js';
import { appNames, appCode, buildCode, extImage, manifestOf, sourcesOfApp, APPS_DIR } from './userbuild.mjs';
import { MODULES, UNIT, roomOf, crc32, verText } from '../web/lib/patch.js';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const site = process.argv.includes('--site') ? process.argv[process.argv.indexOf('--site') + 1] : 'build/site';
const rd = p => new Uint8Array(readFileSync(`${site}/${p}`));
const module = await WebAssembly.compile(gunzipSync(rd('toolchain/llvm.wasm.gz')));
const inc = JSON.parse(readFileSync(`${site}/toolchain/clang-include.json`, 'utf8'));

// this checkout's sources, as mksite.py takes them
const files = {};
const walk = d => { for (const n of readdirSync(d)) { const p = `${d}/${n}`; if (statSync(p).isDirectory()) walk(p); else if (/\.(c|h|S|s|ld|inc|mk)$/.test(n)) files[p] = readFileSync(p, 'utf8').replace(/\r/g, ''); } };
walk('src');
for (const n of readdirSync('.')) if (n === 'Makefile' || n.endsWith('.mk')) files[n] = readFileSync(n, 'utf8').replace(/\r/g, '');
const libs = { [SDK_LIBS[0]]: 1, [SDK_LIBS[1]]: 1, [SDK_LIBS[2]]: 1, [BUILTINS]: rd('toolchain/libclang_rt.builtins.a') };
for (const k of SDK_LIBS) libs[k] = new Uint8Array(0);

const own = n => joinFiles(readdirSync(`web/examples/${n}`).map(f => ({ name: f, text: readFileSync(`web/examples/${n}/${f}`, 'utf8').replace(/\r/g, '') })));
async function make(code, mods = null, taken = [], over = {}) {
  let src = {};
  try { src = sourcesOf(code); } catch (e) { return { err: e.message, log: [] }; }
  const fs = baseFS({ ...files, ...over, ...libs, ...src }, inc), log = [];
  try {
    const m = await buildUser({ files, code, mods, taken, log: l => log.push(l),
      compile: async job => compile(module, fs, job), link: async (plan, objs) => link(module, fs, plan, objs) });
    return { m, log };
  } catch (e) { return { err: e.message, log }; }
}
const EXTRA = appNames();
const ex = n => EXTRA.includes(n) ? appCode(n) : ['coin', 'ball'].includes(n) ? own(n) : readFileSync(`web/examples/${n}.c`, 'utf8');
const hello = ex('hello');

const built = {};
for (const n of ['hello', 'dice', 'watch', 'coin', 'ball', 'keys', 'serial', 'rf', 'fkey']) {
  const r = built[n] = await make(ex(n));
  check(r.m && r.m.name === n.toUpperCase() && r.m.id === 30 && r.m.ver === versionOf(ex(n)) && !complaints(r.log).length, `${n}: ${r.m ? r.m.size + ' bytes at ' + r.m.at.toString(16) : r.err + '\n' + r.log.join('\n')}`);
}
check(built.rf.m && built.rf.m.data[44] === 0x52 && built.rf.m.data[45] === 0x46 && built.rf.m.data[46] === 0,
  'the RF example carries the APP_RF marker at the header modes offset');
{
  const e = entry(ex('rf'), 'rf.c');
  check(e.rf && /RF/.test(e.warn), 'the RF example has the RF card flag: ' + e.warn);
}
// ours, from the apps repository: each for the external flash
const STD = APPS.filter(a => !a.moved).map(a => a.name), ents = EXTRA.map(n => entry(ex(n), `${n}/${sourcesOfApp(n)[0]}`, readdirSync(`${APPS_DIR}/${n}`)));
check(new Set(ents.map(e => e.name)).size === EXTRA.length && !ents.some(e => STD.includes(e.name)), `${EXTRA.length} apps, names differ`);
for (const e of ents) check(e.cat !== 'Other' && e.title && e.text.length > 20 && e.pic && e.title !== e.name.toUpperCase() + '!', `${e.name}: "${e.title}", ${e.cat}`);
check(ents.find(e => e.name === 'AES TEXT').cat === 'Digital', 'AES TEXT is with the digital ones');
let radio = { mods: [], ext: [], all: [], shelf: { run: 0x1E56000, len: 0x4000, free: 255, of: 255, max: 32, big: 0x1E6B000, blen: 0xC000 } }, sect = 0;
for (const n of EXTRA) {
  const m = built[n] = { m: await buildCode(ex(n)) }, x = m.m;
  check(x.ext && x.at === (x.size > 0x4000 || /\bAPP_Background\s*\(/.test(ex(n)) ? 0x1E6B000 : 0x1E56000) && (x.flags & 12) === 12 && (!!(x.flags & 16) === /APP_QUIET/.test(ex(n))), `${n}: ${x.name}, ${x.size} bytes, number ${x.id}`);
  if (radio.ext.length < radio.shelf.max) radio = withApp(radio, forShelf(x.data, radio, x.name, ex(n)));   // a radio takes 32
}
for (const n of EXTRA) {
  const m = manifestOf(n), e = ents.find(x => x.name === m.name);
  check(/^\w+\.c(pp)?$/.test(sourcesOfApp(n)[0]) && sourcesOfApp(n)[0].startsWith(n + '.') && m.picture === n + '.png' && e.title === m.title && e.text === m.description && e.author === (m.author || '') && e.cat === (m.mod ? 'Hardware mod' : /^[ \t]*#[ \t]*define[ \t]+APP_HOME[ \t]+1/m.test(ex(n)) ? 'Home screens' : m.category) && verText(e.ver) === m.version && (m.mod || e.rf ? e.warn.includes(m.warning || '') : e.warn === (m.warning || '')), `${n}: the card is what its manifest says`);
}
check(radio.ext.length === Math.min(EXTRA.length, 32) && new Set(radio.ext.map(m => m.id)).size === radio.ext.length, 'up to 32 of them in one radio: ' + radio.ext.map(m => `${m.id} ${m.name}`).join(', '));
check(radio.shelf.free === 255 - radio.ext.reduce((a, m) => a + m.sectors, 0), `${radio.shelf.free * 4} KB left`);
check(forShelf(built.calc.m.data, radio, 'CALC', ex('calc')).id === radio.ext.find(m => m.name === 'CALC').id, 'the same one again: its number');
const older = { ...radio, ext: [], mods: [{ at: 0x1E57000, id: 33, size: 5000, name: 'CALC', ver: 0x100 }, { at: 0x1E54800, id: 9, size: 1500, name: 'BREAKOUT', ver: 0x100 }, { at: 0x1E5A000, id: 29, size: 900, name: 'AES TEXT', ver: 0x100 }] };
older.all = older.mods;
older.shelf = { ...radio.shelf, free: 255 };
for (const [n, name, id] of [['calc', 'CALC', 33], ['breakout', 'BREAKOUT', 9], ['aestext', 'AES TEXT', 30]]) {
  const m = forShelf(built[n].m.data, older, name, ex(n));
  check(m.id === id && m.gone.length === 1 && m.gone[0].name === name && m.data[32] === id && m.crc === crc32(m.data), `${name} in the main flash: number ${m.id}, the old one goes`);
}
let full = '';
try { forShelf(built.bitchat.m.data, { ...radio, shelf: { ...radio.shelf, free: 0 }, ext: [], all: [] }, 'BITCHAT', ''); } catch (e) { full = e.message; }
check(/no room for BITCHAT in the external/.test(full), 'full: ' + full);
// the page's rows
const market = { versions: [{ sha: 'a', api: 0x10000 | 5, apps: [] }, { sha: 'b', api: 0x10000 | 4, apps: [], extra: ents.filter(e => e.name !== 'SAT').map(e => ({ name: e.name, sum: e.sum, size: 900, crc: 1, api: 1, file: 'f' })) }] };
const st = have => Object.fromEntries(ourRows(ents, market, have).map(x => [x.name, x.state + (x.move ? ' move' : '')]));
check(st(null).CALC === 'available', 'no radio: there to look at');
check(st({ ...older, api: 0x10004 }).CALC === 'update move' && st({ ...older, api: 0x10004 }).GLASS === 'available' && st({ ...older, api: 0x10004 }).SAT === 'old', 'a radio: can move, can be installed, needs a newer system');
check(st({ ...older, shelf: null, api: 0x10004 }).CALC === 'installed' && st({ ...older, shelf: null, api: 0x10004 }).GLASS === 'old', 'a system from before: what it has stays, others need the newer one');
check(st({ ...radio, api: 0x10004 }).CALC === 'installed', 'installed');
check(OURS.name === 'UV-5R-Mini-Apps' && sumOf('a') !== sumOf('b'), 'the repository');
const slots = siteSlots(files);
check(slots.length >= 3 && built.hello.m && !built.hello.m.over.length, 'HELLO is in no site app\'s place');

// what goes wrong
let r = await make(hello.replace('s_count++;', 's_count++'));
check(r.err && complaints(r.log).some(c => c.kind === 'error' && c.line === 24), 'a missing ; is found: ' + JSON.stringify(complaints(r.log)[0]));
r = await make(hello.replace('RADIO_Beep(1000, 100);', 'FLASH_Erase4K(0);').replace('#define', 'uint32_t FLASH_Erase4K(uint32_t a);\n#define'));
check(r.err && r.log.some(l => /FLASH_Erase4K: apps can't/.test(l)), 'a function apps don\'t have: ' + r.log.find(l => /FLASH_Erase4K/.test(l)));
r = await make(hello.replace('static int  s_count;', 'static int s_count; static volatile uint8_t big[4000];').replace('s_count++;', 's_count++, big[s_count & 1023]++;'));
check(r.err && r.log.some(l => /1536 bytes/.test(l)), 'too much RAM: ' + r.log.join(' | ').slice(0, 120));
r = await make(hello.replace('USER_APP("HELLO"', 'USER_APP("A NAME FAR TOO LONG"'));
check(r.err, 'a long name: ' + r.err);
r = await make(hello.replace(/USER_APP\([^;]*;/, ''));
check(/USER_APP/.test(r.err), 'no USER_APP: ' + r.err);
r = await make(hello, null, ['HELLO']);
check(/already/.test(r.err), 'a site app\'s name: ' + r.err);
r = await make(hello.replace('s_count++;', 's_count = s_count * 1.5 + 1;').replace('s_count--;', 's_count = (int)((uint64_t)s_count * gAppsUptimeMs / 7u);'));
check(r.m, 'floating point and 64 bits: ' + (r.err ? r.err + r.log.join('\n') : r.m.size + ' bytes'));
r = await make(hello.replace('static bool s_redraw;', 'static bool s_redraw; static const uint8_t pad[3000] = { [2999] = 1 };').replace('s_count++;', 's_count += pad[(uint32_t)s_count % 3000u];'));
check(r.m && unitsOf(r.m.size) === 2 && !((r.m.at - MODULES) / UNIT & 1), 'a bigger one: whole sectors: ' + (r.err || r.m.size + ' at ' + r.m.at.toString(16)));
check(versionOf('x\n#define APP_VERSION "2.13"') === 0x20D && versionOf('') === 0x100, 'APP_VERSION');
check(hasNeeds(files, '#define APP_NEEDS "BT_AclSend"') && !hasNeeds(files, '#define APP_NEEDS "BT_NoSuch"') && hasNeeds(files, ''), 'APP_NEEDS');
{
  const noZone = { ...files, 'src/module/feature.h': files['src/module/feature.h'].split('SYS_FEATURE_ZONE').join('SYS_FEATURE_OTHER') };
  check(hasNeeds(files, '#define APP_NEEDS "SYS_FEATURE_ZONE"') && !hasNeeds(noZone, '#define APP_NEEDS "SYS_FEATURE_ZONE"'),
    'APP_NEEDS a feature table, and not a system without it');
}
check(nameOf('// USER_APP("NO", \nUSER_APP("YES", a)') === 'YES', 'the name, not in a comment');

// several files, and C++
const two = own('coin'), cpp = own('ball');
check(joinFiles(splitFiles(two)) === two && splitFiles(two).length === 3 && splitFiles(hello).length === 1 && joinFiles(splitFiles(hello)) === hello.replace(/\r/g, ''), 'one text and back');
for (const [n, t] of [['a bad name', '//@file ../x.c\nint a;\n'], ['twice', '//@file a.c\n\n//@file A.c\n'], ['a.c and a.cpp', '//@file a.c\n\n//@file a.cpp\n'], ['only a header', '//@file a.h\n'], ['something in front', 'int x;\n//@file a.c\n'],
  ['too many', Array.from({ length: 30 }, (_, i) => `//@file f${i}.c\n`).join('')]]) {
  let e = ''; try { splitFiles(t); } catch (x) { e = x.message; }
  check(e, `refused, ${n}: ${e}`);
}
r = await make(two.replace('w--;', 'w--'));
check(r.err && complaints(r.log).some(c => c.kind === 'error' && c.file === 'face.c' && c.line > 5 && c.line < 14), 'a mistake in the second file: ' + JSON.stringify(complaints(r.log)[0]));
r = await make(two.replace('void Face(int heads)\n{', 'void Fase(int heads)\n{').replace('#include "face.h"\n\nstatic void disc', 'static void disc'));
check(r.err && r.log.some(l => /Face: apps can't/.test(l)), 'a function none of them has: ' + r.log.join(' | ').slice(0, 160));
r = await make(two + '//@file more.c\nvoid Face(int heads) { (void)heads; }\n');
check(r.err && r.log.some(l => /Face is in two/.test(l)), 'one that is there twice: ' + r.log.join(' | ').slice(0, 160));
r = await make(two + '//@file more.c\n#include "app/userapp.h"\n' + hello.slice(hello.indexOf('static int')).replace('HELLO"', 'MORE"'));
check(/two files/.test(r.err), 'USER_APP twice: ' + r.err);
r = await make(cpp.replace('static Scene   *s;', 'static Scene   *s;\nstruct Now { uint32_t at; Now() : at(gAppsUptimeMs) {} };\nstatic Now s_now;'));
check(r.err && complaints(r.log).some(c => c.kind === 'error' && c.file === 'ball.cpp' && /global constructor/.test(c.text)), 'an object that needs a constructor at the start: ' + JSON.stringify(complaints(r.log).find(c => c.kind === 'error')));
r = await make(cpp.replace('s = new (s_room) Scene;', 's = new Scene;'));
check(r.err && r.log.some(l => /operator new.*not here/.test(l)), 'new: ' + r.log.join(' | ').slice(0, 160));
r = await make(cpp.replace('one.shape->step();', 'one.shape->step(); helper(3);').replace('static uint32_t s_next;', 'static uint32_t s_next;\nint helper(int);') + '//@file h.c\nint helper(int v) { return v; }\n');
check(r.err && r.log.some(l => /helper\(int\).*extern "C"/.test(l)), 'a C function without extern "C": ' + r.log.join(' | ').slice(0, 200));
r = await make(cpp.replace('one.shape->step();', 'one.shape->step(); helper(3);').replace('static uint32_t s_next;', 'static uint32_t s_next;\nextern "C" int helper(int);') + '//@file h.c\nint helper(int v) { return v; }\n');
check(r.m, 'C and C++ in one app: ' + (r.err ? r.err + r.log.join('\n') : r.m.size + ' bytes'));
// a version from before has a header that knows nothing of C++
const old = files['src/app/userapp.h'].replace(/#ifdef __cplusplus[\s\S]*?#endif\n/g, '');
check(!/cplusplus/.test(old), 'an older header');
r = await make(cpp, null, [], { 'src/app/userapp.h': old });
check(r.m, 'C++ with it: ' + (r.err ? r.err + r.log.join('\n') : r.m.size + ' bytes'));

// places: every site app in the radio, then people's own
const all = slots.map(s => ({ at: s.at, id: s.id, size: s.units * UNIT, name: 'X' + s.id }));
let mods = all.slice(), n = 0;
for (; ; n++) {
  const at = place(mods, 1, slots);
  if (at === null) break;
  check(!mods.some(m => m.at < at + UNIT && at < m.at + roomOf(m.size)), `with all ${all.length} site apps in: one more at ${at.toString(16)}`);
  mods.push({ at, id: 30 + n, size: 100, name: 'OWN' + n });
}
console.log(`      ${n} small app(s) fit beside all of the site's`);
check(n >= 1, 'at least one');
check(place(mods, 4, slots) === null, 'no room: none');
check(place(mods.filter(m => !m.name.startsWith('OWN')), 4, slots) !== null, 'people\'s own out: room again');
const def = slots.filter(s => !s.off).map(s => ({ at: s.at, id: s.id, size: s.units * UNIT, name: 'X' + s.id }));
const pads = []; for (const at of [0x1E55000, 0x1E5A000]) pads.push({ at, id: 30, size: 9, name: 'A' });
for (let at = 0x1E56000; at < 0x1E5A000; at += UNIT) pads.push({ at, id: 30, size: 9, name: 'A' });
if (slots.some(s => s.off)) check(place(def, 6, slots) === 0x1E56000 && slots.find(s => s.at === place([...def, ...pads], 1, slots))?.off, 'the next one where an app sits that is off by default, 12 KB in one piece without it');
mods = [{ at: MODULES, id: 30, size: 900, name: 'HELLO' }];
check(pickId(mods, 'HELLO').id === 30 && pickId(mods, 'OTHER').id === 31 && place(mods, 1, slots, mods[0]) === MODULES, 'the same app again: its id and place');
check(place([...mods, { at: MODULES + UNIT, id: 1, size: 800, name: 'B' }], 2, slots, mods[0]) !== MODULES, 'grown: another place');

if (process.argv.includes('--emu')) {
  const { LineLink } = await import('../web/lib/remote.js');
  const { radioInfo } = await import('../web/lib/updater.js');

  // after a restart, all used: the compiled code runs against the system's table of functions
  for (const [n, presses] of [['coin', ['MENU', 'MENU']], ['ball', ['UP']], ['hello', ['UP', 'UP', 'DOWN', 'MENU']], ['dice', ['MENU', 'MENU']], ['watch', ['1']],
    ['glass', ['2', 'UP', '*', '#']], ['level', ['1', '2', 'MENU']], ['sat', ['UP', '#', 'MENU', '3', 'MENU']], ['mdcid', ['UP', '#']], 
    ['tonecall', ['1', '4', 'UP']], ['metronome', ['UP', 'MENU', '3']], ['calc', ['1', '2', 'UP', '3', 'MENU', '#']], ['mines', ['5', '4', '0', '5']], ['breakout', ['5', '4', 'UP']], ['cwbeacon', ['2', '*']], ['antenna', ['1', '4', '6', 'MENU', '*']], ['dodge', ['4', '6', 'UP']], ['reflex', ['MENU', '5']], ['bitchat', ['3', 'EXIT', '2', 'EXIT', '1', '2', 'EXIT']], ['crypt', ['5']]]) {
    if (process.env.ONLY && process.env.ONLY !== n) continue;
    const code = n === 'crypt' ? readFileSync('tests/crypt_app.c', 'utf8') : ex(n);
    const heard = [], b = await buildCode(code);
    const q = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--ext', extImage([b])], { stdio: ['pipe', 'pipe', 'inherit'] });
    const e = new LineLink();
    createInterface({ input: q.stdout }).on('line', s => { if (/@sig/.test(s)) heard.push(s.slice(s.indexOf('@sig') + 5).trim()); if (s !== '.' && s[0] !== '#') e.gotText(s + '\n'); });
    e.write = async x => { q.stdin.write(new TextDecoder().decode(x).replace(/\r\n/, '\n') + '\n\n'); };
    const cmd = c => e.cmd(c, 300000), state = async () => (await cmd('state'))[0];
    const key = async k => { await cmd(`key ${k} 70`); for (let i = 0; i < 80; i++) await cmd('ping'); };
    const got = (await radioInfo({ cmd: c => cmd(c) })).ext[0];
    check(got && got.name === b.name && got.ver === b.ver && got.size === b.size, `${n}: in the radio after a restart`);
    const all = [];                          // as BUTTON MAP knows it: a key opens it
    for (const s of (await readConf({ cmd })).sections) all.push(...await readSection({ cmd }, s.id));
    const row = all.find(x => x.name === 'LAMP PRESS'), opts = await readOptions({ cmd }, row);
    await putSetting({ cmd }, row.id, opts.indexOf(b.name));
    await key('LAMP');
    check((await state()).includes('app ' + b.name.replace(/ /g, '_') + ' '), `${n}: opens: ` + await state());
    if (n === 'crypt') {                            // the system's cryptography as compiled for the radio, said on the cable
      const der = (h, k) => Buffer.concat([Buffer.from(h, 'hex'), k]), K7 = Buffer.alloc(32, 7), K9 = Buffer.alloc(32, 9);
      const xk = k => createPrivateKey({ key: der('302e020100300506032b656e04220420', k), format: 'der', type: 'pkcs8' });
      const sig = sign(null, Buffer.from('a message'), createPrivateKey({ key: der('302e020100300506032b657004220420', K7), format: 'der', type: 'pkcs8' })).toString('hex');
      const iv = Buffer.alloc(12); iv[4] = 5;
      const c = createCipheriv('chacha20-poly1305', K7, iv, { authTagLength: 16 });
      c.setAAD(Buffer.from('ad'), { plaintextLength: 9 });
      const box = Buffer.concat([c.update('a message'), c.final(), c.getAuthTag()]).toString('hex');
      const all = heard.join(' ').toLowerCase();
      for (const [what, w] of [['Ed25519: signs', sig], ['and checks', 'check 1 0'], ['X25519: the key', createPublicKey(xk(K7)).export({ format: 'der', type: 'spki' }).subarray(12).toString('hex')],
        ['X25519: shared', diffieHellman({ privateKey: xk(K7), publicKey: createPublicKey(xk(K9)) }).toString('hex')], ['SHA-256', createHash('sha256').update('a message').digest('hex')],
        ['HMAC', createHmac('sha256', K7).update('a message').digest('hex')], ['ChaCha20-Poly1305', box], ['and opens', 'open 1 0']])
        check(all.replace(/ /g, '').includes(w.replace(/ /g, '')), `${n}: ${what}`);
    }
    for (const k of presses) await key(k);
    check((await state()).includes('app ' + b.name.replace(/ /g, '_') + ' '), `${n}: keys`);
    await key('EXIT');
    if ((await state()).includes('app ' + b.name.replace(/ /g, '_') + ' ')) await key('EXIT');          // the first one stopped something
    check((await state()).includes('screen MAIN') || (await state()).includes('screen MENU'), `${n}: EXIT leaves: ` + await state());
    q.kill();
  }
}
console.log(bad ? bad + ' FAILED' : 'userapp_host: all passed');
process.exit(bad ? 1 : 0);
