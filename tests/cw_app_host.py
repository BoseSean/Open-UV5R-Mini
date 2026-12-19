#!/usr/bin/env python3
"""tests/cw_app_host.c: the MORSE app's CW RADIO screen (UV-5R-Mini-Apps/morseapp/cw.c and keyer.c) on the PC, with
the RF table, the contacts and the panel as recording stand-ins. It needs the apps checkout (UV5R_APPS or the
sibling ../UV-5R-Mini-Apps) and says so instead of failing when it is not there; in `make check`."""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'build', 'host')
APPS = os.environ.get('UV5R_APPS') or os.path.join(os.path.dirname(ROOT), 'UV-5R-Mini-Apps')
APP = os.path.join(APPS, 'morseapp')


def main():
    if not os.path.isfile(os.path.join(APP, 'cw.c')):
        print('skip: no apps checkout at %s (set UV5R_APPS)' % APPS)
        return 0
    with open(os.path.join(APP, 'manifest.json'), encoding='utf-8') as f:
        manifest = json.load(f)
    version = tuple(map(int, manifest['version'].split('.')))
    # The apps repository can still be on the previous release during a firmware build.
    flags = ['-DCW_LONG_PREP'] if version >= (1, 7) else []
    decoder = 'decoder.c' in manifest['sources']
    flags.append('-DCW_DECODER=%d' % decoder)
    extra = [os.path.join(APP, 'decoder.c'), os.path.join(ROOT, 'src', 'radio', 'morse.c')] if decoder else []
    os.makedirs(OUT, exist_ok=True)
    env = dict(os.environ, TMPDIR=OUT, TEMP=OUT, TMP=OUT)
    exe = os.path.join(OUT, 'cw_app_host.exe' if os.name == 'nt' else 'cw_app_host')
    r = subprocess.run(['gcc', *flags, '-std=c11', '-O1', '-Wall', '-Wextra', '-Werror',
                        '-I', os.path.join(ROOT, 'src'), '-I', APP,
                        os.path.join(ROOT, 'tests', 'cw_app_host.c'),
                        os.path.join(APP, 'cw.c'), os.path.join(APP, 'keyer.c'), *extra, '-o', exe],
                       env=env, capture_output=True, text=True)
    if r.returncode:
        sys.stdout.write(r.stdout + r.stderr)
        print('FAIL: tests/cw_app_host.c builds')
        return 1
    r = subprocess.run([exe], env=env, capture_output=True, text=True)
    sys.stdout.write(r.stdout)
    sys.stdout.write(r.stderr)
    return r.returncode


if __name__ == '__main__':
    raise SystemExit(main())
