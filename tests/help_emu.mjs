// The key help in the built image in the emulator: the flashlight key held shows the table, DOWN and UP scroll it,
// EXIT goes back. The screens are written to build/ui/help_*.hex.
//   node tests/help_emu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, writeFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
mkdirSync('build/ui', { recursive: true });

class Emu extends LineLink {
  constructor() {
    super();
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--lcd'], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('#lcd ')) { const x = l.split(' ')[2]; if (x !== 'same') this.lcd = x; }
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async idle(n) { for (let i = 0; i < n; i++) await this.cmd('ping'); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) await this.idle(10); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 300); }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
  async shot(name) {
    await this.wait(600);
    this.p.stdin.write('LCD\n');
    await this.idle(3);
    writeFileSync(`build/ui/help_${name}.hex`, this.lcd);
    return this.lcd.slice(12 * 128 * 4, 117 * 128 * 4);      // the table's rows
  }
}

const r = new Emu();
await r.cmd('ping');
await r.key('LAMP', 900);
check((await r.state()).includes('screen HELP'), 'the flashlight key held opens the help');
const first = await r.shot('first');
await r.key('UP');
check(await r.shot('top') === first, 'UP at the top stays');
await r.key('DOWN');
const second = await r.shot('second');
check(second !== first, 'DOWN scrolls');
await r.key('UP');
check(await r.shot('back') === first, 'UP scrolls back');
for (let i = 0; i < 30; i++) await r.key('DOWN');
const end = await r.shot('end');
await r.key('DOWN');
check(await r.shot('past') === end, 'DOWN at the end stays');
await r.key('EXIT');
check((await r.state()).includes('screen MAIN'), 'EXIT goes back');
// BUTTON MAP's buttons: on the main screen's help, and on the help of the app a button opens
async function map(name, what) {
  const sec = (await readConf(r)).sections.find(x => x.name === 'BUTTON MAP');
  const row = (await readSection(r, sec.id)).find(x => x.name === name), o = await readOptions(r, row);
  check((await putSetting(r, row.id, o.indexOf(what))).value === what, `${name}: ${what}`);
}
await map('MENU HOLD', 'SCAN');
await map('= PRESS', 'WEATHER');
await r.key('LAMP', 900);
check(await r.shot('buttons') !== first, "the main screen's help lists the buttons that are set");
await r.key('EXIT');
await r.key('EQ'); await r.wait(800);
check((await r.state()).includes('app WEATHER'), '= opens WEATHER');
await r.key('LAMP', 900);
await r.shot('app');
r.end();
console.log(bad ? `help_emu: ${bad} failed` : 'help_emu: all passed');
process.exit(bad ? 1 : 0);
