// The serial session in the built image in the emulator: SERIAL (web/examples/serial.c, built as the page builds it)
// put on the shelf, opened with the = key, and what comes down the cable. The emulator's UART is its stdin and stdout,
// so a line typed there is bytes on the cable, and what the app writes comes back out.
//   node tests/serial_emu.mjs
//
// While a session is open the app sees every cable byte, including a debug build's monitor commands: so the test presses
// keys with the emulator's own KEY line (which is not a cable byte) and reads what the radio draws, with no monitor
// traffic on the link. The last case is the one the plan asks of a session: programming comes first. The CHIRP hello
// ("PROGRAMCOLORPROU") over a session that is open and idle starts the programming path, which draws PROGRAMMING and
// takes the app away.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, readFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { buildCode, extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const FILE = 'build/tmp/serial_ext.bin';
mkdirSync('build/tmp', { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Emu extends LineLink {
  constructor(ext) {
    super();
    this.texts = [];                 // what the radio draws, as --texts prints it: '#text y x TEXT'
    this.out = [];                   // what came out of the cable, as lines
    this.rawOut = 0;                 // and every byte of it, lines or not (a programming reply is not text)
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--texts', ...(ext ? ['--ext', ext] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('EXT WRITE OUTSIDE')) check(false, l);
      else if (l.startsWith('#text ')) this.texts.push(l.slice(6).split(' ').slice(2).join(' '));
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
      if (l !== '.' && l[0] !== '#' && l[0] !== '@' && l) this.out.push(l);
    });
    this.p.stdout.on('data', b => { this.rawOut += b.length; });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  raw(line) { this.p.stdin.write(line + '\n'); }   // the emulator's own: a cable byte, or a key it holds (KEY n)
  cmd(c) { return super.cmd(c, 5000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) await sleep(50); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await sleep(ms + 150); }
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
  press(k) { this.raw(`KEY ${k}`); }         // a key of the radio's own, not a cable byte
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}
const last = (r, re) => r.texts.filter(t => re.test(t)).pop();
// waits for the radio to draw a line that matches; answers with that line or undefined. No monitor traffic: the
// session is open, and every byte of it would be the app's.
async function drawn(r, re, why, ms = 8000) {
  const t = Date.now();
  for (;;) {
    const l = last(r, re);
    if (l) return l;
    if (Date.now() - t > ms) break;
    await sleep(30);
    r.raw('');                           // an empty line: the emulator's UART takes no byte, and it ticks on
  }
  check(false, `${why}: not drawn (${r.texts.slice(-6).join(' | ')})`);
  return undefined;
}
const num = (re, s) => s === undefined ? undefined : Number(re.exec(s)[1]);

// the example, built with the page's toolchain, on the shelf
const m = await buildCode(readFileSync('web/examples/serial.c', 'utf8').replace(/\r/g, ''));
check(m && m.name === 'SERIAL' && m.id >= 30, `SERIAL builds: ${m ? m.size + ' bytes' : 'no'}`);
const ext = extImage([m], FILE);

const r = new Emu(ext);
await r.cmd('ping');
await r.home();

// open it with the = key (BUTTON MAP)
await r.set('= PRESS', 'SERIAL');
await r.key('EQ');
check((await drawn(r, /^SERIAL$/, 'the title')) === 'SERIAL', 'SERIAL draws its title');
const g0 = num(/^GOT (\d+) {2}SENT 0$/, await drawn(r, /^GOT \d+ {2}SENT 0$/, 'the session is open'));
check(g0 !== undefined, 'the session is open: GOT n, SENT 0');
check((await drawn(r, /^MENU SENDS$/, 'the hint line')) === 'MENU SENDS', 'and it claimed the cable (MENU SENDS, not BUSY OR TAKEN)');

// a line typed into the emulator is bytes on the cable: the app reads them, and only the printable ones become text
for (let i = 0; i < 10; i++) { await sleep(50); r.raw(''); }   // let it tick past the opening
r.raw('AB');
check((await drawn(r, new RegExp(`^GOT ${g0 + 4} {2}SENT 0$`), 'the bytes from the cable')) !== undefined,
      'four bytes came down the cable ("AB" and the CRLF after it) and the app read them');
check((await drawn(r, /^AB$/, 'the text')) === 'AB', 'the printable ones are drawn as text');

// MENU writes back over the same cable
r.press(5);                             // KEY_MENU
check((await drawn(r, new RegExp(`^GOT ${g0 + 4} {2}SENT 10$`), 'what it sent')) !== undefined,
      'MENU sent a line: SENT 10');
check(r.out.includes('SERIAL OK'), `the line came out of the cable: ${JSON.stringify(r.out.slice(-3))}`);

// EXIT hands the cable back and leaves
r.press(8);                             // KEY_EXIT
for (let i = 0; i < 12; i++) { await sleep(50); r.raw(''); }
await sleep(300);
check((await r.state()).includes('screen MAIN'), 'EXIT leaves SERIAL');
const n = r.texts.length;
for (let i = 0; i < 8; i++) { await sleep(40); r.raw(''); }
check(!r.texts.slice(n).some(t => /^GOT /.test(t)), 'and the app is gone: it draws nothing more');

// programming comes first: a session open and idle does not keep the CHIRP hello from the programming path
await r.set('= PRESS', 'SERIAL');
await r.key('EQ');
check((await drawn(r, /^SERIAL$/, 'SERIAL opens again')) === 'SERIAL', 'SERIAL opens again');
await drawn(r, /^GOT \d+ {2}SENT 0$/, 'a fresh session');
r.raw('PROGRAMCOLORPROU');
check((await drawn(r, /^PROGRAMMING$/, 'the programming screen')) !== undefined,
      'the CHIRP hello over an open session starts programming: the radio says PROGRAMMING');
// and the programming path goes on over the same link: an F is answered (one ack byte and 16 bytes of band limits).
const was = r.rawOut;
r.raw('F');
let answered = false;
for (let i = 0; i < 60 && !answered; i++) { await sleep(50); answered = r.rawOut - was >= 2; }
check(answered, 'the programming session gets bytes after the hello, and answers them (the app had the session, with bytes read and a line sent)');
await sleep(300);
check(!last(r, /^GOT /) || r.texts.lastIndexOf('PROGRAMMING') > r.texts.lastIndexOf(last(r, /^GOT /)),
      'the app is not drawing any more: programming took the link');

r.end();
console.log(bad ? `FAIL: ${bad}` : 'serial_emu: all passed');
process.exit(bad ? 1 : 0);
