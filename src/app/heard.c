/* Open-UV5R-Mini: HEARD (ENABLE_APP_HEARD): the last receptions, newest first: side, channel or frequency, how long,
 * how long ago (app.c keeps the list; lost at power-off, as there is no clock). MENU tunes to one, 0 clears the list.
 *
 * Keys: UP / DOWN choose, MENU tune there, 0 clear, EXIT back. */
#include "app/apps.h"
#if APP_HEARD_ENABLE
#include "app/app.h"
#include "app/keys.h"
#include "driver/st7735s.h"
#include "ui/helper.h"
#include "ui/i18n.h"
#include "ui/status.h"
#include "ui/theme.h"

static uint8_t  s_sel;
static uint16_t s_ms;

static void span(char **o, uint32_t s)   /* "45S", "12M", "3H" */
{
	*o = APPS_PutInt(*o, (int)(s < 100u ? s : s < 6000u ? s / 60u : s / 3600u));
	*(*o)++ = s < 100u ? 'S' : s < 6000u ? 'M' : 'H';
}

static void draw(bool full)
{
	char b[22], *o;
	Reception_t h;

	if (full) {
		ST7735S_FillRect(0, 0, LCD_WIDTH, LCD_HEIGHT, COLOR_BG);
		UI_TitleBar(TR(S_APP_HEARD), "");
		UI_PrintString(TR(S_HEARD_HINT), 2, 118, COLOR_DIM, COLOR_BG, 1);
	}
	for (int i = 0; i < HEARD_MAX; i++) {
		uint8_t y = (uint8_t)(15 + 12 * i);
		if (!APP_Heard(i, &h)) {
			UI_PrintPadded(i ? "" : TR(S_HEARD_EMPTY), 2, y, COLOR_DIM, COLOR_BG, 21);
			continue;
		}
		/* "A 462.563 12S   3M AGO"; channels "A CH-005" */
		o = b;
		*o++ = h.side ? 'B' : 'A';
		*o++ = ' ';
		if (h.ch >= 0) {
			*o++ = 'C';
			*o++ = 'H';
			*o++ = '-';
			UI_FormatDec(o, (uint32_t)h.ch + 1u, 3);
			o += 3;
		} else
			o = APPS_FormatMhz(o, h.freq);
		*o++ = ' ';
		span(&o, h.len_ms / 1000u);
		while (o < b + 14)
			*o++ = ' ';
		span(&o, (gAppsUptimeMs - h.end) / 1000u);
		*o = 0;
		UI_PrintPadded(b, 2, y, i == s_sel ? COLOR_WARN : COLOR_TEXT, COLOR_BG, 21);
	}
	UI_PrintPadded(TR(S_HEARD_LEGEND), 2, 106, COLOR_DIM, COLOR_BG, 21);
}

static void enter(void)
{
	s_sel = 0;
	s_ms = 0;
}

static void leave(void) {}

static AppsResult_t key(KEY_Code_t k)
{
	Reception_t h;

	if (k == KEY_ACT_EXIT)
		return APPS_EXIT;
	if (k == KEY_ACT_DOWN && APP_Heard(s_sel + 1, &h))
		s_sel++;
	else if (k == KEY_ACT_UP && s_sel)
		s_sel--;
	else if (k == KEY_0) {
		APP_HeardClear();
		s_sel = 0;
	} else if (k == KEY_ACT_MENU && APP_Heard(s_sel, &h)) {
		if (h.ch >= 0) {
			gAppsChannel = h.ch;
			return APPS_CHANNEL;
		}
		gAppsTune = h.freq;
		return APPS_TUNE;
	}
	draw(false);
	return APPS_STAY;
}

static AppsResult_t tick(bool full)
{
	if ((s_ms = (uint16_t)(s_ms + APP_TICK_MS)) >= 1000u || full) {
		s_ms = 0;
		draw(full);
	}
	return APPS_STAY;
}

const AppDef_t APP_HEARD = { TR(S_APP_HEARD), enter, key, tick, leave, false, false, TR(S_HEARD_HELP), 0 };
#endif
