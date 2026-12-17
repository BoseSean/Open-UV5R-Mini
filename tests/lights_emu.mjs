// The lights feature at run time in the built image (emu/boot_chain.py --serve --pins): a throw-away app drives the
// flashlight, backlight and LEDs through SYS_FEATURE_LIGHT, and FKEY holds both LEDs while # is down. The emulator's
// --pins events are the state of the real driver writes: GPIO port B bits 6 (lamp), 7 (backlight) and 9 (green), and
// P33 PR_OUT bit 0 (red), which IO_LedTx reads, sets and writes back.
//   node tests/lights_emu.mjs
//
// The auto-exit case is the core's backlight timer: the app keeps the light on after the stock 5 s setting has run out
// (so s_light_on is false), then closes itself. LIGHT_Reset must put the backlight back off, not force it on.
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { buildCode, extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };

const TEST_APP = String.raw`
#include <stddef.h>
#include "app/userapp.h"

#define APP_VERSION "1.0"

static const LightFeature_t *s_light;
static bool s_lamp, s_back, s_led, s_auto;
static uint32_t s_auto_until;

static void enter(void)
{
	const LightFeature_t *l = (const LightFeature_t *)SYS_Feature(SYS_FEATURE_LIGHT, LIGHT_FEATURE_REV);
	const uint16_t need = (uint16_t)(offsetof(LightFeature_t, led) + sizeof(l->led));

	s_light = l && l->size >= need ? l : 0;
	s_lamp = s_led = s_auto = false;
	s_back = true;                         /* the core lights it when the app opens */
	s_auto_until = 0;
}

static void leave(void)
{
	if (s_light) {
		s_light->flashlight(false);
		s_light->led(false, false);
	}
}

static AppsResult_t key(KEY_Code_t k)
{
	if (k == KEY_ACT_EXIT)
		return APPS_EXIT;
	if (!s_light)
		return APPS_STAY;
	if (k == KEY_1) {
		s_lamp = !s_lamp;
		s_light->flashlight(s_lamp);
	} else if (k == KEY_2) {
		s_back = !s_back;
		s_light->backlight(s_back);
	} else if (k == KEY_3) {
		s_led = !s_led;
		s_light->led(s_led, s_led);
	} else if (k == KEY_0) {              /* keep the light on while the core's own 5 s timer runs out */
		s_auto = true;
		s_auto_until = gAppsUptimeMs + 6500u;
		s_light->backlight(true);
	}
	return APPS_STAY;
}

static AppsResult_t tick(bool full)
{
	if (full)
		Clear("LIGHTS", "1 2 3 / 0 AUTO");
	if (s_led && s_light)                  /* the core's status tick can write green back */
		s_light->led(true, true);
	if (s_auto && s_light) {
		s_light->backlight(true);
		if ((int32_t)(s_auto_until - gAppsUptimeMs) <= 0)
			return APPS_EXIT;
	}
	return APPS_STAY;
}

USER_APP("LIGHTS", enter, key, tick, leave, "TEST THE LIGHTS");
`;

class Emu extends LineLink {
	constructor(ext) {
		super();
		this.pb = 0;
		this.pr = 0;
		this.pbSeen = this.prSeen = false;
		this.onEvent = e => {
			if (e.startsWith('pb ')) {
				this.pb = parseInt(e.slice(3), 16);
				this.pbSeen = true;
			} else if (e.startsWith('pr ')) {
				this.pr = parseInt(e.slice(3), 16);
				this.prSeen = true;
			}
		};
		this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--pins', '--ext', ext],
			{ stdio: ['pipe', 'pipe', 'inherit'] });
		createInterface({ input: this.p.stdout }).on('line', l => {
			if (l === '.') return;
			if (l.startsWith('EXT WRITE OUTSIDE')) check(false, l);
			else this.gotText(l + '\n');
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
		const conf = await readConf(this);
		let r;
		for (const s of conf.sections) {
			r = (await readSection(this, s.id)).find(x => x.name === n);
			if (r) break;
		}
		const o = await readOptions(this, r);
		const i = o.indexOf(what);
		if (i < 0) throw new Error(`${n} is not one of ${o.join(', ')}`);
		const got = await putSetting(this, r.id, i);
		check(got.value === what, `${n}: ${got.value}`);
	}
	end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}

const fkey = readFileSync('web/examples/fkey.c', 'utf8').replace(/\r/g, '');
const lights = await buildCode(TEST_APP);
const fkeyApp = await buildCode(fkey);
check(lights && lights.name === 'LIGHTS', `the lights test app builds: ${lights ? lights.size + ' bytes' : 'no'}`);
check(fkeyApp && fkeyApp.name === 'FKEY', `FKEY builds: ${fkeyApp ? fkeyApp.size + ' bytes' : 'no'}`);
const ext = extImage([lights, fkeyApp], 'build/tmp/lights_ext.bin');
const r = new Emu(ext);
await r.cmd('ping');
await r.home();
await r.wait(1000);

const bits = { lamp: 1 << 6, back: 1 << 7, green: 1 << 9 };
const red = () => (r.pr & 1) !== 0;
const green = () => (r.pb & bits.green) !== 0;
const back = () => (r.pb & bits.back) !== 0;
const lamp = () => (r.pb & bits.lamp) !== 0;

check(r.pbSeen && back(), `the main screen has the backlight on (PB7, port B ${r.pb.toString(16)})`);
check(!lamp() && !green() && !red(), 'nothing else is lit at the start');

await r.set('= PRESS', 'LIGHTS');
await r.key('EQ');
let s = await r.state();
check(s.includes('screen APP app LIGHTS'), `the test app opens: ${s}`);
check(back() && !lamp() && !green() && !red(), 'on opening: backlight on, lamp and LEDs off');

await r.key('1');
check(lamp(), 'key 1 turns the flashlight on (PB6)');
await r.key('1');
check(!lamp(), 'and off again');

await r.key('2');
check(!back(), 'key 2 turns the backlight off (PB7)');
await r.key('2');
check(back(), 'and on again');

await r.key('3');
check(green() && red(), 'key 3 turns the green (PB9) and red (PR0) LEDs on');
await r.key('3');
check(!green() && !red(), 'and both off');

await r.key('1');
await r.key('3');
await r.key('2');
await r.key('EXIT');
await r.wait(300);
s = await r.state();
check(s.includes('screen MAIN'), `EXIT leaves the app: ${s}`);
check(back() && !lamp() && !green() && !red(), 'teardown: lamp and LEDs off, backlight back on with the core');

// The auto-exit case: the app keeps the light on after the stock timer's 5 s has expired, then closes itself.
await r.set('BACKLIGHT', '5S');
await r.set('= PRESS', 'LIGHTS');
await r.key('EQ');
await r.key('0');
await r.wait(7000);
s = await r.state();
check(s.includes('screen MAIN'), `the app closes itself after the timer: ${s}`);
check(!back(), `teardown after the core's timer ran out leaves the backlight off (port B ${r.pb.toString(16)})`);
await r.key('UP');
check(back(), 'the next key lights it again through the core');

await r.set('= PRESS', 'FKEY');
await r.key('EQ');
s = await r.state();
check(s.includes('screen APP app FKEY'), `FKEY opens: ${s}`);
check(!green() && !red(), 'FKEY starts with both LEDs off');
await r.cmd('key # 900');
await r.wait(350);
check(green() && red(), 'holding F lights both LEDs');
await r.wait(800);
check(!green() && !red(), 'letting F go turns both off');

await r.cmd('key # 900');
await r.wait(350);
check(green() && red(), 'holding F again lights both');
await r.key('EXIT');
await r.wait(300);
s = await r.state();
check(s.includes('screen MAIN'), `EXIT leaves FKEY: ${s}`);
check(!green() && !red(), 'leaving FKEY turns both LEDs off');
check(back(), 'and the backlight is the core\'s again');

r.end();
console.log(bad ? `FAIL: ${bad}` : 'lights_emu: all passed');
process.exit(bad ? 1 : 0);
