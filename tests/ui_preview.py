#!/usr/bin/env python3
r"""Build and run tests/ui_preview.c (src/ui/screen_main.c with a stand-in LCD) on the PC, and write the screens it
draws as PNGs (4x size) into build/ui/, to look at before anything goes on a radio.

  python tests/ui_preview.py
  python tests/ui_preview.py --screenshots     # also copy them to docs/screenshots/ (README pictures)
  python tests/ui_preview.py --lang zh-CN      # Simplified Chinese (UI_LANG=1) into build/ui-zh-CN/
"""
import os
import struct
import subprocess
import sys
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src')
NAMES16 = '--names16' in sys.argv[1:]
OUT = os.path.join(ROOT, 'build', 'ui-names16' if NAMES16 else 'ui')
SCALE = 4


def ppm_to_png(ppm, png):
    data = open(ppm, 'rb').read()
    parts = data.split(b'\n', 3)
    w, h = map(int, parts[1].split())
    px = parts[3]
    rows = []
    for y in range(h):
        row = px[y * w * 3:(y + 1) * w * 3]
        big = b''.join(row[x * 3:x * 3 + 3] * SCALE for x in range(w))
        rows.extend([b'\x00' + big] * SCALE)

    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xFFFFFFFF)
    with open(png, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w * SCALE, h * SCALE, 8, 2, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(b''.join(rows), 9)) + chunk(b'IEND', b''))


def main():
    args = sys.argv[1:]
    lang = 'en'
    if '--lang' in args:
        i = args.index('--lang')
        if i + 1 >= len(args):
            print('missing value for --lang', file=sys.stderr)
            return 2
        lang = args[i + 1]
    if lang == 'en':
        out = OUT
        extra = []
    elif lang == 'zh-CN':
        out = os.path.join(ROOT, 'build', 'ui-names16-zh-CN' if NAMES16 else 'ui-zh-CN')
        extra = ['-DUI_LANG=1', os.path.join(SRC, 'ui', 'font_cjk.c')]
    else:
        print('unknown --lang %r (expected en or zh-CN)' % lang, file=sys.stderr)
        return 2
    if NAMES16:
        extra.append('-DCHANNEL_NAMES16=1')
    os.makedirs(out, exist_ok=True)
    exe = os.path.join(out, 'ui_preview.exe')
    subprocess.run(['gcc', '-std=c11', '-O1', '-Wall', '-Wextra', '-Werror',
                    '-Wno-attributes', '-I', os.path.join(ROOT, 'tests', 'stubs'), '-I', SRC,
                    os.path.join(ROOT, 'tests', 'ui_preview.c'), os.path.join(SRC, 'ui', 'screen_main.c'), os.path.join(SRC, 'ui', 'screen_menu.c'),
                    os.path.join(SRC, 'ui', 'screen_apps.c'), os.path.join(SRC, 'ui', 'status.c'),
                    os.path.join(SRC, 'ui', 'helper.c'), os.path.join(SRC, 'ui', 'font.c'),
                    os.path.join(SRC, 'ui', 'userfont.c'),
                    os.path.join(SRC, 'ui', 'icons.c'),
                    os.path.join(SRC, 'app', 'weather.c'), os.path.join(SRC, 'app', 'heard.c'),
                    os.path.join(SRC, 'ui', 'font6x6.c'), os.path.join(SRC, 'ui', 'font9x12.c')] + extra + [
                    '-o', exe], check=True)
    r = subprocess.run([exe, out])
    for fn in sorted(os.listdir(out)):
        if fn.endswith('.ppm'):
            ppm_to_png(os.path.join(out, fn), os.path.join(out, fn[:-4] + '.png'))
            os.remove(os.path.join(out, fn))
    print('previews in %s' % os.path.relpath(out, ROOT))
    if '--screenshots' in args and lang == 'en' and r.returncode == 0:
        shots = os.path.join(ROOT, 'docs', 'screenshots')
        os.makedirs(shots, exist_ok=True)
        for fn in sorted(os.listdir(out)):
            if fn.endswith('.png'):
                with open(os.path.join(out, fn), 'rb') as a, open(os.path.join(shots, fn), 'wb') as b:
                    b.write(a.read())
        print('screenshots in %s' % os.path.relpath(shots, ROOT))
    return r.returncode


if __name__ == '__main__':
    sys.exit(main())
