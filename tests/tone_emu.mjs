// Tones at the end and start of a transmission in the built image (issue 96): PTT-ID up and down codes, the roger
// beep and the squelch tail, each sent by the BK4819 and heard locally on the MCU's DAC.
//   node tests/tone_emu.mjs
//
// The emulator runs with --calib (a made-up transmit calibration, so PTT transmits) and --tones: every write to the
// BK4819's REG_30 and its tone registers 0x70-0x72, and every FMRX_Tone2 call (the local sound, answered as played),
// come back as event lines. The external flash has an ANI block with an up code 1 2 3 and a down code 4 5. All
// channels of a CPS-written list have PTT-ID OFF, so the radio is in channel mode on such a channel here and only the
// menu's PTT ID is set: that must be enough (it was not, before).
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, writeFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const FILE = 'build/tmp/tone_ext.bin';
mkdirSync('build/tmp', { recursive: true });

// external flash: blank, the ANI block at 0xA000 (byte 6: up and down code on; 7, 8: 100 ms code and gap), the codes
const ext = new Uint8Array(0x200000).fill(0xFF);
ext.set([0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x03, 1, 1, 4, 0], 0xA000);
ext.set([1, 2, 3], 0xA180);
ext.set([4, 5], 0xA190);
writeFileSync(FILE, ext);

const events = [];
class Emu extends LineLink {
  constructor(file) {
    super();
    this.p = spawn('python', ['emu/boot_chain.py', '--isa', '../pi32v2-isa', '--serve', '--calib', '--tones', '--ext', file],
                   { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('#tone ') || l.startsWith('#dac ')) events.push(l.split(' '));
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  line(t) { this.p.stdin.write(t + '\n'); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async idle(n) { for (let i = 0; i < n; i++) await this.cmd('ping'); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) await this.idle(10); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 200); }
  async home() { for (let i = 0; i < 5 && !(await this.state()).includes('screen MAIN'); i++) await this.key('EXIT'); }
  async set(name, what) {
    for (const sec of (await readConf(this)).sections) {
      const r = (await readSection(this, sec.id)).find(x => x.name === name);
      if (!r)
        continue;
      const o = await readOptions(this, r), got = await putSetting(this, r.id, o.indexOf(what));
      check(got.value === what, `${name}: ${got.value}`);
      return;
    }
    check(false, `${name}: no such setting`);
  }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}

const word = hz => Math.floor((hz * 1032444 + 50000) / 100000);
const hex = w => w.toString(16).toUpperCase().padStart(4, '0');
const DTMF = { 1: [697, 1209], 2: [697, 1336], 3: [697, 1477], 4: [770, 1209], 5: [770, 1336] };

const r = new Emu(FILE);
await r.cmd('ping');
await r.home();
await r.set('ROGER', 'ON');
await r.set('TAIL ELIM', 'ON');
await r.set('PTT ID', 'BOTH');
await r.set('SIDETONE', 'BOTH');
await r.wait(500);

// The link is not read while the radio sends, so PTT is held for a time the emulator keeps (its clock: a ms at every
// look) and let go by itself; the up code takes about 600 ms of it.
const until = async (ok, n = 400) => { for (let i = 0; i < n && !ok(); i++) await r.idle(2); return ok(); };
events.length = 0;
r.line('PTT a 1500');
const txAt = () => events.findIndex(e => e[0] === '#tone' && e[2] === '30' && e[3] === 'C1FE');
check(await until(() => txAt() >= 0), 'PTT transmits');
check(await until(() => events.slice(txAt()).some(e => e[0] === '#tone' && e[2] === '30' && e[3] === 'BFF1'), 1500),
      'then receives again');
r.end();
if (process.env.TONE_DEBUG) console.log(events.map(e => e.join(' ')).join('\n'));

// what went on the air: each new REG_71 / REG_72 pair, in order
const pairs = [];
let w71 = 0;
for (const e of events)
  if (e[0] === '#tone' && e[2] === '71')
    w71 = parseInt(e[3], 16);
  else if (e[0] === '#tone' && e[2] === '72')
    pairs.push([w71, parseInt(e[3], 16)]);
const sent = pairs.filter(p => p[0] && p[1]).map(p => hex(p[0]) + '+' + hex(p[1]));
const want = [1, 2, 3, 4, 5].map(c => hex(word(DTMF[c][0])) + '+' + hex(word(DTMF[c][1])));
console.log('on the air:', sent.join(' '));
check(JSON.stringify(sent.slice(0, 3)) === JSON.stringify(want.slice(0, 3)), 'the up code 1 2 3 at the start (menu PTT ID on a channel with OFF)');
check(JSON.stringify(sent.slice(3, 5)) === JSON.stringify(want.slice(3, 5)), 'the down code 4 5 after PTT is let go');
const r71 = events.filter(e => e[0] === '#tone' && e[2] === '71').map(e => e[3]);
const i1000 = r71.lastIndexOf(hex(word(1000))), i850 = r71.lastIndexOf(hex(word(850)));
check(i1000 >= 0 && i850 > i1000, 'the roger: 1000 Hz then 850 Hz, after the down code');

// heard locally: the DAC got the same pitches
const dac = events.filter(e => e[0] === '#dac').map(e => `${e[2]}/${e[3]}/${e[4] === '0' ? 'off' : 'on'}`);
console.log('heard:', dac.join(' '));
for (const c of [1, 2, 3, 4, 5])
  check(dac.includes(`${DTMF[c][0]}/${DTMF[c][1]}/on`), `DTMF ${c} heard locally on the DAC`);
check(dac.includes('1000/0/on') && dac.includes('850/0/on') && dac.at(-1).endsWith('/off'), 'the roger heard on the DAC, then the DAC tone off');

// the transmitter is not restarted under a tone: no REG_30 = 0 from the first tone to the end of the roger, and the
// mic is back (0xC1FE) after it
const t = events.filter(e => e[0] === '#tone');
const first = t.findIndex(e => e[2] === '71' && e[3] !== '0000'), last = t.findLastIndex(e => e[2] === '71' && e[3] === hex(word(850)));
const zero = t.slice(first, last + 1).filter(e => e[2] === '30' && e[3] === '0000');
check(first >= 0 && last > first && zero.length === 0, `REG_30 never 0 while tones are sent (${zero.length})`);
const after = t.slice(last + 1).find(e => e[2] === '30');
check(after && (after[3] === 'C1FE' || after[3] === '0000'), `after the roger: REG_30 ${after ? after[3] : 'unchanged'}`);
check(t.slice(first, last + 1).every(e => e[2] !== '30' || ['C3FA', 'C1FE'].includes(e[3])), 'tone mode switched straight between 0xC1FE and 0xC3FA');

console.log(bad ? `FAIL: ${bad}` : 'tone_emu: all passed');
process.exit(bad ? 1 : 0);
