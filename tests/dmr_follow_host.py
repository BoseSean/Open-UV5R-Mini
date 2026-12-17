"""dmr_follow_host.py: the DMR app itself (UV-5R-Mini-Apps/dmr/dmr.c) on the PC with a made-up radio: a few frequencies, each with
its own signal (dmr_host.py's bursts), the memory channels, the clock moved by the samples. It is made to follow a Tier III
control channel and a Capacity Plus rest channel: the call found on the memory channels, heard, and the way back."""
import ctypes, io, os, subprocess, sys, contextlib
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
APPS = os.environ.get('UV5R_APPS') or os.path.join(os.path.dirname(ROOT), 'UV-5R-Mini-Apps')
D = os.path.join(APPS, 'dmr')
OUT = os.path.join(ROOT, 'build', 'host')
os.makedirs(OUT, exist_ok=True)
# the burst makers from dmr_host.py, without running its tests
src = open(os.path.join(HERE, 'dmr_host.py')).read()
G = {'__file__': os.path.join(HERE, 'dmr_host.py')}
a = src.index('def bits_of'); b = src.index("room = (ctypes.c_uint64")
exec('import numpy as np\n' + src[a:b], G)
c = src.index('def csbk(ten)'); d = src.index('def trunk(bursts')
exec(src[c:d], G)
e = src.index('def cap(rest, one, two)'); f = src.index('for one, two in (({1: 10, 4: 20}')
exec(src[e:f], G)
exec(src[src.index('def ccitt'):src.index('body += list(ccitt')], G)

stub = os.path.join(OUT, 'dmr_app_stub.c')
open(stub, 'w').write(r'''
#include <stdint.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include "app/userapp.h"
#ifdef _WIN32
#define EXPORT __declspec(dllexport)
#else
#define EXPORT                 /* the default visibility exports it */
#endif
#include "app/monitor.h"
#include "driver/bk4819.h"
#include "driver/system.h"
#include "platform/jl_sdk/fmrx.h"
#include "store/channels.h"
extern bool (*gMonApp)(const char *s);
void MON_Line(const char *s);
#include "dmr.c"
bool (*gMonApp)(const char *s);
uint32_t gAppMode, gAppsUptimeMs;
__typeof__(gVfo) gVfo;
static uint32_t T, tuned, nchan, chans[8], nsig; static uint16_t regs[128];
static struct { uint32_t f; const int16_t *x; uint32_t n; } sig[8];
static WireTap_t wtap; uint32_t pcm_samples; char rows[10][48];
void MON_Line(const char *s) { puts(s); }
void RADIO_ProbeBegin(void) {} void RADIO_ProbeEnd(void) { tuned = 0; } void RADIO_Apply(void) {}
void RADIO_ProbeListen(uint32_t f) { tuned = f; }
static int here(void) { for (unsigned i = 0; i < nsig; i++) if (sig[i].f == tuned) return (int)i; return -1; }
uint16_t BK4819_ReadRegister(uint8_t r) { if (r == 0x67) return here() >= 0 ? 160 : 40; return regs[r & 127]; }
void BK4819_WriteRegister(uint8_t r, uint16_t v) { regs[r & 127] = v; }
bool WIRE_Start(WireTap_t t) { wtap = t; return true; } void WIRE_Stop(void) { wtap = 0; }
uint32_t SYSTEM_Raw(void) { return T; } uint32_t SYSTEM_TicksPerSec(void) { return 24000; } void SYSTEM_WatchdogClear(void) {}
bool FMRX_PcmStart(void) { return true; } uint32_t FMRX_PcmPut(const int16_t *x, uint32_t n) { (void)x; pcm_samples += n; return n; }
uint32_t FMRX_PcmQueued(void) { return 0; } void FMRX_PcmStop(void) {}
int CHANNEL_Next(int n, int d) { (void)d; return nchan ? (int)((n + 1) % (int)nchan) : -1; }
bool CHANNEL_Load(uint16_t n, Channel_t *c) { memset(c, 0, sizeof *c); c->rx = chans[n]; return true; }
void APP_HoldSaves(bool on) { (void)on; } void APP_OwnSide(void) {} void APP_Step(int d) { (void)d; }
void APP_ModeSay(const char *t, uint16_t c) { (void)c; (void)t; }
bool APP_Background(void (*t)(bool)) { (void)t; return false; }
void ST7735S_FillRect(uint8_t x, uint8_t y, uint8_t w, uint8_t h, uint16_t c) { (void)x; (void)y; (void)w; (void)h; (void)c; memset(rows, 0, sizeof rows); }
void UI_TitleBar(const char *a, const char *b) { (void)a; (void)b; }
uint8_t UI_PrintPadded(const char *t, uint8_t x, uint8_t y, uint16_t c, uint16_t bg, uint8_t n) { (void)x; (void)c; (void)bg; (void)n; unsigned r = (y - 16) / 11; if (r < 10) strncpy(rows[r], t, 47); return 0; }
char *APPS_PutInt(char *o, int v) { return o + sprintf(o, "%d", v); }
EXPORT void sim_reset(void) { nchan = nsig = 0; T = 1000; }
EXPORT void sim_chan(uint32_t f) { chans[nchan++] = f; }
EXPORT void sim_signal(uint32_t f, const int16_t *x, uint32_t n) { sig[nsig].f = f; sig[nsig].x = x; sig[nsig].n = n; nsig++; }
EXPORT void sim_open(uint32_t f) { gVfo.freq = f; enter(); tick(true); }
EXPORT void sim_key(int k) { key((KEY_Code_t)k); }
EXPORT void sim_close(void) { leave(); }
EXPORT int sim_k3(void) { return KEY_3; }
EXPORT int sim_k4(void) { return KEY_4; }
EXPORT void sim_step(void)                       /* 10 ms */
{
	int16_t b[240]; int i = here();
	for (unsigned k = 0; k < 240; k++) b[k] = i >= 0 && T + k < sig[i].n ? sig[i].x[T + k] : (int16_t)(rand() % 8000 - 4000);
	T += 240; gAppsUptimeMs += 10;
	for (unsigned k = 0; wtap && k < 240; k += 32) wtap(b + k, k + 32 <= 240 ? 32 : 240 - k);
	tick(false);
}
EXPORT void sim_state(uint32_t *o) { o[0] = tuned; o[1] = s_follow ? s_state : 99; o[2] = s_followed; o[3] = gDmr.voice; o[4] = pcm_samples; o[5] = s_nmap; o[6] = s_nlog; o[7] = s_dst; }
EXPORT const char *sim_row(int r) { return rows[r]; }
''')
env = dict(os.environ, PATH=os.environ['PATH'] + os.pathsep + r'C:\msys64\mingw64\bin')
dll = os.path.join(OUT, 'dmr_app.dll')
files = [os.path.join(D, f) for f in ('dmrrx.c', 'dmrdata.c', 'avoice.c', 'mbe_mbelib.c', 'mbe_ambe3600x2450.c', 'mbe_ecc.c')]
subprocess.run(['gcc', '-std=gnu11', '-O2', '-w', '-shared', '-fPIC', '-I', D, '-I', os.path.join(ROOT, 'src'), '-o', dll, stub] + files, check=True, env=env)
if os.name == 'nt' and os.path.isdir('C:/msys64/mingw64/bin'):
    os.add_dll_directory('C:/msys64/mingw64/bin')
L = ctypes.CDLL(dll)
L.sim_row.restype = ctypes.c_char_p
symbols, cach, data_burst, call, air, bytes_bits = (G[n] for n in ('symbols', 'cach', 'data_burst', 'call', 'air', 'bytes_bits'))


def timeline(secs, one, two, rng):
    """a base station's samples for secs: one, two: {second: [bursts]} for the slots, idle otherwise; None as the whole: no carrier"""
    n = int(secs / 0.06)
    idle = data_burst('bs_d', 1, 9, [int(x) for x in rng.integers(0, 2, 96)])
    q = []
    for plan in (one, two):
        s = [idle] * n
        for at, bursts in plan.items():
            i = int(at / 0.06)
            s[i:i + len(bursts)] = bursts[:n - i]
        q.append(s)
    sym = []
    for i in range(n):
        for k in (0, 1):
            sym += symbols(cach(k + 1, rng)) + symbols(q[k][i])
    return air(sym, 28, rng)


KEEP = []


def run(chans, signals, home, secs):
    L.sim_reset()
    for f in chans:
        L.sim_chan(f)
    for f, x in signals:
        KEEP.append(x)
        L.sim_signal(f, x.ctypes.data_as(ctypes.c_void_p), len(x))
    L.sim_open(home)
    st0 = (ctypes.c_uint32 * 8)()
    L.sim_state(st0)
    L.sim_key(L.sim_k3())
    st = (ctypes.c_uint32 * 8)()
    log, last = [], None
    for i in range(int(secs * 100)):
        L.sim_step()
        L.sim_state(st)
        now = (st[0], st[1])
        if now != last:
            log.append((i / 100, st[0], st[1], st[7]))
            last = now
        if st[1] == 2 and i % 50 == 0:
            run.screen = [L.sim_row(r).decode() for r in range(10)]
    L.sim_state(st)
    st[4] -= st0[4]
    return log, list(st)


bad = 0


def check(ok, what, log):
    global bad
    bad += not ok
    print(('ok    ' if ok else 'FAIL  ') + what)
    if not ok:
        for e in log[:60]:
            print('      %.2f s: %d state %d dst %d' % e)


CTRL, EMPTY, VOICE, OTHER = 45100000, 45110000, 45120000, 45130000
# Tier III: grants for talkgroup 91 on logical channel 5, slot 2, from 1 s to 5 s, and again from 10 s; the call on VOICE
rng = np.random.default_rng(20)
exec(src[src.index('def grant10'):src.index('def trunk(bursts')], G)
g = G['csbk'](G['grant10'](49, 5, 2, 91, 3141592))
ctrl = timeline(16, {1.0: [g] * 66, 10.0: [g] * 50}, {}, rng)
talk, _ = call(3141592, 91, 1, 11, rng)                      # 4 s of talk
again, _ = call(3141593, 91, 1, 6, rng)
voice = timeline(16, {}, {1.0: talk, 10.0: again}, rng)
other, _ = call(5, 7, 2, 40, rng)                            # someone else talking: not the one
log, st = run([CTRL, EMPTY, OTHER, VOICE], [(CTRL, ctrl), (OTHER, timeline(16, {0.1: other}, {}, rng)), (VOICE, voice)], CTRL, 15.5)
calls = [e for e in log if e[2] == 2]
back = [e for e in log if e[2] == 0 and e[0] > 1.2]
check(len(calls) >= 2 and all(e[1] == VOICE for e in calls) and back and back[-1][1] == CTRL and st[1] == 0 and st[2] == 2 and st[4] > 30000 and st[5] == 1,
      'Tier III: found on the memory channels, followed %d times, %d sound samples, back on the control channel; second time %.2f s after its grant' %
      (st[2], st[4], (calls[1][0] - 10.0) if len(calls) > 1 else -1), log)
print('      screen in a call: ' + ' | '.join(run.screen))
L.sim_close()

# Capacity Plus: the rest channel is repeater 1; talkgroup 10 talks on repeater 2, slot 1 (logical slot 3)
rng = np.random.default_rng(21)
st_up = G['cap'](1, {3: 10}, {})
st_no = G['cap'](1, {}, {})
rest = timeline(14, {0.0: st_no * 16, 1.0: st_up * 60, 4.6: st_no * 100}, {}, rng)
pre = [[4, 0x10, 0, 0, 0, 10, 0x01, 0x12, 0x34]]
talk, _ = call(0x1234, 10, 1, 10, rng, header=False, term=False)
head = data_burst('bs_d', 1, 1, G['full_lc'](pre[0], 0x96))
term = data_burst('bs_d', 1, 2, G['full_lc'](pre[0], 0x99))
rep2 = timeline(14, {1.0: [head] * 2 + talk + [term]}, {}, rng)
log, st = run([CTRL, EMPTY, VOICE], [(CTRL, rest), (VOICE, rep2)], CTRL, 10)
calls = [e for e in log if e[2] == 2]
check(calls and calls[0][1] == VOICE and st[1] == 0 and st[0] == CTRL and st[4] > 15000, 'Capacity Plus: followed to repeater 2 at %.2f s, %d sound samples, back on the rest channel' %
      (calls[0][0] if calls else -1, st[4]), log)
print('      screen in a call: ' + ' | '.join(run.screen))
L.sim_close()

# a grant for a call that is on none of the memory channels: it gives up and goes back
rng = np.random.default_rng(22)
ctrl = timeline(14, {1.0: [g] * 40}, {}, rng)
log, st = run([CTRL, EMPTY], [(CTRL, ctrl)], CTRL, 8)
check(st[1] == 0 and st[0] == CTRL and st[2] == 0 and st[4] == 0, 'a call found nowhere: back on the control channel, nothing played', log)
L.sim_close()
print('dmr_follow_host: ' + ('all passed' if not bad else '%d failed' % bad))
sys.exit(bool(bad))
