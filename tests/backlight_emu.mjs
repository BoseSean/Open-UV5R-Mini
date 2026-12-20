// BACKLIGHT's times in the built image (emu/boot_chain.py --serve --pins): stock's 5S still goes off after 5 s, and
// the longer ones (30S, 1M) keep the screen lit that long after the last key. --pins reports port B; bit 7 is the
// backlight (PB7), as tests/lights_emu.mjs reads it.
//   node tests/backlight_emu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };

class Emu extends LineLink {
	constructor(ext) {
		super();
		this.pb = 0;
		this.onEvent = e => { if (e.startsWith('pb ')) this.pb = parseInt(e.slice(3), 16); };
		this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--pins', '--ext', ext],
			{ stdio: ['pipe', 'pipe', 'inherit'] });
		createInterface({ input: this.p.stdout }).on('line', l => { if (l !== '.') this.gotText(l + '\n'); });
	}
	async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
	cmd(c) { return super.cmd(c, 300000); }
	async state() { return (await this.cmd('state'))[0]; }
	async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
	async idle(n) { for (let i = 0; i < n; i++) await this.cmd('ping'); }
	async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) await this.idle(10); }
	async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 200); }
	async home() { for (let i = 0; i < 5 && !(await this.state()).includes('screen MAIN'); i++) await this.key('EXIT'); }
	async set(n, what) {
		for (const s of (await readConf(this)).sections) {
			const r = (await readSection(this, s.id)).find(x => x.name === n);
			if (!r) continue;
			const o = await readOptions(this, r), i = o.indexOf(what);
			if (i < 0) throw new Error(`${n} is not one of ${o.join(', ')}`);
			return (await putSetting(this, r.id, i)).value;
		}
	}
	end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}

const r = new Emu(extImage([], 'build/tmp/backlight_ext.bin'));
await r.cmd('ping');
await r.home();
await r.wait(1000);
const back = () => (r.pb & 1 << 7) !== 0;

// lit by EXIT, then on until the time is up and off a little after it (the fade takes 3/4 s)
async function times(name, onAt, offAt) {
	check(await r.set('BACKLIGHT', name) === name, `BACKLIGHT ${name}`);
	await r.key('EXIT');
	check(back(), `${name}: a key lights the screen`);
	await r.wait(onAt);
	check(back(), `${name}: still lit ${onAt / 1000} s after the key`);
	if (offAt) {
		await r.wait(offAt - onAt);
		check(!back(), `${name}: off ${offAt / 1000} s after the key`);
	}
}

await times('5S', 4000, 6500);
await times('30S', 28000, 31500);
await times('1M', 35000, 0);          // longer than 30S
await r.key('EXIT');
check(back(), 'the next key lights it again');

r.end();
console.log(bad ? `FAIL: ${bad}` : 'backlight_emu: all passed');
process.exit(bad ? 1 : 0);
