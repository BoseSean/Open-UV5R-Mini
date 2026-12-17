// PC INSTALL in the built image in the emulator: off at first, a key over the link does not change it, the radio's own does,
// kept over power-off, not a setting of the Tools tab; what `!up ask` then says.
//   node tests/pcinst_emu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection } from '../web/lib/settings.js';
import { PYTHON, ISA } from './python.mjs';

let bad = 0, menu = '';
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const FILE = 'build/tmp/pcinst_ext.bin';
mkdirSync('build/tmp', { recursive: true });

class Emu extends LineLink {
  constructor(...more) {
    super();
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', ...more], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('EXT WRITE OUTSIDE')) check(false, l);
      if (l.startsWith('#menu ')) menu = l.slice(6);
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  cmd(c) { return super.cmd(c, 300000); }
  async idle(n) { for (let i = 0; i < n; i++) await this.cmd('ping'); }
  async up() { return Number(/up_ms (\d+)/.exec((await this.cmd('state'))[0])[1]); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) await this.idle(30); }
  async key(k) { await this.cmd(`key ${k} 70`); await this.wait(300); }
  async own(n) { this.p.stdin.write(`KEY ${n}\n`); await this.wait(300); }
  async ask(l) { await this.cmd('up ask ' + l); await this.wait(200); const all = await this.cmd('up state'), s = '@' + String(all).replace(/^@/, ''); await this.cmd('up bye'); return s; }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}
const row = async r => { const s = []; for (const x of (await readConf(r)).sections) s.push(...await readSection(r, x.id)); return s.some(x => x.name === 'PC INSTALL'); };

const M = 5, UP = 6;           // src/driver/keyboard.h
let r = new Emu('--equals');
await r.cmd('ping');
await r.wait(500);
await r.key('DOWN');
await r.key('DOWN');
check(menu.includes('ASK'), 'the hidden menu, PC INSTALL: ' + menu);
check(!await row(r), 'not a setting of the Tools tab, the hidden menu open or not');
await r.key('MENU');
await r.key('UP');
await r.key('DOWN');
check(menu.includes('ASK'), 'keys over the link do not change it: ' + menu);
await r.own(UP);
check(menu.includes('APPS'), "the radio's own key does: " + menu);
check(!menu.includes('SYS'), 'apps only: ' + menu);
await r.key('UP');
check(menu.includes('APPS') && !menu.includes('SYS'), 'nor back over the link: ' + menu);
await r.own(M);
await r.wait(8000);
r.p.stdin.write(`EXT ${FILE}
`);
await r.idle(5);
r.end();

r = new Emu('--ext', FILE);
await r.cmd('ping');
{ const g = await r.ask('0 1 TEST'); check(g === '@up go', `kept over power-off: an app over the cable is let in: ${g}`); }
await r.wait(300);
{ const g = await r.ask('1 1 TEST'); check(g === '@up ask', `the system is asked for: ${g}`); }
await r.wait(300);
{ const g = await r.ask('0 1 DELETE TOY'); check(g === '@up ask', `deleting is asked for: ${g}`); }
r.end();

r = new Emu('--equals', '--ext', FILE);  // the next value
await r.cmd('ping');
await r.wait(500);
await r.key('DOWN');
await r.key('DOWN');
await r.key('MENU');
await r.key('UP');
check(menu.includes('APPS') && !menu.includes('SYS'), 'a key over the link does not add the system: ' + menu);
await r.own(UP);
check(menu.includes('APPS+SYS'), "the radio's own key does: " + menu);
await r.own(M);
await r.wait(8000);
r.p.stdin.write(`EXT ${FILE}
`);
await r.idle(5);
r.end();

r = new Emu('--ext', FILE);
await r.cmd('ping');
{ const g = await r.ask('1 1 TEST'); check(g === '@up go', `kept over power-off: the system over the cable is let in: ${g}`); }
await r.wait(300);
{ const g = await r.ask('0 1 DELETE TOY'); check(g === '@up ask', `deleting is asked for: ${g}`); }
r.end();

r = new Emu();
await r.cmd('ping');
{ const g = await r.ask('0 1 TEST'); check(g === '@up ask', `another radio, never set: asked: ${g}`); }
r.end();
console.log(bad ? bad + ' FAILED' : 'pcinst_emu: all passed');
process.exit(bad ? 1 : 0);
