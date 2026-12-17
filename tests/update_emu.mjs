// Apps put into the running firmware image in the emulator (emu/boot_chain.py --serve): the page's own lib/updater.js on
// one end, the compiled updater and the modelled flash on the other. Small apps (which share a flash sector) and a big one.
//   node tests/update_emu.mjs
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { LineLink } from '../web/lib/remote.js';
import { radioInfo, askRadio, waitMenu, install } from '../web/lib/updater.js';
import { modulesOf, crc32 } from '../web/lib/patch.js';
import { PYTHON, ISA } from './python.mjs';

const p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve'], { stdio: ['pipe', 'pipe', 'inherit'] });
let bad = 0, ended = false;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
p.on('exit', () => { ended = true; });

class Emu extends LineLink {
  constructor() {
    super();
    createInterface({ input: p.stdout }).on('line', l => { if (l !== '.') this.gotText(l + '\n'); });
  }
  async write(b) {
    const t = new TextDecoder().decode(b).replace(/\r\n/, '\n');
    p.stdin.write(t + '\n\n' + (t.startsWith('!up state') ? 'KEY 5\n' + '\n'.repeat(30) : ''));
  }
}
const link = new Emu();
const cmd0 = link.cmd.bind(link);
link.cmd = c => cmd0(c, 300000);

const image = new Uint8Array(readFileSync('build/fw/firmware.bin'));
const want = ['HEARD', 'SYSTEM INFO'];   // the system's own apps (SPECTRUM, APRS and the others are apps of the apps repo since 1.0.18)
const mods = modulesOf(image).filter(m => want.includes(m.name)).map(m => {
  const data = m.data.slice();
  data[data.length - 1] ^= 0x55;
  return { ...m, data, crc: crc32(data) };
});
const have = await radioInfo(link);
check(have.mods.length >= 3 && have.mods.every(m => m.ver), `${have.mods.length} apps, each with a version`);
const seen = await link.cmd('up look');
check(seen[0]?.startsWith('flash id=') && seen.filter(l => l.startsWith('try ')).length === 2 && !seen.some(l => /^(diff|unit)/.test(l)), 'look: the flash and the memory window agree: ' + seen.join('; '));
// the menu on the radio: the version under OPEN, EXIT held asks, only the radio's own MENU deletes, no restart
let menu = '';
link.onEvent = e => { if (e.startsWith('menu ')) menu = e.slice(5); };
const idle = async n => { for (let i = 0; i < n; i++) await link.cmd('ping'); };
const key = async (k, ms = 70) => { await link.cmd(`key ${k} ${ms}`); await idle(ms > 100 ? 160 : 40); };
await key('MENU');
await key('MENU');
for (let i = 0; i < 2; i++) await key('DOWN');
check(menu.split('|')[0] !== '' && !/^\d+$/.test(menu.split('|')[0]), 'RX TONE shows its value: ' + menu);
await key('EXIT');
for (let i = 0; i < 3; i++) await key('DOWN');
await key('MENU');
check(menu === 'OPEN|V2.1', 'FM RADIO, an app module since 1.0.22: its own version: ' + menu);
await key('EXIT', 800);
check(/DELETE/.test(menu), 'EXIT held on it asks first: ' + menu);
await key('EXIT');
await key('DOWN');
check(/^OPEN\|V1\.\d+$/.test(menu), 'an app: ' + menu);
await key('EXIT', 800);
check(menu === 'DELETE?|MENU YES   EXIT NO', 'EXIT held: ' + menu);
await key('EXIT');
check(/^OPEN\|V1\.\d+$/.test(menu), 'EXIT: kept: ' + menu);
await key('EXIT', 800);
await key('MENU');
check(menu.startsWith('PRESS IT ON THE RADIO'), 'MENU from the PC does not count');
check((await radioInfo(link)).mods.length === have.mods.length, 'still there');
await key('EXIT', 800);
p.stdin.write('KEY 5\n');
await idle(80);
check(menu.startsWith('DELETED'), 'MENU on the radio: ' + menu);
const left = (await radioInfo(link)).mods;
check(left.length === have.mods.length - 1, `gone without a restart: ${have.mods.filter(m => !left.some(x => x.at === m.at)).map(m => m.name)}`);
await key('EXIT');
check(!menu.startsWith('OPEN'), 'a short EXIT goes back');
await key('EXIT');

await askRadio(link, false, mods.length, 'TEST', ['One line of what is new']);
check(await waitMenu(link) === 'go', 'MENU on the radio');
const line = link.cmd;
link.cmd = async c => { if (c === 'up done') return []; return line(c); };      // look before the restart
await install(link, have, null, { system: false, mods, log: t => console.log('  ' + t) });
link.cmd = line;
const now = await radioInfo(link);
for (const m of mods) check(now.mods.find(x => x.at === m.at)?.crc === m.crc, `${m.name} is the new one in the flash`);
for (const x of left) if (!want.includes(x.name) && now.mods.find(y => y.at === x.at)?.crc !== x.crc) check(false, x.name + ' changed');
// delete one, as the radio still can (the page no longer offers it for the system's own)
await askRadio(link, false, 1, 'DELETE APPS', ['HEARD']);
check(await waitMenu(link) === 'go', 'MENU for deleting');
link.cmd = async c => { if (c === 'up done') return []; return line(c); };
const gone = now.mods.filter(m => m.name === 'HEARD');
await install(link, now, null, { system: false, mods: [], removes: gone, log: t => console.log('  ' + t) });
link.cmd = line;
const end = await radioInfo(link);
check(gone.length === 1 && end.mods.length === now.mods.length - 1 && !end.mods.some(m => gone.some(g => g.at === m.at)), 'deleted: gone from the list');
check(end.mods.every(m => now.mods.find(x => x.at === m.at)?.crc === m.crc), 'every other app is as it was');
p.stdin.write('QUIT\n');
p.kill();
console.log(bad ? bad + ' FAILED' : 'update_emu: all passed');
process.exit(bad ? 1 : 0);
