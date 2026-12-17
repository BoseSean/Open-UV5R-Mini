// Switching off dims the screen before the power goes (BACKLIGHT_FadeOut in app.c); switched on again during the dimming,
// the radio restarts at once. The built image in the emulator, where the power never goes: the chip's restart is the
// line "#restart", the latch dropping is "#latch 0".
//   make ufw ...; node tests/poweroff_emu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { LineLink } from '../web/lib/remote.js';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };

// After the chip's restart or the latch dropping the emulated CPU spins for good: stop asking at that line.
async function run(sw, until, most = 400) {
  const q = spawn('python', ['emu/boot_chain.py', '--isa', '../pi32v2-isa', '--serve', '--texts'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const e = new LineLink(), seen = [];
  createInterface({ input: q.stdout }).on('line', s => { if (s.startsWith('#latch ') || s === '#restart') seen.push(s); else if (s !== '.' && s[0] !== '#') e.gotText(s + '\n'); });
  e.write = async x => { q.stdin.write(new TextDecoder().decode(x).replace(/\r\n/, '\n') + '\n\n'); };
  const cmd = c => e.cmd(c, 4000).catch(() => null);   // the ping in flight when the CPU stops never answers
  for (let i = 0; i < 20; i++) await cmd('ping');
  seen.length = 0;
  q.stdin.write(`SWITCH ${sw}\n`);
  for (let i = 0; i < most && !(until && seen.some(x => until.test(x))); i++) await cmd('ping');
  q.kill();
  return seen.join(',');
}

// off for 40 looks, then on again while the screen dims
let s = await run(40, /^#(restart|latch 0)$/);
check(s.includes('#restart') && !s.includes('#latch 0'), 'switched on again while dimming: restarts, the latch stays high (' + s + ')');
// off for good: the screen dims, then the latch drops
s = await run(100000, /^#latch 0$/);
check(s.includes('#latch 0') && !s.includes('#restart'), 'left off: the latch drops, no restart (' + s + ')');
// off for less than the 0.2 s that counts: nothing happens
s = await run(3, null, 150);
check(s === '', 'a short glitch does nothing (' + s + ')');
console.log(bad ? bad + ' FAILED' : 'ALL OK');
process.exitCode = bad ? 1 : 0;
