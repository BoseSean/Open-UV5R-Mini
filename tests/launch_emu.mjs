// One app opening another, in the built image in the emulator: web/examples/launch.c built twice, as RELAY (which
// opens RELAY2) and as RELAY2 (which opens RELAY), both on the shelf, so each hop copies the other one in.
//   node tests/launch_emu.mjs        (needs make and build/site)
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

const src = readFileSync('web/examples/launch.c', 'utf8').replace(/\r/g, '');
const variant = (name, next) => src.replace('#define NEXT        "RELAY"', `#define NEXT        "${next}"`).replace('USER_APP("RELAY"', `USER_APP("${name}"`);
const a = await buildCode(variant('RELAY', 'RELAY2'));
const b = await buildCode(variant('RELAY2', 'RELAY'));
check(a.name === 'RELAY' && b.name === 'RELAY2', `both build: ${a.size} bytes`);
const r = new Emu(extImage([a, b], 'build/tmp/launch_ext.bin'));
await r.cmd('ping');
await r.home();

// what the app shows once it is up
async function shows(app, hop, from) {
  await r.wait(600);
  const s = await r.state();
  check(s.includes(`screen APP app ${app}`), `${app} is open: ${s}`);
  const got = [/^HOP /, /^FROM /].map(re => r.texts.filter(t => re.test(t)).pop());
  check(got[0] === `HOP ${hop}` && got[1] === `FROM ${from}`, `it shows hop ${hop} from ${from}: ${got.join(', ')}`);
  r.texts.length = 0;
}

await r.set('= PRESS', 'RELAY');
await r.key('EQ');
await shows('RELAY', 0, '-');
await r.key('MENU');
await shows('RELAY2', 1, 'RELAY');
await r.key('MENU');
await shows('RELAY', 2, 'RELAY2');
await r.key('EXIT');
check((await r.state()).includes('screen MAIN'), 'EXIT leaves, it does not go back');
r.texts.length = 0;
await r.key('EQ');
await shows('RELAY', 0, '-');

r.end();
console.log(bad ? `FAIL: ${bad}` : 'launch_emu: all passed');
process.exit(bad ? 1 : 0);
