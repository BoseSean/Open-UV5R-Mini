"""nxdn_host.py: NXDN (UV-5R-Mini-Apps/nxdn, or UV5R_APPS): its receiver (nxdnrx.c) on the PC with frames made here.
Voice-call superframes (4 frames, SACCH parts 1/4..4/4, RAN, source, destination), then FSK at 2400 symbols a second, shaped,
at 24 000 a second, with noise and the wire's DC level."""
import ctypes, os, subprocess, sys
import numpy as np
from scipy import signal
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APPS = os.environ.get('UV5R_APPS') or os.path.join(os.path.dirname(ROOT), 'UV-5R-Mini-Apps')
D = os.path.join(APPS, 'nxdn')
OUT = os.path.join(ROOT, 'build', 'host')
os.makedirs(OUT, exist_ok=True)
dll = os.path.join(OUT, 'nxdn.dll')
stub = os.path.join(OUT, 'nxdn_stub.c')
open(stub, 'w').write('#include "nxdn.h"\n#include <string.h>\nuint8_t gV[4096][9]; uint32_t nV;\n'
                      'void NXDN_Voice(const uint8_t b[9]) { if (nV < 4096) memcpy(gV[nV], b, 9); nV++; }\n'
                      'uint8_t gC[19]; uint32_t nC;\nvoid NXDN_Cac(const uint8_t m[19]) { memcpy(gC, m, 19); nC++; }\n')
env = dict(os.environ, PATH=os.environ['PATH'] + os.pathsep + r'C:\msys64\mingw64\bin')
subprocess.run(['gcc', '-std=c11', '-O2', '-Wall', '-Wextra', '-shared', '-fPIC', '-I', D, '-o', dll, stub, os.path.join(D, 'nxdnrx.c')], check=True, env=env)
if os.name == 'nt' and os.path.isdir('C:/msys64/mingw64/bin'):
    os.add_dll_directory('C:/msys64/mingw64/bin')
L = ctypes.CDLL(dll)


class St(ctypes.Structure):
    _fields_ = [(n, ctypes.c_uint32) for n in ('syncs', 'lich_ok', 'lich_bad', 'sacch_ok', 'sacch_bad', 'voice', 'rcch', 'rtch', 'rdch', 'lost')] + \
               [('ran', ctypes.c_uint8), ('last_lich', ctypes.c_uint8), ('msg', ctypes.c_uint8), ('src', ctypes.c_uint16), ('dst', ctypes.c_uint16),
                ('calls', ctypes.c_uint32)] + [(n, ctypes.c_uint32) for n in ('cac_ok', 'cac_bad', 'grants', 'loc')] + \
               [(n, ctypes.c_uint16) for n in ('g_src', 'g_dst', 'g_ch', 'cc1')] + [('g_type', ctypes.c_uint8), ('cmsg', ctypes.c_uint8), ('cipher', ctypes.c_uint8),
                ('dev', ctypes.c_float), ('mid', ctypes.c_float)]


S = St.in_dll(L, 'gNxdn')
SCR = bytes([0x00, 0x00, 0x00, 0x82, 0xA0, 0x88, 0x8A, 0x00, 0xA2, 0xA8, 0x82, 0x8A, 0x82, 0x02, 0x20, 0x08, 0x8A, 0x20, 0xAA, 0xA2, 0x82, 0x08, 0x22, 0x8A,
             0xAA, 0x08, 0x28, 0x88, 0x28, 0x28, 0x00, 0x0A, 0x02, 0x82, 0x20, 0x28, 0x82, 0x2A, 0xAA, 0x20, 0x22, 0x80, 0xA8, 0x8A, 0x08, 0xA0, 0xAA, 0x02])
PUNCT = [5, 11, 17, 23, 29, 35, 41, 47, 53, 59, 65, 71]


def bits_of(v, n):
    return [(v >> (n - 1 - i)) & 1 for i in range(n)]


def crc6(b):
    c = 0x3F
    for x in b:
        top = c >> 5 & 1
        c = (c << 1) & 0x3F
        if x ^ top:
            c ^= 0x27
    return bits_of(c, 6)


def conv(b):
    d1 = d2 = d3 = d4 = 0
    out = []
    for d in b:
        out += [d ^ d3 ^ d4, d ^ d1 ^ d2 ^ d4]
        d4, d3, d2, d1 = d3, d2, d1, d
    return out


def sacch_bits(sr, ran, part18):
    data = bits_of(sr, 2) + bits_of(ran, 6) + part18
    coded = conv(data + crc6(data) + [0, 0, 0, 0])          # 72
    kept = [c for i, c in enumerate(coded) if i not in PUNCT]  # 60
    out = [0] * 60
    for i in range(60):
        out[(i % 12) * 5 + i // 12] = kept[i]
    return out


def lich_bits(rfct, fct, opt, dirn):
    l = rfct << 6 | fct << 4 | opt << 2 | dirn << 1
    l |= (l >> 7 ^ l >> 6 ^ l >> 5 ^ l >> 4) & 1
    return sum(([b, 1] for b in bits_of(l, 8)), [])


FSW = bits_of(0xCDF59, 20)
LEVEL = {(0, 1): 3, (0, 0): 1, (1, 0): -1, (1, 1): -3}


def superframe(ran, src, dst, rng):
    l3 = [0x01, 0x00, 0x00, src >> 8, src & 255, dst >> 8, dst & 255, 0x00, 0x00]
    l3b = sum((bits_of(x, 8) for x in l3), [])
    frames, voices = [], []
    for k in range(4):
        sr = 3 - k
        bits = FSW + lich_bits(1, 0, 3, 1) + sacch_bits(sr, ran, l3b[k * 18:(k + 1) * 18])
        v = [int(x) for x in rng.integers(0, 2, 288)]
        voices += [v[i * 72:(i + 1) * 72] for i in range(4)]
        bits += v
        by = bytearray(int(''.join(map(str, bits[i * 8:i * 8 + 8])), 2) for i in range(48))
        by = bytes(a ^ b for a, b in zip(by, SCR))
        bb = [int(c) for byte in by for c in format(byte, '08b')]
        frames.append([LEVEL[(bb[2 * i], bb[2 * i + 1])] for i in range(192)])
    return sum(frames, []), voices


def air(sym, snr, rng, dc=470 * 16, scale=150 * 16, sps=10):
    u = np.zeros(len(sym) * sps)
    u[::sps] = sym
    h = signal.firwin(81, 13000 / sps, fs=24000)             # a plain low pass as the shaping
    x = np.convolve(u, h * sps, 'same') / 3 * scale
    x += rng.standard_normal(len(x)) * scale * 10 ** (-snr / 20)
    return np.clip(np.round(x + dc), -32767, 32767).astype(np.int16)


bad = 0
room = (ctypes.c_uint64 * 1000)()                # NXDN_ROOM, 6400 bytes
for snr, need in ((40, 1.0), (20, 1.0), (12, 0.9), (8, 0.5)):
    rng = np.random.default_rng(1)
    syms, voices = [], []
    for c in range(10):
        s, v = superframe(5 + c, 1000 + c, 200 + c, rng)
        syms += [int(x) for x in rng.choice([-3, -1, 1, 3], 50)] + s
        voices += v
    syms += [int(x) for x in rng.choice([-3, -1, 1, 3], 50)]
    x = air(syms, snr, rng)
    L.NXDN_Reset(room)
    ctypes.c_uint32.in_dll(L, 'nV').value = 0
    for i in range(0, len(x), 256):
        b = x[i:i + 256].copy()
        L.NXDN_Push(b.ctypes.data_as(ctypes.c_void_p), len(b))
        L.NXDN_Poll()
    nv = min(ctypes.c_uint32.in_dll(L, 'nV').value, 4096)
    V = (ctypes.c_uint8 * 9 * 4096).in_dll(L, 'gV')
    got = [[int(c) for byte in bytes(V[i]) for c in format(byte, '08b')] for i in range(nv)]
    right = sum(1 for g in got if g in voices)
    ok = S.calls >= need * 10 and (snr < 12 or (S.ran == 14 and S.src == 1009 and S.dst == 209))
    bad += not ok
    print('%s SNR %2d dB: syncs %d, LICH %d (bad %d), SACCH %d (bad %d), calls %d, last RAN %d src %d dst %d, voice %d (%d exactly right)' % (
        'ok  ' if ok else 'FAIL', snr, S.syncs, S.lich_ok, S.lich_bad, S.sacch_ok, S.sacch_bad, S.calls, S.ran, S.src, S.dst, S.voice, right))


def crc16cac(b):                                            # the receiver's check: start 0xC3EE, then the register must be 0xFFFF
    c = 0xC3EE
    for x in b:
        c = ((c << 1) | x) & 0x1FFFF
        if c & 0x10000:
            c = (c & 0xFFFF) ^ 0x1021
    return c


def cac_frame(msg147, rng):
    data = bits_of(0, 8) + msg147
    data += bits_of(crc16cac(data + [0] * 16) ^ 0xFFFF, 16)   # 171
    assert crc16cac(data) == 0xFFFF
    coded = conv(data + [0, 0, 0, 0])                          # 350
    kept = [c for i, c in enumerate(coded) if i % 14 not in (3, 11)]   # 300
    out = [0] * 300
    for i in range(300):
        out[(i % 12) * 25 + i // 12] = kept[i]
    bits = FSW + lich_bits(0, 1, 0, 1) + out + [int(x) for x in rng.integers(0, 2, 48)]
    by = bytearray(int(''.join(map(str, bits[i * 8:i * 8 + 8])), 2) for i in range(48))
    by = bytes(a ^ b for a, b in zip(by, SCR))
    bb = [int(c) for byte in by for c in format(byte, '08b')]
    return [LEVEL[(bb[2 * i], bb[2 * i + 1])] for i in range(192)]


def grant(src, dst, ch):
    b = bits_of(0x04, 8) + bits_of(0, 8) + bits_of(1, 3) + bits_of(0, 5) + bits_of(src, 16) + bits_of(dst, 16) + bits_of(0, 6) + bits_of(ch, 10)
    return b + [0] * (147 - len(b))


for sps, snr, need in ((10, 40, 1.0), (10, 12, 0.9), (10, 8, 0.6), (5, 40, 1.0), (5, 14, 0.9)):
    ctypes.c_bool.in_dll(L, 'gNxdn96').value = sps == 5
    rng = np.random.default_rng(2)
    syms = [int(x) for x in rng.choice([-3, -1, 1, 3], 50)]
    for c in range(20):
        syms += cac_frame(grant(3000 + c, 400 + c, 100 + c), rng)
    syms += [int(x) for x in rng.choice([-3, -1, 1, 3], 50)]
    x = air(syms, snr, rng, sps=sps)
    L.NXDN_Reset(room)
    for i in range(0, len(x), 256):
        b = x[i:i + 256].copy()
        L.NXDN_Push(b.ctypes.data_as(ctypes.c_void_p), len(b))
        L.NXDN_Poll()
    ok = S.cac_ok >= need * 20 and S.grants == S.cac_ok and (snr < 12 or (S.g_src == 3019 and S.g_dst == 419 and S.g_ch == 119))
    bad += not ok
    print('%s CAC %s SNR %2d dB: syncs %d, RCCH %d, CAC %d (bad %d), grants %d, last %d -> %d on channel %d' % (
        'ok  ' if ok else 'FAIL', 'NXDN96' if sps == 5 else 'NXDN48', snr, S.syncs, S.rcch, S.cac_ok, S.cac_bad, S.grants, S.g_src, S.g_dst, S.g_ch))
print('nxdn_host: ' + ('all passed' if not bad else '%d failed' % bad))
sys.exit(bool(bad))
