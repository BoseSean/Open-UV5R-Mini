/* Open-UV5R-Mini: system info (ENABLE_APP_SYSINFO), after F4HWN's System Info app: battery, calibration, external
 * flash, channels in use, transmit lock, uptime, version, build, and whether this run began after a restart.
 * Refreshed every second; any key goes back. Opened from MENU -> ABOUT with 1 (since 1.0.0). */
#include "app/apps.h"
#if APP_SYSINFO_ENABLE
#include "app/app.h"
#include "app/battery.h"
#include "driver/crash.h"
#include "app/version.h"
#include "radio/txlock.h"
#include "store/calib.h"
#include "store/channels.h"
#include "ui/i18n.h"
#include "ui/screen_apps.h"

static UiInfo_t s_p;
static char     s_batt[14], s_chans[10], s_up[12], s_lock[14];
static uint16_t s_ms;

static void fill(void)
{
	char *p = s_batt;
	uint16_t mv = BATTERY_Millivolts();
	uint32_t t = gAppsUptimeMs / 1000u;

	if (BATTERY_Raw()) {
		p = APPS_PutInt(p, mv / 1000u);
		*p++ = '.';
		*p++ = (char)('0' + mv / 100u % 10u);
		*p++ = (char)('0' + mv / 10u % 10u);
		*p++ = 'V';
		*p++ = ' ';
		p = APPS_PutInt(p, BATTERY_Percent());
		*p++ = '%';
		*p = 0;
	} else
		s_batt[0] = '-', s_batt[1] = 0;

	p = APPS_PutInt(s_up, (int)(t / 3600u));
	*p++ = ':';
	*p++ = (char)('0' + t / 600u % 6u);
	*p++ = (char)('0' + t / 60u % 10u);
	*p++ = ':';
	*p++ = (char)('0' + t % 60u / 10u);
	*p++ = (char)('0' + t % 10u);
	*p = 0;
}

/* the release's number when built from a tag (v1.0.21, v1.0.21-web), else the commit (v1.0.20-3-g1ed9e7e,
 * 1ed9e7e-web): as the system's own screens show it (app/version.c FW_SHOW) */
static const char *version(void)
{
	static char v[12];
	const char *b = VERSION_Build();
	unsigned n = 0;

	for (const char *p = b; *p; p++)
		if (p[0] == '-' && p[1] == 'g')
			b = p + 2;
	b += *b == 'v';
	while (b[n] && b[n] != '-' && n < sizeof v - 1) {
		v[n] = b[n];
		n++;
	}
	return v;
}

static void enter(void)
{
	int used = 0;
	char *p;
	const char *q;

	if (gAppsFlashOk)                    /* channels in use: one pass over the 999 slots */
		for (int n = CHANNEL_Next(-1, +1), first = n; n >= 0; ) {
			used++;
			n = CHANNEL_Next(n, +1);
			if (n == first || n < 0)
				break;
		}
	p = APPS_PutInt(s_chans, used);
	q = TR(S_USED_SFX);
	while (*q)
		*p++ = *q++;
	*p = 0;

	p = s_lock;
	for (q = TXLOCK_ModeName(TXLOCK_Mode(), TXLOCK_Region()); *q && p < s_lock + 8; )
		*p++ = *q++;
	*p++ = ' ';
	for (q = TXLOCK_RegionName(TXLOCK_Region()); *q && p < s_lock + 13; )
		*p++ = *q++;
	*p = 0;

	s_p.title = TR(S_SYSTEM_INFO);
	s_p.label[0] = TR(S_SYS_BATTERY);  s_p.value[0] = s_batt;
	s_p.label[1] = TR(S_SYS_CALIB);    s_p.value[1] = CALIB_Present() ? "OK" : TR(S_SYS_MISSING);
	s_p.label[2] = TR(S_SYS_FLASH);    s_p.value[2] = gAppsFlashOk ? "OK" : TR(S_SYS_NOT_FOUND);
	s_p.label[3] = TR(S_SYS_CHANNELS); s_p.value[3] = s_chans;
	s_p.label[4] = TR(S_M_TXLOCK);     s_p.value[4] = s_lock;
	s_p.label[5] = TR(S_SYS_UPTIME);   s_p.value[5] = s_up;
	s_p.label[6] = TR(S_VERSION);      s_p.value[6] = version();
	s_p.label[7] = TR(S_BUILD);        s_p.value[7] = VERSION_Build();
	/* the radio kind is on the ABOUT screen this opens from; here how this run started (driver/crash.h) */
	s_p.label[8] = TR(S_SYS_START);    s_p.value[8] = CRASH_Safe() ? TR(S_SAFE_START) : CRASH_Restarted() ? TR(S_SYS_AFTER_RESTART) : TR(S_NORMAL);
	s_p.hint = TR(S_EXIT_BACK);
	s_ms = 0;
	fill();
}

static void leave(void) {}

static AppsResult_t key(KEY_Code_t k)
{
	return k == KEY_EXIT ? APPS_EXIT : APPS_STAY;
}

static AppsResult_t tick(bool full)
{
	if ((s_ms = (uint16_t)(s_ms + APP_TICK_MS)) >= 1000u) {   /* the tick is not always 10 ms */
		s_ms = 0;
		fill();
		UI_InfoDraw(&s_p, full);
	} else if (full)
		UI_InfoDraw(&s_p, true);
	return APPS_STAY;
}

const AppDef_t APP_SYSINFO = { TR(S_SYSTEM_INFO), enter, key, tick, leave, false, false, TR(S_SYS_HELP), 0 };
#endif
