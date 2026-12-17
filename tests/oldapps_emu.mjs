// Every app of the apps repo on the shelf in the built image in the emulator: each one opens from BUTTON MAP onto its
// own screen and leaves on EXIT. Plan section 4.4 ("old apps on the new system"), as close as this
// checkout can get: the apps are built here with the page's toolchain against this system's headers, because their
// released binaries are not in the tree. An app that no longer builds or no longer runs shows up as a FAIL here.
//   node tests/oldapps_emu.mjs            all of them
//   node tests/oldapps_emu.mjs --only NAME  one, by directory name
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdirSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { appCode, appNames, buildExtra, extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const BATCH = 10;                        // ids 30-39: the shelf range BUTTON MAP can always address
mkdirSync('build/tmp', { recursive: true });

class Emu extends LineLink {
  constructor(ext) {
    super();
    this.texts = [];                 // what the radio draws, as --texts prints it
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--texts', '--ble-link', ...(ext ? ['--ext', ext] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (l.startsWith('EXT WRITE OUTSIDE')) check(false, l);
      else if (l.startsWith('#text ')) this.texts.push(l.slice(6).split(' ').slice(2).join(' '));
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async idle(n) { for (let i = 0; i < n; i++) await this.cmd('ping'); }
  async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) await this.idle(30); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 200); }
  async home() { for (let i = 0; i < 5 && !(await this.state()).includes('screen MAIN'); i++) await this.key('EXIT'); }
  async rows() {
    const s = (await readConf(this)).sections.find(x => x.name === 'BUTTON MAP');
    return s ? readSection(this, s.id) : [];
  }
  async set(n, what) {                   // the row n of BUTTON MAP: the app or action called what
    const r = (await this.rows()).find(x => x.name === n), o = await readOptions(this, r);
    const got = await putSetting(this, r.id, o.indexOf(what));
    return got.value === what;
  }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}

const dirs = appNames().sort();
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const pick = only ? dirs.filter(d => d === only || d.toUpperCase() === only.toUpperCase()) : dirs;
if (only && !pick.length) {
  console.log(`FAIL  --only ${only}: no such app (${dirs.length} in the repo)`);
  process.exit(1);
}

// built now, as the page builds them: an app that no longer compiles against this system fails here
const built = [];
for (const d of pick) {
  try {
    built.push({ dir: d, m: await buildExtra(d) });
  } catch (e) {
    check(false, `${d} builds: ${String(e.message).slice(0, 120)}`);
  }
}
console.log(`${built.length} apps built`);

// a batch per external-flash image, ids 30, 31, ... in the range BUTTON MAP can always address
for (let b = 0; b < built.length; b += BATCH) {
  const batch = built.slice(b, b + BATCH).map((x, i) => {
    const data = Buffer.from(x.m.data);
    data[32] = 30 + i;                   // the shelf id (the page picks a free one the same way)
    return { ...x, mod: { data, name: x.m.name, id: 30 + i, ver: x.m.ver } };
  });
  const r = new Emu(extImage(batch.map(x => x.mod), `build/tmp/oldapps_${b / BATCH}.bin`));
  await r.cmd('ping');
  await r.home();
  for (const x of batch) {
    let mapped = false;
    try {
      mapped = await r.set('= PRESS', x.m.name);
    } catch (e) {
      check(false, `${x.m.name}: in BUTTON MAP's list (${String(e.message).slice(0, 80)})`);
    }
    if (!mapped)
      continue;
    r.texts.length = 0;               // the first frame is what the app draws when it opens
    await r.key('EQ');
    let s = await r.state();
    check(s.includes(`app ${x.m.name.replace(/ /g, '_')}`), `${x.m.name} ${x.m.ver >> 8}.${x.m.ver & 255} opens: ${s}`);
    check(r.texts.length > 0, `${x.m.name} draws its first frame (${r.texts.length} lines)`);
    if (/^[ \t]*#[ \t]*define[ \t]+APP_HOME[ \t]+1/m.test(appCode(x.dir))) await r.key('EXIT');   // "SET AS HOME?": no
    await r.key('EXIT');
    s = await r.state();
    check(s.includes('screen MAIN') && !s.includes(' mode '), `${x.m.name} leaves on EXIT: ${s}`);
  }
  r.end();
}

console.log(bad ? `FAIL: ${bad}` : 'oldapps_emu: all passed');
process.exit(bad ? 1 : 0);
