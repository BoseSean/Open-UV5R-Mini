// Node half of tests/web_ufw_host.py: the web flasher's .ufw code (web/lib/ufw.js) on real files.
// usage: node tests/web_ufw.mjs KIND STOCK OTHER_STOCK PATCH OTHER_PATCH APP OTHER_APP OUT_UFW   (KIND: nrf, nrfhw10, nrfb or nrfb05; OTHER: another one's)
import { readFileSync, writeFileSync } from 'node:fs';
import { prepareImage, applyPatch, mkufw, ufwcheck, checkImage, UfwError, KINDS } from '../web/lib/ufw.js';

const [kind, stockP, otherStockP, patchP, otherPatchP, appP, otherAppP, outP] = process.argv.slice(2);
const stock = new Uint8Array(readFileSync(stockP));
const patch = JSON.parse(readFileSync(patchP, 'utf8'));
const app = new Uint8Array(readFileSync(appP));
let fails = 0;
const ok = (what, cond, more = '') => { console.log(`${cond ? 'ok  ' : 'BAD '} ${what} ${more}`); if (!cond) fails++; };

const { img, crcs, checks } = await prepareImage(stock, patch, app, kind);
ok('combined .ufw passes its CRC check', crcs.ok);
for (const [c, good, d] of checks) ok('image check ' + c, good, d);
writeFileSync(outP, img);

const base = await applyPatch(patch, stock);
writeFileSync(outP + '.base', base);

async function refuses(what, fn, word) {
  try { await fn(); ok(what, false, '(accepted)'); } catch (e) { ok(what, e instanceof UfwError && e.message.includes(word), e.message.slice(0, 70)); }
}
const rd = p => new Uint8Array(readFileSync(p));
const other = JSON.parse(readFileSync(otherPatchP, 'utf8')).base.replace('-v0.27', '').replace('-v0.04', '').replace('-v0.05', '05');
const sibling = KINDS[other].vm === KINDS[kind].vm;      // NRFB V0.04 and V0.05: one firmware, two stock files
await refuses("the other kind's stock file refused", () => prepareImage(rd(otherStockP), patch, app, kind), KINDS[other].stockName + ' radios');
await refuses("the other kind's patch refused", () => prepareImage(stock, JSON.parse(readFileSync(otherPatchP, 'utf8')), app, kind), 'patch is for base');
if (!sibling) await refuses("the other kind's app refused", () => prepareImage(stock, patch, rd(otherAppP), kind), 'refusing');
const oImg = (await prepareImage(rd(otherStockP), JSON.parse(readFileSync(otherPatchP, 'utf8')), rd(otherAppP), other)).img;
const cross = await checkImage(oImg, stock, kind);
for (const c of sibling ? ['Loader', 'Stock bytes'] : ['Loader', 'Stock bytes', 'Kind', 'Update mode']) ok(`the other kind's whole .ufw fails: ${c}`, cross.some(x => x[0] === c && !x[1]));
const back = (await checkImage(base, stock, kind));
ok('stock with the loader passes every check', back.every(x => x[1]), back.find(x => x[0] === 'Update mode')[2]);
const noMode = app.slice();
for (const m of ['UPDATE\0', 'OPENUV5R-UPDATE-MODE/1 writes=']) {
  const b = new TextEncoder().encode(m);
  for (let i = 0; i + b.length <= noMode.length; i++) {
    let hit = true;
    for (let j = 0; j < b.length; j++) if (noMode[i + j] !== b[j]) { hit = false; break; }
    if (hit) noMode[i] ^= 0x20;
  }
}
await refuses('app without an update mode refused (mkufw guard)', () => mkufw(base, noMode), 'refusing');
const broken = img.slice(); broken[0x5000] ^= 1;
ok('ufwcheck finds a flipped byte', !ufwcheck(broken).ok);
await refuses('app too big for the slot refused', () => { const big = new Uint8Array(600000); big.set(app); return mkufw(base, big); }, 'slot');
process.exit(fails ? 1 : 0);
