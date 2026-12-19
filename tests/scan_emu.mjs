// Scanning in the built image in the emulator: a VFO scan goes on from where it is, past SCAN TO, and UP/DOWN leave a stop on a signal (issue 105).
//   make ufw ...; node tests/scan_emu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, putSetting } from '../web/lib/settings.js';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
class Emu extends LineLink {
  constructor() {
    super();
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--calib'], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (/OUTSIDE/.test(l)) check(false, l);
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async freq() { return Number(/freq ([\d.]+)/.exec(await this.state())[1]); }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) for (let i = 0; i < 20; i++) await this.cmd('ping'); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 150); }
  signal(on) { this.p.stdin.write(`RX ${on ? 1 : 0}\n`); }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}

const r = new Emu();
await r.state();
await r.wait(3000);
for (let i = 0; i < 4 && !(await r.state()).includes('screen MAIN'); i++) await r.key('EXIT');
const tune = async f => { for (const c of f) await r.key(c); await r.wait(1700); };
for (const s of (await readConf(r)).sections) {       // one side only: with dual watch the state shows the side listened to
  const row = (await readSection(r, s.id)).find(x => x.name === 'WATCH MODE');
  if (row) await putSetting(r, row.id, 1);
}

await tune('133350');
check(await r.freq() === 133.35, 'tuned to 133.350: ' + await r.freq());
await r.key('#', 900);
await r.wait(600);
let f = await r.freq();
check(f > 133.35 && f < 200, 'the scan goes on from 133.350: ' + f);
await r.key('EXIT');
check(await r.freq() === 133.35, 'EXIT comes back: ' + await r.freq());

await tune('469000');                              // just under the default SCAN TO
await r.key('#', 900);
await r.wait(900);
f = await r.freq();
check(f > 470, 'it goes on past 470, not round a part: ' + f);

r.signal(true);                                   // a signal everywhere: the scan stops
await r.wait(800);
const stop = await r.freq();
await r.wait(800);
check(await r.freq() === stop, 'stopped on the signal: ' + stop);
await r.key('UP');
await r.wait(500);
const up = await r.freq();
check(up > stop, 'UP goes on upwards: ' + up);
await r.key('DOWN');
await r.wait(500);
const down = await r.freq();
check(down < up, 'DOWN goes on downwards: ' + down);
r.signal(false);
await r.key('EXIT');

// SCAN FROM and SCAN TO: a scan stays between them, and ALL (0) is the whole range again (issue 137)
let from, to;
for (const s of (await readConf(r)).sections)
  for (const x of await readSection(r, s.id)) { if (x.name === 'SCAN FROM') from = x; if (x.name === 'SCAN TO') to = x; }
check(from && to, 'SCAN FROM and SCAN TO are in the menu');
check(from.value === 'ALL' && to.value === 'ALL', 'both read ALL at first: ' + from.value + ' ' + to.value);
await putSetting(r, from.id, 144);
await putSetting(r, to.id, 146);
await tune('145000');
await r.key('#', 900);
let lo = 999, hi = 0;
for (let i = 0; i < 12; i++) { await r.wait(250); const g = await r.freq(); lo = Math.min(lo, g); hi = Math.max(hi, g); }
check(lo >= 144 && hi <= 146 && hi > lo, 'the scan stays between 144 and 146: ' + lo + ' to ' + hi);
await r.key('EXIT');
await tune('300000');                              // outside: it comes in at the near end
await r.key('#', 900);
await r.wait(500);
f = await r.freq();
check(f >= 144 && f <= 146, 'from outside it comes in at 144: ' + f);
await r.key('EXIT');
await putSetting(r, from.id, 0);
await tune('145000');
await r.key('#', 900);
await r.wait(3000);
f = await r.freq();
check(f > 146 || f < 144, 'with ALL it is not held in 144 to 146 (' + f + ')');
await r.key('EXIT');
r.end();
console.log(bad ? bad + ' FAILED' : 'scan_emu: all passed');
process.exit(bad ? 1 : 0);
