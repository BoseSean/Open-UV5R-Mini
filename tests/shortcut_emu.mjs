// App shortcuts and RADIO_TxPitch in the built image in the emulator: BUTTON MAP lists "TONES PLAY" for an app with
// APP_SHORTCUTS, holding MENU opens it and it transmits two tones, EXIT ends that, and the setting is kept.
// The test app keys, sets the tones, reads the registers back and stops at once: while a transmission is on, the
// emulator moves some 60 s of radio time before it answers a command.
//   node tests/shortcut_emu.mjs
import { buildCode, extImage } from './userbuild.mjs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const FILE = 'build/tmp/short_ext.bin';
mkdirSync('build/tmp', { recursive: true });

class Emu extends LineLink {
  constructor(ext) {
    super();
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--calib', '--texts', ...(ext ? ['--ext', ext] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('EXT WRITE OUTSIDE')) check(false, l);
      else if (l.startsWith('#text ')) (this.text ||= []).push(l.slice(6).replace(/^\d+ \d+ /, ''));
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
  async rows() {
    const s = (await readConf(this)).sections.find(x => x.name === 'BUTTON MAP');
    return s ? readSection(this, s.id) : [];
  }
  async set(n, what) {
    const r = (await this.rows()).find(x => x.name === n), o = await readOptions(this, r);
    const got = await putSetting(this, r.id, o.indexOf(what));
    check(got.value === what, `${n}: ${got.value}`);
  }
  async save(f) { await this.wait(8000); this.p.stdin.write(`EXT ${f}\n`); await this.idle(5); }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}
const at = async (r, what, why) => { const s = await r.state(); check(s.includes(what), `${why}: ${s}`); };
const values = rows => rows.map(x => x.value).join(', ');

const APP = `#include "app/userapp.h"
#include "driver/bk4819.h"
#define APP_NEEDS "RADIO_TxPitch"
#define APP_SHORTCUTS "PLAY,OTHER"
static struct { uint8_t play, done; uint16_t r71, r72, r52; } S __attribute__((section(".ram2.tones")));
static void enter(void) { S.play = (uint8_t)APP_Shortcut(); S.done = 0; S.r71 = S.r72 = S.r52 = 0; }
static AppsResult_t key(KEY_Code_t k) { return k == KEY_ACT_EXIT ? APPS_EXIT : APPS_STAY; }
static AppsResult_t tick(bool full)
{
	char b[32], *o;
	if (full) Clear("TONES", "T");
	if (S.play == 1 && !S.done) {
		APP_OwnSide();
		if (RADIO_StartTx()) {
			(void)RADIO_TxPitch(1000, 1500);
			S.r71 = BK4819_ReadRegister(0x71);
			S.r72 = BK4819_ReadRegister(0x72);
			S.r52 = BK4819_ReadRegister(0x52);
			RADIO_EndTx();
		}
		S.done = 1;
		full = true;
	}
	if (full) {
		o = PutInt(Put(b, "RUN "), S.play);
		o = PutInt(Put(o, " R "), S.r71);
		o = PutInt(Put(o, " "), S.r72);
		Print(0, b, COLOR_TEXT);
	}
	return APPS_STAY;
}
static void leave(void) { }
USER_APP("TONES", enter, key, tick, leave, "EXIT  LEAVE");
`;
const m = await buildCode(APP);
let r = new Emu(extImage([m], FILE));
const reg = async n => (await r.cmd(`bk ${n}`))[0].replace(/^.*=/, '');
await r.cmd('ping');
await r.home();
const row = (await r.rows()).find(x => x.name === 'MENU HOLD'), o = await readOptions(r, row);
check(o.includes('TONES') && o.includes('TONES PLAY') && o.includes('TONES OTHER'), 'the choices: ' + o.filter(x => x.startsWith('TONES')).join(', '));
const ran = async (what, want, why) => {
  r.text = [];
  await r.set('MENU HOLD', what);
  await r.home();
  await r.key('MENU', 900);
  await r.wait(1500);
  await at(r, 'app TONES', why + ': MENU held opens it');
  const got = r.text.filter(x => x.startsWith('RUN ')).at(-1);
  check(got === want, `${why}: ${got}`);
  await r.home();
};
await ran('TONES PLAY', 'RUN 1 R 10324 15487', '1000 and 1500 Hz on the two generators');
check((await reg('71')) === '0000' && (await reg('70')) === '0000', `after the transmission the tones are off: ${await reg('70')} ${await reg('71')}`);
await ran('TONES OTHER', 'RUN 2 R 0 0', 'the second shortcut');
await ran('TONES', 'RUN 0 R 0 0', 'the plain choice');
await r.set('MENU HOLD', 'TONES PLAY');
await r.save(FILE);
r.end();
r = new Emu(FILE);
await r.cmd('ping');
const kept = (await r.rows()).find(x => x.name === 'MENU HOLD').value;
check(kept === 'TONES PLAY', 'kept over power-off: ' + kept);
r.end();
console.log(bad ? bad + ' FAILED' : 'shortcut_emu: all passed');
process.exit(bad ? 1 : 0);
