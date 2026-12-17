// The input feature in the built image in the emulator: KEYS (web/examples/keys.c, built as the page builds it) put on
// the shelf, opened with the = key, and what the radio prints as keys and PTTs come and go. A claimed key reaches the
// app as an edge only; one it did not claim comes as a key too. EXIT always leaves.
//   node tests/input_emu.mjs
//
// The PTT switches are pins (PA4, PA12), not keypad codes: the emulator holds them low with its PTT command, so the
// headline case is here too — a claimed PTT counts in the app and the radio keeps receiving; a PTT nobody claimed
// still leaves the app, as it always did.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, readFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { buildCode, extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const FILE = 'build/tmp/input_ext.bin';
mkdirSync('build/tmp', { recursive: true });

class Emu extends LineLink {
  constructor(ext) {
    super();
    this.texts = [];                 // what the radio draws, as --texts prints it: '#text y x TEXT'
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--texts', ...(ext ? ['--ext', ext] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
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
  ptt(w) { this.p.stdin.write(`PTT ${w}\n`); }
  async home() { for (let i = 0; i < 5 && !(await this.state()).includes('screen MAIN'); i++) await this.key('EXIT'); }
  async rows() {
    const s = (await readConf(this)).sections.find(x => x.name === 'BUTTON MAP');
    return s ? readSection(this, s.id) : [];
  }
  async set(n, what) {                      // the button map's row n: the app or action called what
    const r = (await this.rows()).find(x => x.name === n), o = await readOptions(this, r);
    const got = await putSetting(this, r.id, o.indexOf(what));
    check(got.value === what, `${n}: ${got.value}`);
  }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}
const at = async (r, what, why) => { const s = await r.state(); check(s.includes(what), `${why}: ${s}`); };
const last = (r, re) => r.texts.filter(t => re.test(t)).pop();
// waits for the app to draw a line that matches; answers with that line or undefined
async function drawn(r, re, why, ms = 6000) {
  const t0 = await r.up();
  for (;;) {
    const l = last(r, re);
    if (l) return l;
    if (await r.up() - t0 > ms) break;
    await r.idle(10);
  }
  check(false, `${why}: not drawn (${r.texts.slice(-5).join(' | ')})`);
  return undefined;
}

// the example, built with the page's toolchain, on the shelf
const m = await buildCode(readFileSync('web/examples/keys.c', 'utf8').replace(/\r/g, ''));
check(m && m.name === 'KEYS' && m.id >= 30, `KEYS builds: ${m ? m.size + ' bytes' : 'no'}`);
const ext = extImage([m], FILE);

const r = new Emu(ext);
await r.cmd('ping');
await r.home();

// open it with the = key (BUTTON MAP)
await r.set('= PRESS', 'KEYS');
await r.key('EQ');
await at(r, 'screen APP app KEYS', 'the EQ key opens KEYS');
check((await drawn(r, /^KEYS$/, 'the title')), 'KEYS draws its title');
check((await drawn(r, /^KEY 0  KEYS 0$/, 'nothing seen yet')), 'no key and no edge yet');

// UP is not claimed: it comes as an edge and as a key
await r.key('UP');
check((await drawn(r, /^KEY 1  KEYS 1$/, 'UP both ways')), 'an unclaimed UP is drawn as an edge and as a key');
const t = await drawn(r, /^AT \d+$/, 'the edge');
check(t && /^AT [1-9]\d*$/.test(t), `the edge carries the system's millisecond count: ${t}`);

// MENU is claimed: it comes as an edge, and not as a key
await r.key('MENU');
check((await drawn(r, /^KEY 1  KEYS 2$/, 'MENU as an edge only')), 'a claimed MENU is drawn as an edge, and the app got no key');

// PTT-A is claimed: the app counts it, and the radio does not transmit
r.ptt('a');
await r.wait(300);
check((await drawn(r, /^A 1  B 0$/, 'PTT-A counted')), 'a claimed PTT-A is drawn by KEYS');
// the screen is the discriminating half: with the claim broken the core leaves the app on a PTT press
await at(r, 'screen APP app KEYS', 'a claimed PTT-A does not close the app');
await at(r, ' RX ', 'and the radio stays on receive');
r.ptt('ab');
await r.wait(300);
check((await drawn(r, /^A 1  B 1$/, 'PTT-B counted')), 'a claimed PTT-B is drawn too');
await at(r, 'screen APP app KEYS', 'and neither PTT closes it');
r.ptt('-');
await r.wait(300);

// EXIT is never claimable: it leaves, and the app is not asking for it
await r.key('EXIT');
await at(r, 'screen MAIN', 'EXIT leaves KEYS');

// opened again: the count is the app's own, from this opening
await r.set('= PRESS', 'KEYS');
await r.key('EQ');
await at(r, 'screen APP app KEYS', 'the EQ key opens KEYS again');
check((await drawn(r, /^KEY 0  KEYS 0$/, 'a new opening starts at 0')), 'a new opening starts the counts at 0');
await r.key('EXIT');
await at(r, 'screen MAIN', 'and EXIT leaves it again');

// a PTT nobody claimed is the radio's still: in HEARD, which claims nothing, it closes the app
await r.set('= PRESS', 'HEARD');
await r.key('EQ');
await at(r, 'screen APP app HEARD', 'the EQ key opens HEARD');
r.ptt('a');
await r.wait(400);
await at(r, 'screen MAIN', 'a PTT that no app claimed closes the app, as it always did');
r.ptt('-');
await r.wait(300);

r.end();
console.log(bad ? `FAIL: ${bad}` : 'input_emu: all passed');
process.exit(bad ? 1 : 0);
