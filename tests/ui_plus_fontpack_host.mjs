// Check UI+ exports against upstream's independent browser codec and the source artwork.
// node tests/ui_plus_fontpack_host.mjs [path/to/upstream/web/lib/fontpack.js]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const codec = process.argv[2] ? resolve(process.argv[2]) : resolve(root, 'web/lib/fontpack.js');
const { parseFont, packFont } = await import(pathToFileURL(codec));
for (const [size, width, height] of [['9x12', 9, 12], ['6x6', 6, 6]]) {
  const bytes = new Uint8Array(readFileSync(resolve(root, `assets/fonts/uploadable/ui-plus-${size}.fnt`)));
  const font = parseFont(bytes);
  assert.equal(font.ok, true, font.why);
  assert.equal(font.name, `UI+ ${size}`);
  assert.equal(font.width, width);
  assert.equal(font.height, height);
  assert.deepEqual(packFont(font), bytes, 'upstream repack must reproduce the entire file');
  const blocks = readFileSync(resolve(root, `assets/fonts/ui-plus-${size}.txt`), 'utf8')
    .split(/^@/m).slice(1);
  assert.equal(blocks.length, 64);
  for (const block of blocks) {
    const [code, ...lines] = block.trim().split(/\r?\n/);
    const glyph = font.glyphs[parseInt(code, 16) - 32];
    assert.ok(glyph);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const lit = Boolean(glyph[x * font.bpc + (y >> 3)] & (1 << (y & 7)));
        assert.equal(lit, lines[y]?.[x] === '#', `${size} U+${code} pixel ${x},${y}`);
      }
    }
  }
  const damaged = bytes.slice();
  damaged[32] ^= 1;
  assert.equal(parseFont(damaged).ok, false, 'a changed pixel without a new CRC must be rejected');
  console.log(`${size}: upstream accepts file; all 64 glyphs and spacing match; exact repack; corruption rejected`);
}
