"""dmr_host.py: DMR (UV-5R-Mini-Apps/dmr, or UV5R_APPS): its receiver (dmrrx.c) on the PC with bursts made here.
Calls as a base station sends them (two slots, CACH, voice header, superframes A..F with the link control in the EMBs,
terminator) and as a handheld does (one slot, silence between), shaped by a root raised cosine at 24 000 samples a second, with
noise, the wire's DC level, either way up, and a sender's clock a little off. Also two bursts from MMDVMHost's DMRDefines.h
(idle and silence), made by others: the slot type, the block code and the voice frames' layout are checked against them."""
import ctypes, os, subprocess, sys
import numpy as np
from scipy import signal
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APPS = os.environ.get('UV5R_APPS') or os.path.join(os.path.dirname(ROOT), 'UV-5R-Mini-Apps')
D = os.path.join(APPS, 'dmr')
OUT = os.path.join(ROOT, 'build', 'host')
os.makedirs(OUT, exist_ok=True)
dll = os.path.join(OUT, 'dmr.dll')
stub = os.path.join(OUT, 'dmr_stub.c')
open(stub, 'w').write('#include "dmr.h"\n#include <string.h>\nuint8_t gV[8192][9], gVt[8192]; uint32_t nV;\n'
                      'void DMR_Voice(unsigned t, const uint8_t b[9]) { if (nV < 8192) { memcpy(gV[nV], b, 9); gVt[nV] = gDmr.t[t].slot; } nV++; }\n')
env = dict(os.environ, PATH=os.environ['PATH'] + os.pathsep + r'C:\msys64\mingw64\bin')
mbe = [os.path.join(D, f) for f in ('dmrrx.c', 'dmrdata.c', 'avoice.c', 'mbe_mbelib.c', 'mbe_ambe3600x2450.c', 'mbe_ecc.c')]
subprocess.run(['gcc', '-std=gnu11', '-O2', '-w', '-shared', '-fPIC', '-I', D, '-o', dll, stub] + mbe, check=True, env=env)
for f in ('dmrrx', 'dmrdata'):
    subprocess.run(['gcc', '-std=c11', '-O2', '-Wall', '-Wextra', '-c', '-I', D, '-o', os.path.join(OUT, f + '.o'), os.path.join(D, f + '.c')], check=True, env=env)
if os.name == 'nt' and os.path.isdir('C:/msys64/mingw64/bin'):
    os.add_dll_directory('C:/msys64/mingw64/bin')
L = ctypes.CDLL(dll)


class Slot(ctypes.Structure):
    _fields_ = [(n, ctypes.c_bool) for n in ('on', 'voice', 'known', 'group', 'enc', 'emerg')] + [('slot', ctypes.c_uint8)] + \
               [(n, ctypes.c_uint32) for n in ('src', 'dst', 'calls')] + [('alias', ctypes.c_char * 28)]


class Grant(ctypes.Structure):
    _fields_ = [(n, ctypes.c_uint32) for n in ('seq', 'src', 'dst', 'freq')] + [('ch', ctypes.c_uint16), ('slot', ctypes.c_uint8), ('group', ctypes.c_bool), ('emerg', ctypes.c_bool)]


class Cap(ctypes.Structure):
    _fields_ = [('seq', ctypes.c_uint32), ('rest', ctypes.c_uint8), ('n', ctypes.c_uint8), ('lsn', ctypes.c_uint8 * 8), ('tg', ctypes.c_uint8 * 8)]


class Msg(ctypes.Structure):
    _fields_ = [('src', ctypes.c_uint32), ('dst', ctypes.c_uint32), ('group', ctypes.c_bool), ('text', ctypes.c_char * 96)]


class St(ctypes.Structure):
    _fields_ = [(n, ctypes.c_uint32) for n in ('syncs', 'vsync', 'dsync', 'st_ok', 'st_bad', 'emb_ok', 'emb_bad', 'lc_ok', 'lc_bad',
                                               'csbk_ok', 'csbk_bad', 'voice', 'lost')] + \
               [('cc', ctypes.c_uint8), ('inv', ctypes.c_bool), ('sure', ctypes.c_bool), ('csbko', ctypes.c_uint8),
                ('csbk_src', ctypes.c_uint32), ('csbk_dst', ctypes.c_uint32), ('dev', ctypes.c_float), ('mid', ctypes.c_float), ('sys', ctypes.c_uint8), ('syscode', ctypes.c_uint16), ('grant', Grant), ('cap', Cap),
                ('msgs', ctypes.c_uint32), ('msg_bad', ctypes.c_uint32), ('blocks', ctypes.c_uint32), ('t', Slot * 2)]


S = St.in_dll(L, 'gDmr')


def bits_of(v, n):
    return [(v >> (n - 1 - i)) & 1 for i in range(n)]


def bytes_bits(b):
    return sum((bits_of(x, 8) for x in b), [])


SYNC = {k: bytes_bits(bytes.fromhex(v)) for k, v in dict(
    bs_v='755FD7DF75F7', bs_d='DFF57D75DF5D', ms_v='7F7D5DD57DFD', ms_d='D5D7F77FD757',
    d1_v='5D577F7757FF', d1_d='F7FDD5DDFD55', d2_v='7DFFD5F55D5F', d2_d='D7557F5FF7F5').items()}
H15 = [[0, 1, 2, 3, 5, 7, 8], [1, 2, 3, 4, 6, 8, 9], [2, 3, 4, 5, 7, 9, 10], [0, 1, 2, 4, 6, 7, 10]]
H13 = [[0, 1, 3, 5, 6], [0, 1, 2, 4, 6, 7], [0, 1, 2, 3, 5, 7, 8], [0, 2, 4, 5, 8]]
H16 = H15 + [[0, 2, 5, 6, 8, 9, 10]]
H7 = [[0, 1, 2], [1, 2, 3], [0, 1, 3]]


def par(d, eqs):
    return [sum(d[i] for i in e) & 1 for e in eqs]


def golay(v):
    r = v << 11
    for i in range(18, 10, -1):
        if r >> i & 1:
            r ^= 0xC75 << (i - 11)
    return v << 12 | r << 1 | (bin(v).count('1') + bin(r).count('1')) & 1


QR = [0x0273, 0x04E5, 0x09C9, 0x11E2, 0x21B7, 0x411E, 0x804F]


def emb_word(cc, lcss):
    v = cc << 3 | lcss
    w = 0
    for i in range(7):
        if v >> i & 1:
            w ^= QR[i]
    return bits_of(w, 16)


def bptc196(d96):
    m = [0] * 196
    it = iter(d96)
    rows = []
    for r in range(9):
        row = [0] * 11
        for c in range(0 if r else 3, 11):
            row[c] = next(it)
        rows.append(row + par(row, H15))
    cols = []
    for c in range(15):
        col = [rows[r][c] for r in range(9)]
        cols.append(col + par(col, H13))
    for r in range(13):
        for c in range(15):
            m[1 + r * 15 + c] = cols[c][r]
    raw = [0] * 196
    for a in range(196):
        raw[(a * 181) % 196] = m[a]
    return raw


def gmul(a, b):
    r = 0
    while b:
        if b & 1:
            r ^= a
        a <<= 1
        if a & 0x100:
            a ^= 0x11D
        b >>= 1
    return r


def rs129(data):                      # parity, highest power first: the remainder by x^3 + 14 x^2 + 56 x + 64
    reg = [0, 0, 0]
    for x in data:
        f = x ^ reg[0]
        reg = [reg[1] ^ gmul(f, 14), reg[2] ^ gmul(f, 56), gmul(f, 64)]
    return reg


def lc_bytes(src, dst, group=True, opts=0):
    return [0 if group else 3, 0, opts, dst >> 16, dst >> 8 & 255, dst & 255, src >> 16, src >> 8 & 255, src & 255]


def full_lc(lc, mask):
    return bytes_bits(lc + [p ^ mask for p in rs129(lc)])


def crc_block(ten, mask):
    c = 0
    for x in bytes_bits(ten):
        top = (c >> 15) ^ x
        c = (c << 1) & 0xFFFF
        if top:
            c ^= 0x1021
    c = (~c & 0xFFFF) ^ mask
    return bytes_bits(list(ten) + [c >> 8, c & 255])


def data_burst(sync, cc, kind, d96):
    info = bptc196(d96)
    st = bits_of(golay(cc << 4 | kind), 20)
    return info[:98] + st[:10] + SYNC[sync] + st[10:] + info[98:]


def emb_pieces(lc):
    crc = sum(lc) % 31
    b = bytes_bits(lc)
    g = []
    n = 0
    for r in range(7):
        k = 11 if r < 2 else 10
        row = b[n:n + k]
        n += k
        if r >= 2:
            row = row + [crc >> (4 - (r - 2)) & 1]
        g.append(row + par(row, H16))
    g.append([sum(g[r][c] for r in range(7)) & 1 for c in range(16)])
    flat = sum(g, [])
    raw = [flat[127 if a == 127 else a * 16 % 127] for a in range(128)]
    return [raw[i * 32:i * 32 + 32] for i in range(4)]


def voice_burst(frames, middle):
    f = frames[0] + frames[1] + frames[2]
    return f[:108] + middle + f[108:]


def call(src, dst, cc, nsf, rng, kind='bs', group=True, opts=0, header=True, term=True, pi=False):
    """the bursts of one call, in order, and the voice frames in them"""
    lc = lc_bytes(src, dst, group, opts)
    out, voices = [], []
    if header:
        out += [data_burst(kind + '_d', cc, 1, full_lc(lc, 0x96))] * 2
    if pi:
        out.append(data_burst(kind + '_d', cc, 0, crc_block([0x21, 0x10, 1, 0, 0, 0, 0, 0, 0, 0], 0x6969)))
    pieces = emb_pieces(lc)
    for _ in range(nsf):
        for k in range(6):
            fr = [[int(x) for x in rng.integers(0, 2, 72)] for _ in range(3)]
            voices += fr
            if k == 0:
                mid = SYNC[kind + '_v']
            else:
                e = emb_word(cc, [1, 3, 3, 2, 0][k - 1])
                mid = e[:8] + (pieces[k - 1] if k <= 4 else [0] * 32) + e[8:]
            out.append(voice_burst(fr, mid))
    if term:
        out.append(data_burst(kind + '_d', cc, 2, full_lc(lc, 0x99)))
    return out, voices


LEVEL = {(0, 1): 3, (0, 0): 1, (1, 0): -1, (1, 1): -3}


def symbols(bits):
    return [LEVEL[(bits[i], bits[i + 1])] for i in range(0, len(bits), 2)]


def cach(slot, rng):
    t = [1, slot - 1, 0, 0]
    t += par(t, H7)
    w = [int(x) for x in rng.integers(0, 2, 24)]
    for p, v in zip((0, 4, 8, 12, 14, 18, 22), t):
        w[p] = v
    return w


IDLE = bytes.fromhex('53C25EABA8671DC7383BD936000DFF57D75DF5D003F6E465171B48CA6D4FC610B4')
SILENCE = bytes.fromhex('B9E881526173002A6BB9E88152600000000000017300' '2A6BB9E881526173002A6B')


def base_station(one, two, rng, cc=0):
    """symbols of a base station: the two slots' bursts turn about, idle where a slot has none"""
    out = []
    idle = data_burst('bs_d', cc, 9, [int(x) for x in rng.integers(0, 2, 96)]) if cc else bytes_bits(IDLE)
    for i in range(max(len(one), len(two))):
        for slot, q in ((1, one), (2, two)):
            b = q[i] if i < len(q) and q[i] is not None else idle
            out += symbols(cach(slot, rng)) + symbols(b)
    return out


def air(sym, snr, rng, inv=False, dc=-40 * 16, scale=100 * 16, ppm=0.0, gaps=None):
    u = np.zeros(len(sym) * 5)
    u[::5] = sym
    t = (np.arange(-40, 41)) / 5.0
    a = 0.2
    with np.errstate(divide='ignore', invalid='ignore'):
        h = (np.sin(np.pi * t * (1 - a)) + 4 * a * t * np.cos(np.pi * t * (1 + a))) / (np.pi * t * (1 - (4 * a * t) ** 2))
    h[40] = 1 - a + 4 * a / np.pi
    for i in range(81):
        if not np.isfinite(h[i]):
            h[i] = h[i - 1]
    h /= h.sum()
    x = np.convolve(u, h * 5, 'same')
    if gaps is not None:                       # no carrier: the FM receiver gives loud noise
        g = np.repeat(gaps, 5)
        x[g] = rng.standard_normal(int(g.sum())) * 2.5
    if ppm:
        x = np.interp(np.arange(0, len(x) - 1, 1 + ppm * 1e-6), np.arange(len(x)), x)
    x = x * scale * (-1 if inv else 1)
    x += rng.standard_normal(len(x)) * scale * 2.23 * 10 ** (-snr / 20)     # snr against the symbols' r.m.s.
    return np.clip(np.round(x + dc), -32767, 32767).astype(np.int16)


room = (ctypes.c_uint64 * 1280)()              # DMR_ROOM, 10240 bytes
L.DMR_Msg.restype = ctypes.POINTER(Msg)
V = (ctypes.c_uint8 * 9 * 8192).in_dll(L, 'gV')
VT = (ctypes.c_uint8 * 8192).in_dll(L, 'gVt')
NV = ctypes.c_uint32.in_dll(L, 'nV')


def run(x, watch=None):
    L.DMR_Reset(room)
    NV.value = 0
    seen = []
    for i in range(0, len(x), 128):
        b = x[i:i + 128].copy()
        L.DMR_Push(b.ctypes.data_as(ctypes.c_void_p), len(b))
        L.DMR_Poll()
        for t in range(2):
            o = S.t[t]
            if o.voice and o.known:
                k = (o.slot, o.src, o.dst, bool(o.group), bool(o.enc), bool(o.emerg))
                if k not in seen:
                    seen.append(k)
    got = [([int(c) for byte in bytes(V[i]) for c in format(byte, '08b')], VT[i]) for i in range(min(NV.value, 8192))]
    return seen, got


bad = 0


def check(ok, what):
    global bad
    bad += not ok
    print(('ok    ' if ok else 'FAIL  ') + what)


def info():
    return 'syncs %d (v %d, d %d), slot types %d, EMB %d (bad %d), LC %d (bad %d), CSBK %d, voice %d, cc %d, inv %d' % (
        S.syncs, S.vsync, S.dsync, S.st_ok, S.emb_ok, S.emb_bad, S.lc_ok, S.lc_bad, S.csbk_ok, S.voice, S.cc, S.inv)


def right(got, voices):
    s = {tuple(v) for v in voices}
    return sum(tuple(g) in s for g, _ in got)


# bursts made by others
rng = np.random.default_rng(1)
seen, got = run(air([int(x) for x in rng.choice([-3, -1, 1, 3], 200)] + base_station([None] * 40, [None] * 40, rng) + [1] * 400, 40, rng))
check(S.st_ok >= 78 and S.cc >= 0 and S.voice == 0 and not S.inv, 'MMDVMHost\'s idle burst: ' + info())
one, _ = call(1234567, 91, 1, 0, rng)
s_frames = bytes_bits(SILENCE)
silent = [s_frames[0:72], s_frames[72:108] + s_frames[156:192], s_frames[192:264]]
room_v = (ctypes.c_uint64 * 512)()
L.AVOICE_Reset(room_v)
errs = []
for f in silent * 5:
    b = bytes(int(''.join(map(str, f[i:i + 8])), 2) for i in range(0, 72, 8))
    pcm = (ctypes.c_int16 * 160)()
    errs.append(L.AVOICE_Frame(b, pcm))
check(max(errs) == 0, 'MMDVMHost\'s silence burst: its three voice frames decode with %d errors, peak %d' % (max(errs), max(abs(v) for v in pcm)))

# a base station: a call in each slot at once
for snr, inv, ppm, need in ((40, False, 0, 0.99), (40, True, 0, 0.99), (20, False, 60, 0.98), (20, True, -60, 0.98), (14, False, 30, 0.9), (11, False, 0, 0.6)):
    rng = np.random.default_rng(3)
    a, va = call(3141592, 91, 7, 6, rng)
    b, vb = call(2620001, 262, 7, 6, rng)
    syms = [int(x) for x in rng.choice([-3, -1, 1, 3], 300)] + base_station([None] * 4 + a + [None] * 4, [None] * 7 + b + [None] * 4, rng, 7)
    seen, got = run(air(syms, snr, rng, inv=inv, ppm=ppm))
    n = right(got, va + vb)
    slots_right = all((tuple(g) in {tuple(v) for v in (va if s == 1 else vb)}) for g, s in got if tuple(g) in {tuple(v) for v in va + vb})
    ok = n >= need * (len(va) + len(vb)) and (1, 3141592, 91, True, False, False) in seen and (2, 2620001, 262, True, False, False) in seen \
        and S.cc == 7 and S.inv == inv and slots_right
    if snr >= 20:
        ok = ok and len(seen) == 2 and len(got) <= len(va) + len(vb) + 3 and not (S.t[0].voice or S.t[1].voice)
    check(ok, 'two slots, SNR %d dB%s, clock %+d ppm: %d of %d voice frames exactly right, %d given; %s' % (
        snr, ' upside down' if inv else '', ppm, n, len(va) + len(vb), len(got), info()))
    if not ok:
        print(seen)

# late entry: no header, the call named by the link control in the voice; no terminator, the signal just stops
rng = np.random.default_rng(4)
a, va = call(7000001, 3100, 2, 6, rng, header=False, term=False)
syms = base_station(a[2:], [], rng)
gap = np.array([False] * len(syms) + [True] * 6000)
seen, got = run(air(syms + [1] * 6000, 25, rng, gaps=gap))
n = right(got, va)
check((1, 7000001, 3100, True, False, False) in seen and n >= len(va) - 25 and len(got) - n <= 18 and not S.t[0].voice and not S.t[1].voice,
      'joined late, then the carrier gone: %d of %d frames, %d of noise after; %s' % (n, len(va), len(got) - n, info()))

# encrypted, emergency, a private call
rng = np.random.default_rng(5)
a, va = call(100, 200, 1, 3, rng, group=False, opts=0xC0)
b, vb = call(300, 400, 1, 3, rng, pi=True)
seen, got = run(air(base_station([None] * 3 + a, [None] * 3 + b, rng) + [1] * 400, 30, rng))
check((1, 100, 200, False, True, True) in seen and (2, 300, 400, True, True, False) in seen, 'encrypted, emergency and privacy header: %s' % seen)

# a handheld (its own slot only, noise between), and direct mode's slot 2
for kind, slot, snr, inv in (('ms', 0, 30, False), ('ms', 0, 16, True), ('d2', 2, 25, False), ('d1', 1, 25, True)):
    rng = np.random.default_rng(6)
    a, va = call(5551212, 9, 4, 6, rng, kind=kind)
    syms, gap = [], []
    for _ in range(3):
        syms += [1] * 288
        gap += [True] * 288
    for b in a:
        syms += [1] * 6 + symbols(b) + [1] * 150
        gap += [True] * 3 + [False] * 138 + [True] * 147        # the carrier up a little before and after the burst
    syms += [1] * 3000
    gap += [True] * 3000
    seen, got = run(air(syms, snr, rng, inv=inv, gaps=np.array(gap)))
    n = right(got, va)
    check((slot, 5551212, 9, True, False, False) in seen and n >= 0.97 * len(va) and S.cc == 4 and not S.t[0].voice and not S.t[1].voice,
          '%s, SNR %d dB%s: %d of %d frames; %s' % (kind, snr, ' upside down' if inv else '', n, len(va), info()))

# control blocks
rng = np.random.default_rng(7)
c = data_burst('bs_d', 3, 3, crc_block([0xBD, 0, 0xC0, 2, 0x00, 0x00, 0x5B, 0x12, 0x34, 0x56], 0xA5A5))
seen, got = run(air(base_station([None, None, c, c, c, None, None], [], rng) + [1] * 400, 25, rng))
check(S.csbk_ok == 3 and S.csbko == 0x3D and S.csbk_dst == 91 and S.csbk_src == 0x123456 and S.voice == 0, 'control blocks: %d, opcode %02X, %d -> %d' % (S.csbk_ok, S.csbko, S.csbk_src, S.csbk_dst))


# ---- the talker alias, text messages, trunking ----
def alias_pieces(name, form):
    n = len(name)
    if form == 0:
        b = bits_of(0, 2) + bits_of(n, 5) + sum((bits_of(ord(c), 7) for c in name), [])
    elif form < 3:
        b = bits_of(form, 2) + bits_of(n, 5) + [0] + bytes_bits(name.encode())
    else:
        b = bits_of(3, 2) + bits_of(n, 5) + [0] + bytes_bits(name.encode('utf-16-be'))
    b += [0] * (224 - len(b))
    return [[int(''.join(map(str, b[p * 56 + i * 8:p * 56 + i * 8 + 8])), 2) for i in range(7)] for p in range((len(b[:224]) + 55) // 56)]


def call_with_alias(src, dst, name, form, rng, fid=0, base=4):
    lcs = [lc_bytes(src, dst)]
    for p, seven in enumerate(alias_pieces(name, form)):
        lcs += [[base + p, fid] + seven, lc_bytes(src, dst)]
    out = [data_burst('bs_d', 1, 1, full_lc(lcs[0], 0x96))]
    for lc in lcs:
        pieces = emb_pieces(lc)
        for k in range(6):
            fr = [[int(x) for x in rng.integers(0, 2, 72)] for _ in range(3)]
            if k == 0:
                mid = SYNC['bs_v']
            else:
                e = emb_word(1, [1, 3, 3, 2, 0][k - 1])
                mid = e[:8] + (pieces[k - 1] if k <= 4 else [0] * 32) + e[8:]
            out.append(voice_burst(fr, mid))
    out.append(data_burst('bs_d', 1, 2, full_lc(lcs[0], 0x99)))
    return out


def slot1():
    return S.t[1] if S.t[1].slot == 1 else S.t[0]


for name, form, fid, base, want in (('Sean K7abc mobile', 0, 0, 4, 'SEAN K7ABC MOBILE'), ('Dispatch 1', 2, 0, 4, 'DISPATCH 1'),
                                    ('Truck 12', 3, 0, 4, 'TRUCK 12'), ('Unit seven', 1, 0x10, 0x14, 'UNIT SEVEN')):
    rng = np.random.default_rng(10)
    seen, got = run(air(base_station(call_with_alias(2345678, 91, name, form, rng, fid, base), [], rng, 1) + [1] * 400, 25, rng))
    o = slot1()
    check(o.alias.decode() == want and o.src == 2345678 and o.dst == 91 and o.calls == 1,
          'talker alias, form %d%s: "%s", from %d, calls %d' % (form, ' as Motorola' if fid else '', o.alias.decode(), o.src, o.calls))

INTER = [0,1,8,9,16,17,24,25,32,33,40,41,48,49,56,57,64,65,72,73,80,81,88,89,96,97, 2,3,10,11,18,19,26,27,34,35,42,43,50,51,58,59,66,67,74,75,82,83,90,91,
         4,5,12,13,20,21,28,29,36,37,44,45,52,53,60,61,68,69,76,77,84,85,92,93, 6,7,14,15,22,23,30,31,38,39,46,47,54,55,62,63,70,71,78,79,86,87,94,95]
POINT = [(1,-1),(-1,-1),(3,-3),(-3,-3),(-3,-1),(3,-1),(-1,-3),(1,-3),(-3,3),(3,3),(-1,1),(1,1),(1,3),(-1,3),(3,1),(-3,1)]
STATE = [0,8,4,12,2,10,6,14, 4,12,2,10,6,14,0,8, 1,9,5,13,3,11,7,15, 5,13,3,11,7,15,1,9, 3,11,7,15,1,9,5,13, 7,15,1,9,5,13,3,11, 2,10,6,14,0,8,4,12, 6,14,0,8,4,12,2,10]
DIBIT = {3: [0, 1], 1: [0, 0], -1: [1, 0], -3: [1, 1]}


def trellis34(bits):
    tri = [int(''.join(map(str, bits[i:i + 3])), 2) for i in range(0, 144, 3)] + [0]
    st, lv = 0, []
    for t in tri:
        lv += POINT[STATE[st * 8 + t]]
        st = t
    rx = [DIBIT[lv[INTER[i]]] for i in range(98)]
    return sum(rx, [])


def block_burst(kind, bits):
    st = bits_of(golay(1 << 4 | kind), 20)
    if kind == 7:
        info = bptc196(bits)
    elif kind == 8:
        info = trellis34(bits)
    else:
        info = bits[:96] + [0] * 4 + bits[96:]
    return info[:98] + st[:10] + SYNC['bs_d'] + st[10:] + info[98:]


def crc32(data):
    c = 0
    for i in range(0, len(data), 2):
        for v in (data[i + 1], data[i]):
            for k in range(8):
                top = (c >> 31) ^ (v >> (7 - k) & 1)
                c = (c << 1) & 0xFFFFFFFF
                if top:
                    c ^= 0x04C11DB7
    return list(c.to_bytes(4, 'little'))


def crc9(bits):
    c = 0
    for x in bits:
        top = (c >> 8 & 1) ^ x
        c = (c << 1) & 0x1FF
        if top:
            c ^= 0x59
    return c ^ 0x1FF


def message(payload, kind, conf=False, sap=4, src=1111, dst=2222, group=False, short=None, second=None):
    size = {7: 12, 8: 18, 10: 24}[kind] - (2 if conf else 0)
    blocks = (len(payload) + 4 + size - 1) // size
    poc = blocks * size - 4 - len(payload)
    data = list(payload) + [0] * poc
    data += crc32(data)
    h = [0] * 10
    h[2:8] = list(dst.to_bytes(3, 'big')) + list(src.to_bytes(3, 'big'))
    if short is None:
        total = blocks + (1 if second else 0)
        h[0] = (0x80 if group else 0) | (3 if conf else 2) | (poc & 0x10)
        h[1] = ((9 if second else sap) << 4) | (poc & 15)
        h[8] = 0x80 | total
    else:
        h[0] = (0x80 if group else 0) | 13 | (blocks & 0x30)
        h[1] = (10 << 4) | (blocks & 15)
        h[8] = short << 2
    out = [data_burst('bs_d', 1, 6, crc_block(h, 0xCCCC))]
    if second:
        out.append(data_burst('bs_d', 1, 6, crc_block([sap << 4 | 15, second] + [0] * 8, 0xCCCC)))
    for n in range(blocks):
        part = data[n * size:(n + 1) * size]
        if conf:
            c = crc9(bytes_bits(part) + bits_of(n, 7)) ^ {7: 0x0F0, 8: 0x1FF, 10: 0x10F}[kind]
            part = [n << 1 | c >> 8, c & 255] + part
        out.append(block_burst(kind, bytes_bits(part)))
    return out


def udp(port, body):
    total = 28 + len(body)
    return [0x45, 0, total >> 8, total & 255, 0, 1, 0, 0, 64, 17, 0, 0, 12, 0, 4, 87, 12, 0, 8, 174, port >> 8, port & 255, port >> 8, port & 255,
            (total - 20) >> 8, (total - 20) & 255, 0, 0] + list(body)


def tms(text):
    b = [0xE0, 0x00, 0x89, 0x04] + list(('\r\n' + text).encode('utf-16-le' if False else 'utf-16-be'))
    return [len(b) >> 8, len(b) & 255] + b


def texts(msgs, snr=25, inv=False, seed=11):
    rng = np.random.default_rng(seed)
    seen, got = run(air(base_station([None] * 3 + msgs + [None] * 3, [], rng, 1) + [1] * 400, snr, rng, inv=inv))
    m = L.DMR_Msg(0)
    return (m.contents.text.decode(), m.contents.src, m.contents.dst) if m else ('', 0, 0)


T = 'Meet at the north gate at 5, bring the radio'
for kind in (7, 8, 10):
    for conf in (False, True):
        for snr, inv in ((30, False), (16, True)):
            r = texts(message(udp(4007, tms(T)), kind, conf), snr, inv)
            check(r == (T.upper(), 1111, 2222) and S.msgs == 1 and S.voice == 0, 'text message, rate %s%s, SNR %d: "%s" %d -> %d, bad %d' % (
                {7: '1/2', 8: '3/4', 10: '1'}[kind], ' confirmed' if conf else '', snr, r[0], r[1], r[2], S.msg_bad))
r = texts(message(udp(5016, list('Standard text 123'.encode('utf-16-be'))), 7))
check(r[0] == 'STANDARD TEXT 123', 'the standard text service (port 5016): "%s"' % r[0])
r = texts(message([0, 7, 0, 1, 0x81] + list('Squeezed'.encode('utf-16-be')), 8, sap=3))
check(r[0] == 'SQUEEZED', 'squeezed UDP headers: "%s"' % r[0])
r = texts(message(udp(4007, tms('Second header')), 7, second=0x10))
check(r[0] == 'SECOND HEADER', 'with a Motorola second header: "%s"' % r[0])
sb = sum((bits_of(ord(c), 7) for c in 'Short data here'), [])
sb += [0] * (-len(sb) % 8)
r = texts(message([int(''.join(map(str, sb[i:i + 8])), 2) for i in range(0, len(sb), 8)], 7, short=2))
check(r[0] == 'SHORT DATA HERE', 'short data, 7-bit: "%s"' % r[0])
r = texts(message(list('Eight bit short'.encode()) + [0], 8, short=0x12))
check(r[0] == 'EIGHT BIT SHORT', 'short data, UTF-8: "%s"' % r[0])
u = list('Unified text'.encode()) + [0] * 10
h = [0, 0x04, 0, 0, 5, 0, 0, 6, 1, 0]
body = u[:22]


def ccitt(data):
    c = 0
    for x in bytes_bits(data):
        top = (c >> 15) ^ x
        c = (c << 1) & 0xFFFF
        if top:
            c ^= 0x1021
    return ~c & 0xFFFF


body += list(ccitt(body).to_bytes(2, 'big'))
r = texts([data_burst('bs_d', 1, 6, crc_block(h, 0xCCCC)), block_burst(7, bytes_bits(body[:12])), block_burst(7, bytes_bits(body[12:]))])
check(r == ('UNIFIED TEXT', 6, 5), 'unified data text: "%s" %d -> %d' % r)
broken = message(udp(4007, tms(T)), 7)
del broken[3]
r = texts(broken + [None, None])
check(S.msgs == 0, 'a message with a block missing is not shown: %d shown' % S.msgs)


def csbk(ten):
    return data_burst('bs_d', 1, 3, crc_block(ten, 0xA5A5))


def grant10(op, lpcn, slot, dst, src, emerg=0):
    b = bits_of(op, 8) + bits_of(0, 8) + bits_of(lpcn, 12) + [slot - 1, 0, emerg, 0] + bits_of(dst, 24) + bits_of(src, 24)
    return [int(''.join(map(str, b[i:i + 8])), 2) for i in range(0, 80, 8)]


def trunk(bursts, seed=12):
    rng = np.random.default_rng(seed)
    run(air(base_station([None] * 2 + bursts + [None] * 3, [], rng, 1) + [1] * 400, 22, rng))
    g = S.grant
    return (S.sys, g.seq, g.ch, g.slot, g.dst, g.src, bool(g.group), bool(g.emerg), g.freq)


a = [0x19, 0] + [0] * 8
b = bytes_bits(a)
b[40:54] = bits_of(0x1234, 14)
a = [int(''.join(map(str, b[i:i + 8])), 2) for i in range(0, 80, 8)]
r = trunk([csbk(a)] * 3)
check(r[0] == 1 and S.syscode == 0x1234 and r[1] == 0, 'Tier III control channel: system %04X, grants %d' % (S.syscode, r[1]))
r = trunk([csbk(grant10(49, 321, 2, 9001, 7001234, 1))] * 3)
check(r == (1, 3, 321, 2, 9001, 7001234, True, True, 0), 'Tier III talkgroup grant: %s' % (r,))
r = trunk([csbk(grant10(48, 12, 1, 555, 666))])
check(r == (1, 1, 12, 1, 555, 666, False, False, 0), 'Tier III private grant: %s' % (r,))
head = data_burst('bs_d', 1, 4, crc_block(grant10(49, 0xFFF, 1, 77, 88), 0xAAAA))
cb = [1, 0] + [0] * 6 + [0] * 4 + [0] * 4 + [0] * 2 + [0] * 4
cb = [0] * 80
cb[0] = 1
cb[22:34] = bits_of(40, 12)
cb[34:44] = bits_of(451, 10)
cb[44:57] = bits_of(100, 13)
cb[57:67] = bits_of(446, 10)
cb[67:80] = bits_of(50, 13)
cby = [int(''.join(map(str, cb[i:i + 8])), 2) for i in range(0, 80, 8)]
cont = data_burst('bs_d', 1, 5, bytes_bits(cby + list(ccitt(cby).to_bytes(2, 'big'))))
r = trunk([head, cont])
check(r == (1, 1, 40, 1, 77, 88, True, False, 44600625), 'Tier III grant with an absolute channel: %s' % (r,))
r = trunk([csbk([0x03, 0x06, 0, 0x12, 0x34, 0, 0x01, 0x02, 0x38, 2])])
check(r == (3, 1, 3, 2, 0x000102, 0x001234, True, False, 0), 'Connect Plus grant: %s' % (r,))


def cap(rest, one, two):
    body = []
    for bank in (one, two):
        body.append(sum(0x80 >> (lsn - 1) for lsn in bank))
        body += [bank[k] for k in sorted(bank)]
    first, rest_bytes = body[:7], body[7:]
    parts = [[0xBE, 0x10, (2 if rest_bytes else 3) << 6 | rest] + first + [0] * (7 - len(first))]
    while rest_bytes:
        chunk, rest_bytes = rest_bytes[:7], rest_bytes[7:]
        parts.append([0xBE, 0x10, (0 if rest_bytes else 1) << 6 | rest] + chunk + [0] * (7 - len(chunk)))
    return [csbk(p) for p in parts]


for one, two in (({1: 10, 4: 20}, {}), ({1: 10, 2: 11, 3: 12, 5: 13, 6: 14}, {2: 99, 4: 98})):
    one8 = {k: v for k, v in one.items()}
    r = trunk(cap(3, one8, two))
    c = S.cap
    got = {c.lsn[i]: c.tg[i] for i in range(c.n)}
    want = dict(one8)
    want.update({k + 8: v for k, v in two.items()})
    check(S.sys == 2 and c.rest == 3 and got == want, 'Capacity Plus status: rest %d, calls %s' % (c.rest, got))
rng = np.random.default_rng(13)
lc = [4, 0x10, 0, 0, 0, 42, 0x03, 0x12, 0x34]
run(air(base_station([data_burst('bs_d', 1, 1, full_lc(lc, 0x96))] * 2 + [None] * 2, [], rng, 1) + [1] * 400, 30, rng))
o = slot1()
check(S.sys == 2 and o.dst == 42 and o.src == 0x1234 and o.group and S.cap.rest == 3, 'Capacity Plus voice header: %d -> %d, rest %d' % (o.src, o.dst, S.cap.rest))

# noise alone makes no sound and names nobody
rng = np.random.default_rng(8)
seen, got = run(np.clip(rng.standard_normal(24000 * 60) * 4000, -32767, 32767).astype(np.int16))
check(S.voice <= 18 and not seen and S.lc_ok == 0 and S.csbk_ok == 0 and S.msgs == 0 and S.grant.seq == 0, 'a minute of noise: ' + info())
print('dmr_host: ' + ('all passed' if not bad else '%d failed' % bad))
sys.exit(bool(bad))
