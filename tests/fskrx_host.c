/* Host test for src/radio/fskrx.c (run by tests/fskrx_host.py). The BK4819 is a stand-in that plays back FIFO words
 * recorded on a radio (tests/data/fskrx_2x.txt) through the real driver:
 *   - mode 2 sets the chip up as issue 164 measured: REG_72 24778 (2 samples a bit), REG_5D bits 7-5 set (the longest
 *     window), sync 0xFFFC; modes 0 and 1 are set up as before;
 *   - mode 2 decodes the recorded packets that need no FX.25 mending (two sample streams, each frame passed on once);
 *   - FSKRX_Raw still gives the words read. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "driver/bk4819.h"
#include "driver/system.h"
#include "radio/ax25.h"
#include "radio/fskrx.h"
#include "radio/radio.h"

static int fails;
#define CHECK(c, ...) do { if (!(c)) { printf("FAIL %s:%d: ", __FILE__, __LINE__); printf(__VA_ARGS__); printf("\n"); fails++; } } while (0)

/* ---- the chip and the clock */
static uint16_t regs[256], q[4096], flags;
static unsigned qh, qt, rx_on_mode = 99;
static uint32_t now_ms;
uint32_t SYSTEM_Ms(void) { return now_ms; }
bool RADIO_Carrier(void) { return false; }
uint16_t BK4819_ReadRegister(uint8_t reg) { return regs[reg]; }
void BK4819_WriteRegister(uint8_t reg, uint16_t v) { regs[reg] = v; }
void BK4819_FskRxOn(uint8_t mode, uint16_t hi, uint16_t lo, uint8_t len, uint8_t full_words)
{
	(void)full_words;
	rx_on_mode = mode;
	regs[BK4819_REG_5A] = hi;
	regs[BK4819_REG_5B] = lo;
	regs[BK4819_REG_72] = 0x3065;        /* as the driver writes them */
	regs[BK4819_REG_5D] = (uint16_t)((len - (mode ? 0u : 1u)) << 8);
}
void BK4819_FskRxOff(void) {}
bool BK4819_FskRxArmed(void) { return true; }
uint16_t BK4819_FskRead(void) { return qh != qt ? q[qh++ % 4096u] : 0u; }
uint16_t BK4819_TakeFlags(uint16_t mask) { uint16_t f = flags & mask; flags &= (uint16_t)~mask; return f; }

/* ---- the recordings */
static char got[16][64];
static unsigned ngot;

static void text(const uint8_t *f, unsigned n, char *o, size_t size)
{
	unsigned a = 0;
	while (a * 7u + 6u < n && !(f[a * 7u + 6u] & 1u))
		a++;
	a = (a + 1u) * 7u + 2u;              /* control and PID */
	snprintf(o, size, "%.*s", (int)(n > a ? n - a : 0), (const char *)f + a);
}

static void poll_all(void)
{
	for (;;) {
		const uint8_t *f;
		unsigned n;
		if (qt - qh >= 4u)
			flags |= BK4819_INT_FSK_FULL;
		else if (!(flags & BK4819_INT_FSK_SYNC))
			return;
		n = FSKRX_Poll(&f);
		now_ms += 27u;                   /* 4 words at 2400 samples/s */
		if (n && ngot < 16u)
			text(f, n, got[ngot++], sizeof got[0]);
	}
}

static unsigned play(FILE *fp, char *name, size_t size)
{
	char line[256];
	ngot = 0;
	FSKRX_Start(FSKRX_BELL202);
	while (fgets(line, sizeof line, fp)) {
		if (line[0] == '#')
			continue;
		if (line[0] == 'R') {
			long back = -(long)strlen(line);
			if (name[0]) {               /* the next recording: leave it for the next call */
				fseek(fp, back, SEEK_CUR);
				break;
			}
			snprintf(name, size, "%s", line + 2);
			name[strcspn(name, "\n")] = 0;
			continue;
		}
		if (line[0] == 'S' || line[0] == 'G') {
			poll_all();
			qh = qt = 0;
			flags |= BK4819_INT_FSK_SYNC;  /* a lost stretch is a new start for the decoder too */
			poll_all();
			continue;
		}
		for (char *p = strtok(line, " \n"); p; p = strtok(NULL, " \n"))
			q[qt++ % 4096u] = (uint16_t)strtoul(p, NULL, 16);
		poll_all();
	}
	poll_all();
	return ngot;
}

static int has(const char *want)
{
	for (unsigned i = 0; i < ngot; i++)
		if (!strcmp(got[i], want))
			return 1;
	return 0;
}

int main(int argc, char **argv)
{
	static const char *const want_f[] = { ">RFTEST f1", ">RFTEST f2", ">RFTEST f5", ">RFTEST f6", ">RFTEST f9" };
	static const char *const want_j[] = { ">RFTEST j1", ">RFTEST j2", ">RFTEST j4", ">RFTEST j8", ">RFTEST j10" };
	FILE *fp = fopen(argc > 1 ? argv[1] : "tests/data/fskrx_2x.txt", "rb");
	char name[128];
	uint16_t raw[FSKRX_RAW];

	if (!fp) {
		printf("FAIL: no tests/data/fskrx_2x.txt\n");
		return 1;
	}

	/* the set-up of each mode */
	FSKRX_Start(0);
	CHECK(rx_on_mode == 0 && regs[BK4819_REG_72] == 0x3065 && regs[BK4819_REG_5A] == 0xFEFE, "mode 0 set-up changed");
	FSKRX_Start(1);
	CHECK(rx_on_mode == 1 && regs[BK4819_REG_72] == 0x3065 && regs[BK4819_REG_5A] == 0xFEFE, "mode 1 set-up changed");
	FSKRX_Start(FSKRX_BELL202);
	CHECK(rx_on_mode == 0, "mode 2 is not mode 0's chip set-up");
	CHECK(regs[BK4819_REG_72] == 24778u, "mode 2 REG_72 %u, want 24778", regs[BK4819_REG_72]);
	CHECK((regs[BK4819_REG_5D] & 0x00E0u) == 0x00E0u, "mode 2 REG_5D %04X: the long window bits are not set", regs[BK4819_REG_5D]);
	CHECK(regs[BK4819_REG_5A] == 0xFFFCu && regs[BK4819_REG_5B] == 0xFFFCu, "mode 2 sync %04X %04X", regs[BK4819_REG_5A], regs[BK4819_REG_5B]);
	CHECK(FSKRX_Stat()->mode == 2u, "mode %u", FSKRX_Stat()->mode);
	FSKRX_Start(7);
	CHECK(FSKRX_Stat()->mode == 0u, "an unknown mode is not mode 0");

	/* the recordings */
	for (int r = 0; r < 2; r++) {
		const char *const *want = r ? want_j : want_f;
		unsigned n, ok = 0;
		name[0] = 0;
		n = play(fp, name, sizeof name);
		printf("%s: %u frames:", name, n);
		for (unsigned i = 0; i < ngot; i++)
			printf(" %s", got[i] + 8);
		printf("\n");
		for (unsigned i = 0; i < 5u; i++)
			ok += (unsigned)has(want[i]);
		CHECK(ok == 5u, "recording %d: %u of the 5 frames that need no mending", r + 1, ok);
		CHECK(n == 5u, "recording %d: %u frames, want 5 (each once)", r + 1, n);
	}
	CHECK(FSKRX_Raw(raw) == FSKRX_RAW, "FSKRX_Raw gives %u words", FSKRX_Raw(raw));
	fclose(fp);
	printf(fails ? "FAIL (%d)\n" : "PASS\n", fails);
	return fails ? 1 : 0;
}
