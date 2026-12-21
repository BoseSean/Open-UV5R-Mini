#!/usr/bin/env python3
r"""Run CHIRP's own, unchanged UV-5R Mini driver against our programming mode (src/app/program.c) on the PC.

    python tests/chirp_host.py [--chirp PATH_TO_CHIRP_CHECKOUT] [--link cable|bt|all]
    python tests/chirp_host.py --names16 --chirp PATH_TO_CHIRP_CHECKOUT

Needs a checkout of CHIRP (git clone https://github.com/kk7ds/chirp; default: ../chirp next to this repo, or
E:/chirp-ref/chirp) and a host gcc. The external flash starts as your radio's dump (firmware/backups/external-*.bin,
git-ignored) if there is one, else empty with seeded settings. Checks: download matches the flash; a channel edited
in CHIRP and uploaded lands in flash; a second download returns exactly what was uploaded; an unchanged upload erases
nothing; calibration and unrelated flash stay unchanged.
With --names16, seed long names through channels.c and check full names after real
CHIRP uploads: unrelated edits preserve tails; RX/name changes, deletion, moves and
swaps cannot attach a mismatched tail. Legacy moves retain only the 12-byte prefix.

Links (default all): "cable" is the open build (no PROGRAM_BT) over the fake UART; "bt" is the Bluetooth edition's
build (PROGRAM_BT=1), CHIRP talking over the Bluetooth queue (PROGRAM_BtReceive in, BT_Send out), and the cable must
stay silent; "cable-bt" is that same build over the cable.
"""
import argparse
import ctypes
import glob
import os
import subprocess
import sys
import threading
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FLASH = 0x200000


def build(link, names16=False):
    """One library per link, so each run starts from a fresh state (and Windows keeps a loaded DLL locked)."""
    bt = link != 'cable'
    out = os.path.join(ROOT, 'build', 'host')
    os.makedirs(out, exist_ok=True)
    dll = os.path.join(out, 'chirp_host_' + link.replace('-', '_') + ('_names16' if names16 else '')
                       + ('.dll' if os.name == 'nt' else '.so'))
    src = os.path.join(ROOT, 'src')
    guard = os.path.join(src, 'app', 'serialguard.c')
    if sys.platform == 'darwin':
        from pathlib import Path
        host_guard = Path(out) / 'chirp_serialguard.c'
        host_guard.write_text(Path(guard).read_text().replace(
            'section(".ram2.serialguard")', 'section("__DATA,__serialguard")'))
        guard = str(host_guard)
    subprocess.run(['gcc', '-std=gnu11', '-O1', '-Wall', '-Wextra', '-Werror', '-shared', '-fPIC',
                    '-DPROGRAM_HOST_TEST', '-DCHANNELS_HOST_TEST', '-DSETTINGS_ENABLE_SAVE=1',
                    '-DCHANNEL_NAMES16=%d' % names16,
                    *(['-DCHIRP_LONG_TEST'] if names16 else []),
                    '-DPROGRAM_BT=%d' % bt, '-I', src,
                    os.path.join(ROOT, 'tests', 'chirp_host.c'), os.path.join(src, 'app', 'program.c'),
                    os.path.join(src, 'app', 'serial.c'),
                    guard,
                    os.path.join(src, 'store', 'settings.c'), os.path.join(src, 'radio', 'tones.c'), os.path.join(src, 'radio', 'txlock.c'),
                    *([os.path.join(src, 'store', 'channels.c')] if names16 else []), '-o', dll],
                   check=True)
    return ctypes.CDLL(dll)


class Pipe:
    """What CHIRP's driver sees as the serial port."""
    port = 'TEST'

    def __init__(self, lib, bt):
        self.lib, self.timeout, self.buf = lib, 1.5, b''
        self.feed = lib.test_feed_bt if bt else lib.test_feed

    def write(self, data):
        self.feed(bytes(data), len(data))

    def reset_input_buffer(self):
        self.buf = b''
        buffer = ctypes.create_string_buffer(4096)
        while self.lib.test_take(buffer, len(buffer)):
            pass

    def read(self, n):
        end = time.monotonic() + self.timeout
        while len(self.buf) < n and time.monotonic() < end:
            b = ctypes.create_string_buffer(4096)
            got = self.lib.test_take(b, 4096)
            self.buf += b.raw[:got]
            if not got:
                time.sleep(0.001)
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def log(self, msg):
        pass


def run(drv, link, names16=False):
    """The whole check list over one link; returns the names of the failed checks."""
    bt = link != 'cable'
    print('--- link: %s (%s build)' % (link, 'Bluetooth edition, PROGRAM_BT=1' if bt else 'open'))
    lib = build(link, names16)
    lib.test_flash.restype = ctypes.POINTER(ctypes.c_uint8 * FLASH)
    flash = lib.test_flash().contents
    dumps = sorted(glob.glob(os.path.join(ROOT, 'firmware', 'backups', 'external-*.bin')))
    if dumps and not names16:
        ctypes.memmove(flash, open(dumps[-1], 'rb').read()[:FLASH], FLASH)
        print('flash: %s' % os.path.basename(dumps[-1]))
    else:
        ctypes.memset(flash, 0xFF, FLASH)
        assert lib.test_seed() == 0
        # ANI separator/group enums must also be valid for get/set_settings.
        flash[0xA009] = flash[0xA00A] = 0
        print('flash: empty, settings seeded')
    assert lib.test_load(), 'settings logs not readable'
    # Open keeps NAME + FREQ outside the stock settings and CHIRP's write window.
    assert lib.test_display_fallback() == 0
    flash[0xA91D:0xA920] = bytes([3, 252, ord('D')])
    long_names = {}
    if names16:
        lib.test_long_seed.argtypes = [ctypes.c_uint16, ctypes.c_uint32, ctypes.c_char_p]
        lib.CHANNEL_LoadName.argtypes = [ctypes.c_uint16, ctypes.c_char_p]
        lib.CHANNEL_LoadName.restype = ctypes.c_bool
        for number in [1, 2, 3, 4, 6, 7, 8, 9, 512, 513, 999]:
            name = 'LONG CH %04d XYZ' % number
            assert len(name) == 16
            assert lib.test_long_seed(number - 1, 14500000 + number * 100, name.encode()) == 0
            long_names[number] = name

    def full_name(number):
        name = ctypes.create_string_buffer(17)
        return name.value.decode() if lib.CHANNEL_LoadName(number - 1, name) else None

    before = bytes(flash)

    stop = threading.Event()
    sessions = []

    def radio_loop():                                     # the app's main loop, as far as programming goes
        while not stop.is_set():
            r = lib.test_poll()
            if r:
                sessions.append(r)
            time.sleep(0.01)
    threading.Thread(target=radio_loop, daemon=True).start()

    def wait_session(n):
        end = time.monotonic() + 10
        while len(sessions) < n and time.monotonic() < end:
            time.sleep(0.05)
        assert len(sessions) >= n, 'session did not end'

    fails = []

    def check(name, ok, detail=''):
        print('%-48s %s %s' % (name, 'ok' if ok else 'FAILED', detail))
        if not ok:
            fails.append(name)

    def download():
        r = drv.UV5RMini(Pipe(lib, link == 'bt'))
        r.status_fn = lambda s: None
        r.sync_in()
        return r

    t = time.monotonic()
    r1 = download()
    img = r1.get_mmap().get_packed()
    wait_session(1)
    check('download (%.1f s)' % (time.monotonic() - t), len(img) == drv.UV5RMini.MEM_TOTAL)
    check('channels = flash 0x0000-0x7FFF', img[:0x8000] == before[:0x8000],
          str([(hex(i), before[i], img[i]) for i in range(0x8000) if before[i] != img[i]][:8]))
    check('DTMF = flash 0xA000-0xA1BF', img[0x8080:0x8240] == before[0xA000:0xA1C0])
    check('session that only read writes nothing', sessions[0] == 1 and bytes(flash) == before)
    r1.set_settings(r1.get_settings())
    check('unchanged driver reads/applies display settings', r1.get_mmap().get_packed()[0x800D:0x800F] == bytes([0, 0]))
    m = r1.get_memory(1)
    print('  channel 1 as CHIRP reads it: %s %.5f MHz %s' % (m.name.strip() or '(no name)', m.freq / 1e6, m.mode))

    m = r1.get_memory(5)
    m.empty, m.freq, m.name, m.mode, m.duplex, m.offset = False, 145500000, 'CHIRP5', 'FM', '', 0
    r1.set_memory(m)
    if names16:
        check('CHIRP reads the 12-character prefixes', all(
            r1.get_memory(n).name == name[:12] for n, name in long_names.items()))
        m = r1.get_memory(1)
        m.skip = 'S'                   # a non-identity edit retains the full name
        r1.set_memory(m)
        m = r1.get_memory(2)
        m.freq += 25000
        r1.set_memory(m)
        m = r1.get_memory(3)
        m.name = 'RENAMED'
        r1.set_memory(m)
        m = r1.get_memory(4)
        m.empty = True
        r1.set_memory(m)
        moved = r1.get_memory(6)
        moved.number = 7
        r1.set_memory(moved)
        m = r1.get_memory(6)
        m.empty = True
        r1.set_memory(m)
        a, b = r1.get_memory(8), r1.get_memory(9)
        a.number, b.number = 9, 8
        r1.set_memory(a)
        r1.set_memory(b)
    up = r1.get_mmap().get_packed()
    e0 = lib.test_count(0)
    t = time.monotonic()
    r1.sync_out()
    wait_session(2)
    check('upload (%.1f s, %d erases)' % (time.monotonic() - t, lib.test_count(0) - e0), sessions[1] == 2)
    check('channels in flash = uploaded image', bytes(flash)[:0x8000] == up[:0x8000])
    check('DTMF in flash = uploaded image', bytes(flash)[0xA000:0xA1C0] == up[0x8080:0x8240])
    check('Open display preferences survive upload', bytes(flash)[0xA91D:0xA920] == before[0xA91D:0xA920])
    expected_high = bytearray(before[0xB000:])
    if names16:
        for number in [2, 3, 4, 6, 7, 8, 9]:
            expected_high[0xBE000 - 0xB000 + (number - 1) * 8] = 0
    check('only expected suffix invalidations past 0xB000', bytes(flash)[0xB000:] == expected_high)
    check('no refused or bad writes', lib.test_count(2) == 0 and lib.test_count(3) == 0)
    if names16:
        expected = {1: long_names[1], 2: long_names[2][:12], 3: 'RENAMED', 4: None,
                    6: None, 7: long_names[6][:12], 8: long_names[9][:12], 9: long_names[8][:12],
                    512: long_names[512], 513: long_names[513], 999: long_names[999]}
        for number, name in expected.items():
            check('long name after CHIRP upload: slot %d' % number,
                  full_name(number) == name, repr(full_name(number)))
        check('changed identities permanently clear their tails',
              all(flash[0xBE000 + (n - 1) * 8] == 0 for n in [2, 3, 4, 6, 7, 8, 9]))

    r2 = download()
    wait_session(3)
    back = r2.get_mmap().get_packed()
    diff = [i for i in range(len(up)) if up[i] != back[i]]
    check('second download = uploaded image', not diff, ('differs at %s' % ', '.join('0x%X' % i for i in diff[:8]))
          if diff else '')
    m2 = r2.get_memory(5)
    check('channel 5 reads back', m2.freq == 145500000 and m2.name.strip() == 'CHIRP5',
          '%s %.5f' % (m2.name.strip(), m2.freq / 1e6))

    e0 = lib.test_count(0)
    r2.sync_out()
    wait_session(4)
    check('unchanged upload erases nothing', lib.test_count(0) == e0, '%d erases' % (lib.test_count(0) - e0))
    if names16:
        check('repeat upload retains the same full names', all(full_name(n) == name for n, name in expected.items()))
    if link == 'bt':
        check('nothing sent on the cable', lib.test_count(4) == 0, '%d UART sends' % lib.test_count(4))

    # the power-on picture ("P"/"Q", ours: the web page's upload, web/lib/radio.js)
    before = bytes(flash)
    pipe = Pipe(lib, link == 'bt')
    pipe.write(b'PROGRAMCOLORPROU')
    check('picture: hello acked', pipe.read(1) == b'\x06')
    pic = bytes((i * 7 + (i >> 8)) & 0xFF for i in range(128 * 128 * 2))
    acks = b''
    for off in range(0, len(pic), 0x80):
        pipe.write(b'P' + bytes([off >> 8, off & 0xFF, 0x80]) + pic[off:off + 0x80])
        acks += pipe.read(1)
    back = b''
    for off in range(0, len(pic), 0x80):
        pipe.write(b'Q' + bytes([off >> 8, off & 0xFF, 0x80]))
        r = pipe.read(4 + 0x80)
        back += r[4:]
    pipe.write(b'P' + bytes([0x7F, 0xC0, 0x80]) + bytes(0x80))   # past the picture's end: refused
    late = pipe.read(1)
    pipe.write(b'PROGRAMCOLORPROU' * 6)   # a hello sent again inside the session must not write the picture
    pipe.write(b'E')
    wait_session(5)
    pipe.reset_input_buffer()             # the stray hello's replies
    check('picture: every block acked', acks == b'\x06' * (len(pic) // 0x80))
    check('picture: in flash at 0x0C0000', bytes(flash)[0xC0000:0xC8000] == pic)
    check('picture: read back the same', back == pic)
    check('picture: a block past its end refused', late != b'\x06', repr(late))
    check('picture: nothing else changed', bytes(flash)[0xC8000:] == before[0xC8000:]
          and bytes(flash)[0xB000:0xC0000] == before[0xB000:0xC0000])

    # the zone table (store/zones.h), 64 bytes a frame, scrambled as CHIRP's frames are; 0xC000 empties the sector
    def crypt(b):
        return bytes(x if k == 0x20 or x in (0, 0xFF, k, k ^ 0xFF) else x ^ k
                     for x, k in zip(b, (b'CO 7' * len(b))[:len(b)]))
    pipe = Pipe(lib, link == 'bt')
    pipe.write(b'PROGRAMCOLORPROU')
    check('zones: hello acked', pipe.read(1) == b'\x06')
    before = bytes(flash)
    head, names = bytes(range(64)), bytes(range(100, 164))
    acks, got = b'', []
    for addr, data in ((0xC800, names), (0xC000, head), (0xC200, names)):   # the stray one goes with the erase
        pipe.write(b'W' + bytes([addr >> 8, addr & 0xFF, 64]) + crypt(data))
        acks += pipe.read(1)
    for addr in (0xC000, 0xC200, 0xC800):
        pipe.write(b'R' + bytes([addr >> 8, addr & 0xFF, 64]))
        got.append(crypt(pipe.read(68)[4:]))
    pipe.write(b'R' + bytes([0x90, 0x40, 4]))                             # the TX lock, ours: HAM, ITU or US
    lock = crypt(pipe.read(8)[4:])
    check('TX lock read', lock[:2] == b'T' and lock[3] == 0, repr(lock))
    pipe.write(b'W' + bytes([0xB0, 0x00, 64]) + crypt(head))            # the stock logs: refused
    late = pipe.read(1)
    pipe.write(b'E')
    wait_session(6)
    check('zones: written and read back', acks == b'\x06' * 3 and got == [head, names, b'\xFF' * 64])
    check('zones: 0xB000 refused', late != b'\x06', repr(late))
    check('zones: only their sector changed', bytes(flash)[:0xC000] == before[:0xC000]
          and bytes(flash)[0xD000:] == before[0xD000:])
    if names16:
        from chirp import memmap
        r2._mmap = memmap.MemoryMapBytes(img)
        r2.process_mmap()
        r2.sync_out()
        wait_session(7)
        for number in [2, 3, 4, 6, 7, 8, 9]:
            check('restored legacy record cannot revive tail: %d' % number,
                  full_name(number) == long_names[number][:12], repr(full_name(number)))
        check('unrelated suffix survives restore', full_name(1) == long_names[1])
    stop.set()
    return ['%s: %s' % (link, f) for f in fails]


def main():
    ap = argparse.ArgumentParser()
    here = [os.path.join(os.path.dirname(ROOT), 'chirp'), 'E:/chirp-ref/chirp']
    ap.add_argument('--chirp', default=next((p for p in here if os.path.isdir(p)), here[0]))
    ap.add_argument('--link', choices=['cable', 'bt', 'cable-bt', 'all'], default='all')
    ap.add_argument('--names16', action='store_true', help='test extended names through real CHIRP uploads')
    a = ap.parse_args()
    if not os.path.isdir(os.path.join(a.chirp, 'chirp', 'drivers')):
        sys.exit('no CHIRP checkout at %s (git clone https://github.com/kk7ds/chirp)' % a.chirp)
    sys.path.insert(0, a.chirp)
    import builtins
    builtins._ = lambda s: s                              # CHIRP's gettext, as its app installs it
    from chirp import chirp_common, platform               # noqa: E402,F401
    from chirp.drivers import baofeng_uv17Pro as drv      # noqa: E402
    plat = platform.get_platform()
    plat.is_ble_serial = lambda s: False                  # a serial port (cable, or a Bluetooth SPP COM port)

    fails = []
    for link in (['cable', 'bt', 'cable-bt'] if a.link == 'all' else [a.link]):
        fails += run(drv, link, a.names16)
    print('ALL OK' if not fails else 'FAILED: %s' % ', '.join(fails))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
