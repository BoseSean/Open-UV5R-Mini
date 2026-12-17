// Squelch, step and power follow the channel, not the side (app.c channel_keep), in the built image in the emulator: two channels
// saved with SAVE CH, the squelch changed on the first in channel mode; the second keeps its own, the first its new one, the
// VFO its own.
//   make ufw ...; node tests/chset_emu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, putSetting } from '../web/lib/settings.js';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const FILE = 'build/tmp/chset_ext.bin';
mkdirSync('build/tmp', { recursive: true });
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); return ok; };
class Emu extends LineLink {
  constructor(ext) {
    super();
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--calib', ...(ext ? ['--ext', ext] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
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
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 150); }
  async row(n) { for (const s of (await readConf(this)).sections) { const r = (await readSection(this, s.id)).find(x => x.name === n); if (r) return r; } return null; }
  async sql() { return (await this.row('SQUELCH')).value; }
  async setSql(v) { await putSetting(this, (await this.row('SQUELCH')).id, v); }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}

const r = new Emu();
await r.state();
await r.wait(3000);
for (let i = 0; i < 4 && !(await r.state()).includes('screen MAIN'); i++) await r.key('EXIT');
await putSetting(r, (await r.row('WATCH MODE')).id, 1);   // else the state shows the side being listened to
const save = async () => {                  // MENU, CHANNEL, SAVE CH (13th), the first free one, saved
  await r.key('MENU');
  await r.key('MENU');
  for (let i = 0; i < 12; i++) await r.key('DOWN');
  await r.key('MENU');
  await r.key('MENU');
  for (let i = 0; i < 4 && !(await r.state()).includes('screen MAIN'); i++) await r.key('EXIT');
};
const tune = async f => { for (const c of f) await r.key(c); await r.wait(1700); };
await tune('146000');
await r.setSql(2);
await save();
await tune('147000');
await save();
await r.setSql(3);                          // the VFO's own
await r.key('VM');
let s = await r.state();
check(/ MR \d/.test(s), 'channel mode: ' + s);
const first = /freq ([\d.]+)/.exec(s)[1];
check((await r.sql()) === '2', 'the channel has the squelch it was saved with: ' + await r.sql());
await r.setSql(6);                          // changed on this channel
await r.key('UP');
s = await r.state();
check(/freq ([\d.]+)/.exec(s)[1] !== first, 'the other channel: ' + s);
check((await r.sql()) === '2', 'it keeps its own squelch, not the one just set: ' + await r.sql());
await r.key('DOWN');
check(/freq ([\d.]+)/.exec(await r.state())[1] === first && (await r.sql()) === '6', 'back: the first channel kept its new squelch: ' + await r.sql());
await r.key('VM');
check((await r.state()).includes(' VFO ') && (await r.sql()) === '3', 'the VFO has its own: ' + await r.sql());
// POWER OFF (receive only) on the second channel is that channel's too (Sean, 2026-12-03)
await r.key('VM');
await r.key('UP');
const pw = async () => (await r.row('TX POWER')).value;
await putSetting(r, (await r.row('TX POWER')).id, 2);
check((await pw()) === 'OFF', 'POWER OFF set: ' + await pw());
await r.key('DOWN');
check((await pw()) !== 'OFF', 'the first channel still transmits: ' + await pw());
await r.key('UP');
check((await pw()) === 'OFF', 'back on the second: still OFF: ' + await pw());
await putSetting(r, (await r.row('TX POWER')).id, 1);
await r.key('DOWN');
await r.key('UP');
check((await pw()) === 'LOW', 'LOW kept too: ' + await pw());
// a channel with no squelch of its own (from CHIRP, the CPS or stock) takes the VFO's, not the channel's before it
await r.wait(8000);                          // the settings are saved
r.p.stdin.write(`EXT ${FILE}\n`);
for (let i = 0; i < 5; i++) await r.cmd('ping');
r.end();
const flash = readFileSync(FILE);
let stripped = 0;
for (let at = 0; at < 999 * 32; at += 32)
  if (flash.readUInt32LE(at) === 0x14700000) { flash.fill(0, at + 16, at + 20); stripped++; }   // 147.000 MHz, BCD
check(stripped === 1, 'one channel made plain');
writeFileSync(FILE, flash);
const t = new Emu(FILE);
await t.state();
await t.wait(3000);
for (let i = 0; i < 4 && !(await t.state()).includes('screen MAIN'); i++) await t.key('EXIT');
const goTo = async f => { for (let i = 0; i < 3 && !(await t.state()).includes(f); i++) await t.key('UP'); return (await t.state()).includes(f); };
if (!(await t.state()).includes(' MR ')) await t.key('VM');
check(await goTo('146.000'), 'on the channel with its own');
check((await t.sql()) === '6', 'its own squelch: ' + await t.sql());
check(await goTo('147.000'), 'on the plain channel');
check((await t.sql()) === '3', 'the plain channel has the VFO\'s squelch: ' + await t.sql());
t.end();
console.log(bad ? bad + ' FAILED' : 'chset_emu: all passed');
process.exit(bad ? 1 : 0);
