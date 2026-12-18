/* One extra app (of UV-5R-Mini-Apps, the file APPFILE) with a stand-in LCD and receiver: see tests/extra_host.py. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "app/userapp.h"
#include "radio/fskrx.h"

static int pc_random(int n) { static unsigned s = 7; s = s * 1103515245u + 12345u; return (int)(s >> 8) % n; }
#define Random pc_random
int test_random(int n);
int test_random(int n) { return pc_random(n); }

bool test_pins[128];
static uint16_t fb[LCD_HEIGHT][LCD_WIDTH];
static unsigned wx, wy, ww, wh, wpos, bad;
void ST7735S_SetWindow(uint8_t x, uint8_t y, uint8_t w, uint8_t h)
{
	if (!w || !h || x + w > LCD_WIDTH || y + h > LCD_HEIGHT) {
		bad++;
		printf("off screen: %u,%u %ux%u\n", x, y, w, h);
	}
	wx = x; wy = y; ww = w; wh = h; wpos = 0;
}
void ST7735S_PushPixel(uint16_t c)
{
	unsigned x = wx + wpos % ww, y = wy + wpos / ww;
	if (x < LCD_WIDTH && y < LCD_HEIGHT)
		fb[y][x] = c;
	wpos++;
}
void ST7735S_End(void) { bad += wpos != ww * wh; }
void ST7735S_FillRect(uint8_t x, uint8_t y, uint8_t w, uint8_t h, uint16_t c)
{
	ST7735S_SetWindow(x, y, w, h);
	for (unsigned n = (unsigned)w * h; n; n--)
		ST7735S_PushPixel(c);
}

uint16_t gAppTickMs = 10;
uint32_t gAppsUptimeMs = 400000u, gAppsTune;
uint8_t gMonBt;
int gAppsChannel;
Vfo_t gVfo;
static RadioState_t state = RADIO_RX;
static int tones, txs;
static uint32_t heard;
bool CHANNEL_Load(uint16_t n, Channel_t *ch) { (void)n; (void)ch; return false; }   /* an empty memory */
int  CHANNEL_Next(int n, int dir) { (void)n; (void)dir; return -1; }
const Vfo_t *APP_Vfo(void) { gVfo.freq = 14552000u; return &gVfo; }
void APP_Step(int d) { (void)d; }
void APP_HoldSaves(bool on) { (void)on; }
void APP_OwnSide(void) {}
void RADIO_Apply(void) {}
void APP_Notify(void) { }
bool APP_Background(void (*tick)(bool run)) { (void)tick; return false; }
void RADIO_Beep(uint16_t hz, uint16_t ms) { (void)hz; (void)ms; }
uint16_t RADIO_Rssi(void) { return (uint16_t)(140 + pc_random(9)); }
RadioState_t RADIO_State(void) { return state; }
bool RADIO_StartTx(void) { state = RADIO_TX; txs++; return true; }
void RADIO_EndTx(void) { state = RADIO_RX; }
const char *RADIO_TxRefusal(void) { return 0; }
bool RADIO_TxTone(uint8_t c, bool m) { tones = c; return m; }
void RADIO_TxToneOff(void) {}
void RADIO_TxToneSilence(void) {}
void RADIO_ProbeBegin(void) {}
void RADIO_ProbeEnd(void) {}
static uint32_t last_heard;
void RADIO_ProbeListen(uint32_t f) { heard = f; last_heard = f ? f : last_heard; }
uint16_t RADIO_ProbeLevel(void) { return 130; }
static uint32_t probed;
uint16_t RADIO_ProbeRssi(uint32_t f, uint16_t us) { (void)us; probed = f; return f > 80000000u ? (uint16_t)(f > 85149000u && f < 85151000u ? 150 : 90) : (uint16_t)(f > 14590000u && f < 14610000u ? 190 : f > 16200000u && f < 16260000u ? 150 : 60 + pc_random(20)); }
static FskRxStat_t stat;
static uint16_t fifo[FSKRX_RAW];
void FSKRX_Start(uint8_t m) { (void)m; }
void FSKRX_Stop(void) {}
void FSKRX_SetSync(uint16_t a, uint16_t b) { (void)a; (void)b; }
const FskRxStat_t *FSKRX_Stat(void) { return &stat; }
unsigned FSKRX_Raw(uint16_t *o) { memcpy(o, fifo, sizeof fifo); return FSKRX_RAW; }
unsigned FSKRX_Poll(const uint8_t **f) { (void)f; return 0; }
char *APPS_FormatMhz(char *b, uint32_t f) { return b + sprintf(b, "%u.%03u", (unsigned)(f / 100000u), (unsigned)(f % 100000u / 100u)); }
char *APPS_PutInt(char *b, int v) { return b + sprintf(b, "%d", v); }

#include "app/monitor.h"
#include "app/scratch.h"
#include "bt/bt.h"
#include "platform/jl_sdk/bt_le.h"
uint8_t gScratch[SCRATCH_LEN] __attribute__((aligned(8)));
uint8_t *SCRATCH_Get(uint32_t *len) { *len = SCRATCH_LEN; return gScratch; }
BtLeStats_t gBtLe;
BtRaw_t gBtRaw;
void SYSTEM_WatchdogClear(void) {}
void SYSTEM_DelayUs(uint32_t us) { (void)us; }
void SYSTEM_DelayMs(uint32_t ms) { (void)ms; }
uint8_t BT_Caps(void) { return BT_CAP_LE_DATA; }
#ifndef OWN_LL
void BT_Init(BT_ReceiveHandler_t h) { (void)h; }
bool BT_Raw(bool on) { return on; }
bool BT_LePoll(BT_LeReport_t *r) { (void)r; return false; }
bool BT_LeScanStart(bool a) { (void)a; return true; }
void BT_LeScanStop(void) {}
int ll_hci_create_conn(const uint8_t *c, const uint8_t *a) { (void)c; (void)a; return 0; }
int ll_hci_create_conn_cancel(void) { return 0; }
int ll_hci_disconnect(uint16_t h, uint8_t why) { (void)h; (void)why; return 0; }
int le_hci_send_acl_packet(const uint8_t *p, uint16_t n) { (void)p; (void)n; return 0; }
#endif
#ifndef OWN_BT
int BT_AclSend(const uint8_t *d, uint16_t n, bool first) { (void)d; (void)n; (void)first; return -1; }
#endif

#include "driver/bk4819.h"
char gRadioName[16] = "WILD MOTH 37";
bool gAppsFlashOk = true;
int NAME_Set(const char *n) { snprintf(gRadioName, 13, "%s", n); return 0; }
static uint8_t ext[0x10000];
void EXTFLASH_Read(uint32_t a, uint8_t *b, uint32_t n) { memcpy(b, ext + a, n); }
/* no font installed: the apps draw with the built-in font (ui/helper.c asks ui/userfont.c, which asks the theme) */
unsigned THEME_FontGet(void) { return 0; }
unsigned THEME_SysFontGet(void) { return 0; }
int STORE_Put(uint32_t a, const uint8_t r[32]) { memcpy(ext + a, r, 32); return 0; }
static uint16_t bk[256];
void BK4819_WriteRegister(uint8_t r, uint16_t v) { bk[r] = v; }
/* The preview has zero calibration trim. */
void BK4819_SetFrequency(uint32_t f) { bk[0x38] = (uint16_t)f; bk[0x39] = (uint16_t)(f >> 16); }
/* EXTRA_FSK f FILE (environment): a stream of bits on f (10 Hz), as the modem gives them once it found the sync word: four words about every
 * 13 ms, when it is tuned within 250 Hz of it with the receiver 4800 baud fast */
static const uint8_t *air;
static size_t air_n, air_i;
static uint32_t air_f, air_at;
static bool air_on;
static bool air_there(void)
{
	static uint8_t *buf;
	if (!buf) {
		const char *e = getenv("EXTRA_FSK"), *name = e ? strchr(e, ' ') : 0;
		FILE *f = name ? fopen(name + 1, "rb") : 0;
		buf = calloc(1, 4u << 20);
		if (f) {
			air_n = fread(buf, 1, 4u << 20, f);
			fclose(f);
			air_f = (uint32_t)atoi(e);
		}
		air = buf;
	}
	return air_n && bk[0x58] == 0x0307 && bk[0x72] == 49557 && !(bk[0x73] & 0x10) && (bk[0x59] & 0x1000) && probed + 25u >= air_f && probed <= air_f + 25u;
}
uint16_t BK4819_ReadRegister(uint8_t r)
{
	if (r == 0x5F && air_there()) {
		uint16_t v = (uint16_t)(air[air_i] << 8 | air[air_i + 1]);
		air_i = (air_i + 2) % air_n;
		return v;
	}
	return r == 0x0C ? 1 : r == 0x02 ? 0x8000 : bk[r];
}
uint16_t BK4819_TakeFlags(uint16_t f)
{
	if (!air_there()) {
		air_on = false;
		return 0;
	}
	if (!air_on) {
		air_on = true;
		air_at = gAppsUptimeMs;
		return f & BK4819_INT_FSK_SYNC;
	}
	if (gAppsUptimeMs - air_at < 13u)
		return 0;
	air_at += 13u;
	return f & BK4819_INT_FSK_FULL;
}
uint16_t BK4819_GetRSSI(void) { return 60; }

#include APPFILE

static const struct { const char *name; KEY_Code_t k; } KEYS[] = { { "UP", KEY_ACT_UP }, { "DOWN", KEY_ACT_DOWN }, { "MENU", KEY_ACT_MENU },
	{ "EXIT", KEY_ACT_EXIT }, { "STAR", KEY_STAR }, { "HASH", KEY_HASH }, { "VM", KEY_VM }, { "AB", KEY_AB }, { "0", KEY_0 }, { "1", KEY_1 },
	{ "2", KEY_2 }, { "3", KEY_3 }, { "4", KEY_4 }, { "5", KEY_5 }, { "6", KEY_6 }, { "7", KEY_7 }, { "8", KEY_8 }, { "9", KEY_9 } };

/* extra.exe out.ppm KEY ... : a number with "t" is that many ticks */
int main(int n, char **a)
{
	FILE *f;
	bool full = true;

	APP_USER.enter();
	for (int i = 2; i <= n; i++) {
		int ticks = 5;
		if (i < n && a[i][strlen(a[i]) - 1] == 't')
			ticks = atoi(a[i]);
		else if (i < n)
			for (unsigned k = 0; k < sizeof KEYS / sizeof KEYS[0]; k++)
				if (!strcmp(a[i], KEYS[k].name) && APP_USER.key(KEYS[k].k) == APPS_EXIT)
					printf("exit\n");
		for (int t = 0; t < ticks; t++) {
			(void)APP_USER.tick(full);
			full = false;
			gAppsUptimeMs += 10;
		}
	}
	APP_USER.leave();
	f = fopen(a[1], "wb");
	fprintf(f, "P6\n%d %d\n255\n", LCD_WIDTH, LCD_HEIGHT);
	for (int i = 0; i < LCD_WIDTH * LCD_HEIGHT; i++) {
		uint16_t c = fb[i / LCD_WIDTH][i % LCD_WIDTH];
		fputc(c >> 11 << 3, f); fputc((c >> 5 & 63) << 2, f); fputc((c & 31) << 3, f);
	}
	fclose(f);
	printf("tones %d txs %d on_air %d tuned %u heard %u bad %u\n", tones, txs, state == RADIO_TX, (unsigned)heard, (unsigned)last_heard, bad);
	return bad != 0;
}
