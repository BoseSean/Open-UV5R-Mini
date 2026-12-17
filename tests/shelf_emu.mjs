// Apps of the external flash (src/module/shelf.c) in the built image in the emulator: put there by the page's own lib/updater.js, opened,
// changed for another one, in the background, deleted, and there again after a restart; one bigger than the run slot (P25), from
// the big one.
//   make ufw ...; node tests/shelf_emu.mjs   (needs build/site and UV-5R-Mini-Apps)
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { LineLink } from '../web/lib/remote.js';
import { radioInfo, askRadio, waitMenu, install } from '../web/lib/updater.js';
import { forShelf } from '../web/lib/userapp.js';
import { withApp } from '../web/lib/ownbuild.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { buildExtra, appCode } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); return ok; };
class Emu extends LineLink {
  constructor(ext) {
    super();
    this.bt = [];
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--bt', '--calib', ...(ext ? ['--ext', ext] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('#bt ')) this.bt.push(+l.slice(4));
      else if (/OUTSIDE/.test(l)) check(false, l);
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { const t = new TextDecoder().decode(b).replace(/\r\n/, '\n'); this.p.stdin.write(t + '\n\n' + (t.startsWith('!up state') ? 'KEY 5\n' + '\n'.repeat(30) : '')); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) for (let i = 0; i < 20; i++) await this.cmd('ping'); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 150); }
  async home() { for (let i = 0; i < 6 && !(await this.state()).includes('screen MAIN'); i++) await this.key('EXIT'); }
  async rows() { const out = []; for (const s of (await readConf(this)).sections) out.push(...await readSection(this, s.id)); return out; }
  async set(n, what) { const r = (await this.rows()).find(x => x.name === n), o = await readOptions(this, r); check(o.includes(what), `${n} offers ${what}`); await putSetting(this, r.id, o.indexOf(what)); }
  async is(what, why) { const s = await this.state(); check(s.includes(what), `${why}: ${s}`); }
  say(l) { this.p.stdin.write(l + '\n'); }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}
const bins = {};
for (const n of ['calc', 'breakout', 'bitchat', 'p25']) bins[n] = await buildExtra(n);
check(bins.p25.data.length > 0x4000, 'P25 is bigger than the run slot: ' + bins.p25.data.length);
// as the page does it; the restart is another emulator with the external flash as it is then
const send = async (r, have, mods, removes = []) => {
  await askRadio(r, false, mods.length + removes.length, 'TEST', []);
  check(await waitMenu(r) === 'go', 'MENU on the radio');
  const line = r.cmd.bind(r);
  r.cmd = async c => c === 'up done' ? [] : line(c);
  await install(r, have, null, { system: false, mods, removes });
  r.cmd = line;
  r.say('EXT build/tmp/shelf_ext.bin');
  await r.cmd('ping');
  r.end();
  r = new Emu('build/tmp/shelf_ext.bin');
  return [r, await radioInfo(r)];
};
const open = async (r, k, ms, what) => { await r.key(k, ms); await r.wait(1500); await r.is('app ' + what, 'opens'); };

let r = new Emu();
const first = await radioInfo(r);
check(first.shelf?.run === 0x1E56000 && first.shelf.len === 0x4000 && first.shelf.big === 0x1E6B000 && first.shelf.blen === 0xC000 && first.shelf.free === 255 && !first.ext.length, 'an empty shelf: ' + JSON.stringify(first.shelf));
let now = first;
const mods = ['calc', 'breakout', 'bitchat', 'p25'].map(n => { const m = forShelf(bins[n].data, now, bins[n].name, appCode(n)); now = withApp(now, m); return m; });
let have;
[r, have] = await send(r, first, mods);
check(have.ext.map(m => m.name).sort().join() === 'BITCHAT,BREAKOUT,CALC,P25' && have.mods.length === first.mods.length, 'four apps there: ' + JSON.stringify(have.ext.map(m => [m.id, m.name, m.sectors])));
check(have.ext.find(m => m.name === 'BREAKOUT')?.id === 9, 'BREAKOUT has its number of before');
await r.set('LAMP PRESS', 'CALC');
await r.set('A/B HOLD', 'BITCHAT');
await r.set('V/M HOLD', 'BREAKOUT');
for (const x of await r.rows()) if (x.name === 'WATCH MODE') await putSetting(r, x.id, 1);
for (const c of '145520') await r.key(c);
await r.wait(1700);                         // three decimals finish after a pause
await open(r, 'LAMP', 70, 'CALC');
for (const k of ['1', '2', 'UP', '3', 'MENU']) await r.key(k);
await r.is('app CALC', 'keys');
await r.home();
await open(r, 'AB', 900, 'BITCHAT');
check(r.bt.join() === '1', 'it has Bluetooth: ' + r.bt);
await r.home();
await r.wait(1500);
check(r.bt.join() === '1', 'and in the background');
await open(r, 'VM', 900, 'BREAKOUT');               // the small slot: BITCHAT, in the big one since 1.0.18, goes on
check(r.bt.join() === '1', 'another app open: BITCHAT goes on: ' + r.bt);
await r.key('4');
await r.home();
await r.wait(3000);
check(r.bt.join() === '1', 'and after it: ' + r.bt);
await open(r, 'AB', 900, 'BITCHAT');
await r.key('9');
await r.home();
await r.wait(800);
check(r.bt.at(-1) === 0, 'ended');
await open(r, 'LAMP', 70, 'CALC');
await r.home();
// the big one: from the big slot, beside one in the run slot
await r.set('V/M HOLD', 'P25');
await open(r, 'VM', 900, 'P25');
await r.home();
await open(r, 'LAMP', 70, 'CALC');
await r.home();
await open(r, 'VM', 900, 'P25');
await r.home();
await open(r, 'LAMP', 70, 'CALC');
await r.home();
// removed, while it is in the slot
[r, have] = await send(r, have, [], have.ext.filter(m => m.name === 'CALC'));
check(have.ext.map(m => m.name).sort().join() === 'BITCHAT,BREAKOUT,P25', 'deleted: ' + have.ext.map(m => m.name));
check(!(await readOptions(r, (await r.rows()).find(x => x.name === 'LAMP PRESS'))).includes('CALC'), 'and not offered for a key');
r.end();
console.log(bad ? bad + ' FAILED' : 'shelf_emu: all passed');
process.exit(bad ? 1 : 0);
