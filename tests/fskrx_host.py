#!/usr/bin/env python3
r"""Test src/radio/fskrx.c on the PC: builds tests/fskrx_host.c with the host gcc and plays FIFO words recorded on a radio
(tests/data/fskrx_2x.txt) through the driver's mode 2 (Bell 202 at 2 samples a bit, issue 164). Needs a host gcc
(MSYS2 mingw64 on Windows: C:\msys64\mingw64\bin first on PATH).

    python tests/fskrx_host.py
"""
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    out = os.path.join(ROOT, 'build', 'host')
    os.makedirs(out, exist_ok=True)
    exe = os.path.join(out, 'fskrx_host' + ('.exe' if os.name == 'nt' else ''))
    src = [os.path.join(ROOT, 'tests', 'fskrx_host.c')] + \
          [os.path.join(ROOT, 'src', 'radio', f) for f in ('fskrx.c', 'ax25.c')]
    subprocess.run(['gcc', '-std=c11', '-O2', '-Wall', '-Wextra', '-Werror',
                    '-I', os.path.join(ROOT, 'src')] + src + ['-o', exe], check=True)
    r = subprocess.run([exe, os.path.join(ROOT, 'tests', 'data', 'fskrx_2x.txt')], capture_output=True, text=True)
    print(r.stdout.rstrip())
    return r.returncode


if __name__ == '__main__':
    sys.exit(main())
