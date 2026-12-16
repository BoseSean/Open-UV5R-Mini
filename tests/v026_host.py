#!/usr/bin/env python3
"""The image for a radio that came with NRF V0.26 (hardware V1.0): the V0.26 file, the loader of the V0.27 patch and
our app. Needs firmware/stock-nrf-v0.26-hw1.0.ufw, the V0.27 patch and build/fw/firmware.bin; with a V0.26 flash dump
(firmware/v1.0-briand/internal-a.bin) it checks that the stock way back writes the radio's own bytes.
python tests/v026_host.py"""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
from mkufw import APP_AREA, app_area_crypt, build
from uv5r_flasher import APP_LEN_V026, apply_patch, area_report, check_image, kind_of_stock, ufw_files

def rd(*p):
    path = os.path.join(ROOT, *p)
    return open(path, 'rb').read() if os.path.exists(path) else None

stock = rd('firmware', 'stock-nrf-v0.26-hw1.0.ufw')
patch = rd('firmware', 'uv5rmini-fw-to-stock-nrf-v0.27-hw1.7-1.1.0.patch.json')
ours = rd('build', 'fw', 'firmware.bin')
if not (stock and patch and ours):
    print('skipped: needs firmware/stock-nrf-v0.26-hw1.0.ufw, the V0.27 patch and build/fw/firmware.bin')
    sys.exit(0)
bad = 0
def check(ok, what):
    global bad
    bad += not ok
    print(('ok    ' if ok else 'FAIL  ') + what)

def flash_of(u):
    o, n, _ = ufw_files(u)[1]['flash.bin']
    return u[o:o + n]

check(kind_of_stock(stock) == 'nrfhw10', 'the V0.26 file is known as nrfhw10')
base = apply_patch(json.loads(patch), stock)          # its result is pinned
for name, img in (('our image', build(base, ours)), ('stock V0.26', base)):
    for c, ok, detail in check_image(img, stock, 'nrfhw10'):
        check(ok, '%s: %s (%s)' % (name, c, detail))
    ok, app, _ = area_report(flash_of(img))
    check(ok and len(app) == APP_LEN_V026, '%s: app slot 0x%X' % (name, len(app)))
dump = rd('firmware', 'v1.0-briand', 'internal-a.bin')
if dump:
    a = app_area_crypt(flash_of(base)[APP_AREA:], 0)
    b = app_area_crypt(dump[0x1000 + APP_AREA:0x1000 + APP_AREA + len(a)], 0)
    check(a == b, "stock V0.26: all 0x%X bytes an update writes are the radio's own" % len(a))
    check(flash_of(base)[:APP_AREA] == dump[0x1000:0x1000 + APP_AREA], "stock V0.26: the boot area is the radio's own")
else:
    print('skipped: the comparison with a V0.26 dump')
print('FAILED' if bad else 'all ok')
sys.exit(1 if bad else 0)
