// A call while an app is open, and TIMER in the background, in the built image in the emulator (emu/boot_chain.py
// --serve: "RX 1" opens the BK4819's squelch, "#bar" lines say what the top bar shows).
//   node tests/call_emu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { buildExtra, extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

// TIMER and SPECTRUM are apps of the apps repo since 1.0.18: on the external flash here
const EXT = extImage([await buildExtra('timer'), await buildExtra('spectrum')], 'build/tmp/call_ext.bin');
const p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--ext', EXT], { stdio: ['pipe', 'pipe', 'inherit'] });
let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
let bars = [], call = '', text = '', timer = 0, strength = 0, gone = 0;
class Emu extends LineLink {
  constructor() {
    super();
    createInterface({ input: p.stdout }).on('line', l => {
      if (l.startsWith('#bar ')) {
        const was = call;
        [call, text, timer, strength] = l.slice(5).split('|');
        bars.push(l.slice(5));
        if (was && !call) gone++;
      } else if (l !== '.') this.gotText(l + '\n');
    });
  }
  async write(b) { p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
}
const link = new Emu();
const cmd0 = link.cmd.bind(link);
link.cmd = c => cmd0(c, 300000);
const state = async () => (await link.cmd('state'))[0];
const up = async () => Number(/up_ms (\d+)/.exec(await state())[1]);
const idle = async n => { for (let i = 0; i < n; i++) await link.cmd('ping'); };
const wait = async ms => { const t = await up(); while (await up() - t < ms) await idle(40); };
const until = async (f, ms) => { const t = await up(); while (!f() && await up() - t < ms) await idle(15); return f(); };
const key = async (k, ms = 70) => { await link.cmd(`key ${k} ${ms}`); await idle(50); };
const rx = async on => { p.stdin.write(`RX ${on}\n`); await idle(5); };
const home = async () => { for (let i = 0; i < 4 && !(await state()).includes('screen MAIN'); i++) await key('EXIT'); };
const open = async name => {                 // by the flashlight key (BUTTON MAP), as the apps' places in the menu vary
  const conf = await readConf(link);
  for (const sec of conf.sections) {
    const r = (await readSection(link, sec.id)).find(x => x.name === 'LAMP PRESS');
    if (r) { await putSetting(link, r.id, (await readOptions(link, r)).indexOf(name)); break; }
  }
  await home();
  await key('LAMP');
  const s = await state();
  check(s.includes('app ' + name.replace(/ /g, '_')), 'open ' + name + ': ' + s);
};

await link.cmd('ping');
await open('TIMER');
// the stopwatch goes on with the app closed, taking turns with the battery
await key('MENU');
await home();
check((await state()).includes('screen MAIN'), 'TIMER left');
bars = [];
await wait(9000);
check(bars.some(b => /^\|\d:\d\d\|(?!0$|0\|)/.test(b)), 'the time in the battery\'s place: ' + bars.slice(-3).join('  '));
check(bars.some(b => /^\|[^|]*\|0\|/.test(b)), 'the battery between');
// a call over it
await open('TIMER');
await key('MENU');
await rx(1);
check(await until(() => call, 2000), 'a call: ' + call);
check(/^A: \d+\.\d+$/.test(call), 'side and frequency');
check((await state()).includes('app TIMER'), 'the app stays');
await key('5');
check((await state()).includes('app TIMER') && !!call, 'a key goes to the app');
await rx(0);
await wait(3000);
check(!!call, 'still there 3 s after');
check(await until(() => !call, 4000), 'gone 5 s after');
await home();
// one that has the receiver: waits, then goes on
await open('SPECTRUM');
await rx(1);
check(await until(() => call, 9000), 'SPECTRUM, a call: ' + call);
check((await state()).includes('app SPECTRUM'), 'SPECTRUM stays');
await rx(0);
await wait(9000);
check(!call && (await state()).includes('app SPECTRUM'), 'SPECTRUM goes on');
await rx(1);
check(await until(() => call, 9000), 'the next call');
await key('EXIT');
check(!(await state()).includes('app '), 'EXIT during it closes the app: ' + await state());
await rx(0);
await home();
check((await state()).includes('screen MAIN'), 'main screen');
// FM RADIO: the BK4819 listens all the time
await open('FM RADIO');
await wait(3000);
check(!call && (await state()).includes('app FM_RADIO'), 'FM RADIO, no signal: stays, no call: ' + await state());
{
  const t = await up();
  await rx(1);
  check(await until(() => call, 2000), 'FM RADIO, a call: ' + call);
  console.log('      after ' + (await up() - t) + ' ms');
}
check((await state()).includes('app FM_RADIO'), 'FM RADIO waits');
await rx(0);
await wait(9000);
check(!call && (await state()).includes('app FM_RADIO'), 'FM RADIO goes on');
await home();
p.stdin.write('QUIT\n');
p.kill();
console.log(bad ? bad + ' FAILED' : 'call_emu: all passed');
process.exit(bad ? 1 : 0);
