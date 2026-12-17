// An app writing a memory channel, in the built image in the emulator: web/examples/memory.c saves channel 999,
// reads it back and removes it. The emulator fails the run on a write outside the allowed parts of the flash.
//   node tests/memory_emu.mjs        (needs make and build/site)
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, readFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { buildCode, extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
mkdirSync('build/tmp', { recursive: true });

class Emu extends LineLink {
  constructor(ext) {
    super();
    this.texts = [];
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--texts', '--ext', ext], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('EXT WRITE OUTSIDE')) check(false, l);
      else if (l.startsWith('#text ')) this.texts.push(l.slice(6).split(' ').slice(2).join(' '));
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async idle(n) { for (let i = 0; i < n; i++) await this.cmd('ping'); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) await this.idle(30); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 150); }
  async home() { for (let i = 0; i < 5 && !(await this.state()).includes('screen MAIN'); i++) await this.key('EXIT'); }
  async set(n, what) {
    const s = (await readConf(this)).sections.find(x => x.name === 'BUTTON MAP');
    const r = (await readSection(this, s.id)).find(x => x.name === n), o = await readOptions(this, r);
    check((await putSetting(this, r.id, o.indexOf(what))).value === what, `${n}: ${what}`);
  }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}

const m = await buildCode(readFileSync('web/examples/memory.c', 'utf8').replace(/\r/g, ''));
check(m.name === 'MEMORY 999', `it builds: ${m.size} bytes`);
const r = new Emu(extImage([m], 'build/tmp/memory_ext.bin'));
await r.cmd('ping');
await r.home();
async function menu(said, slot) {
  r.texts.length = 0;
  await r.key('MENU');
  await r.wait(1500);
  check(r.texts.includes(said) && r.texts.includes(slot), `MENU: ${said}, ${slot}: ${[...new Set(r.texts)].join(' | ')}`);
}
await r.set('= PRESS', 'MEMORY 999');
await r.key('EQ');
await r.wait(600);
check(r.texts.includes('EMPTY'), 'channel 999 is empty to start');
await menu('SAVED', 'TEST 145500');
await r.key('EXIT');
r.texts.length = 0;
await r.key('EQ');
await r.wait(600);
check(r.texts.includes('TEST 145500'), 'it is still there when the app is opened again');
await menu('REMOVED', 'EMPTY');
r.end();
console.log(bad ? `FAIL: ${bad}` : 'memory_emu: all passed');
process.exit(bad ? 1 : 0);
