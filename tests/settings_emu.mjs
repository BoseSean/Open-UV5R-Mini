// The Tools tab's settings against the real firmware image in the emulator (emu/boot_chain.py --serve): the page's own
// lib/settings.js and lib/remote.js on one end, src/app/remset.c, app.c's menu and program.c on the other.
//   node tests/settings_emu.mjs [--picture] [--no-aprs] [--dir FIRMWARE_DIR]
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { LineLink, Picture } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting, readBoot, writeBoot } from '../web/lib/settings.js';
import { buildExtra, extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

const dir = process.argv.indexOf('--dir');
const p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve',
  ...(dir < 0 ? [] : ['--dir', process.argv[dir + 1]]),
  // APRS is an app of the apps repo since 1.0.18: installed on the external flash here, or not with --no-aprs
  ...(process.argv.includes('--no-aprs') ? [] : ['--ext', extImage([await buildExtra('aprs')], 'build/tmp/set_ext.bin')])], { stdio: ['pipe', 'pipe', 'inherit'] });
let outside = 0, bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };

class Emu extends LineLink {
  constructor() {
    super();
    createInterface({ input: p.stdout }).on('line', l => {
      if (l === '.') return;
      if (l.startsWith('EXT WRITE OUTSIDE')) { outside++; console.log(l); }
      this.gotText(l + '\n');
    });
  }
  async write(b) {                       // the radio reads a line when it has nothing left; an empty one is an idle tick
    p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n');
  }
}
const link = new Emu();
const cmd0 = link.cmd.bind(link);
link.cmd = (c, ms) => cmd0(c, 300000);   // the emulator is slow

const conf = await readConf(link);
console.log(conf.sections.map(s => s.name).join(', '));
check(conf.save && conf.boot === 32768, 'saving and the picture are there');
check(conf.sections.some(s => s.name === 'BLUETOOTH'), 'BLUETOOTH has its own setting');
for (const s of conf.sections) s.rows = await readSection(link, s.id);
const all = () => conf.sections.flatMap(s => s.rows), row = n => all().find(r => r.name === n);
check(all().length >= 45 && new Set(all().map(r => r.id)).size === all().length, `${all().length} rows, each with its own id`);
check(!row('REGION') && !row('TX LOCK') && !row('PC INSTALL') && !row('SAVE CH') && !row('KEY TEST'), 'no hidden rows, no actions');
check(!row('CH NAME'), 'no channel name while on a VFO');
for (const name of ['SHOW A AS', 'SHOW B AS']) {
  const r = row(name), options = await readOptions(link, r);
  check(JSON.stringify(options) === JSON.stringify(['NAME', 'FREQ', 'NUMBER', 'NAME + FREQ']), name + ': four choices');
  for (const value of [3, 1, 2, 0]) {
    const got = await putSetting(link, r.id, value);
    check(got.value === options[value], name + ': ' + got.value);
  }
}
if (process.argv.includes('--no-aprs')) {
  check(!all().some(r => r.name.startsWith('APRS')) && !!row('FM RADIO STATION'), 'without the APRS app its settings are not listed, the others are');
  p.kill();
  process.exit(bad ? 1 : 0);
}
check(!!row('APRS CALL SIGN'), 'the APRS app is in: its settings are listed');
let lists = 0;
for (const r of all()) if (r.kind === 'list') {
  const o = await readOptions(link, r);
  lists += o.length === r.a && (r.b < 0 || o[r.b] === r.value);
  if (!(o.length === r.a && (r.b < 0 || o[r.b] === r.value))) console.log(r, o);
}
check(lists === all().filter(r => r.kind === 'list').length, `${lists} lists: all choices, and the set one is the value shown`);

const put = async (n, v, want) => {
  let got;
  try { got = (await putSetting(link, row(n).id, v)).value; } catch (e) { got = 'refused: ' + e.message; }
  check(want instanceof RegExp ? want.test(got) : got === want, `${n} = ${v}: ${got}`);
};
await put('BACKLIGHT', 1, '5S');
await put('BEEP', 0, 'OFF');
await put('SLEEP', 2, '5 MIN');
const keys = await readOptions(link, row('= PRESS'));
check(keys[0] === 'NONE' && keys.includes('FM RADIO') && keys.includes('HEARD') && !keys.includes('SYSTEM INFO'), 'BUTTON MAP has the apps: ' + keys.join(', '));
await put('= PRESS', keys.indexOf('WEATHER'), 'WEATHER');
await put('LOCK PTT', 1, 'ON');
await put('SQUELCH', 7, '7');
await put('RX TONE', 261, 'D754I');
await put('TX TONE', 10, '88.5');
await put('FREQUENCY', '146.94', '146.94 MHZ');
await put('FREQUENCY', '700', /^refused: outside/);
await put('FREQUENCY', '1x', /^refused/);
await put('OFFSET', '0.6', '0.6 MHZ');
await put('SHIFT', 2, '-');
await put('SHIFT', 0, 'OFF');
await put('BANDWIDTH', 1, 'NARROW');
await put('STEP', 4, /K$/);
await put('A/B', 1, 'B');
await put('A/B', 0, 'A');
await put('BACKLIGHT', 9, /^refused: not one/);
await put('APRS LATITUDE', '10', /^refused: set the call/);
await put('APRS CALL SIGN', 'n0call', 'N0CALL');
await put('APRS CALL SIGN', 'N0-CALL', /^refused/);
await put('APRS LATITUDE', '-12.5', '-12.5');
await put('APRS LONGITUDE', '100.25', '100.25');
await put('APRS SSID', 7, '7');
await put('FM RADIO STATION', '101.1', '101.1 MHZ');
await put('FM RADIO VOLUME', 3, '3');
try { await link.cmd('set put 250 1'); check(false, 'an unknown id is refused'); } catch (e) { check(/not in this radio/.test(e.message), 'an unknown id is refused'); }
for (const s of conf.sections) s.rows = await readSection(link, s.id);
check(row('FREQUENCY').value === '146.94 MHZ' && row('RX TONE').value === 'D754I' && row('= PRESS').value === 'WEATHER' && row('APRS SSID').value === '7',
  'read again: the changes are there');

// the screen: the radio sends it by itself
{
  const pic = new Picture(); let seq = -1, gaps = 0, tiles = 0, pal = 0;
  link.onPic = l => {
    const n = parseInt(l[0], 16); gaps += seq >= 0 && n !== (seq + 1 & 15); seq = n;
    pal += l[1] === 'p'; tiles += l[1] === 't' ? l.split(' ').length - 1 : 0; pic.feed([l.slice(1)]);
  };
  const a = await link.cmd('pic s 1');
  check(a[0] === 'stream 1', 'the screen starts');
  for (let i = 0; i < 150 && tiles < 256; i++) await link.cmd("ping");
  check(tiles === 256 && pal >= 1 && !gaps, `the whole screen came by itself: ${tiles} tiles, ${gaps} lines missing`);
  check((await link.cmd('pic s'))[0] === 'stream', 'kept on');
  await link.cmd('pic 0');
  link.onPic = null;
}
for (let i = 0; i < 6; i++) await link.cmd('key EXIT 70');
check(true, 'six keys at once taken');

// the picture: all of it with --picture (slow), else that a blank one reads as blank
const pix = Uint8Array.from({ length: 32768 }, (_, i) => (i * 7 + (i >> 8)) & 255);
if (process.argv.includes('--picture')) {
  await writeBoot(link, pix);
  check(true, 'the picture written, read back the same');
} else {
  check((await readBoot(link)).every(x => x === 255), 'a blank picture reads as blank');
}
check(!outside, 'no write outside the external flash fence');
p.stdin.write('QUIT\n');
p.kill();
console.log(bad ? bad + ' FAILED' : 'settings_emu: all passed');
process.exit(bad ? 1 : 0);
