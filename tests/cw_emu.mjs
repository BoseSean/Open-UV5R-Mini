// MORSE's CW RADIO and the standalone WATERFALL in the built image. Check the APP_RF marker, direct entry, EXIT,
// LOCAL paddle recovery after startup, wired input ownership, and tuning from WATERFALL.
// The monitor runs over modeled Bluetooth so it can observe MORSE while the wired receiver is paused.
// The RF sequence itself is covered by tests/cw_chain_host.py.
//   node tests/cw_emu.mjs   (PI32V2_TOOLS can point to the toolchain's bin directory)
// Needs build/site (the page's toolchain) and the apps checkout (UV5R_APPS or ../UV-5R-Mini-Apps); says so and exits 0
// without either.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { PYTHON, ISA } from './python.mjs';

const APPS = process.env.UV5R_APPS || '../UV-5R-Mini-Apps';
if (!existsSync('build/site') || !existsSync(`${APPS}/morseapp/cw.c`)) {
  console.log('skip: needs build/site and the apps checkout (UV5R_APPS)');
  process.exit(0);
}
const { buildExtra, extImage, sourcesOfApp } = await import('./userbuild.mjs');

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };

class Emu extends LineLink {
  constructor(ext, extra = []) {
    super();
    this.texts = [];
    this.wired = [];
    this.sidetones = 0;
    this.p = spawn(PYTHON,
      ['emu/boot_chain.py', '--isa', ISA, '--serve', '--texts', '--ble-link',
        ...(process.env.PI32V2_TOOLS ? ['--tools', process.env.PI32V2_TOOLS] : []), ...(ext ? ['--ext', ext] : []), ...extra],
      { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('#text ')) this.texts.push(l.slice(6).split(' ').slice(2).join(' '));
      else if (l.startsWith('#uart-out ')) this.wired.push(Buffer.from(l.slice(10), 'hex'));
      else if (l === '#cw-sidetone') this.sidetones++;
      else if (l[0] !== '#' && l !== '.') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  cable(s) { this.p.stdin.write('UART ' + Buffer.from(s).toString('hex') + '\n'); }
  cableText() { return Buffer.concat(this.wired).toString(); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async freq() { return Number(/ freq (\S+)/.exec(await this.state())[1]); }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async idle(n) { for (let i = 0; i < n; i++) await this.cmd('ping'); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) await this.idle(30); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 200); }
  ptt(contact) { this.p.stdin.write('PTT ' + contact + '\n'); }
  async home() { for (let i = 0; i < 5 && !(await this.state()).includes('screen MAIN'); i++) await this.key('EXIT'); }
  async rows() {
    const rows = [];
    for (const s of (await readConf(this)).sections) rows.push(...await readSection(this, s.id));
    return rows;
  }
  async set(n, what) {
    const r = (await this.rows()).find(x => x.name === n), o = await readOptions(this, r);
    const got = await putSetting(this, r.id, o.indexOf(what));
    return got.value === what;
  }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}

async function tuneFromWaterfall(r) {
  check(await r.set('WATCH MODE', 'SINGLE WATCH'), 'read the selected VFO with dual watch off');
  await r.key('EQ');
  check((await r.state()).includes('app WATERFALL'), 'standalone WATERFALL opens');
  const start = await r.freq();
  r.texts.length = 0;
  await r.key('6');
  const marker = Number.parseFloat(r.texts.findLast(t => /^\s*\d+\.\d{4,5}\s*$/.test(t)));
  await r.key('MENU');
  const selected = await r.freq();
  check(selected !== start && Math.abs(selected - marker) < 0.00051,
    `WATERFALL tunes from ${start} to the marker at ${marker} MHz (VFO ${selected})`);
}

const m = await buildExtra('morseapp');
const w = await buildExtra('waterfall');
if (!(m.data[44] === 0x52 && m.data[45] === 0x46 && m.data[46] === 0)) {
  console.log(`FAIL: the header's modes area is ${JSON.stringify([...m.data.subarray(44, 48)])}, not "RF": MODULES_RfAllowed would refuse every grant`);
  process.exit(1);
}
console.log('ok: the app declares APP_RF, the page wrote "RF" into its header');
check(m.id === 8 && w.id === 19, 'MORSE and WATERFALL retain their official app IDs');
const r = new Emu(extImage([m, w]));
const reg = async n => Number.parseInt((await r.cmd(`bk ${n.toString(16)}`))[0].replace(/^.*=/, ''), 16);
try {
  await r.cmd('ping');
  await r.home();
  check(await r.set('= PRESS', m.name), 'MORSE in BUTTON MAP');
  r.cable('!pi');
  await r.idle(5);
  r.texts.length = 0;
  await r.key('EQ');
  await r.wait(400);
  check((await r.state()).includes('app MORSE'), 'MORSE opens');
  if (sourcesOfApp('morseapp').includes('decoder.c')) {
    check(r.texts.some(t => /^CW [AB]$/.test(t)), 'the CW title shows the selected VFO');
    check(r.texts.includes('WAITING FOR CW'), 'the decoder opens with no received text');
    await r.key('5');
    check(r.texts.some(t => t.includes('PTT-A DIT')), '5 shows the paddle assignments');
    await r.key('5');
  } else {
    check(r.texts.some(t => t.includes('CW RADIO')), 'straight into CW RADIO');
    check(r.texts.some(t => t.includes('PTT-A DIT')), 'CW RADIO shows the paddles');
  }
  check(r.texts.some(t => /WPM/.test(t)), 'CW RADIO shows the speed');
  check(r.texts.some(t => t.includes('CW READY')), 'ready, nothing keyed');
  r.wired.length = 0;
  r.cable('!ping\r\n!up ask 1 0 WIRE TEST\r\n');
  await r.idle(10);
  check(!r.cableText() && (await r.state()).includes('app MORSE'), 'wired commands are discarded while MORSE claims the paddles');
  await r.key('EXIT');
  await r.wait(300);
  check((await r.state()).includes('screen MAIN'), 'EXIT leaves MORSE');
  const tx = await reg(0x52);
  check((tx & 0x8000) === 0, `after EXIT the radio is receiving (REG_52 ${tx.toString(16)})`);

  r.cable('ng\r\n');
  await r.idle(5);
  check(!r.cableText(), 'the partial wired command from before MORSE was discarded');
  r.cable('!ping\r\n');
  await r.idle(5);
  check(r.cableText().startsWith('@pong '), 'a fresh wired command gets a reply after EXIT');

  check(await r.set('= PRESS', w.name), 'WATERFALL in BUTTON MAP');
  await r.key('EQ');
  await r.key('EXIT');
  check((await r.state()).includes('screen MAIN'), 'EXIT from WATERFALL returns to MAIN');
  await tuneFromWaterfall(r);
  check((await r.state()).includes('screen MAIN'), 'selecting a marker opens the main VFO, with MORSE installed');
  check(await r.set('= PRESS', m.name), 'MORSE back on =');
  await r.key('EQ');
  await r.wait(400);
  await r.cmd('up ask 1 0 BLE TEST');
  await r.wait(400);
  check((await r.state()).includes('app UPDATE'), 'Bluetooth still takes MORSE to the update approval screen');
} finally {
  r.end();
}

const paddles = new Emu(extImage([m], 'build/tmp/cw-ptt-startup.bin'), ['--ptt-no-pulls']);
try {
  await paddles.cmd('ping');
  await paddles.home();
  check(await paddles.set('= PRESS', m.name), 'MORSE in BUTTON MAP with missing paddle pull-ups');
  paddles.ptt('a');
  await paddles.key('EQ');
  await paddles.key('2');
  check((await paddles.state()).includes('app MORSE'), 'MORSE opens with a paddle held');
  await paddles.wait(1200);
  check(paddles.sidetones === 0, 'a paddle already held at entry stays silent in LOCAL');
  paddles.ptt('-');
  await paddles.wait(1400);
  for (const contact of ['a', 'b']) {
    const before = paddles.sidetones;
    paddles.ptt(contact);
    await paddles.wait(130);
    paddles.ptt('-');
    await paddles.wait(300);
    check(paddles.sidetones > before, 'PTT-' + contact.toUpperCase() + ' gives sidetone after the first release');
  }
} finally {
  paddles.end();
}

console.log(bad ? `FAIL: ${bad}` : 'cw_emu: all passed');
process.exit(bad ? 1 : 0);
