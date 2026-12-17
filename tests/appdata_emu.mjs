// An app's own bytes (app/appdata.c, src/module/shelf.c) in the built image in the emulator: the KEYS example is put on
// the shelf, opened, left (which saves its count), and the external flash is read: a record in the app's two sectors,
// under its key. The image is then restarted with that flash and the app opened again: it loads the count, and its
// next leave writes the second record (sequence 2, value 2). Last, the app is removed and its sectors are blank again.
//   node tests/appdata_emu.mjs [--large]   (needs build/site and ../pi32v2-isa)
// --large exercises the full 4076-byte record through the compiled feature table.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { LineLink } from '../web/lib/remote.js';
import { radioInfo, askRadio, waitMenu, install } from '../web/lib/updater.js';
import { forShelf } from '../web/lib/userapp.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { buildCode } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

const large = process.argv.includes('--large');
const RECORD_LEN = large ? 4076 : 4;
let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); return ok; };

class Emu extends LineLink {
  constructor(ext) {
    super();
    this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--calib', ...(ext ? ['--ext', ext] : [])], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.p.stdout }).on('line', l => {
      if (/OUTSIDE/.test(l)) check(false, l);
      else if (l !== '.' && l[0] !== '#') this.gotText(l + '\n');
    });
  }
  async write(b) { const t = new TextDecoder().decode(b).replace(/\r\n/, '\n'); this.p.stdin.write(t + '\n\n' + (t.startsWith('!up state') ? 'KEY 5\n' + '\n'.repeat(30) : '')); }
  cmd(c) { return super.cmd(c, 300000); }
  async state() { return (await this.cmd('state'))[0]; }
  async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
  async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); for (let i = 0; i < 30; i++) await this.cmd('ping'); }
  async rows() { const out = []; for (const s of (await readConf(this)).sections) out.push(...await readSection(this, s.id)); return out; }
  async set(n, what) {
    const r = (await this.rows()).find(x => x.name === n), o = await readOptions(this, r);
    check(o.includes(what), `${n} offers ${what}`);
    await putSetting(this, r.id, o.indexOf(what));
  }
  async dump(file) { this.p.stdin.write(`EXT ${file}\n`); await this.cmd('ping'); }
  end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}

// the shelf's head for an app, then its record: the two sectors after its image
function recordOf(file, name) {
  const f = readFileSync(file);
  for (let s = 1; s * 0x1000 < 0x100000; s++) {
    const at = 0x100000 + s * 0x1000;
    if (f.toString('latin1', at, at + 4) !== 'XAP1') continue;
    const head = f.toString('latin1', at + 24, at + 24 + name.length);
    if (head !== name) continue;
    const sectors = f[at + 14];
    let best = null;
    for (let i = 0; i < 2; i++) {                    // the two sectors after the image
      const d = at + (sectors - 2 + i) * 0x1000;
      const DATA_HEAD = 20;   // magic, seq, key, crc, len, spare (app/appdata.c)
      const magic = f.readUInt32LE(d), seq = f.readUInt32LE(d + 4), key = f.readUInt32LE(d + 8);
      const crc = f.readUInt32LE(d + 12), len = f.readUInt16LE(d + 16);
      let sum = 0xFFFFFFFF;
      for (let k = 0; k < len; k++) {
        sum ^= f[d + DATA_HEAD + k];
        for (let j = 0; j < 8; j++) sum = (sum >>> 1) ^ (0xEDB88320 & -(sum & 1));
      }
      const good = magic === 0x31414441 && len > 0 && len <= RECORD_LEN && (sum ^ 0xFFFFFFFF) >>> 0 === crc;
      if (good && (!best || seq > best.seq))
        best = { at, sectors, d, magic, seq, key, len, crc, value: f.readUInt32LE(d + DATA_HEAD), good };
    }
    return best;
  }
  return null;
}

const code = large ? `
#include "app/userapp.h"
#include "app/scratch.h"
static const StorageFeature_t *store;
static uint8_t *data;
static void enter(void) {
 uint32_t len, count = 0;
 data = SCRATCH_Get(&len);
 store = SYS_Feature(SYS_FEATURE_STORE, 2);
 if(!store || store->size < sizeof *store || store->capacity() != 4076 || len < 4076) {store=0;return;}
 if(store->load(0x4B455953, data, 4076)==4076) {
  memcpy(&count,data,4);
  for(unsigned i=4;i<4076;i++)if(data[i]!=(uint8_t)(i*7u)){store=0;return;}
 }
 count++; memcpy(data,&count,4);
 for(unsigned i=4;i<4076;i++)data[i]=(uint8_t)(i*7u);
}
static void leave(void) {if(store)store->save(0x4B455953,data,4076);}
static AppsResult_t key(KEY_Code_t k) {return k==KEY_ACT_EXIT?APPS_EXIT:APPS_STAY;}
static AppsResult_t tick(bool full) {if(full)Clear("KEYS",store?"LARGE":"NO STORE");return APPS_STAY;}
USER_APP_FULL("KEYS",enter,key,tick,leave,false,false,"EXIT",0);
` : readFileSync('web/examples/keys.c', 'utf8');
const b = await buildCode(code);
check(b && b.name === 'KEYS', 'KEYS builds with the page\'s toolchain: ' + (b && b.size + ' bytes'));
const KEY = 0x4B455953;

async function send(r, have, mods, removes = []) {
  await askRadio(r, false, mods.length + removes.length, 'TEST', []);
  check(await waitMenu(r) === 'go', 'MENU on the radio');
  const line = r.cmd.bind(r);
  r.cmd = async c => c === 'up done' ? [] : line(c);
  await install(r, have, null, { system: false, mods, removes });
  r.cmd = line;
  await r.dump('build/tmp/appdata_ext.bin');
  r.end();
  r = new Emu('build/tmp/appdata_ext.bin');
  return [r, await radioInfo(r)];
}

async function openKeys(r) {
  await r.set('LAMP PRESS', 'KEYS');
  await r.key('LAMP');
  await r.cmd('ping');
  check((await r.state()).includes('app KEYS'), 'KEYS opens: ' + await r.state());
  await r.key('EXIT');
  await r.cmd('ping');
  check((await r.state()).includes('screen MAIN') || (await r.state()).includes('screen MENU'), 'EXIT leaves');
}

let r = new Emu();
let have = await radioInfo(r);
const m = forShelf(b.data, have, b.name, code);
check(m && m.name === 'KEYS', 'KEYS is for the shelf');
[r, have] = await send(r, have, [m]);
check(have.ext.map(x => x.name).join() === 'KEYS', 'KEYS is on the shelf after a restart: ' + JSON.stringify(have.ext.map(x => [x.name, x.sectors])));
check(have.ext[0].sectors === Math.ceil((b.size + 256) / 0x1000) + 2,
  'with its two data sectors: ' + have.ext[0].sectors);
await openKeys(r);
await r.dump('build/tmp/appdata_1.bin');
let rec = recordOf('build/tmp/appdata_1.bin', 'KEYS');
check(rec && rec.magic === 0x31414441 && rec.seq === 1 && rec.key === KEY && rec.len === RECORD_LEN && rec.value === 1 && rec.good,
  'after its first leave: a good record, key KEYS, count 1: ' + JSON.stringify(rec));
r.end();

// the flash as it is, on a new start: it loads the count and its next leave writes 2
r = new Emu('build/tmp/appdata_1.bin');
have = await radioInfo(r);
await openKeys(r);
await r.dump('build/tmp/appdata_2.bin');
const rec2 = recordOf('build/tmp/appdata_2.bin', 'KEYS');
check(rec2 && rec2.seq === 2 && rec2.key === KEY && rec2.good && rec2.value === 2,
  'after a restart and another leave: sequence 2, count 2 (it loaded 1 and saved 2): ' + JSON.stringify(rec2));

if (large && rec2) {
  const flash = readFileSync('build/tmp/appdata_2.bin');
  check(rec2.len === 4076 && flash.subarray(rec2.d + 20 + 4, rec2.d + 20 + 4076)
    .every((v, i) => v === ((i + 4) * 7 & 255)), 'all 4076 bytes survive reboot and replacement');
}

// removed: its own sectors go with it
const keep = (await radioInfo(r)).ext.find(x => x.name === 'KEYS');
[r, have] = await send(r, await radioInfo(r), [], [keep]);
check(!have.ext.some(x => x.name === 'KEYS'), 'removed from the shelf');
const gone = recordOf('build/tmp/appdata_ext.bin', 'KEYS');
check(gone === null, 'and its record is gone with the other sectors');
r.end();

console.log(bad ? bad + ' FAILED' : 'appdata_emu: all passed');
process.exit(bad ? 1 : 0);
