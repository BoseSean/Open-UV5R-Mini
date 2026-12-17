// The receive range in the built image in the emulator: 840-1300 MHz typed and stepped, the gap, what may be saved.
//   node tests/range_emu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, writeFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, putSetting } from '../web/lib/settings.js';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const FILE = 'build/tmp/range_ext.bin';
class Emu extends LineLink {
  constructor(ext) {
    super();
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', ...(ext ? ['--ext', ext] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => { if (l !== '.' && l[0] !== '#') this.gotText(l + '\n'); });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) for (let i = 0; i < 30; i++) await this.cmd('ping'); }
  async key(k) { await this.cmd(`key ${k} 70`); await this.wait(200); }
  async type(t) { for (const c of t) await this.key(c === 'M' ? 'MENU' : c); if (!t.endsWith('M')) await this.wait(1700); return this.freq(); }   // 3 decimals finish after 1.5 s
  async freq() { return /freq (\S+)/.exec(await this.state())[1]; }
  async off() {                          // dual watch: the state is the side being listened to
    for (const s of (await readConf(this)).sections) for (const x of await readSection(this, s.id)) if (x.name === 'WATCH MODE') await putSetting(this, x.id, 1);
  }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}
// a radio with a VFO log (settings.c saves the VFOs only then): both sides on 145.52
const crc = b => { let c = 0; for (const x of b) { c ^= x << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? c << 1 ^ 0x1021 : c << 1) & 0xFFFF; } return c; };
const ext = Buffer.alloc(0x200000, 255), rec = Buffer.alloc(66, 0);
for (const at of [0, 32]) rec.set([1, 4, 5, 5, 2, 0, 0, 0], at);
rec.writeUInt16LE(crc(rec.subarray(0, 64)), 64);
rec.copy(ext, 0x8010);
mkdirSync('build/tmp', { recursive: true });
writeFileSync(FILE, ext);
let r = new Emu(FILE);
await r.cmd('ping');
const want = async (t, f, why) => { const g = await r.type(t); check(g === f, `${t}: ${g} (${why})`); };
await r.off();
await want('446006', '446.006', 'six digits, and a pause');
await want('46256250', '462.563', 'five decimals: 10 Hz (shown to 1 kHz here)');
await want('4625625M', '462.563', 'four decimals and MENU');
await want('1296*500', '1296.500', 'a point after the MHz, seven digits');
await want('1296*5M', '1296.500', 'MENU for the rest');
await want('70*1M', '70.100', 'two digits of MHz');
await want('915000', '915.000', 'the upper part');
await want('1301*M', '915.000', 'past the end: refused');
await want('700000', '915.000', 'in the gap: refused');
await want('1300*M', '1300.000', 'the end');
await r.key('UP');
check(await r.freq() === '1300.000', 'UP at the end: ' + await r.freq());
await want('660000', '660.000', 'the end of the lower part');
await r.key('UP');
check(await r.freq() === '840.000', 'UP: over the gap: ' + await r.freq());
await r.key('DOWN');
check(await r.freq() === '660.000', 'DOWN: back: ' + await r.freq());
const c = await readConf(r), s = c.sections.find(x => x.name === 'CHANNEL'), f = (await readSection(r, s.id)).find(x => x.name === 'FREQUENCY');
check((await putSetting(r, f.id, '1240.5')).value === '1240.5 MHZ', 'the Tools page sets it');
let refused = '';
try { await putSetting(r, f.id, '750'); } catch (e) { refused = e.message; }
check(/outside/.test(refused), 'and not in the gap: ' + refused);
await want('435100', '435.100', 'back');
await r.wait(8000);
await want('1296*M', '1296.000', 'cannot be saved: the VFO record has 8 digits');
await r.wait(8000);
r.p.stdin.write(`EXT ${FILE}\n`);
await r.cmd('ping');
r.end();
r = new Emu(FILE);
await r.cmd('ping');
await r.off();
check(await r.freq() === '435.100', 'after power-on: the last that could be: ' + await r.freq());
r.end();
console.log(bad ? bad + ' FAILED' : 'range_emu: all passed');
process.exit(bad ? 1 : 0);
