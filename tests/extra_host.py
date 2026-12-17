#!/usr/bin/env python3
"""The sums in the extra apps (UV-5R-Mini-Apps, or UV5R_APPS): MDC ID reads an encoded packet in every bit order and refuses a damaged one; SAT's pass
length, elevation and Doppler against the same geometry worked out here; then
each app drawn with a stand-in LCD, screens in build/ui/extra_*.ppm.   python tests/extra_host.py"""
import json, math, os, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APPS = os.environ.get('UV5R_APPS') or os.path.join(os.path.dirname(ROOT), 'UV-5R-Mini-Apps')
OUT = os.path.join(ROOT, 'build', 'extra_host')
os.makedirs(OUT, exist_ok=True)

def part(name, a, b):
    t = open(os.path.join(APPS, name[:-2], name), encoding='utf-8').read()
    return t[t.index(a):t.index(b)]

open(os.path.join(OUT, 'dec.h'), 'w').write(part('mdcid.c', 'static uint16_t crc', 'static void got'))
open(os.path.join(OUT, 'sat.h'), 'w').write(part('sat.c', 'static const struct', 'static void listen'))
exe = os.path.join(OUT, 'extra.exe')
subprocess.run(['gcc', '-std=c11', '-Wall', '-Wno-unused-variable', '-o', exe, os.path.join(ROOT, 'tests', 'extra_host.c'), '-I' + OUT], check=True)
r = subprocess.run([exe], stdout=subprocess.PIPE, text=True)
bad = r.returncode != 0
for l in r.stdout.splitlines():
    if not l.startswith('SAT'):
        print(l)
        continue
    _, down, km, el, t, half, got_el, got = l.split()
    down, km, el, t, half, got_el, got = float(down), float(km), float(el), float(t), float(half), float(got_el), float(got)
    R, o = 6371.0, 6371.0 + km
    near = math.acos(R / o * math.cos(math.radians(el))) - math.radians(el)
    w = math.sqrt(398600 / o ** 3)
    want_half = math.acos(min(1, R / o / math.cos(near))) / w
    def rng(x): return math.sqrt(R * R + o * o - 2 * R * o * math.cos(near) * math.cos(w * x))
    v = (rng(t + .05) - rng(t - .05)) / .1
    want = -v / 299792.458 * down
    want_el = math.degrees(math.asin(max(-1, min(1, (o * math.cos(near) * math.cos(w * t) - R) / rng(t)))))
    ok = abs(half - want_half) < 2 and abs(want - got) < 12 and abs(max(0, want_el) - got_el) < 1.5
    bad |= not ok
    if not ok:
        print('FAIL', l, want_half, want_el, want)
SRC = os.path.join(ROOT, 'src')
UI = os.path.join(ROOT, 'build', 'ui')
os.makedirs(UI, exist_ok=True)
J = ['STAR', 'HASH'] + list('12345678') + ['MENU', '5t', 'MENU', '3', '5t']       # AES TEXT: into a server's channel 3
RUNS = {
    'glass': ['2', '400t', 'STAR'], 'level': ['200t', '1', 'MENU', '100t', '2'], 'sat': ['HASH', 'MENU', '20000t'], 'mdcid': ['50t'],
    'tonecall': ['MENU', '50t'], 'metronome': ['MENU', '130t'], 'calc': ['1', '2', 'STAR', '5', 'AB', '8', 'MENU'], 'bitchat': ['3', '5t', 'EXIT', '1', '2', '2'], 'mines': ['5', '20t', '4', '4', '0'],
    'breakout': ['5', '200t'], 'antenna': [], 'dodge': ['4', '300t'], 'cwbeacon': ['2'], 'reflex': ['MENU', '600t', '5'],
    'aestext': [J + x for x in (['EXIT', 'EXIT'], ['EXIT'], ['1', '4', '4', 'HASH'] + list('1234567890123456789') + ['MENU', '900t'], ['1', '2', '3'], ['3', 'DOWN', 'MENU'], ['EXIT', 'EXIT', '0'])],
}
for n, keys in RUNS.items():
    exe = os.path.join(OUT, n + '.exe')
    man = json.load(open(os.path.join(APPS, n, 'manifest.json'), encoding='utf-8'))
    inc = ['-I', os.path.join(ROOT, 'tests'), '-I', os.path.join(ROOT, 'tests', 'stubs'), '-I', SRC]
    objs, appfile = [], os.path.join(APPS, n, man.get('source', '')).replace(os.sep, '/')
    if 'sources' in man:                             # several files of C++ (and C): each on its own, the harness only calls the app
        appfile = 'app_extern.h'
        for f in man['sources']:
            if f.endswith(('.c', '.cpp')):
                objs.append(os.path.join(OUT, n + '_' + f + '.o'))
                subprocess.run((['g++', '-std=c++17', '-include', os.path.join(ROOT, 'tests', 'cxx_app.hpp')] if f.endswith('.cpp') else ['gcc', '-std=c11']) +
                               ['-O1', '-Wall', '-Wno-attributes', '-Wno-unknown-pragmas', '-fno-exceptions', '-c', '-o', objs[-1], os.path.join(APPS, n, f)] + inc, check=True)
    subprocess.run(['gcc', '-std=c11', '-O1', '-Wall', '-Wno-attributes', '-DAPPFILE="%s"' % appfile] + inc + ['-o', exe, os.path.join(ROOT, 'tests', 'extra_preview.c')] + objs +
                   [os.path.join(SRC, 'ui', f) for f in ('helper.c', 'font.c', 'userfont.c', 'icons.c', 'status.c', 'textentry.c', '../driver/crypt.c', 'screen_apps.c', '../radio/morse.c')], check=True)
    for i, more in enumerate(keys if keys and isinstance(keys[0], list) else [keys]):
        r = subprocess.run([exe, os.path.join(UI, 'extra_%s%s.ppm' % (n, i or ''))] + more, stdout=subprocess.PIPE, text=True)
        print(n, r.stdout.strip())
        bad |= r.returncode != 0 or 'on_air 1' in r.stdout
print('FAILED' if bad else 'ALL OK')
sys.exit(bad)
