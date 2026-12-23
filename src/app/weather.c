/* Open-UV5R-Mini: WEATHER (ENABLE_APP_WEATHER): the seven weather radio channels of the US (NOAA) and Canada, receive
 * only. Opens on the strongest one; the receiver is held by RADIO_Probe*, the audio always on (no squelch: the
 * stations send all the time). The 1050 Hz alert tone is not listened for.
 *
 * Keys: 1-7 a channel, UP / DOWN the next one, * the strongest again, EXIT back. PTT leaves and transmits on the
 * selected side as ever. */
#include "app/apps.h"
#if APP_WEATHER_ENABLE
#include "app/app.h"
#include "app/keys.h"
#include "driver/st7735s.h"
#include "driver/system.h"
#include "radio/radio.h"
#include "ui/helper.h"
#include "ui/i18n.h"
#include "ui/screen_main.h"
#include "ui/status.h"
#include "ui/theme.h"

#define NCH 7
static const uint32_t FREQ[NCH] = { 16255000u, 16240000u, 16247500u, 16242500u, 16245000u, 16250000u, 16252500u };

static uint8_t  s_ch;
static uint16_t s_level, s_ms;

static void draw(bool full)
{
	char b[22], *o;
	int bars;

	if (full) {
		ST7735S_FillRect(0, 0, LCD_WIDTH, LCD_HEIGHT, COLOR_BG);
		UI_TitleBar(TR(S_APP_WEATHER), TR(S_RX_ONLY));
		UI_PrintString(TR(S_WX_HINT1), 2, 104, COLOR_DIM, COLOR_BG, 1);
		UI_PrintString(TR(S_WX_HINT2), 2, 116, COLOR_DIM, COLOR_BG, 1);
	}
	b[0] = 'W';
	b[1] = 'X';
	b[2] = (char)('1' + s_ch);
	b[3] = 0;
	UI_PrintString(b, 46, 20, COLOR_ACCENT, COLOR_BG, 2);
	UI_FormatFreq(b, FREQ[s_ch]);
	UI_PrintString(b, 10, 44, COLOR_TEXT, COLOR_BG, 2);
	o = APPS_PutInt(b, (int)s_level / 2 - 160);
	*o++ = ' ';
	*o++ = 'D';
	*o++ = 'B';
	*o++ = 'M';
	*o = 0;
	UI_PrintPadded(b, 2, 70, COLOR_DIM, COLOR_BG, 21);
	bars = ((int)s_level / 2 - 160 + 130) * 124 / 90;
	bars = bars < 0 ? 0 : bars > 124 ? 124 : bars;
	if (bars)
		ST7735S_FillRect(2, 82, (uint8_t)bars, 8, COLOR_RX);
	if (bars < 124)
		ST7735S_FillRect((uint8_t)(2 + bars), 82, (uint8_t)(124 - bars), 8, COLOR_FAINT);
}

static void tune(int ch)
{
	s_ch = (uint8_t)((ch + NCH) % NCH);
	RADIO_ProbeListen(FREQ[s_ch]);
	s_level = RADIO_ProbeLevel();
}

/* Each channel read three times, 40 ms to settle the first time (the front end and the AGC change), summed: one
 * read 20 ms after a hop often picked a channel of noise (1.0.20). */
static void strongest(void)
{
	uint16_t sum[NCH] = { 0 };
	int ch = 0;

	RADIO_ProbeListen(0);
	(void)RADIO_ProbeRssi(FREQ[0], 20000);           /* the VHF front end on before the first counts */
	for (int round = 0; round < 3; round++)
		for (int i = 0; i < NCH; i++) {
			SYSTEM_WatchdogClear();
			sum[i] = (uint16_t)(sum[i] + RADIO_ProbeRssi(FREQ[i], round ? 15000 : 40000));
		}
	for (int i = 1; i < NCH; i++)
		if (sum[i] > sum[ch])
			ch = i;
	tune(ch);
}

static void enter(void)
{
	RADIO_ProbeBegin();
	s_ms = 0;
	strongest();
}

static void leave(void)
{
	RADIO_ProbeListen(0);
	RADIO_ProbeEnd();
}

static AppsResult_t key(KEY_Code_t k)
{
	int d = KEY_Digit(k);

	if (k == KEY_ACT_EXIT)
		return APPS_EXIT;
	if (d >= 1 && d <= NCH)
		tune(d - 1);
	else if (k == KEY_ACT_UP)
		tune(s_ch + 1);
	else if (k == KEY_ACT_DOWN)
		tune(s_ch - 1);
	else if (k == KEY_STAR)
		strongest();
	draw(false);
	return APPS_STAY;
}

static AppsResult_t tick(bool full)
{
	bool now = (s_ms = (uint16_t)(s_ms + APP_TICK_MS)) >= 250u;

	if (now) {
		s_ms = 0;
		s_level = RADIO_ProbeLevel();
	}
	if (now || full)
		draw(full);
	return APPS_STAY;
}

const AppDef_t APP_WEATHER = { TR(S_APP_WEATHER), enter, key, tick, leave, false, false, TR(S_WX_HELP), 0 };
#endif
