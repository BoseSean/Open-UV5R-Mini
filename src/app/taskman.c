/* Open-UV5R-Mini: TASK MANAGER. See app/taskman.h. Four pages, UP / DOWN:
 *   MEMORY    the system's variables, the buffers (FM radio, decoders), the apps' RAM, the stack (the most ever used)
 *             and Bluetooth's RAM
 *   STORAGE   the app slot's parts in flash: core, system, apps; the external flash
 *   RUNNING   CPU load and what is going on
 *   APPS      the app modules and their size; MENU opens one
 * A module of the main flash since 1.0.19 (app/tasksys.c has the system's part). */
#include "app/taskman.h"
#include "app/app.h"
#include "app/bcast.h"
#include "app/keys.h"
#include "bt/bt.h"
#include "driver/st7735s.h"
#include "module/loader.h"
#include "module/shelf.h"
#include "radio/radio.h"
#include "radio/scan.h"
#include "store/settings.h"
#include "ui/helper.h"
#include "ui/i18n.h"
#include "ui/status.h"
#include "ui/theme.h"

static uint8_t  s_page, s_sel;
static uint16_t s_ms;

static char *put(char *o, const char *s) { while (*s) *o++ = *s++; *o = 0; return o; }

static char *kb(char *o, uint32_t n)     /* "51K", "0.9K" */
{
	if (n < 10240u) {
		o = APPS_PutInt(o, (int)(n / 1024u));
		*o++ = '.';
		o = APPS_PutInt(o, (int)(n % 1024u * 10u / 1024u));
	} else
		o = APPS_PutInt(o, (int)(n / 1024u));
	return put(o, "K");
}

/* a name, "used/of", a bar */
static void bar(int row, const char *name, uint32_t used, uint32_t of)
{
	char v[16], *o;
	uint8_t y = (uint8_t)(16 + 20 * row), w = of ? (uint8_t)(used >= of ? 124u : used * 124u / of) : 0;
	unsigned n;

	o = kb(v, used);
	*o++ = '/';
	kb(o, of);
	for (n = 0; v[n]; n++)
		;
	UI_PrintPadded(name, 2, y, COLOR_TEXT, COLOR_BG, 11);
	ST7735S_FillRect(68, (uint8_t)(y >= 1u ? y - 1u : 0u), 58, 10, COLOR_BG);
	UI_PrintString(v, (uint8_t)(126u - 6u * n), y, COLOR_TEXT, COLOR_BG, 1);
	if (w)
		ST7735S_FillRect(2, (uint8_t)(y + 10), w, 5, used * 10u >= of * 9u ? COLOR_WARN : COLOR_ACCENT);
	if (w < 124u)
		ST7735S_FillRect((uint8_t)(2 + w), (uint8_t)(y + 10), (uint8_t)(124 - w), 5, COLOR_FAINT);
}

static uint32_t mods_ram(void)
{
	const ModHead_t *h;
	uint32_t n = MOD_RAM_SHARED;

	for (int i = 0; (h = MODULES_Head(i)) != 0; i++)
		if (!(h->flags & MOD_F_SHARED))
			n += h->bss_end - h->data_start;
	return n;
}

static uint32_t mods_flash(void)
{
	const ModHead_t *h;
	uint32_t n = 0;

	for (int i = 0; (h = MODULES_Head(i)) != 0; i++)
		n += h->units * MAP_UNIT;
	return n;
}

static int mods_count(void)
{
	ModRow_t m;
	int n = 0;

	while (MODULES_Row(n, &m))
		n++;
	return n;
}

static void line(int row, const char *s, uint16_t color)
{
	UI_PrintPadded(s, 2, (uint8_t)(16 + 11 * row), color, COLOR_BG, 21);
}

static void running(void)
{
	char b[24], *o;
	int r = 0;

	uint32_t v[TASKS_MEM_N];

	TASKS_Mem(v);
	o = APPS_PutInt(put(b, "CPU       "), (int)v[5]);
	put(o, "%");
	line(r++, b, COLOR_TEXT);
	o = put(b, "TICK      ");
	o = APPS_PutInt(o, gAppTickMs);
	put(o, " MS");
	line(r++, b, COLOR_TEXT);
	line(r++, RADIO_State() == RADIO_TX ? TR(S_TASK_RADIO_TX) : RADIO_State() == RADIO_RX_OPEN ? TR(S_TASK_RADIO_RX) : TR(S_TASK_RADIO_IDLE), COLOR_TEXT);
	line(r++, v[6] & 1u ? TR(S_TASK_DW_ON) : TR(S_TASK_DW_OFF), v[6] & 1u ? COLOR_INFO : COLOR_DIM);
	line(r++, SCAN_Active() ? TR(S_TASK_SCAN_ON) : TR(S_TASK_SCAN_OFF), SCAN_Active() ? COLOR_INFO : COLOR_DIM);
	if (v[6] & 8u)
		line(r++, v[6] & 4u ? TR(S_TASK_FM_ON) : TR(S_TASK_FM_OFF), v[6] & 4u ? COLOR_INFO : COLOR_DIM);
	line(r++, BT_IsConnected() ? TR(S_TASK_BT_CONN) : BT_IsAvailable() ? TR(S_TASK_BT_READY) : TR(S_TASK_BT_OFF), BT_IsConnected() ? COLOR_INFO : COLOR_DIM);
	line(r++, v[6] & 2u ? TR(S_TASK_VOX_ON) : TR(S_TASK_VOX_OFF), v[6] & 2u ? COLOR_INFO : COLOR_DIM);
}

static char *ver(char *o, const ModRow_t *h)   /* "1.0"; nothing for an app from before there were versions */
{
	if (h->ver) {
		o = APPS_PutInt(o, h->ver >> 8);
		*o++ = '.';
		o = APPS_PutInt(o, h->ver & 255);
	}
	return o;
}

static void apps(void)
{
	ModRow_t h;
	int top = s_sel > 7 ? s_sel - 7 : 0;

	for (int r = 0; r < 8; r++) {
		char b[16], *o;
		uint8_t y = (uint8_t)(16 + 11 * r);
		if (!MODULES_Row(top + r, &h)) {
			line(r, r == 0 ? TR(S_TASK_NO_APPS) : "", COLOR_DIM);
			continue;
		}
		o = ver(b, &h);
		*o++ = ' ';
		while (o < b + 3)
			*o++ = ' ';
		*o++ = h.shelf ? '+' : ' ';      /* in the external flash */
		kb(o, h.size);
		UI_PrintPadded(h.name, 2, y, top + r == s_sel ? COLOR_WARN : COLOR_TEXT, COLOR_BG, 13);
		UI_PrintPadded(b, 80, y, top + r == s_sel ? COLOR_WARN : COLOR_TEXT, COLOR_BG, 8);
	}
}

static void draw(bool full)
{
	static const char *const TITLE[] = { TR(S_TASK_MEMORY), TR(S_TASK_STORAGE), TR(S_TASK_RUNNING), TR(S_SEC_APPS) };

	if (full) {
		ST7735S_FillRect(0, 0, LCD_WIDTH, LCD_HEIGHT, COLOR_BG);
		UI_TitleBar(TITLE[s_page], "");
		UI_PrintString(s_page == 3 ? TR(S_TASK_HINT_APPS) : TR(S_TASK_HINT_BACK), 2, 118, COLOR_DIM, COLOR_BG, 1);
	}
	if (s_page == 0) {
		uint32_t v[TASKS_MEM_N];
		TASKS_Mem(v);
		bar(0, TR(S_TASK_VARIABLES), v[0], 0xE000u);
		bar(1, TR(S_TASK_BUFFERS), v[1], 0x8900u);
		bar(2, TR(S_SEC_APPS), mods_ram(), MOD_RAM_END - MOD_RAM);
		bar(3, TR(S_TASK_STACK), v[3], v[4]);
		bar(4, TR(S_SEC_BLUETOOTH), v[2], 0x9000u);
	} else if (s_page == 1) {
		const SysHead_t *sys = (const SysHead_t *)(uintptr_t)MAP_SYSTEM;
		bar(0, TR(S_SEC_SYSTEM), sys->magic == SYS_MAGIC ? sys->end - MAP_SYSTEM : 0u, MAP_SYSTEM_LEN);
		bar(1, TR(S_SEC_APPS), mods_flash(), MAP_MODULES_END - MAP_MODULES);
		bar(2, TR(S_TASK_CORE), MAP_SYSTEM - MAP_CORE, MAP_SYSTEM - MAP_CORE);
		bar(3, TR(S_TASK_FREE), MAP_MODULES_END - MAP_MODULES - mods_flash() + MAP_SYSTEM_END - (sys->magic == SYS_MAGIC ? sys->end : MAP_SYSTEM),
		    MAP_MODULES_END - MAP_SYSTEM);
		if (gAppsFlashOk)
			bar(4, TR(S_TASK_EXT_APPS), (SHELF_SECTORS - SHELF_Free()) * MAP_SECTOR, SHELF_SECTORS * MAP_SECTOR);
		else
			UI_PrintPadded(TR(S_TASK_EXT_MISSING), 2, 98, COLOR_WARN, COLOR_BG, 21);
	} else if (s_page == 2)
		running();
	else
		apps();
}

static void enter(void)
{
	s_page = s_sel = 0;
	s_ms = 0;
}

static void leave(void) {}


static AppsResult_t key(KEY_Code_t k)
{
	ModRow_t m;

	if (k == KEY_ACT_EXIT)
		return APPS_EXIT;
	if (k == KEY_EQUALS || k == KEY_STAR || k == KEY_HASH) {
		s_page = (uint8_t)((s_page + 1u) % 4u);
		draw(true);
	} else if (s_page == 3 && k == KEY_ACT_MENU && MODULES_Row(s_sel, &m)) {
		TASKS_Go(m.def);
		return APPS_EXIT;
	} else if (k == KEY_ACT_UP || k == KEY_ACT_DOWN) {
		if (s_page == 3) {
			int n = mods_count();
			if (n)
				s_sel = (uint8_t)((s_sel + n + (k == KEY_ACT_UP ? -1 : 1)) % n);
			draw(false);
		} else {
			s_page = (uint8_t)((s_page + (k == KEY_ACT_UP ? 3u : 1u)) % 4u);
			draw(true);
		}
	}
	return APPS_STAY;
}

static AppsResult_t tick(bool full)
{
	if ((s_ms = (uint16_t)(s_ms + APP_TICK_MS)) >= 500u || full) {
		s_ms = 0;
		draw(full);
	}
	return APPS_STAY;
}

const AppDef_t APP_TASKS = { TR(S_M_TASKS), enter, key, tick, leave, false, false, TR(S_TASK_HELP), 0 };
