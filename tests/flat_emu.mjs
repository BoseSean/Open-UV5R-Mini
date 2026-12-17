// The empty battery (src/app/flat.c) in the built image in the emulator: it waits, says so, a key gives five minutes, then everything
// goes off and the latch is let go; a key shows why; with the battery better again it restarts. Real time: none; nothing is measured.
//   make ufw ...; node tests/flat_emu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { LineLink } from '../web/lib/remote.js';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); return ok; };
const mv = v => Math.round(v / 10.875);
function boot() {
  const q = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--texts', '--calib'], { stdio: ['pipe', 'pipe', 'inherit'] });
  q.stdin.on('error', () => {});   // killed with lines waiting
  const e = new LineLink(), r = { latch: [], texts: [], said: 0, q };
  createInterface({ input: q.stdout }).on('line', s => {
    if (/OUTSIDE/.test(s)) check(false, s);
    if (s.startsWith('#latch ')) r.latch.push(+s.slice(7));
    else if (s.startsWith('#text ')) { const t = s.split(' ').slice(3).join(' '); r.texts.push(t); }
    else if (s !== '.' && s[0] !== '#') e.gotText(s + '\n');
  });
  e.write = async x => { q.stdin.write(new TextDecoder().decode(x).replace(/\r\n/, '\n') + '\n\n'); };
  r.cmd = c => e.cmd(c, 900000);
  r.say = l => q.stdin.write(l + '\n');
  r.up = async () => Number(/up_ms (\d+)/.exec((await r.cmd('state'))[0])[1]);
  r.wait = async ms => { const t = await r.up(); while (await r.up() - t < ms) for (let i = 0; i < 40; i++) await r.cmd('ping'); };
  r.off = async ms => { const t = Date.now(); while (!r.latch.length && Date.now() - t < ms) await new Promise(z => setTimeout(z, 200)); return r.latch.length > 0; };
  return r;
}
// ticks until it is off (nothing is answered then)
async function until(r, s) {
  for (const t = Date.now(); !r.latch.length && Date.now() - t < s * 1000;) {
    if (r.q.stdin.writableLength < 10000) r.q.stdin.write('\n'.repeat(1000));
    await new Promise(z => setTimeout(z, 50));
  }
  return r.latch[0] === 0;
}

let r = boot();
await r.cmd('ping');
r.say(`BATT ${mv(3000)}`);
await r.wait(70000);
check(!r.latch.length, '3.0 V is no battery: on');
r.q.kill();

r = boot();
await r.cmd('ping');
r.say(`BATT ${mv(6300)}`);
await r.wait(70000);
check(!r.latch.length, '6.3 V for 70 s: on');
r.say(`BATT ${mv(5900)}`);
await r.wait(45000);
check(!r.latch.length, '5.9 V for 45 s: it says so (not looked at here)');
await r.cmd('key UP 70');
await r.wait(100000);
check(!r.latch.length, 'a key, then 100 s: still on');
r.say(`BATT ${mv(5900)} 16000 ${mv(6500)}`);
await until(r, 900);
check(r.latch[0] === 0, 'five minutes after the key and a minute more it goes off: the latch is let go');
const t = Date.now();
while (r.latch.length < 2 && Date.now() - t < 420000) await new Promise(z => setTimeout(z, 300));
check(r.latch.join('') === '01', 'a better battery: the latch high again, the restart follows: ' + r.latch.join(''));
r.q.kill();

// a key, while it is off
r = boot();
await r.cmd('ping');
r.say(`BATT ${mv(5900)}`);
await r.wait(1000);
r.texts.length = 0;
r.say('KEYLATER 7');
check(await until(r, 300), 'a minute of 5.9 V: off');
const t2 = Date.now();
while (!r.texts.some(x => /BATTERY$/.test(x)) && Date.now() - t2 < 120000) await new Promise(z => setTimeout(z, 300));
check(r.texts.some(x => /^NOW +5\.(89|9)/.test(x)) && r.texts.includes('ON FROM 6.40'), 'a key then shows why: ' + r.texts.slice(-6).join(' | '));
r.q.kill();
console.log(bad ? bad + ' FAILED' : 'flat_emu: all passed');
process.exit(bad ? 1 : 0);
