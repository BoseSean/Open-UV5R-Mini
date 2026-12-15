// The home app (app/home.c) in the built image in the emulator, with SIMPLE HOME from UV-5R-Mini-Apps on the shelf: the
// question, the way to the menu and back, the start at power-on, and the normal screen once the app is gone.
//   node tests/home_emu.mjs   (needs build/site, ../pi32v2-isa and the apps checkout, UV5R_APPS)
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync, writeFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { buildExtra, extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };

class Emu extends LineLink {
  constructor(ext) {
    super();
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--calib', '--ext', ext], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (/OUTSIDE/.test(l)) check(false, l);
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) for (let i = 0; i < 20; i++) await this.cmd('ping'); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 250); }
  async row(name) { for (const s of (await readConf(this)).sections) { const r = (await readSection(this, s.id)).find(x => x.name === name); if (r) return r; } }
  async set(name, what) { const r = await this.row(name), o = await readOptions(this, r); await putSetting(this, r.id, o.indexOf(what)); await this.wait(500); }
  async dump(file) { this.p.stdin.write(`EXT ${file}\n`); for (let i = 0; i < 5; i++) await this.cmd('ping'); }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}
const boot = async ext => { const r = new Emu(ext); await r.state(); await r.wait(3000); return r; };
const on = async (r, what, text) => { const s = await r.state(); check(s.includes(text), what + ': ' + s.replace(/ up_ms.*/, '')); };

const app = await buildExtra('simplehome');
extImage([app], 'build/tmp/home_ext.bin', null, true);     // with its bytes' sectors

let r = await boot('build/tmp/home_ext.bin');
await on(r, 'starts on the normal screen', 'screen MAIN');
let row = await r.row('HOME APP');
check(row && row.value === 'NORMAL', 'HOME APP is NORMAL: ' + (row && row.value));
check(row && (await readOptions(r, row)).join() === 'NORMAL,SIMPLE HOME', 'it offers SIMPLE HOME');

await r.set('LAMP PRESS', 'SIMPLE HOME');
await r.key('LAMP');
await on(r, 'SIMPLE HOME opens', 'app SIMPLE_HOME');
await r.key('MENU');                                   // "SET AS HOME?": yes
await on(r, 'yes keeps it open', 'app SIMPLE_HOME');
check((await r.row('HOME APP')).value === 'SIMPLE HOME', 'it is the home app');
await r.key('EXIT');
await on(r, 'EXIT stays on the home app', 'app SIMPLE_HOME');
await r.key('EQ', 400);                                // the monitor: down and up
await on(r, '= held and let go: still the home app', 'app SIMPLE_HOME');

// its own menu: VOLUME, SQUELCH, RX TONE, TX TONE, TX POWER, AUTO LOCK, SCAN, LOCK KEYS, APPS (issue 58)
const value = async name => (await r.row(name)).value;
const vol = await value('VOLUME');
await r.key('MENU'); await r.key('MENU'); await r.key('DOWN'); await r.key('EXIT'); await r.key('EXIT');
check(Number(await value('VOLUME')) === Number(vol) - 1, `VOLUME changed from the app's menu: ${vol} -> ${await value('VOLUME')}`);
const freq = async () => Number(/freq ([\d.]+)/.exec(await r.state())[1]);
const from = await freq();
await r.key('MENU'); await r.key('UP'); await r.key('UP'); await r.key('UP'); await r.key('MENU');   // SCAN, the third from the end
await r.wait(800);
check(await freq() !== from, 'SCAN from the menu moves: ' + from + ' -> ' + await freq());
await r.key('EXIT'); await r.wait(400);
const at = await freq(); await r.wait(600);
check(await freq() === at, 'a key stops it: ' + at);
await on(r, 'still the home app', 'app SIMPLE_HOME');
for (const k of ['1', '4', '6', '5', '2']) await r.key(k);   // a frequency in VFO mode: MENU sets it
await r.key('MENU'); await r.wait(400);
check(Math.abs(await freq() - 146.52) < 0.0005, 'typed 146.52 sets the VFO: ' + await freq());
for (const k of ['4', '3', '5', '*', '7', '5', '0']) await r.key(k);   // 435.750 with a pause
await r.wait(2200);
check(Math.abs(await freq() - 435.75) < 0.0005, 'a pause after three decimals sets it: ' + await freq());
await on(r, 'still the home app after typing', 'app SIMPLE_HOME');
// what it lists, chosen with V/M: SCAN taken out, and kept
await r.key('MENU'); await r.key('UP'); await r.key('MENU');          // APPS, the last row: the radio's APPS list
await r.wait(600);
await on(r, 'APPS opens the radio menu', 'screen MENU');
await r.key('EXIT'); await r.key('EXIT'); await r.wait(900);
await on(r, 'leaving the menu comes back to the home app', 'app SIMPLE_HOME');
await r.key('MENU'); await r.key('VM'); await r.key('UP'); await r.key('UP'); await r.key('UP'); await r.key('MENU'); await r.key('EXIT');   // UP three times: SCAN
await r.wait(400);
await r.key('UP'); await r.key('UP'); await r.key('MENU');   // LOCK KEYS is the second from the end now
await r.wait(400);
await r.key('MENU');
await on(r, 'locked: MENU does nothing', 'app SIMPLE_HOME');
const v0 = await value('VOLUME');
await r.key('MENU'); await r.key('MENU'); await r.key('DOWN'); await r.key('EXIT'); await r.key('EXIT');
check(await value('VOLUME') === v0, 'locked: its menu does not change VOLUME');
await r.key('*', 1500);                                // held: the radio's own unlock
await r.key('MENU'); await r.key('MENU'); await r.key('DOWN'); await r.key('EXIT'); await r.key('EXIT');
check(Number(await value('VOLUME')) === Number(v0) - 1, `* held unlocks: VOLUME ${v0} -> ${await value('VOLUME')}`);
await r.wait(5200);
await r.dump('build/tmp/home_1.bin');
r.end();

r = await boot('build/tmp/home_1.bin');
await on(r, 'opens at power-on', 'app SIMPLE_HOME');
await r.key('MENU'); await r.key('UP'); await r.key('UP'); await r.key('MENU');      // LOCK KEYS is still the second from the end
await on(r, 'the chosen rows were kept: no SCAN', 'app SIMPLE_HOME');
await r.key('*', 1500);
await r.set('HOME APP', 'NORMAL');
await r.key('EXIT');
await r.wait(800);
await on(r, 'HOME APP NORMAL: the normal screen stays', 'screen ');
await r.set('HOME APP', 'SIMPLE HOME');
await r.dump('build/tmp/home_2.bin');
r.end();

const flash = readFileSync('build/tmp/home_2.bin');     // the app taken off the shelf
flash.fill(0xFF, 0x101000, 0x120000);
writeFileSync('build/tmp/home_3.bin', flash);
r = await boot('build/tmp/home_3.bin');
await on(r, 'without the app: the normal screen', 'screen MAIN');
row = await r.row('HOME APP');
check(row && row.value === 'NORMAL', 'and HOME APP is NORMAL again: ' + (row && row.value));
r.end();
console.log(bad ? bad + ' FAILED' : 'home_emu: all passed');
process.exit(bad ? 1 : 0);
