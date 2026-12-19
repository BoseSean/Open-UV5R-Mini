/* The MORSE app's CW RADIO screen on a virtual clock: the real cw.c and keyer.c (UV-5R-Mini-Apps/morseapp), with
 * the RF table, the contacts, the DAC and the panel as recording stand-ins. Nothing is connected to a radio.
 *
 * Ported from the owner's 1.0.15-p3 CW build's tests/paddle_host.c: release-to-arm, local practice, QSK timing at
 * every speed, the 5 ms contact filter, refusal and failure clean-up, and EXIT. tests/cw_app_host.py builds it; it
 * skips without the apps checkout (UV5R_APPS or ../UV-5R-Mini-Apps). */
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include "app/userapp.h"
#include <string.h>
#include "app/rf.h"
#include "driver/st7735s.h"
#include "ui/helper.h"
#include "ui/screen_main.h"
#include "ui/theme.h"
#include "cw.h"

#define PTT_A INPUT_BIT(INPUT_PTT_A)
#define PTT_B INPUT_BIT(INPUT_PTT_B)

static unsigned checks, fails;
#define CHECK(c, ...) do { checks++; if (!(c)) { printf("FAIL: " __VA_ARGS__); putchar('\n'); fails++; } } while (0)

uint32_t gAppsUptimeMs;
static uint32_t now_ms;
uint32_t SYSTEM_Ms(void) { return now_ms; }

typedef struct { uint32_t at, ms; unsigned hz; } Tone_t;
typedef struct { uint32_t at; bool on; } Edge_t;
static struct {
	uint8_t h;
	bool granted, prepared, keyed, session, overlay, overlaid;
	uint32_t freq, key_at, off_at;
	uint8_t power, mode;
	uint16_t max_ms;
	unsigned requests, prepares, ons, offs, releases, sessions, overlay_on, tones, cancels, closes;
	bool refuse_request, refuse_prepare, refuse_key, refuse_tone, refuse_overlay;
	const char *refuse_why;
	const char *why;
	RadioState_t state;
	Tone_t tone[64];
	Edge_t edge[256];
	unsigned n_tone, n_edge;
	bool blocking;
	unsigned prep_ms;
} R;

static struct {
	uint32_t down, tap_from, tap_to, tap_mask;
	unsigned claims, releases;
	bool claimed;
	char row[LCD_HEIGHT][64], title[24], right[24];
} I;

/* The decoder screen moves the speed above the copy area and the status below it. */
#define CW_STATUS I.row[CW_DECODER ? 104 : 100]
#define CW_SPEED  I.row[CW_DECODER ? 36 : 52]

static const char *rf_why(void) { return R.why ? R.why : "OK"; }

static uint8_t rf_request(uint32_t freq, uint8_t power, uint8_t mode, uint16_t max_ms)
{
	R.requests++;
	R.freq = freq;
	R.power = power;
	R.mode = mode;
	R.max_ms = max_ms;
	if (R.refuse_request) {
		R.why = R.refuse_why;
		return 0;
	}
	R.why = 0;
	R.granted = true;
	R.h = 1;
	return 1;
}

static bool rf_prepare(uint8_t h)
{
	if (h != 1 || !R.granted || R.refuse_prepare)
		return false;
	if (R.blocking) {
		static const unsigned costs[] = { 8, 11, 13, 16, 8, 18, 19, 11 };
		CHECK(!R.keyed, "preparation before previous key-up");
		now_ms += R.prep_ms ? R.prep_ms : costs[R.prepares % 8];
	}
	R.prepares++;
	R.prepared = true;
	R.state = RADIO_TX;                 /* the core's PA-off TX state: prepared, not keyed */
	return true;
}

static bool rf_key(uint8_t h, bool on)
{
	if (h != 1 || !R.granted)
		return false;
	if (on && (!R.prepared || R.refuse_key))
		return false;
	if (on) {
		R.ons++;
		R.key_at = now_ms;
		R.keyed = R.prepared = true;
		R.state = RADIO_TX;
		if (R.n_edge < 256) R.edge[R.n_edge++] = (Edge_t){ now_ms, true };
		if (R.blocking) now_ms += 4;
	} else {
		R.offs++;
		R.off_at = now_ms;
		R.prepared = R.keyed = false;
		R.state = RADIO_RX_OPEN;
		if (R.n_edge < 256) R.edge[R.n_edge++] = (Edge_t){ now_ms, false };
		if (R.blocking) now_ms += 11;
	}
	return true;
}

static void rf_release(uint8_t h)
{
	if (h != 1)
		return;
	R.releases++;
	R.closes++;
	R.granted = R.prepared = R.keyed = R.session = R.overlay = false;
	R.h = 0;
	R.state = RADIO_RX;
}

static bool rf_session(bool on) { R.sessions += on ? 1u : 0u; R.session = on; return true; }

static bool rf_overlay(uint8_t mode)
{
	if (mode && R.refuse_overlay)
		return false;
	R.overlay = mode != 0;
	if (R.state != RADIO_TX)
		R.state = R.overlay ? RADIO_RX_OPEN : RADIO_RX;
	if (mode)
		R.overlay_on++;
	R.why = 0;                          /* the real table sets OK after every success */
	return true;
}

static bool rf_sidetone(uint16_t hz, uint16_t ms)
{
	if (R.refuse_tone) {
		R.why = "NO LOCAL SIDETONE";
		return false;
	}
	/* app/rf.c: in transmit only while the CW path is prepared or keyed (radio.c's RADIO_Beep) */
	if (R.state == RADIO_TX && !R.prepared && !R.keyed) {
		R.why = "RADIO HELD";
		return false;
	}
	if (R.n_tone < 64) R.tone[R.n_tone++] = (Tone_t){ now_ms, ms, hz };
	R.tones++;
	return true;
}

static void rf_cancel(void) { R.cancels++; }

static const RfFeature_t RF = {
	sizeof(RfFeature_t), RF_FEATURE_REV,
	rf_request, rf_prepare, rf_key, rf_release, rf_session, rf_overlay, rf_sidetone, rf_cancel, rf_why
};

static uint32_t in_down(void)
{
	return now_ms >= I.tap_from && now_ms < I.tap_to ? I.tap_mask : I.down;
}
static uint8_t in_edges(InputEdge_t *out, uint8_t max) { (void)out; (void)max; return 0; }
static bool in_claim(uint32_t mask) { (void)mask; if (I.claimed) return false; I.claimed = true; I.claims++; return true; }
static void in_release(uint32_t mask) { (void)mask; if (I.claimed) { I.claimed = false; I.releases++; } }
static const InputFeature_t IN = { sizeof(InputFeature_t), INPUT_FEATURE_REV, in_down, in_edges, in_claim, in_release };

/* the firmware calls the app's cw.c makes */
#if CW_DECODER
uint16_t RADIO_Rssi(void) { return 78; }   /* a quiet channel */
uint16_t BK4819_ReadRegister(uint8_t r) { (void)r; return 0; }
void BK4819_WriteRegister(uint8_t r, uint16_t v) { (void)r; (void)v; }
uint8_t UI_PrintString(const char *s, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg, uint8_t scale)
{
	(void)x; (void)fg; (void)bg; (void)scale;
	if (y == 16)
		snprintf(I.row[y], sizeof I.row[y], "%s", s);
	return 0;
}
#endif
void APP_OwnSide(void) {}
uint32_t gAppsTune;
bool APP_ChannelMode(void) { return false; }
bool APP_TuneFreq(uint32_t f) { (void)f; return true; }
void APP_Step(int dir) { (void)dir; }
void CW_WaterfallOpen(void) {}
void CW_WaterfallClose(void) {}
AppsResult_t CW_WaterfallKey(KEY_Code_t k) { (void)k; return APPS_EXIT; }
void CW_WaterfallTick(bool full) { (void)full; }
char APP_Side(void) { return 'A'; }
RadioState_t RADIO_State(void) { return R.state; }
char *APPS_PutInt(char *b, int v) { return b + snprintf(b, 12, "%d", v); }
static Vfo_t vfo;
const Vfo_t *APP_Vfo(void) { return &vfo; }
uint8_t UI_PrintPadded(const char *s, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg, uint8_t w)
{
	(void)x; (void)fg; (void)bg; (void)w;
	if (y < LCD_HEIGHT) {
		snprintf(I.row[y], sizeof I.row[y], "%s", s);
	}
	return 0;
}
void UI_TitleBar(const char *title, const char *right)
{
	snprintf(I.title, sizeof I.title, "%s", title ? title : "");
	snprintf(I.right, sizeof I.right, "%s", right ? right : "");
}
char *UI_FormatFreq(char *buf, uint32_t freq)
{
	snprintf(buf, 12, "%3u.%05u", (unsigned)(freq / 100000u), (unsigned)(freq % 100000u));
	return buf;
}
void ST7735S_FillRect(uint8_t x, uint8_t y, uint8_t w, uint8_t h, uint16_t c)
{
	(void)x; (void)y; (void)w; (void)h; (void)c;
}

static void reset_model(void)
{
	if (CW_Active())
		CW_Close();
	memset(&R, 0, sizeof R);
	memset(&I, 0, sizeof I);
	R.state = RADIO_RX;
	vfo = (Vfo_t){ .freq = 14552000u, .volume = 8 };
}

/* one app tick: the system's 2 ms while the screen keeps the fast loop */
static void tick2(void)
{
	uint32_t start = now_ms;
	gAppsUptimeMs = now_ms;           /* only the next app tick sees time spent inside the RF calls */
	CW_Tick(false);
	if (now_ms - start < 2)
		now_ms = start + 2;
}

static void run_ms(unsigned ms)
{
	uint32_t start = now_ms;
	while (now_ms - start < ms)
		tick2();
}

static void open_screen(unsigned down)
{
	reset_model();
	I.down = down;
	now_ms = UINT32_MAX - 400u;      /* cross rollover during the first run */
	gAppsUptimeMs = now_ms;
	CHECK(CW_Open(&IN, &RF), "the screen opens");
}

static void arm(void)
{
	I.down = 0;
	run_ms(260);
	if (CW_DECODER && !strcmp(I.right, "LOCAL")) {
		CHECK(!strcmp(CW_STATUS, "TX OFF"), "local practice is disarmed for RF");
		return;
	}
	CHECK(strstr(CW_STATUS, "READY") != 0, "released contacts arm: '%s'", CW_STATUS);
}

/* a paddle press held for ms, then released, and the run's tail run out */
static void tap(unsigned mask, unsigned ms)
{
	unsigned at = now_ms;
	I.down = mask;
	while (now_ms - at < ms)
		tick2();
	I.down = 0;
	run_ms(400);
}

static void entry_and_local(void)
{
	open_screen(PTT_A);                     /* a contact held at entry must not key */
	run_ms(400);
	CHECK(!R.tones && !R.requests && !R.ons, "held contact at entry cannot key");
	CHECK(I.claims == 1 && I.claimed, "the screen claims both PTT contacts");
	arm();
	CHECK(!strcmp(I.right, "QSK") && !strcmp(I.title, CW_DECODER ? "CW A" : "CW RADIO"), "the screen opens in QSK");
	CHECK(CW_Key(KEY_2), "2 selects local practice");
	arm();
	tap(PTT_A, 12);
	CHECK(R.tones == 1 && R.tone[0].hz == 700 && R.tone[0].ms == 80, "PTT-A is a 15 WPM local dit (%u ms)",
	      R.n_tone ? R.tone[0].ms : 0);
	CHECK(R.requests == 0 && R.ons == 0 && R.prepares == 0, "local practice never touches the radio");

	open_screen(0);
	arm();
	/* the 5 ms filter: 4 ms is not a press, 8 ms is (the first sample is up to a 2 ms tick late) */
	I.down = PTT_A; run_ms(4); I.down = 0; run_ms(300);
	CHECK(R.tones == 0, "under 5 ms of contact is noise");
	I.down = PTT_A; run_ms(8); I.down = 0; run_ms(300);
	CHECK(R.tones == 1 && R.tone[0].ms == 80, "5 ms of contact is a dit");
	I.down = PTT_B; run_ms(8); I.down = 0; run_ms(300);
	CHECK(R.tones == 2 && R.tone[1].ms == 240, "PTT-B is a dah");
	puts("ok   release to arm, local practice and the 5 ms contact filter");
}

static void cw_and_qsk(void)
{
	open_screen(0);
	CHECK(CW_Key(KEY_1), "'1' selects CW");
	CHECK(R.requests == 0, "no grant until a mark: the screen only listens");
	arm();
	CHECK(!strcmp(I.right, "QSK"), "CW announces QSK");

	tap(PTT_A, 10);
#if CW_DECODER
	CHECK(!strcmp(I.row[16], "145.52000"), "the CW dial matches the selected VFO");
	CHECK(!strcmp(I.row[52], "E"), "one completed QSK dit prints E: '%s'", I.row[52]);
#endif
	CHECK(R.requests == 1 && R.freq == 14552000u && R.power == RF_POWER_CALIBRATED && R.mode == RF_MODE_CW &&
	      R.max_ms == 60000u, "the run's request is the channel's frequency, power and CW");
	CHECK(R.overlay && R.sessions == 1, "the run takes the USB overlay and the 2 ms session");
	CHECK(R.ons == 1 && R.offs == 1, "one dit keys once (%u/%u)", R.ons, R.offs);
	CHECK(R.prepares >= 1 && R.tone[0].hz == 700, "a mark prepares and sidetones");
	CHECK(R.off_at - R.key_at == 80, "the mark is a full 80 ms dit (%u)", R.off_at - R.key_at);
	CHECK(R.releases == 1 && !R.session && R.overlay, "the run ends in CW receive, grant back");
	CHECK(R.edge[0].on && !R.edge[1].on, "the carrier edges are on then off");

	/* held dit: repeated dits, each prepared again in the gap */
	R.ons = R.offs = 0;
	I.down = PTT_A; run_ms(500); I.down = 0; run_ms(400);
	CHECK(R.ons >= 4 && R.offs >= 4, "a held paddle repeats (%u dits)", R.ons);
	CHECK(R.prepares >= R.ons, "every mark is prepared again (%u prepares, %u marks)", R.prepares, R.ons);
	for (unsigned i = 1; i < R.n_edge; i++)
		CHECK((int32_t)(R.edge[i].at - R.edge[i - 1].at) >= 80 ||
		      (i & 1u) == 0, "no mark or gap is shortened (%u)", R.edge[i].at - R.edge[i - 1].at);
	CHECK(R.releases == 2, "each run releases the radio");

	/* speed: 4/6 clamp, 7 flips A/B, 8 reverses the paddles */
	for (unsigned i = 0; i < 60; i++)
		(void)CW_Key(KEY_6);
	CW_Draw();
	CHECK(strstr(CW_SPEED, CW_DECODER ? "40WPM" : "40 WPM") == CW_SPEED &&
	      strstr(CW_SPEED, CW_DECODER ? "WPM A" : "IAMBIC A"), "speed tops out at 40 WPM: '%s'", CW_SPEED);
	CHECK(CW_Key(KEY_7), "'7' flips the keyer mode");
	CW_Draw();
	CHECK(strstr(CW_SPEED, CW_DECODER ? "WPM B" : "IAMBIC B") != 0, "the screen shows iambic B");
	CHECK(CW_Key(KEY_8), "'8' reverses the paddles");
	CW_Draw();
	CHECK(CW_DECODER ? strstr(CW_SPEED, " REV") : strstr(I.row[40], "PTT-A DAH"),
	      "the screen shows the reversed paddles");
	for (unsigned i = 0; i < 60; i++)
		(void)CW_Key(KEY_4);
	CW_Draw();
	CHECK(strstr(CW_SPEED, CW_DECODER ? "5WPM" : "5 WPM") == CW_SPEED, "speed bottoms out at 5 WPM: '%s'", CW_SPEED);
	for (unsigned i = 0; i < 10; i++)
		(void)CW_Key(KEY_6);
	arm();
	{
		unsigned before = R.tones;
		I.down = PTT_B; run_ms(8); I.down = 0; run_ms(400);   /* PTT-B reversed: a dit */
		CHECK(R.tones == before + 1 && R.tone[before].ms == 80, "reverse: PTT-B is the dit");
	}
	CHECK(CW_Key(KEY_3), "3 selects receive only");
	run_ms(260);
	CHECK(!strcmp(CW_STATUS, CW_DECODER ? "TX OFF" : "RX ONLY"), "RX only stays disarmed");
	unsigned sent = R.ons;
	tap(PTT_B, 10);
	CHECK(R.ons == sent && !R.granted && R.overlay, "RX only ignores the paddles");
	puts("ok   CW grant, QSK marks and gaps, speed/mode/reverse keys");
}

static void faults(void)
{
	open_screen(0);
	R.refuse_request = true;
	R.refuse_why = "SERIAL WAIT";
	CHECK(CW_Key(KEY_1), "'1' is the screen's even when the radio will refuse");
	arm();
	I.down = PTT_A;                     /* the press takes the request, which is refused */
	run_ms(10);
	CW_Draw();
	CHECK(R.requests == 1 && !R.session && R.overlay, "a refused request keeps CW receive and closes the session");
	CHECK(strcmp(CW_STATUS, "SERIAL WAIT") == 0, "the refusal is shown: '%s'", CW_STATUS);
	CHECK(strcmp(I.row[118], CW_DECODER ? "5 KEYS   0 CLR   * WF" : "EXIT BACK") == 0,
	      "a cable wait is not a fault: no reset needed");
	CHECK(!R.ons && !R.tones, "a refused grant cannot key");
	/* Unqualified cable bytes pass by themselves: released, it arms again and the next mark asks once more. */
	I.down = 0;
	run_ms(400);
	R.refuse_request = false;
	arm();
	tap(PTT_A, 10);
	CHECK(R.requests == 2 && R.ons == 1, "SERIAL WAIT clears after both paddles are released (%u/%u)", R.requests, R.ons);

	/* A confirmed cable session does not: the screen waits for 1 or 2. */
	open_screen(0);
	R.refuse_request = true;
	R.refuse_why = "CABLE ACTIVE";
	(void)CW_Key(KEY_1);
	arm();
	tap(PTT_A, 10);
	CHECK(R.requests == 1 && !R.ons, "a confirmed cable session refuses");
	CW_Draw();
	CHECK(strstr(I.row[118], "1/2/3 RESET") != 0, "a confirmed session is a fault, with how to reset: '%s'", I.row[118]);
	tap(PTT_A, 10);
	CHECK(R.requests == 1, "and stays refused until acknowledged (%u)", R.requests);
	R.refuse_request = false;

	open_screen(0);
	(void)CW_Key(KEY_1);
	R.refuse_tone = true;
	arm();
	tap(PTT_A, 10);
	CHECK(!R.ons && R.releases == 1 && !R.session && R.overlay, "no sidetone, no key, and the grant goes back");
	CW_Draw();
	CHECK(strcmp(CW_STATUS, "NO LOCAL SIDETONE") == 0, "a tone failure stops the run: '%s'", CW_STATUS);

	open_screen(0);
	(void)CW_Key(KEY_1);
	R.refuse_key = true;
	arm();
	tap(PTT_A, 10);
	CHECK(R.ons == 0 && R.cancels > 0, "a failed key cancels the sidetone");
	CHECK(!R.keyed && R.state != RADIO_TX, "a failed key leaves the radio receiving");

	/* a key the radio takes away: the core's TOT */
	open_screen(0);
	(void)CW_Key(KEY_1);
	arm();
	I.down = PTT_A; run_ms(10);
	R.state = RADIO_RX;                 /* the core ended it under us */
	run_ms(4);
	CW_Draw();
	CHECK(strcmp(CW_STATUS, "TX ENDED") == 0, "a transmission the core ended is noticed: '%s'", CW_STATUS);
	I.down = 0; run_ms(400);
	CHECK(!R.keyed && R.releases >= 1, "the stale grant is released");
	puts("ok   refused grant, missing sidetone, failed key and a transmission the core ended");
}

static void exit_and_reentry(void)
{
	open_screen(0);
	(void)CW_Key(KEY_1);
	arm();
	I.down = PTT_A; run_ms(10);            /* leaving mid-mark */
	CHECK(CW_Key(KEY_ACT_EXIT), "EXIT is the screen's");
	CHECK(!CW_Active() && !R.keyed && !R.overlay && !R.session && R.releases >= 1, "EXIT leaves receiving");
	CHECK(I.releases == 1 && !I.claimed, "EXIT gives the PTT contacts back");
	R.state = RADIO_RX;
	CHECK(CW_Open(&IN, &RF), "the screen opens again");
	CHECK(I.claims == 2 && I.claimed, "and claims the contacts again");
	CW_Close();
	puts("ok   EXIT mid-mark, the contacts back, and a second entry");
}

#ifdef CW_LONG_PREP
static void delayed_run(unsigned wpm, unsigned mask, unsigned prep_ms)
{
	unsigned dot = 1200u / wpm;

	open_screen(0);
	for (unsigned i = 15; i < wpm; ++i) CW_Key(KEY_6);
	for (unsigned i = 15; i > wpm; --i) CW_Key(KEY_4);
	arm();
	R.blocking = true;
	R.prep_ms = prep_ms;
	I.down = mask;
	for (unsigned i = 0; R.offs < 32 && i < 18000; i++)
		tick2();
	I.down = 0;
	run_ms(dot + 40);
	CHECK(R.ons == 32 && R.offs == 32 && R.prepares == 32 && R.tones == 32 && !R.granted,
	      "%u WPM, mask %u: mark count %u/%u", wpm, mask, R.ons, R.offs);
	uint32_t expected = R.edge[0].at;
	for (unsigned i = 0; i < 32 && 2*i+1 < R.n_edge; ++i) {
		uint32_t on = R.edge[2*i].at, off = R.edge[2*i+1].at;
		bool dah = mask == PTT_B || (mask == (PTT_A | PTT_B) && (i & 1u));
		unsigned length = dot * (dah ? 3u : 1u);

		CHECK(on - expected <= 2u, "%u WPM, mark %u: drift %d ms", wpm, i, (int)(on - expected));
		CHECK(off - on >= length && off - on <= length + 2u, "%u WPM, mark %u: duration %u", wpm, i, off - on);
		CHECK(R.tone[i].at == on && R.tone[i].ms == length, "sidetone matches the full mark");
		expected += length + dot;
	}
}

static void long_preparations(void)
{
	for (unsigned w = 5; w <= 40; ++w) {
		delayed_run(w, PTT_A, 0);
		delayed_run(w, PTT_B, 0);
		delayed_run(w, PTT_A | PTT_B, 0);
		delayed_run(w, PTT_A, 19);   /* consecutive fifth attempts at the time limit */
	}
	open_screen(0);
	arm();
	R.blocking = true;
	R.prep_ms = 18;
	I.down = PTT_A; run_ms(12); I.down = 0; run_ms(141);
	I.down = PTT_B; run_ms(14); I.down = 0; run_ms(410);
	CHECK(R.ons == 2 && R.offs == 2 && R.off_at - R.key_at == 240, "late gap tap sent once in full");

	open_screen(0);
	arm();
	R.blocking = true;
	I.down = PTT_B; run_ms(200); R.prep_ms = 30; run_ms(115); I.down = 0; run_ms(100);
	CHECK(!R.keyed && R.ons == 1 && !R.granted, "a stalled preparation cancels the mark");
	puts("ok   5-40 WPM, variable and fixed 19 ms PLL waits, full marks, late tap and stalled preparation");
}
#endif

int main(void)
{
	entry_and_local();
	cw_and_qsk();
	faults();
	exit_and_reentry();
#ifdef CW_LONG_PREP
	long_preparations();
#endif
	printf("%u CW screen checks, %u failures\n", checks, fails);
	return fails != 0;
}
