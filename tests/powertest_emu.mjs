// POWER TEST (tests/powertest_app.c) in the built image in the emulator, where the power never goes: that the tests run, put the latch back
// and keep what they saw; then what it says when a test was cut off in the middle.
//   make ufw ...; node tests/powertest_emu.mjs   (needs build/site)
import { readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { buildCode, extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const REC = 0xA800 + 32 * 60, FILE = 'build/tmp/powertest.bin', OUT = 'build/tmp/powertest_out.bin';
const b = await buildCode(readFileSync('tests/powertest_app.c', 'utf8').replace(/\r/g, ''));
console.log(`${b.name}: ${b.size} bytes`);

async function boot(ext) {
  const q = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--texts', '--ext', ext], { stdio: ['pipe', 'pipe', 'inherit'] });
  const e = new LineLink(), latch = [];
  let shown = new Map();
  createInterface({ input: q.stdout }).on('line', s => { if (/OUTSIDE/.test(s)) check(false, s); if (s === '#cls') shown = new Map(); else if (s.startsWith('#text ')) { const [, y, , t] = /^#text (\d+) (\d+) ?(.*)$/.exec(s); shown.set(+y, t); } else if (s.startsWith('#latch ')) latch.push(+s.slice(7)); else if (s !== '.' && s[0] !== '#') e.gotText(s + '\n'); });
  e.write = async x => { q.stdin.write(new TextDecoder().decode(x).replace(/\r\n/, '\n') + '\n\n'); };
  const cmd = c => e.cmd(c, 900000);
  const pings = async n => { for (let i = 0; i < n; i++) await cmd('ping'); };
  const r = { cmd, pings, key: async k => { await cmd(`key ${k} 70`); await pings(80); }, latch, say: l => q.stdin.write(l + '\n'), screen: async () => { await pings(20); return [...shown.values()].join('\n'); }, state: async () => (await cmd('state'))[0],
    ext: async () => { q.stdin.write(`EXT ${OUT}\n`); await pings(2); return readFileSync(OUT); }, kill: () => q.kill() };
  const all = [];
  for (const s of (await readConf({ cmd })).sections) all.push(...await readSection({ cmd }, s.id));
  const row = all.find(x => x.name === 'LAMP PRESS'), opts = await readOptions({ cmd }, row);
  await putSetting({ cmd }, row.id, opts.indexOf(b.name));
  await r.key('LAMP');
  check((await r.state()).includes('app POWER_TEST'), 'opens');
  return r;
}
const has = (s, w) => check(s.replace(/[^A-Z0-9.]/g, '').includes(w.replace(/[^A-Z0-9.]/g, '')), `"${w}" on the screen`);
const on = x => { const m = x.subarray(REC, REC + 32); return n => !(m[n >> 3] & 1 << (n & 7)); };

// 1: the power stays
let r = await boot(extImage([b], FILE));
console.log(await r.screen());
let x = await r.ext();
check(on(x)(0) && [...x.subarray(REC + 1, REC + 96)].every(v => v === 255), 'its place is taken, nothing else written');
await r.key('3'); has(await r.screen(), 'DO 1 FIRST');
await r.key('1'); has(await r.screen(), 'CHARGER AND CABLE OUT');
await r.key('EXIT');
await r.key('1'); await r.key('MENU');
has(await r.screen(), 'IN 3 S');
await r.key('5'); has(await r.screen(), 'NOT DONE');                  // a key stops the countdown
await r.key('1'); await r.key('MENU'); await r.pings(450);
has(await r.screen(), 'POWER STAYED ON');
x = await r.ext();
check([0, 1, 2, 3, 4].every(i => on(x)(8 + i) && on(x)(16 + i)), 'the five steps kept');
check(r.latch.slice(-10).join('') === '0101010101', 'the latch low and high five times: ' + r.latch.join(''));
r.say('BATT 680');
await r.key('4'); await r.pings(400);
console.log(await r.screen());
x = await r.ext();
check([...x.subarray(REC + 32, REC + 64)].filter(v => v !== 255).length === 1, 'RUNDOWN keeps one voltage');
await r.key('EXIT');
r.say('SWITCH 1'); r.latch.length = 0;
await r.key('2'); has(await r.screen(), 'TURN THE SWITCH OFF'); await r.key('MENU'); await r.pings(900);
has(await r.screen(), 'SWITCH CUTS NOTHING');
check(r.latch.join('') === '01', 'the latch is high again: ' + r.latch.join(''));
r.say('SWITCH 0'); r.latch.length = 0;
await r.key('3'); has(await r.screen(), 'HANDS OFF'); await r.key('MENU'); await r.pings(900);
console.log(await r.screen());
has(await r.screen(), 'HUNG 8.5 S');
check(r.latch.join('') === '01', 'the latch is high again: ' + r.latch.join(''));
r.latch.length = 0;
await r.key('5'); has(await r.screen(), 'LATCH STAYS ON'); await r.key('MENU');
r.say('SWITCH -1000'); await r.pings(900);
console.log(await r.screen());
x = await r.ext();
check(on(x)(80) && on(x)(81) && !r.latch.length, 'STAY ON: switched off, on again, the latch never low: ' + r.latch.join(''));
has(await r.screen(), '5 STAY ON'); has(await r.screen(), 'BACK');
await r.key('0'); has(await r.screen(), 'FORGET ALL'); await r.key('EXIT');
await r.key('EXIT');
check(!(await r.state()).includes('POWER_TEST'), 'EXIT leaves');
r.kill();

// 2: cut off in the 100 ms step
extImage([b], FILE);
const f = readFileSync(FILE);
f[REC] = 0xFE; f[REC + 1] = 0xF8; f[REC + 2] = 0xFC;
writeFileSync(FILE, f);
r = await boot(FILE);
has(await r.screen(), 'WENT OFF IN 100 MS'); has(await r.screen(), 'BY ITSELF');
await r.key('1'); has(await r.screen(), '1 LATCH CAME BACK');
await r.key('2'); has(await r.screen(), 'NOT NEEDED');
check(on(await r.ext())(64), 'the answer is kept');
await r.key('1'); has(await r.screen(), 'DONE. 0 WIPES IT');
r.kill();

// 3: somebody else's data there
extImage([b], FILE);
const g = readFileSync(FILE);
g[REC + 40] = 0x12;
writeFileSync(FILE, g);
r = await boot(FILE);
has(await r.screen(), 'ITS PLACE IS NOT EMPTY');
await r.key('1');
check((await r.ext())[REC] === 0xFF, 'nothing written over it');
r.kill();
console.log(bad ? bad + ' FAILED' : 'powertest_emu: all passed');
process.exit(bad ? 1 : 0);
