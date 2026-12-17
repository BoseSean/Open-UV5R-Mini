// FIND HUB (src/app/findhub.c) in the built image in the emulator: the key over the link, the frame, sent in the background
// 5 s a minute, off for other Bluetooth apps, on/off, and a key found in the external flash at power-on.
//   make ufw ENABLE_APP_FINDHUB=1 ...; node tests/findhub_emu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, writeFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const KEY = '000102030405060708090a0b0c0d0e0f10111213', KEY2 = 'f0e1d2c3b4a5968778695a4b3c2d1e0f00112233';
const frame = k => '0201061916aafe41' + k + '00';

class Emu extends LineLink {
  constructor(ext) {
    super();
    this.adv = []; this.air = false; this.outside = 0; this.sec = 0;
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', ...(ext ? ['--ext', ext] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('#adv ')) { this.adv.push(l.slice(5)); this.air = l !== '#adv off'; }
      else if (l.startsWith('EXT WRITE OUTSIDE')) { this.outside++; console.log(l); }
      else if (l !== '.') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  do(c) { return this.cmd(c, 300000); }
  async state() { return (await this.do('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async idle(n) { for (let i = 0; i < n; i++) await this.do('ping'); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) await this.idle(40); }
  async until(f, ms) { const t = await this.up(); while (!f() && await this.up() - t < ms) await this.idle(20); return f(); }
  async key(k) { await this.do(`key ${k} 70`); await this.idle(50); }
  async home() { for (let i = 0; i < 4 && !(await this.state()).includes('screen MAIN'); i++) await this.key('EXIT'); }
  async open(name, sec) {
    await this.home();
    await this.key('MENU');
    for (let i = 0; i < (sec - this.sec + 7) % 7; i++) await this.key('DOWN');   // the menu remembers its place
    this.sec = sec;
    await this.key('MENU');
    for (let i = 0; i < 24; i++) {
      await this.key('MENU');
      const s = await this.state();
      if (s.includes('app ' + name.replace(' ', '_'))) return check(true, 'open ' + name);
      await this.key('EXIT');
      await this.key('DOWN');
    }
    check(false, 'open ' + name + ': ' + await this.state());
  }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}
const fails = async f => { try { await f(); return false; } catch { return true; } };

let r = new Emu();
await r.do('ping');
await r.wait(15000);
check(!r.adv.length, 'no key: nothing sent');
check(await fails(() => r.do('app key ' + KEY)), 'the key only with the app open');
await r.open('FIND HUB', 4);
check(await fails(() => r.do('app key ' + KEY.slice(1))), 'a short key refused');
check(await fails(() => r.do('app key ' + KEY.slice(1) + 'g')), 'not hex refused');
check(await fails(() => r.do('app on')), 'on without a key refused');
r.adv = [];
await r.do('app key ' + KEY.toUpperCase());
check(await r.until(() => r.air, 3000) && r.adv[0] === '250 ' + frame(KEY), 'sent at once: ' + r.adv[0]);
check(await r.until(() => !r.air, 8000), 'for 5 s');
await r.home();
r.adv = [];
check(await r.until(() => r.air, 62000), 'again a minute later, on the main screen');
check(r.adv.at(-1) === '250 ' + frame(KEY), 'the same frame, with the app\'s RAM free for others');
await r.open('TIMER', 3);
check(await r.until(() => !r.air, 8000), 'off');
check(await r.until(() => r.air, 62000), 'with TIMER open');
await r.open('FIND HUB', 4);
await r.until(() => !r.air, 8000);
// typed on the radio, replaces it
for (const d of KEY2.toUpperCase()) { if (d >= 'A') { await r.key('*'); await r.key(String(d.charCodeAt(0) - 64)); } else await r.key(d); }
await r.key('MENU');
check(await r.until(() => r.air && r.adv.at(-1) === '250 ' + frame(KEY2), 3000), 'a key typed on the radio: ' + r.adv.at(-1));
await r.do('app off');
check(!r.air, 'off');
await r.home();
r.adv = [];
await r.wait(70000);
check(!r.adv.some(x => x !== 'off'), 'off stays off');
await r.open('FIND HUB', 4);
await r.key('MENU');
check(await r.until(() => r.air, 3000), 'MENU: on');
check(!r.outside, 'no write outside the external flash fence');
r.end();

// a radio that has one: made as findhub.c writes it
const k = Buffer.from(KEY, 'hex'), k2 = Buffer.from(KEY2, 'hex');
const place = k => { let s = 0x5A; for (const b of k) s = ((s << 1 | s >> 7) ^ b) & 255; return Buffer.concat([Buffer.from([0xF1]), k, Buffer.from([s])]); };
mkdirSync('build/tmp', { recursive: true });
const ext = Buffer.alloc(0x200000, 255);
place(k).copy(ext, 0x9FD4);
const broken = place(k2); broken[0] = 255; broken.copy(ext, 0x9FEA);   // cut off while written
ext[0x9FD0] = 0xFC;                     // off and on again
writeFileSync('build/tmp/findhub_ext.bin', ext);
r = new Emu('build/tmp/findhub_ext.bin');
await r.do('ping');
check(await r.until(() => r.air, 14000) && r.adv.at(-1) === '250 ' + frame(KEY), 'after power-on: the last good key, by itself');
r.end();
ext[0x9FD0] = 0xFE;
writeFileSync('build/tmp/findhub_ext.bin', ext);
r = new Emu('build/tmp/findhub_ext.bin');
await r.do('ping');
await r.wait(20000);
check(!r.adv.length, 'off is kept over power-off');
r.end();
console.log(bad ? bad + ' FAILED' : 'findhub_emu: all passed');
process.exit(bad ? 1 : 0);
