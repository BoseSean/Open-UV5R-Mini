// An app's own transmission in the image (plan section 7): CW BEACON sends through RADIO_StartTx, and EXIT leaves with
// the radio receiving again. Whether it was still sending at the EXIT is not shown here - the message may end first,
// and the remote's state line reports RX while an app sends (see below) - so the system's cleanup on leave, eviction
// and power-off is tests/leave_host.c's; this test shows the app-owned transmission itself in the built image.
//   node tests/leave_emu.mjs
//
// The emulator runs with --calib (a made-up transmit calibration): without it RADIO_StartTx is refused and there is
// nothing to end. What shows the transmission is the chip's transmit set-up, which RADIO_StartTx writes and only a
// transmit does (BK4819 register 0x52, read with the remote's bk command); the remote's state line reports RX even
// while an app sends, so it is used for the screen, not for TX. tests/leave_host.py is the state-level test (the stub
// radio's TX, app_leave, eviction, power-off); this one is the same net in the emulated image.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { buildExtra, extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const FILE = 'build/tmp/leave_ext.bin';
mkdirSync('build/tmp', { recursive: true });

class Emu extends LineLink {
  constructor(ext) {
    super();
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--calib', ...(ext ? ['--ext', ext] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('EXT WRITE OUTSIDE')) check(false, l);
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async idle(n) { for (let i = 0; i < n; i++) await this.cmd('ping'); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) await this.idle(10); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 200); }
  async home() { for (let i = 0; i < 5 && !(await this.state()).includes('screen MAIN'); i++) await this.key('EXIT'); }
  async rows() {
    const s = (await readConf(this)).sections.find(x => x.name === 'BUTTON MAP');
    return s ? readSection(this, s.id) : [];
  }
  async set(n, what) {
    const r = (await this.rows()).find(x => x.name === n), o = await readOptions(this, r);
    const got = await putSetting(this, r.id, o.indexOf(what));
    check(got.value === what, `${n}: ${got.value}`);
  }
  async reg(n) { return (await this.cmd(`bk ${n}`))[0].replace(/^.*=/, ''); }   // bk 52=BFF1 -> BFF1
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}

const m = await buildExtra('cwbeacon');
check(m && m.name === 'CW BEACON', `CW BEACON builds: ${m ? m.size + ' bytes' : 'no'}`);
const r = new Emu(extImage([m], FILE));
await r.cmd('ping');
await r.home();
await r.wait(1100);
check((await r.reg('52')) === '0000', 'the chip is not set up to transmit before any app opens');

await r.set('= PRESS', 'CW BEACON');
await r.key('EQ');
let s = await r.state();
check(s.includes('screen APP app CW_BEACON'), `CW BEACON opens: ${s}`);

await r.key('1');                     // CW BEACON: 1 starts sending, which is RADIO_StartTx
check((await r.reg('52')) === '028F', 'the app put the chip in transmit (register 0x52)');

await r.key('EXIT');                  // pressed while it is sending
s = await r.state();
check(s.includes('screen MAIN'), `EXIT leaves the app: ${s}`);
check(s.includes(' RX ') && !s.includes(' TX '), `the radio is receiving again: ${s}`);
r.end();

console.log(bad ? `FAIL: ${bad}` : 'leave_emu: all passed');
process.exit(bad ? 1 : 0);
