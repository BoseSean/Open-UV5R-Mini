#!/usr/bin/env python3
"""Roadmap 1.9: tests of the flasher's update-mode guard (tools/uv5r_flasher.py), on the PC.

    python tests/flasher_guard.py

Checks that the marker of each kind of radio (src/variant/*.c) names exactly the windows src/driver/flash.c may write
with that kind's values, that the guard accepts it only with the rescue warning, refuses markers that reach into VM
or the rest of PRCT, and refuses an app with neither marker nor the stock update mode. With your own stock file in firmware/, it
also checks that the stock app passes as the stock update mode and that a change in its update code is caught.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import uv5r_flasher as F  # noqa: E402

fails = 0


def check(cond, what):
    global fails
    print('%-60s %s' % (what, 'ok' if cond else 'FAIL'))
    fails += not cond


def main():
    # the windows flash.c allows: the app area and the loader slot of the kind linked in (update.h: vm_end - 0x4000)
    flash = open(os.path.join(ROOT, 'src', 'driver', 'flash.c'), encoding='utf-8').read()
    upd = open(os.path.join(ROOT, 'src', 'update', 'update.h'), encoding='utf-8').read()
    w = re.findall(r'#define WRITABLE\(a, n\) (.*?)\s*$', flash, re.M)
    check(w == ['(IN_AREA(a, n, MAP_FL(MAP_SYSTEM), MAP_FL(MAP_END)) || IN_AREA(a, n, UPDATE_STORE_LO, UPDATE_VM_END))',
                'IN_AREA(a, n, MAP_FL(MAP_MODULES), MAP_FL(MAP_END))'],
          'src/driver/flash.c WRITABLE: the core never itself, the system never the core')
    m = open(os.path.join(ROOT, 'src', 'module', 'map.h'), encoding='utf-8').read()
    mp = {k: int(v, 16) for k, v in re.findall(r'#define (MAP_\w+)\s+0x([0-9A-Fa-f]+)u', m)}
    core = (mp['MAP_SYSTEM'] - mp['MAP_XIP'] + mp['MAP_FLASH'], mp['MAP_END'] - mp['MAP_XIP'] + mp['MAP_FLASH'])
    check(core == (0xA000, 0x7B000) and mp['MAP_CORE'] < mp['MAP_SYSTEM'] < mp['MAP_MODULES'] < mp['MAP_END'],
          'src/module/map.h: the core is below everything that may be written')
    check(re.search(r'#define UPDATE_VM_END\s+\(gVariant\.vm_end\)', upd) is not None
          and re.search(r'#define UPDATE_STORE_LO\s+\(UPDATE_VM_END - 0x4000u\)', upd) is not None,
          'src/update/update.h: the slot is the last 16 KB of VM')
    markers = {}
    for kind_, want in (('nrf', (0x94000, 0xFE000)), ('nrfb', (0x95000, 0xFD000))):
        src = open(os.path.join(ROOT, 'src', 'variant', kind_ + '.c'), encoding='utf-8').read()
        val = {k: int(v, 16) for k, v in re.findall(r'\.(vm_addr|vm_end)\s*=\s*0x([0-9A-Fa-f]+)u', src)}
        check((val.get('vm_addr'), val.get('vm_end')) == want, '%s: VM area 0x%X-0x%X' % ((kind_,) + want))
        ms = re.findall(r'"(OPENUV5R-UPDATE-MODE/1 writes=[^"]*)"', src)
        check(len(ms) == 1, '%s: one marker' % kind_)
        markers[kind_] = ms[0].encode() if ms else b''
        spec = ms[0].split('=', 1)[1].rstrip(';') if ms else ''
        mwins = sorted(tuple(int(x, 16) for x in s.split('-')) for s in spec.split(',') if s)
        check(mwins == [core, (want[1] - 0x4000, want[1])], '%s: marker windows = WRITABLE: %s' % (kind_, spec))
    marker = markers['nrf']
    check(F.update_mode_status(markers['nrfb'], None)[0] == 'none', "this (NRF) flasher refuses NRFB's marker")

    app = b'\0' * 64 + marker + b'\0' * 64
    kind, detail = F.update_mode_status(app, None)
    check(kind == 'ours', 'our marker recognised: %s' % detail)
    checks = [('Update mode', kind != 'none', detail)]
    check(F.needs_rescue_warning(checks), 'our update mode still needs the rescue warning')
    for bad in (b'writes=1000-7C000,94000-FE000;', b'writes=1000-94000;', b'writes=FA000-FF000;', b'writes=;',
                b'writes=12;'):
        k, d = F.update_mode_status(b'OPENUV5R-UPDATE-MODE/1 ' + bad, None)
        check(k == 'none', 'refused: %s' % bad.decode())
    check(F.update_mode_status(b'\0' * 1000, None)[0] == 'none', 'no marker, no stock code: refused')
    check(F.update_mode_status(b'', None)[0] == 'none', 'no app: refused')

    stock = os.path.join(ROOT, 'firmware', 'stock-nrf-v0.27-hw1.7.ufw')
    if os.path.exists(stock):
        st = open(stock, 'rb').read()
        _, f = F.ufw_files(st)
        o, n, _ = f['flash.bin']
        _, sapp, _ = F.area_report(st[o:o + n])
        check(F.update_mode_status(sapp, sapp)[0] == 'stock', 'stock app: stock update mode')
        for lo, hi in F.STOCK_UPDATE_CODE:
            b = bytearray(sapp)
            b[(lo + hi) // 2 - F.APP_BASE] ^= 0x01
            if F.update_mode_status(bytes(b), sapp)[0] != 'none':
                check(False, 'change at 0x%08X caught' % ((lo + hi) // 2))
                break
        else:
            check(True, 'a change in any stock update-mode range is caught')
    else:
        print('(no firmware/stock-nrf-v0.27-hw1.7.ufw: stock checks skipped)')

    stn = os.path.join(ROOT, 'firmware', 'stock-nrfb-v0.04-hw1.7.ufw')
    pn = os.path.join(ROOT, 'firmware', 'uv5rmini-fw-to-stock-nrfb-v0.04-hw1.7-1.0.0.patch.json')
    if os.path.exists(stn) and os.path.exists(pn):
        stb = open(stn, 'rb').read()
        img = F.apply_patch(json.load(open(pn, encoding='utf-8')), stb)
        check(F.is_to_stock_image(img, 'nrfb') and not F.is_to_stock_image(img[:-1], 'nrfb'),
              'the NRFB to-stock image is pinned by SHA-256; a changed one is not')
        # what a .json patch may stand on: the image itself, when the app does not say what its update mode is
        # (MM9PDY's NRFB app is the stock app, so the stock check catches that one before the pin)
        real = F.update_mode_status
        F.update_mode_status = lambda *a, **k: ('none', 'no mode')
        try:
            chk = {c: (ok, d) for c, ok, d in F.check_image(img, stb, 'nrfb', pinned_patch=True)}
            check(chk.get('Update mode', (False, ''))[0], 'the pinned image passes when its app says nothing')
            chk = {c: (ok, d) for c, ok, d in F.check_image(stb, stb, 'nrfb', pinned_patch=True)}
            check(not chk.get('Update mode', (False, ''))[0], 'another image does not pass on the pin')
        finally:
            F.update_mode_status = real
    else:
        print('(no NRFB stock file or to-stock patch: the pinned-image checks skipped)')

    print('ALL OK' if not fails else '%d FAILED' % fails)
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
