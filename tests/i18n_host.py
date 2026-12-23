#!/usr/bin/env python3
"""Host tests for compile-time i18n, UTF-8 / CJK rendering, font_cjk.c footprint, CORE_BUILD isolation,
and Web Flasher / Makefile UI_LANG agreement.

  python3 tests/i18n_host.py
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src')
HOST = os.path.join(ROOT, 'build', 'host')
sys.path.insert(0, os.path.join(ROOT, 'web', 'tools'))
from mksite import parse_features  # noqa: E402


def check_catalog():
    r = subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'mki18n.py'), '--check'], cwd=ROOT)
    if r.returncode:
        sys.exit(r.returncode)


def check_runtime_c():
    os.makedirs(HOST, exist_ok=True)
    with open(os.path.join(ROOT, 'assets', 'i18n', 'zh-CN.json'), encoding='utf-8') as f:
        zh = json.load(f)
    cps = sorted({ord(ch) for val in zh.values() for ch in val if ord(ch) >= 0x80})
    cp_list = ', '.join('0x%04Xu' % cp for cp in cps)
    c_path = os.path.join(HOST, 'i18n_test.c')
    exe = os.path.join(HOST, 'i18n_test')
    code = r'''
#include <stdio.h>
#include <string.h>
#include "driver/extflash.h"
#include "driver/st7735s.h"
#include "ui/font_cjk.h"
#include "ui/helper.h"
#include "ui/i18n.h"
#include "ui/screen_help.h"
#include "ui/theme.h"

void EXTFLASH_Read(uint32_t addr, uint8_t *b, uint32_t n) { (void)addr; memset(b, 0xFF, n); }
unsigned THEME_FontGet(void) { return 0; }
unsigned THEME_SysFontGet(void) { return 0; }

bool test_pins[128];
static uint16_t fb[LCD_HEIGHT][LCD_WIDTH];
static uint8_t wx, wy, ww, wh;
static unsigned wpos, bad;

void ST7735S_SetWindow(uint8_t x, uint8_t y, uint8_t w, uint8_t h)
{
	if (!w || !h || x + w > LCD_WIDTH || y + h > LCD_HEIGHT) {
		bad++;
		printf("off screen window %u,%u %ux%u\n", x, y, w, h);
	}
	wx = x; wy = y; ww = w; wh = h; wpos = 0;
}

void ST7735S_PushPixel(uint16_t c)
{
	unsigned x = wx + wpos % ww, y = wy + wpos / ww;
	if (wpos >= (unsigned)ww * wh || x >= LCD_WIDTH || y >= LCD_HEIGHT)
		bad++;
	else
		fb[y][x] = c;
	wpos++;
}

void ST7735S_End(void)
{
	if (wpos != (unsigned)ww * wh) {
		bad++;
		printf("short window %u,%u %ux%u (%u)\n", wx, wy, ww, wh, wpos);
	}
}

void ST7735S_FillRect(uint8_t x, uint8_t y, uint8_t w, uint8_t h, uint16_t c)
{
	ST7735S_SetWindow(x, y, w, h);
	for (unsigned n = (unsigned)w * h; n; n--)
		ST7735S_PushPixel(c);
}

static int expect_cp(const char *s, const uint16_t *want, unsigned count, const char *label)
{
	const char *p = s;
	for (unsigned i = 0; i < count; i++) {
		uint16_t got = UI_Utf8Next(&p);
		if (got != want[i]) {
			printf("FAIL %s[%u]: got 0x%04X want 0x%04X\n", label, i, got, want[i]);
			return 1;
		}
	}
	if (*p != 0) {
		printf("FAIL %s: trailing byte 0x%02X\n", label, (unsigned char)*p);
		return 1;
	}
	return 0;
}

int main(void)
{
	int fail = 0;
	static const uint16_t cps[] = { __CPS__ };
	const unsigned ncps = (unsigned)(sizeof cps / sizeof *cps);

	{
		static const uint16_t w_ascii[] = { 'A', 'B', 'C' };
		static const uint16_t w_cjk[] = { 0x83DCu, 0x5355u };
		static const uint16_t w_mix[] = { 'A', 0x83DCu, 0x5355u, '1' };
		static const uint16_t w_q[] = { '?' };
		static const uint16_t w_q2[] = { '?', '?' };

		fail += expect_cp("ABC", w_ascii, 3, "ascii");
		fail += expect_cp("\xE8\x8F\x9C\xE5\x8D\x95", w_cjk, 2, "cjk");
		fail += expect_cp("A\xE8\x8F\x9C\xE5\x8D\x95" "1", w_mix, 4, "mixed");
		fail += expect_cp("\x80", w_q, 1, "cont");
		fail += expect_cp("\xC2", w_q, 1, "trunc2");
		fail += expect_cp("\xE4\xB8", w_q2, 2, "trunc3");
		fail += expect_cp("\xC0\xAF", w_q, 1, "overlong2");
		fail += expect_cp("\xE0\x80\xAF", w_q, 1, "overlong3");
		fail += expect_cp("\xF0\x9F\x98\x80", w_q, 1, "utf8_4byte");

		if (UI_TextCols("ABC") != 3 || UI_HasWide("ABC")) { printf("FAIL cols/wide ascii\n"); fail++; }
		if (UI_TextCols("\xE8\x8F\x9C\xE5\x8D\x95") != 4 || !UI_HasWide("\xE8\x8F\x9C\xE5\x8D\x95")) {
			printf("FAIL cols/wide cjk\n"); fail++;
		}
		if (UI_TextCols("A\xE8\x8F\x9C\xE5\x8D\x95" "1") != 6 || !UI_HasWide("A\xE8\x8F\x9C\xE5\x8D\x95" "1")) {
			printf("FAIL cols/wide mixed\n"); fail++;
		}
		if (UI_TextCols("\xF0\x9F\x98\x80") != 1) { printf("FAIL cols 4byte\n"); fail++; }
	}

	for (unsigned i = 0; i < ncps; i++) {
		const uint16_t *g = FONT_CjkGlyph(cps[i]);
		if (!g) {
			printf("FAIL missing glyph U+%04X\n", cps[i]);
			fail++;
			continue;
		}
		unsigned lit = 0;
		for (unsigned r = 0; r < FONT_CJK_H; r++)
			lit += g[r];
		if (!lit) {
			printf("FAIL empty glyph U+%04X\n", cps[i]);
			fail++;
		}
	}
	if (FONT_CjkGlyph(0x00A0u) || FONT_CjkGlyph(0x4E02u) || FONT_CjkGlyph(0x9FFFu) || FONT_CjkGlyph(0xFFFFu)) {
		printf("FAIL unexpected glyph hit\n");
		fail++;
	}

	/* PrintPadded overwrite check: CJK 10px tall covered cleanly by shorter ASCII + spaces */
	for (unsigned y = 0; y < LCD_HEIGHT; y++)
		for (unsigned x = 0; x < LCD_WIDTH; x++)
			fb[y][x] = 0x1234u;
	uint8_t ex = UI_PrintPadded("\xE8\x8F\x9C\xE5\x8D\x95", 2, 14, 0xFFFFu, 0x0000u, 10);
	if (ex != 2 + 60) { printf("FAIL PrintPadded end x=%u\n", ex); fail++; }
	UI_PrintPadded("AB", 2, 14, 0xFFFFu, 0x0000u, 10);
	for (unsigned x = 2; x < 62; x++) {
		if (fb[13][x] != 0x0000u || fb[22][x] != 0x0000u) {
			printf("FAIL ghost pixel at x=%u top=0x%04X bot=0x%04X\n", x, fb[13][x], fb[22][x]);
			fail++;
			break;
		}
	}
	for (unsigned x = 14; x < 62; x++) {
		for (unsigned y = 13; y <= 22; y++) {
			if (fb[y][x] != 0x0000u) {
				printf("FAIL leftover pixel at %u,%u = 0x%04X\n", x, y, fb[y][x]);
				fail++;
				x = 62;
				break;
			}
		}
	}
	/* Missing glyph fallback and wide clipping */
	UI_PrintString("\xE9\xBF\xBF", 2, 30, 0xFFFFu, 0x0000u, 1);
	UI_PrintString("\xE8\x8F\x9C\xE5\x8D\x95", 120, 30, 0xFFFFu, 0x0000u, 1);

	/* Help screen wrapping across all Chinese help catalogs and long spaceless note */
	{
		unsigned rows = 0;
		const char *const pages[] = {
			TR(S_HELP_MAIN), TR(S_HELP_MENU), TR(S_WX_HELP), TR(S_HEARD_HELP), TR(S_TASK_HELP),
			"\xE9\x95\xBF\xE6\x8C\x89 =  \xE9\x94\x81\xE9\x94\xAE\n"
			"\xE5\x8F\x8C\xE6\x8C\x89 =  \xE7\x9B\x91\xE5\x90\xAC\n"
			"\xE8\x8F\x9C\xE5\x8D\x95\xE8\x8F\x9C\xE5\x8D\x95\xE8\x8F\x9C\xE5\x8D\x95"
			"\xE8\x8F\x9C\xE5\x8D\x95\xE8\x8F\x9C\xE5\x8D\x95\xE8\x8F\x9C\xE5\x8D\x95"
			"\xE8\x8F\x9C\xE5\x8D\x95\xE8\x8F\x9C\xE5\x8D\x95\xE8\x8F\x9C\xE5\x8D\x95"
			"\xE8\x8F\x9C\xE5\x8D\x95\xE8\x8F\x9C\xE5\x8D\x95\xE8\x8F\x9C\xE5\x8D\x95"
		};
		for (unsigned p = 0; p < sizeof pages / sizeof *pages; p++) {
			UI_HelpBegin(TR(S_MAIN), 0);
			UI_HelpAdd(pages[p]);
			rows = UI_HelpEnd();
			if (!rows) { printf("FAIL help page %u had 0 rows\n", p); fail++; }
			for (unsigned top = 1; top < rows; top += UI_HELP_ROWS) {
				UI_HelpBegin(TR(S_MAIN), top);
				UI_HelpAdd(pages[p]);
				UI_HelpEnd();
			}
		}
	}

	if (bad) {
		printf("FAIL %u lcd bounds errors\n", bad);
		fail += (int)bad;
	}
	if (fail)
		return 1;
	printf("i18n_test: %u glyphs, utf8/render/help ok\n", ncps);
	return 0;
}
'''.replace('__CPS__', cp_list)
    with open(c_path, 'w', encoding='utf-8') as f:
        f.write(code)
    subprocess.run(['gcc', '-std=c11', '-O1', '-Wall', '-Wextra', '-Werror', '-Wno-attributes',
                    '-DUI_LANG=1', '-I', os.path.join(ROOT, 'tests', 'stubs'), '-I', SRC,
                    c_path,
                    os.path.join(SRC, 'ui', 'helper.c'),
                    os.path.join(SRC, 'ui', 'font.c'),
                    os.path.join(SRC, 'ui', 'userfont.c'),
                    os.path.join(SRC, 'ui', 'icons.c'),
                    os.path.join(SRC, 'ui', 'font_cjk.c'),
                    os.path.join(SRC, 'ui', 'status.c'),
                    os.path.join(SRC, 'ui', 'screen_help.c'),
                    '-o', exe], check=True)
    subprocess.run([exe], check=True)


def check_core_isolation():
    os.makedirs(HOST, exist_ok=True)
    for lang in (0, 1):
        obj = os.path.join(HOST, 'helper_core_%d.o' % lang)
        subprocess.run(['gcc', '-std=c11', '-O1', '-Wall', '-Wextra', '-Werror', '-Wno-attributes',
                        '-DCORE_BUILD=1', '-DUI_LANG=%d' % lang,
                        '-I', os.path.join(ROOT, 'tests', 'stubs'), '-I', SRC,
                        '-c', os.path.join(SRC, 'ui', 'helper.c'), '-o', obj], check=True)
        nm = subprocess.run(['nm', '-u', obj], capture_output=True, text=True, check=True).stdout
        if 'FONT_CjkGlyph' in nm:
            sys.exit('FAIL: CORE_BUILD=1 UI_LANG=%d references FONT_CjkGlyph' % lang)
    print('i18n_core: CORE_BUILD=1 isolated from font_cjk.c')


def check_font_size():
    os.makedirs(HOST, exist_ok=True)
    obj = os.path.join(HOST, 'font_cjk.o')
    subprocess.run(['gcc', '-std=c11', '-Os', '-ffunction-sections', '-fdata-sections',
                    '-Wall', '-Wextra', '-Werror', '-I', SRC,
                    '-c', os.path.join(SRC, 'ui', 'font_cjk.c'), '-o', obj], check=True)
    out = subprocess.run(['size', '-A', obj], capture_output=True, text=True, check=True).stdout
    rodata = bss = data = 0
    for line in out.splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[1].isdigit():
            name, sz = parts[0], int(parts[1])
            if name.startswith('.rodata'):
                rodata += sz
            elif name.startswith('.bss'):
                bss += sz
            elif name.startswith('.data'):
                data += sz
    if rodata >= 16384 or bss != 0 or data != 0:
        sys.exit('FAIL: font_cjk.o rodata=%d bss=%d data=%d' % (rodata, bss, data))
    print('i18n_size: font_cjk.o rodata=%d bytes, bss=%d, data=%d' % (rodata, bss, data))


def check_build_and_web():
    tc = 'tc/bin'
    builtins = 'tc/lib/clang/23/lib/pi32v2/libclang_rt.builtins.a'
    make = shutil.which('make') or 'make'
    make_env = {k: v for k, v in os.environ.items() if k not in ('OS', 'MAKEFLAGS', 'MFLAGS', 'MAKELEVEL', 'MAKEOVERRIDES')}
    os.makedirs(os.path.join(ROOT, 'build'), exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='i18n-make-', dir=os.path.join(ROOT, 'build'))
    try:
        for rel in ('Makefile', 'features.mk', 'sources.mk'):
            shutil.copy(os.path.join(ROOT, rel), os.path.join(tmp, rel))
        shutil.copytree(os.path.join(ROOT, 'src'), os.path.join(tmp, 'src'))
        os.makedirs(os.path.dirname(os.path.join(tmp, builtins)), exist_ok=True)
        open(os.path.join(tmp, builtins), 'wb').close()
        os.makedirs(os.path.join(tmp, tc), exist_ok=True)

        files = {}
        for base, _, fs in os.walk(tmp):
            for fn in fs:
                p = os.path.relpath(os.path.join(base, fn), tmp).replace(os.sep, '/')
                text = p == 'Makefile' or p.endswith('.mk')
                files[p] = open(os.path.join(base, fn), encoding='utf-8', errors='replace').read() if text else 1

        feats = parse_features(os.path.join(tmp, 'features.mk'))
        lang_feat = next((f for f in feats if f['name'] == 'UI_LANG'), None)
        want_vals = {'0': 'English', '1': 'Chinese (Simplified) / 简体中文'}
        if not lang_feat or lang_feat.get('values') != want_vals or lang_feat['default'] != 0:
            sys.exit('FAIL: mksite.py UI_LANG feature mismatch: %r' % (lang_feat,))

        sets = [{'UI_LANG': 0}, {'UI_LANG': 1}]
        js = subprocess.run(['node', os.path.join(ROOT, 'tests', 'web_make.mjs')],
                            input=json.dumps({'files': files, 'sets': sets, 'tc': tc}),
                            capture_output=True, text=True, check=True)
        res = json.loads(js.stdout)
        if res['features'] != feats:
            sys.exit('FAIL: web/lib/features.js disagrees with mksite.py on working-tree features.mk')

        cfgs = []
        for sw, g, code in zip(sets, res['runs'], res['cfgs']):
            lang = sw['UI_LANG']
            if 'error' in g:
                sys.exit('FAIL: web/lib/make.js error for UI_LANG=%d: %s' % (lang, g['error']))
            r = subprocess.run([make, '-n', '-B', 'TOOLCHAIN=' + tc, 'FW_BUILD=web', 'all', 'UI_LANG=%d' % lang],
                               cwd=tmp, capture_output=True, text=True, env=make_env, check=True)
            want = [l for l in r.stdout.splitlines() if l.strip()]
            if want != g['commands']:
                diff = next(((i, w, x) for i, (w, x) in enumerate(zip(want, g['commands'])) if w != x), None)
                sys.exit('FAIL: make vs make.js mismatch for UI_LANG=%d: %d vs %d lines; first=%r'
                         % (lang, len(want), len(g['commands']), diff or 'length'))
            rp = subprocess.run([make, '-p', '-n', 'TOOLCHAIN=' + tc, 'FW_BUILD=web', 'all', 'UI_LANG=%d' % lang],
                                cwd=tmp, capture_output=True, text=True, env=make_env, check=True)
            m = re.search(r'^CFG_HEX :?= ?(.*)$', rp.stdout, re.M)
            got_cfg = m.group(1).strip() if m else None
            if got_cfg != code:
                sys.exit('FAIL: CFG_HEX mismatch for UI_LANG=%d: make=%r cfg.js=%r' % (lang, got_cfg, code))
            has_cjk = any('src/ui/font_cjk.c' in cmd for cmd in want)
            if bool(has_cjk) != (lang == 1):
                sys.exit('FAIL: UI_LANG=%d font_cjk.c presence=%s' % (lang, has_cjk))
            cfgs.append(code)
        if cfgs[0] == cfgs[1]:
            sys.exit('FAIL: CFG_HEX did not change between UI_LANG=0 and UI_LANG=1 (%s)' % cfgs[0])
        print('i18n_web: UI_LANG=0 (c%s) and UI_LANG=1 (c%s) match make.js, features.js, cfg.js' % (cfgs[0], cfgs[1]))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def check_web_i18n():
    js_files = [
        'web/lib/i18n.js', 'web/lib/i18n-zh.js', 'web/lib/appinfo.js', 'web/lib/working.js',
        'web/lib/pwa.js', 'web/app.js', 'web/remote.js', 'web/apps.js', 'web/tools.js',
        'web/cps.js', 'web/make.js', 'web/sources.js', 'web/sw.js',
    ]
    for rel in js_files:
        subprocess.run(['node', '--check', os.path.join(ROOT, rel)], check=True)
    script = r'''
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getLang, isZh, setLang, t, tr, trCat, trApp, trSettingHelp } from './web/lib/i18n.js';
import { ZH } from './web/lib/i18n-zh.js';
import { APPS } from './web/lib/appinfo.js';
import { CATS } from './web/lib/ours.js';
import * as Cps from './web/lib/cps.js';

assert.equal(getLang(), 'en');
assert.equal(isZh(), false);
assert.equal(t('Connect'), 'Connect');

setLang('zh-CN');
assert.equal(getLang(), 'zh-CN');
assert.equal(isZh(), true);
assert.equal(t('Connect'), '连接');
assert.equal(t('Hello {name}', { name: 'A' }), 'Hello A');
assert.equal(tr('ufw file flash.bin'), 'UFW 文件 flash.bin');
assert.equal(tr('Receive: below 18 MHz.'), '接收：below 18 MHz。');
assert.ok(trSettingHelp('BACKLIGHT', 'fallback').length > 0);
assert.equal(trSettingHelp('背光时间', 'fallback'), trSettingHelp('BACKLIGHT', 'fallback'));
assert.equal(trCat('Tools'), '实用工具');
assert.ok(trApp(APPS[0]).title !== APPS[0].title);

setLang('en');
assert.equal(isZh(), false);
assert.equal(trSettingHelp('BACKLIGHT', 'fallback'), 'fallback');

for (const page of ['web/index.html', 'web/flash.html', 'web/remote.html']) {
  const html = fs.readFileSync(page, 'utf8');
  for (const m of html.matchAll(/data-i18n="([^"]+)"/g)) {
    assert.ok(ZH.dom[m[1]]?.length, `${page}: missing ZH.dom[${m[1]}]`);
  }
  for (const m of html.matchAll(/<([a-z0-9]+)\b[^>]*data-i18n-html="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const [, tag, key, inner] = m;
    assert.ok(ZH.domHtml[key]?.length, `${page}: missing ZH.domHtml[${key}]`);
    assert.ok(!/<(input|select|textarea|button|canvas)\b/i.test(inner),
      `${page}: <${tag} data-i18n-html="${key}"> wraps interactive control`);
  }
  for (const m of html.matchAll(/data-i18n-html="([^"]+)"/g)) {
    assert.ok(ZH.domHtml[m[1]]?.length, `${page}: missing ZH.domHtml[${m[1]}]`);
  }
  for (const attr of ['placeholder', 'aria', 'title']) {
    const re = new RegExp(`data-i18n-${attr}="([^"]+)"`, 'g');
    for (const m of html.matchAll(re)) {
      assert.ok((ZH.dom[m[1]] || ZH.text[m[1]])?.length, `${page}: missing ZH.dom/text[${m[1]}]`);
    }
  }
}

for (const a of APPS) {
  const k = a.sw || a.name;
  assert.ok(ZH.apps[k]?.title && ZH.apps[k]?.text, `missing ZH.apps[${k}]`);
}
for (const c of CATS) {
  assert.ok(ZH.cats[c]?.length, `missing ZH.cats[${c}]`);
}
for (const s of Cps.SETTINGS) {
  assert.ok(ZH.cpsSettings[s.name]?.length, `missing ZH.cpsSettings[${s.name}]`);
}
for (const p of Cps.PRESETS) {
  assert.ok(ZH.cpsPresets[p.id]?.name && ZH.cpsPresets[p.id]?.note, `missing ZH.cpsPresets[${p.id}]`);
}
console.log('i18n_web_ui: ok (%d js checked, %d apps, %d cps settings)',
  13, APPS.length, Cps.SETTINGS.length);
'''
    subprocess.run(['node', '--input-type=module', '-e', script], cwd=ROOT, check=True)


def main():
    check_catalog()
    check_runtime_c()
    check_core_isolation()
    check_font_size()
    check_build_and_web()
    check_web_i18n()
    print('i18n_host: all passed')


if __name__ == '__main__':
    main()
