// WATCH MODE in the built image in the emulator: SINGLE VFO draws one side, A/B switches it, dual watch brings both
// back, and the choice is kept over power-off. The screens are written to build/ui/watch_*.hex.
//   node tests/watch_emu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync, writeFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, putSetting } from '../web/lib/settings.js';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const FILE = 'build/tmp/watch_ext.bin';
mkdirSync('build/tmp', { recursive: true });
mkdirSync('build/ui', { recursive: true });

class Emu extends LineLink {
  constructor(ext) {
    super();
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--lcd', ...(ext ? ['--ext', ext] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('EXT WRITE OUTSIDE')) check(false, l);
      else if (l.startsWith('#lcd ')) { const x = l.split(' ')[2]; if (x !== 'same') this.lcd = x; }
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async idle(n) { for (let i = 0; i < n; i++) await this.cmd('ping'); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) await this.idle(10); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 300); }
  async row() {
    for (const s of (await readConf(this)).sections) for (const x of await readSection(this, s.id)) if (x.name === 'WATCH MODE') return x;
  }
  async mode(k) { return (await putSetting(this, (await this.row()).id, k)).value; }
  // the panels' rows only: the status bar and the bottom line change by themselves
  async shot(name) {
    await this.wait(600);
    this.lcd = undefined;
    this.p.stdin.write('LCD\n');
    await this.idle(3);
    if (this.lcd) { this.last = this.lcd; }
    writeFileSync(`build/ui/watch_${name}.hex`, this.last);
    return this.last.slice(13 * 128 * 4, 112 * 128 * 4);
  }
  async save(f) { await this.wait(8000); this.p.stdin.write(`EXT ${f}\n`); await this.idle(5); }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}

const r = new Emu();
await r.cmd('ping');
check(await r.mode(1) === 'SINGLE WATCH', 'SINGLE WATCH');
const both = await r.shot('both');
check(await r.mode(0) === 'SINGLE VFO', 'SINGLE VFO');
const oneA = await r.shot('one_a');
check(oneA !== both, 'one side is drawn differently');
await r.key('AB');
const oneB = await r.shot('one_b');
check(oneB !== oneA, 'A/B shows the other side');
await r.key('AB');
check(await r.shot('one_a2') === oneA, 'A/B back: the first side again');
check(await r.mode(2) === 'DUAL WATCH', 'DUAL WATCH');
check(await r.shot('dual') === both, 'dual watch shows both sides');
check(await r.mode(0) === 'SINGLE VFO', 'SINGLE VFO again');
await r.save(FILE);
r.end();

const t = new Emu(FILE);
await t.cmd('ping');
check((await t.row()).value === 'SINGLE VFO', 'kept over power-off');
check(await t.shot('restart') === oneA, 'and the screen shows one side');
t.end();
// dual watch and squelch 0 (issue 89): the side with its squelch open is not left
const d = new Emu();
await d.cmd('ping');
await d.key('AB');
for (const k of '446000') await d.key(k);
await d.key('MENU');
await d.wait(3000);
await d.key('AB');
await d.mode(2);
const squelch = async v => {
  for (const x of (await readConf(d)).sections) for (const row of await readSection(d, x.id)) if (row.name === 'SQUELCH') await putSetting(d, row.id, v);
  await d.wait(3000);
  const seen = new Set();
  for (let i = 0; i < 30; i++) { await d.wait(100); seen.add(/freq (\S+)/.exec(await d.state())[1]); }
  return seen.size;
};
check(await squelch(3) === 2, 'dual watch looks at both sides');
check(await squelch(0) === 1, 'at squelch 0 it stays on the side in use');
check(await squelch(3) === 2, 'and looks again with the squelch raised');
await d.key('AB');
await squelch(0);                            // B's own
await d.key('AB');
check(await squelch(3) === 1, 'the other side at squelch 0 is not jumped to');
d.end();

console.log(bad ? `watch_emu: ${bad} failed` : 'watch_emu: all passed');
process.exit(bad ? 1 : 0);
