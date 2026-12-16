#!/usr/bin/env python3
"""The web flasher's .ufw code (web/lib/ufw.js, run in Node) against our Python tools, on the real files.

  python tests/web_ufw_host.py [--app build/fw/firmware.bin]

Needs node, firmware/stock-nrf-v0.27-hw1.7.ufw, firmware/stock-nrfb-v0.04-hw1.7.ufw and MM9PDY's two to-stock patches in
firmware/, and both built apps (make, make nrfb). Checks, for each kind of radio: the JS result is byte for byte what tools/mkufw.py makes, tools/ufwcheck.py passes it, the
JS patch result equals tools/ufwpatch.py's, and the JS refuses the other kind's files and an app without an update mode.
"""
import argparse
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import json  # noqa: E402
from mkufw import build  # noqa: E402
from ufwpatch import apply_patch  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=ROOT, help='checkout with firmware/ and build/ (default: this one)')
    ap.add_argument('--app')
    a = ap.parse_args()
    fw = os.path.join(a.root, 'firmware')
    stock = os.path.join(fw, 'stock-nrf-v0.27-hw1.7.ufw')
    fws = lambda *n: os.path.join(fw, *n)
    b = os.path.join(a.root, 'build', 'fw')
    nrf = (stock, fws('uv5rmini-fw-to-stock-nrf-v0.27-hw1.7-1.1.0.patch.json'), a.app or os.path.join(b, 'firmware.bin'))
    nrfb = (fws('stock-nrfb-v0.04-hw1.7.ufw'), fws('uv5rmini-fw-to-stock-nrfb-v0.04-hw1.7-1.0.0.patch.json'), os.path.join(b, 'firmware-nrfb.bin'))
    nrfb05 = (fws('stock-nrfb-v0.05-hw1.7.ufw'), fws('uv5rmini-fw-to-stock-nrfb-v0.05-hw1.7-1.1.2.patch.json'), nrfb[2])
    ok = one('nrf', nrf, nrfb, a.root) & one('nrfb', nrfb, nrf, a.root)
    ok &= one('nrfb05', nrfb05, nrf, a.root) & one('nrfb05', nrfb05, nrfb, a.root)    # and V0.04 refused for V0.05
    ok &= one('nrfhw10', (fws('stock-nrf-v0.26-hw1.0.ufw'),) + nrf[1:], nrfb, a.root)     # its own V0.26 file, the V0.27 patch
    print('ALL OK' if ok else 'FAILED')
    sys.exit(0 if ok else 1)


def one(kind, mine, other, root):
    stock, patch, app = mine
    print('--- ' + kind)
    out = os.path.join(root, 'build', 'web-test.ufw')
    r = subprocess.run(['node', os.path.join(ROOT, 'tests', 'web_ufw.mjs'), kind, stock, other[0], patch, other[1], app, other[2], out])
    ok = r.returncode == 0
    sb = open(stock, 'rb').read()
    base = apply_patch(json.load(open(patch, encoding='utf-8')), sb)
    same_base = open(out + '.base', 'rb').read() == base
    print('%s JS patch result equals tools/ufwpatch.py' % ('ok  ' if same_base else 'BAD '))
    py = build(base, open(app, 'rb').read())
    same = open(out, 'rb').read() == py
    print('%s JS .ufw equals tools/mkufw.py byte for byte' % ('ok  ' if same else 'BAD '))
    c = subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'ufwcheck.py'), out, '--app', app],
                       capture_output=True, text=True)
    print('%s tools/ufwcheck.py: %s' % ('ok  ' if c.returncode == 0 else 'BAD ', c.stdout.strip().splitlines()[-1]))
    os.remove(out + '.base')
    return ok and same_base and same and c.returncode == 0


if __name__ == '__main__':
    main()
