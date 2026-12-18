// Apps in the background and the calling tone, in the built image in the emulator: BITCHAT (built as the page does it) goes on after EXIT, lets
// go of Bluetooth for others, loses the scratch RAM and starts again; a DTMF code opens TEXT.
//   make ufw ...; node tests/bg_emu.mjs   (needs build/site)
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { buildExtra, extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); return ok; };
class Emu extends LineLink {
  constructor(ext) {
    super();
    this.bt = []; this.mark = 0; this.fsk = 0;
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--bt', '--calib', '--ext', ext], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('#bt ')) this.bt.push(+l.slice(4));
      else if (l.startsWith('#mark ')) this.mark = +l.slice(6);
      else if (l.startsWith('#fsk ')) this.fsk++;
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) for (let i = 0; i < 20; i++) await this.cmd('ping'); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 150); }
  async home() { for (let i = 0; i < 5 && !(await this.state()).includes('screen MAIN'); i++) await this.key('EXIT'); }
  async rows() { const out = []; for (const s of (await readConf(this)).sections) out.push(...await readSection(this, s.id)); return out; }
  async set(n, what) { const r = (await this.rows()).find(x => x.name === n), o = await readOptions(this, r); await putSetting(this, r.id, o.indexOf(what)); }
  async is(what, why) { const s = await this.state(); check(s.includes(what), `${why}: ${s}`); }
  say(l) { this.p.stdin.write(l + '\n'); }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}
let r = new Emu(extImage([await buildExtra('bitchat'), await buildExtra('snake'), await buildExtra('btserial'), await buildExtra('subghz'), await buildExtra('text')]));
await r.cmd('ping');
for (const x of await r.rows()) if (x.name === 'WATCH MODE') await putSetting(r, x.id, 1);
for (const c of '145520') await r.key(c);
await r.wait(1700);                         // three decimals finish after a pause
await r.set('A/B HOLD', 'BITCHAT');
await r.set('LAMP PRESS', 'SUB-GHZ');
await r.set('V/M HOLD', 'SNAKE');
const open = async (k, ms, what) => { await r.key(k, ms); await r.wait(400); await r.is('app ' + what, 'open'); };

await open('AB', 900, 'BITCHAT');
check(r.bt.join() === '1', 'Bluetooth on: ' + r.bt);
check(r.mark === 4, 'its sign in the bar: ' + r.mark);
await r.key('1');                        // WRITE, some text, left there
await r.key('EXIT');
await r.home();
await r.wait(2000);
check(r.bt.join() === '1', 'left: Bluetooth still on');
check(r.mark === 4, 'the sign too: ' + r.mark);
await open('VM', 900, 'SNAKE');           // the RAM both share
await r.wait(3000);
await r.home();
check(r.bt.join() === '1', 'on through SNAKE: ' + r.bt);
await open('AB', 900, 'BITCHAT');
check(r.bt.join() === '1', 'opened again: as it was');
await r.home();
await open('LAMP', 70, 'SUB-GHZ');       // takes the scratch RAM
check(r.bt.join() === '1,0', 'SUB-GHZ: Bluetooth off: ' + r.bt);
await r.wait(1000);
await r.home();
await r.wait(1500);
check(r.bt.join() === '1,0,1', 'on again after it: ' + r.bt);
await r.set('LAMP PRESS', 'BT SERIAL');
await open('LAMP', 70, 'BT_SERIAL');
check(r.bt.join() === '1,0,1,0,1', 'BT SERIAL: first off, then its own: ' + r.bt);
await r.home();
await r.wait(800);
check(r.bt.join() === '1,0,1,0,1,0,1', 'and BITCHAT\'s again: ' + r.bt);
await open('AB', 900, 'BITCHAT');
await r.key('9');                        // EXIT ends it
await r.home();
await r.wait(800);
check(r.bt.at(-1) === 0 && r.mark === 0, `9: ended by EXIT: ${r.bt} ${r.mark}`);

// BLUETOOTH in the menu
await r.set('BLUETOOTH', 'ON');
await r.wait(300);
check(r.bt.at(-1) === 1 && r.mark !== 0, `BLUETOOTH ON: ${r.bt} ${r.mark}`);
await r.set('BLUETOOTH', 'OFF');
await r.wait(300);
check(r.bt.at(-1) === 0 && r.mark === 0, `BLUETOOTH OFF: ${r.bt} ${r.mark}`);

// the calling tone
const code = n => { let h = 0; for (const c of n) h = h * 31 + c.charCodeAt(0) & 0xFFFF; return 'D' + String(h % 1000).padStart(3, '0') + 'D'; };
r.say('RX 1');
await r.wait(500);
r.say('DTMF ' + code('SNAKE'));
await r.wait(800);
await r.is('screen MAIN', 'a game\'s code opens nothing');
r.say('DTMF ' + code('TEXT'));
await r.wait(1500);
await r.is('app TEXT', 'TEXT\'s opens it');
r.say('RX 0');
await r.wait(31000);
await r.is('screen MAIN', 'nothing came: closed again');
r.say('RX 1');
await r.wait(500);
r.say('DTMF 12' + code('TEXT'));
await r.wait(1500);
await r.key('UP');
r.say('RX 0');
await r.wait(32000);
await r.is('app TEXT', 'a key: it stays');
r.end();
console.log(bad ? bad + ' FAILED' : 'all ok');
process.exit(bad ? 1 : 0);
