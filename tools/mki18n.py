#!/usr/bin/env python3
"""Generate firmware UI translation headers and the subset 11x10 CJK bitmap font.

  python3 tools/mki18n.py [--font PATH]    # regenerate src/ui/i18n_*.h and src/ui/font_cjk.c
  python3 tools/mki18n.py --check          # validate JSON catalogs, budgets, headers, and glyph coverage (stdlib only)

The default font is Droid Sans Fallback (Apache-2.0, Copyright Google Corp.), recorded in docs/THIRD-PARTY.md.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
I18N_DIR = os.path.join(ROOT, 'assets', 'i18n')
UI_DIR = os.path.join(ROOT, 'src', 'ui')
DEFAULT_FONT = '/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf'
FONT_W = 11
FONT_H = 10
FONT_PX = 11

LANGS = [
    ('en', 'i18n_en.h', 'UI_I18N_EN_H'),
    ('zh-CN', 'i18n_zh_cn.h', 'UI_I18N_ZH_CN_H'),
]

# Byte and 6px display-column budgets for zh-CN so fixed .bss buffers never overflow.
# Tuples are (max_utf8_bytes, max_display_cols); None means unchecked for that dimension.
BUDGETS = {
    # Top-bar titles: s_title[15] -> 14 bytes max
    'S_MENU': (14, 14),
    'S_ABOUT': (14, 14),
    'S_KEYS': (14, 14),
    'S_MAIN': (14, 14),
    'S_SEC_CHANNEL': (14, 14),
    'S_SEC_SCAN': (14, 14),
    'S_SEC_TRANSMIT': (14, 14),
    'S_SEC_APPS': (14, 14),
    'S_SEC_BLUETOOTH': (14, 14),
    'S_SEC_SYSTEM': (14, 14),
    'S_SEC_BTNMAP': (14, 14),
    'S_APP_SPECTRUM': (14, 14),
    'S_APP_FM': (14, 14),
    'S_APP_WEATHER': (14, 14),
    'S_APP_HEARD': (14, 14),
    'S_SYSTEM_INFO': (14, 14),
    'S_M_TASKS': (14, 14),
    'S_TASK_MEMORY': (14, 14),
    'S_TASK_STORAGE': (14, 14),
    'S_TASK_RUNNING': (14, 14),
    # Top-bar right text: s_right[16] -> 15 bytes max
    'S_RX_ONLY': (15, 10),
    'S_STEREO': (15, 10),
    'S_MONO': (15, 10),
    # Main screen side label: UiSide_t.label[13] -> 12 bytes max
    'S_MEMORY': (12, 12),
    'S_BROADCAST': (12, 12),
    # Main screen bottom notices and FM bottom line: bottom[22] -> 21 bytes max
    'S_TONE_OK': (21, 21),
    'S_NO_TONE_MATCH': (21, 21),
    'S_TONE_SCAN_PREFIX': (12, 14),   # + up to 8B tone text
    'S_TX_ENDS_IN': (16, 16),         # + up to 3B "10S"
    'S_VOX_ON': (21, 21),
    'S_VOX_OFF': (21, 21),
    'S_SCAN_NOT_HOLDING': (21, 21),
    'S_SKIP_LIST_FULL': (21, 21),
    'S_SKIPPED_UNDO': (21, 21),
    'S_KEYS_LOCKED': (21, 21),
    'S_KEYS_UNLOCKED': (21, 21),
    'S_STEP_PREFIX': (10, 12),        # static char t[16] + up to 5B "12.5K"
    'S_POWER_LOW': (21, 21),
    'S_POWER_HIGH': (21, 21),
    'S_MONITOR_ON': (21, 21),
    'S_MONITOR_OFF': (21, 21),
    'S_SKIPS_CLEARED': (21, 21),
    'S_SCAN_CANCELLED': (21, 21),
    'S_DW_PAUSED_PREFIX': (15, 12),   # + mode name, clamped to 21B total
    'S_MODE_OFF_SCAN': (21, 21),
    'S_MODE_OFF_FM': (21, 21),
    'S_MODE_APP_MISSING': (21, 21),
    'S_MODE_NO_START': (21, 21),
    'S_APP_NOT_INSTALLED': (21, 21),
    'S_OPENING': (21, 21),
    'S_PAIR_PHONE_NOW': (21, 21),
    'S_CODE_PREFIX': (5, 6),          # static char pin[12] + 6 digits
    'S_PHONE_PAIRED': (21, 21),
    'S_SAVE_FAILED': (21, 21),
    'S_NAME_SAVED': (21, 21),
    'S_CHANNEL_SAVED': (21, 21),
    'S_CH_SAVE_FAILED': (21, 21),
    'S_CHANNEL_DELETED': (21, 21),
    'S_DELETE_FAILED': (21, 21),
    'S_SAVE_FAIL_S': (11, 12),        # static char m[24] + 12B suffix
    'S_SAVED': (21, 21),
    'S_LOAD_PREFIX': (21, 21),
    'S_NO_EXT_FLASH': (14, 14),       # + " 000000"
    'S_SAFE_START': (21, 21),
    'S_SQUELCH_PREFIX': (10, 12),     # static char t[12] + 1 digit
    'S_NO_SHIFT_HERE': (21, 21),
    'S_CHANNEL_TO_VFO': (21, 21),
    'S_EMPTY_5MIN': (21, 21),
    'S_ON_5MIN_MORE': (21, 21),
    'S_FM_FAILED': (21, 21),
    'S_LOCKED_HOLD_STAR': (21, 21),
    'S_NO_TX_UPDATING': (21, 21),
    'S_NO_TX_BUSY': (21, 21),
    'S_NO_TX_BATT_LOW': (21, 21),
    'S_TX_TIMEOUT': (21, 21),
    'S_TX_BY_VOX': (21, 21),
    'S_BATTERY_LOW': (21, 21),
    'S_FM_HINT': (21, 21),
    'S_FM_SEARCHING': (21, 21),
    'S_FM_TUNE_PREFIX': (14, 14),     # + digits + '_'
    'S_FM_RANGE_ERR': (21, 21),
    'S_FM_STARTING': (21, 21),
    'S_FM_CLOCK_ERR': (21, 21),
    'S_FM_NO_START': (21, 21),
    'S_FM_TONE_HINT': (21, 21),
    'S_FM_TX_HINT': (21, 21),
    'S_FM_TX_RANGE_ERR': (21, 21),
    'S_FM_TX_NO_START': (21, 21),
    'S_FM_TX_LIMIT': (21, 21),
    # TX refusal strings -> TOT_BottomLine copies into bottom[22]
    'S_NO_TX_HERE': (21, 21),
    'S_TX_OFF_BUILD': (21, 21),
    'S_NO_TX_BCAST': (21, 21),
    'S_RX_ONLY_CH': (21, 21),
    'S_NO_VOICE_TX_CW': (21, 21),
    'S_NO_TX_AM_USB': (21, 21),
    'S_NO_TX_PATH': (21, 21),
    'S_NO_TX_NO_CALIB': (21, 21),
    'S_NO_TX_CALIB_0': (21, 21),
    'S_NO_CW_CALIB_FF': (21, 21),
    'S_TXL_ERR_LOCKED': (21, 21),
    'S_TXL_ERR_NOT_HAM': (21, 21),
    'S_TXL_ERR_NOT_GMRS': (21, 21),
    'S_TXL_ERR_NOT_HAM_GMRS': (21, 21),
    'S_TXL_ERR_NOT_PMR': (21, 21),
    'S_TXL_ERR_NOT_HAM_PMR': (21, 21),
    'S_TXL_ERR_NOT_CB': (21, 21),
    'S_TXL_ERR_NOT_HAM_CB': (21, 21),
    'S_TXL_GMRS_LOW': (21, 21),
    'S_TXL_GMRS_NARROW': (21, 21),
    'S_TXL_PMR_LOW': (21, 21),
    'S_TXL_PMR_NARROW': (21, 21),
    'S_TXL_CB_DATA': (21, 21),
    'S_TXL_CB_NARROW': (21, 21),
    # Sysinfo labels: x=2 to x=56 (9 cols max, <=4 CJK chars)
    'S_SYS_BATTERY': (12, 8),
    'S_SYS_CALIB': (12, 8),
    'S_SYS_FLASH': (12, 8),
    'S_SYS_CHANNELS': (12, 8),
    'S_SYS_UPTIME': (12, 8),
    'S_SYS_START': (12, 8),
    # Menu notes and screen hints
    'S_MENU_YES_EXIT_NO': (None, 20),
    'S_MENU_DEBUG_BACK': (None, 21),
    'S_ANY_KEY_BACK': (None, 21),
    'S_HELP_MORE': (None, 21),
    'S_EXIT_BACK': (None, 21),
    'S_WX_HINT1': (None, 21),
    'S_WX_HINT2': (None, 21),
    'S_HEARD_HINT': (None, 21),
    'S_HEARD_LEGEND': (None, 21),
    'S_HEARD_EMPTY': (None, 21),
    'S_TASK_HINT_APPS': (None, 21),
    'S_TASK_HINT_BACK': (None, 21),
    'S_TASK_VARIABLES': (None, 12),
    'S_TASK_BUFFERS': (None, 12),
    'S_TASK_STACK': (None, 12),
    'S_TASK_CORE': (None, 12),
    'S_TASK_FREE': (None, 12),
    'S_TASK_EXT_APPS': (None, 12),
    'S_TASK_EXT_MISSING': (None, 21),
    'S_NOW_PREFIX': (12, 12),
    'S_ON_FROM_PREFIX': (12, 12),
    'S_VOL_SHORT': (10, 8),
    'S_METER_PEAK': (10, 8),
    'S_METER_TICK_ON': (14, 12),
    'S_METER_TICK_OFF': (14, 12),
}


def disp_cols(s):
    return sum(1 if ord(ch) < 0x80 else 2 for ch in s)


def c_str(s):
    out = []
    for ch in s:
        if ch == '\\':
            out.append('\\\\')
        elif ch == '"':
            out.append('\\"')
        elif ch == '\n':
            out.append('\\n')
        elif ch == '\r':
            out.append('\\r')
        elif ch == '\t':
            out.append('\\t')
        elif 0x20 <= ord(ch) <= 0x7E:
            out.append(ch)
        else:
            for b in ch.encode('utf-8'):
                out.append('\\%03o' % b)
    return '"' + ''.join(out) + '"'


def load_catalog(lang):
    path = os.path.join(I18N_DIR, lang + '.json')
    with open(path, encoding='utf-8') as f:
        data = json.load(f)
    if not isinstance(data, dict):
        raise ValueError('%s: expected JSON object' % path)
    for k, v in data.items():
        if not re.match(r'^S_[A-Z0-9_]+$', k):
            raise ValueError('%s: bad key %r' % (path, k))
        if not isinstance(v, str):
            raise ValueError('%s: key %s is not a string' % (path, k))
    return data


def header_text(lang, guard, data):
    lines = [
        '/* made by tools/mki18n.py from assets/i18n/%s.json: do not edit */' % lang,
        '#ifndef %s' % guard,
        '#define %s' % guard,
        '',
    ]
    for k, v in data.items():
        lines.append('#define I18N_%s %s' % (k, c_str(v)))
    lines += ['', '#endif', '']
    return '\n'.join(lines)


def cjk_codepoints(data):
    cps = set()
    for v in data.values():
        for ch in v:
            cp = ord(ch)
            if cp >= 0x80:
                if cp > 0xFFFF:
                    raise ValueError('non-BMP codepoint U+%X is not supported' % cp)
                cps.add(cp)
    return sorted(cps)


def check_budgets(lang, data):
    errs = []
    if lang == 'en':
        return errs
    for k, v in data.items():
        if k in BUDGETS:
            max_b, max_c = BUDGETS[k]
            blen = len(v.encode('utf-8'))
            if max_b is not None and blen > max_b:
                errs.append('%s %s: %d UTF-8 bytes > limit %d (%r)' % (lang, k, blen, max_b, v))
            if max_c is not None:
                clen = max(disp_cols(part) for part in v.split('\n'))
                if clen > max_c:
                    errs.append('%s %s: %d cols > limit %d (%r)' % (lang, k, clen, max_c, v))
        elif k.startswith(('S_M_', 'S_S_')):
            clen = disp_cols(v)
            if clen > 16:
                errs.append('%s %s: menu name %d cols > limit 16 (%r)' % (lang, k, clen, v))
        elif not k.startswith('S_HELP_') and not k.endswith(('_HELP', '_HELP_TAIL')):
            blen = len(v.encode('utf-8'))
            clen = disp_cols(v)
            if blen > 23 or clen > 20:
                errs.append('%s %s: %d bytes / %d cols exceeds default 23B/20cols (%r)' % (lang, k, blen, clen, v))
    return errs


RASTER_C = r'''
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <ft2build.h>
#include FT_FREETYPE_H

int main(int argc, char **argv)
{
	FT_Library lib;
	FT_Face face;
	int px;

	if (argc < 3)
		return 2;
	px = atoi(argv[2]);
	if (FT_Init_FreeType(&lib) != 0)
		return 3;
	if (FT_New_Face(lib, argv[1], 0, &face) != 0)
		return 4;
	if (FT_Set_Pixel_Sizes(face, (FT_UInt)px, (FT_UInt)px) != 0)
		return 5;
	for (unsigned long cp; scanf("%lx", &cp) == 1; ) {
		uint16_t rows[10] = { 0 };
		FT_Bitmap *b;
		int minr, maxr, minc, maxc, gh, gw, ox, oy;

		if (FT_Load_Char(face, cp, FT_LOAD_RENDER | FT_LOAD_TARGET_MONO | FT_LOAD_MONOCHROME) != 0) {
			fprintf(stderr, "missing glyph U+%04lX\n", cp);
			return 6;
		}
		b = &face->glyph->bitmap;
		minr = (int)b->rows;
		maxr = -1;
		minc = (int)b->width;
		maxc = -1;
		for (int r = 0; r < (int)b->rows; r++) {
			for (int c = 0; c < (int)b->width; c++) {
				int on = (b->buffer[r * b->pitch + (c >> 3)] >> (7 - (c & 7))) & 1;
				if (on) {
					if (r < minr)
						minr = r;
					if (r > maxr)
						maxr = r;
					if (c < minc)
						minc = c;
					if (c > maxc)
						maxc = c;
				}
			}
		}
		if (maxr < minr) {
			fprintf(stderr, "empty glyph U+%04lX\n", cp);
			return 7;
		}
		gh = maxr - minr + 1;
		gw = maxc - minc + 1;
		if (gw > 11 || gh > 10) {
			fprintf(stderr, "clipped glyph U+%04lX (%dx%d > 11x10)\n", cp, gw, gh);
			return 8;
		}
		ox = (11 - gw) / 2;
		oy = (10 - gh) / 2;
		for (int r = 0; r < gh; r++) {
			for (int c = 0; c < gw; c++) {
				int sr = minr + r, sc = minc + c;
				int on = (b->buffer[sr * b->pitch + (sc >> 3)] >> (7 - (sc & 7))) & 1;
				if (on)
					rows[r + oy] |= (uint16_t)(1u << (10 - (c + ox)));
			}
		}
		printf("%04lX", cp);
		for (int r = 0; r < 10; r++)
			printf(" %03X", rows[r]);
		putchar('\n');
	}
	FT_Done_Face(face);
	FT_Done_FreeType(lib);
	return 0;
}
'''


def rasterize_glyphs(font_path, cps):
    with tempfile.TemporaryDirectory(prefix='mki18n-') as td:
        src = os.path.join(td, 'raster.c')
        exe = os.path.join(td, 'raster')
        with open(src, 'w', encoding='utf-8') as f:
            f.write(RASTER_C)
        subprocess.run(['gcc', '-O2', '-Wall', '-Wextra', src, '-I/usr/include/freetype2', '-lfreetype', '-o', exe],
                       check=True)
        inp = '\n'.join('%x' % cp for cp in cps) + '\n'
        r = subprocess.run([exe, font_path, str(FONT_PX)],
                           input=inp, capture_output=True, text=True, check=True)
    glyphs = []
    for line in r.stdout.splitlines():
        parts = line.split()
        cp = int(parts[0], 16)
        rows = [int(x, 16) for x in parts[1:]]
        glyphs.append((cp, rows))
    return glyphs


def font_c_text(font_path, glyphs):
    lines = [
        '/* made by tools/mki18n.py from assets/i18n/zh-CN.json: do not edit',
        ' * Subset 11x10 CJK bitmap glyphs rasterized from %s' % os.path.basename(font_path),
        ' * (Droid Sans Fallback, Copyright Google Corp., Apache-2.0; see docs/THIRD-PARTY.md). */',
        '#include "ui/font_cjk.h"',
        '',
        'typedef struct {',
        '\tuint16_t cp;',
        '\tuint16_t rows[FONT_CJK_H];',
        '} CjkGlyph_t;',
        '',
        'static const CjkGlyph_t gFontCjk[] = {',
    ]
    for cp, rows in glyphs:
        ch = chr(cp)
        vals = ','.join('0x%03X' % r for r in rows)
        lines.append('\t{ 0x%04X, { %s } }, /* %s */' % (cp, vals, ch))
    lines += [
        '};',
        '',
        'const uint16_t *FONT_CjkGlyph(uint16_t cp)',
        '{',
        '\tint lo = 0, hi = (int)(sizeof gFontCjk / sizeof gFontCjk[0]) - 1;',
        '',
        '\twhile (lo <= hi) {',
        '\t\tint mid = lo + (hi - lo) / 2;',
        '\t\tuint16_t c = gFontCjk[mid].cp;',
        '',
        '\t\tif (c == cp)',
        '\t\t\treturn gFontCjk[mid].rows;',
        '\t\tif (c < cp)',
        '\t\t\tlo = mid + 1;',
        '\t\telse',
        '\t\t\thi = mid - 1;',
        '\t}',
        '\treturn 0;',
        '}',
        '',
    ]
    return '\n'.join(lines)


def parse_font_c_cps(path):
    text = open(path, encoding='utf-8').read()
    return [int(m, 16) for m in re.findall(r'^\s*\{\s*0x([0-9A-Fa-f]{4}),', text, re.M)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    ap.add_argument('--font', default=DEFAULT_FONT)
    args = ap.parse_args()

    catalogs = {}
    for lang, _, _ in LANGS:
        catalogs[lang] = load_catalog(lang)

    errs = []
    base_keys = set(catalogs['en'].keys())
    for lang, _, _ in LANGS:
        keys = set(catalogs[lang].keys())
        if keys != base_keys:
            missing = sorted(base_keys - keys)
            extra = sorted(keys - base_keys)
            errs.append('%s key mismatch: missing=%s extra=%s' % (lang, missing[:10], extra[:10]))
        errs.extend(check_budgets(lang, catalogs[lang]))

    want_cps = cjk_codepoints(catalogs['zh-CN'])

    if args.check:
        for lang, hdr, guard in LANGS:
            path = os.path.join(UI_DIR, hdr)
            want = header_text(lang, guard, catalogs[lang])
            got = open(path, encoding='utf-8').read() if os.path.exists(path) else None
            if got != want:
                errs.append('%s is out of date: run python3 tools/mki18n.py' % os.path.relpath(path, ROOT))
        font_c = os.path.join(UI_DIR, 'font_cjk.c')
        if not os.path.exists(font_c):
            errs.append('src/ui/font_cjk.c is missing: run python3 tools/mki18n.py')
        else:
            got_cps = parse_font_c_cps(font_c)
            if got_cps != sorted(set(got_cps)):
                errs.append('src/ui/font_cjk.c codepoints are not strictly sorted ascending')
            if got_cps != want_cps:
                miss = sorted(set(want_cps) - set(got_cps))
                extra = sorted(set(got_cps) - set(want_cps))
                errs.append('src/ui/font_cjk.c glyph set mismatch: missing=%s extra=%s' % (
                    ['U+%04X' % c for c in miss[:10]], ['U+%04X' % c for c in extra[:10]]))
        if errs:
            for e in errs:
                print('FAIL: ' + e)
            return 1
        print('i18n: %d keys, %d CJK glyphs, all ok' % (len(base_keys), len(want_cps)))
        return 0

    if errs:
        for e in errs:
            print('FAIL: ' + e)
        return 1

    os.makedirs(UI_DIR, exist_ok=True)
    for lang, hdr, guard in LANGS:
        path = os.path.join(UI_DIR, hdr)
        with open(path, 'w', encoding='utf-8', newline='\n') as f:
            f.write(header_text(lang, guard, catalogs[lang]))

    glyphs = rasterize_glyphs(args.font, want_cps)
    font_c = os.path.join(UI_DIR, 'font_cjk.c')
    with open(font_c, 'w', encoding='utf-8', newline='\n') as f:
        f.write(font_c_text(args.font, glyphs))
    print('generated %d keys for %d languages, %d CJK glyphs (%d bytes bitmap data)' % (
        len(base_keys), len(LANGS), len(glyphs), len(glyphs) * (2 + 2 * FONT_H)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
