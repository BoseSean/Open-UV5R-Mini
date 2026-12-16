/* Automatic full-voltage learning, including app.c's actual persistence functions. */
#include <assert.h>
#include <stdio.h>
#include <string.h>
#ifdef __APPLE__
#define section(name) section("__DATA," name)
#endif
#include "../src/app/battery.c"

static bool calibrated;
uint8_t CALIB_Byte(uint16_t a)
{
	static const uint8_t t[] = { 140, 145, 155, 165, 183, 205 };
	return calibrated && a >= 0x200 && a < 0x206 ? t[a - 0x200] : 0xFF;
}
bool CALIB_Present(void) { return calibrated; }

#define MODE_REC 0xA900u
#define CHANNEL_SIZE 32
static bool gAppsFlashOk = true, fail_write;
static unsigned writes;
static uint8_t flash[CHANNEL_SIZE];
static void EXTFLASH_Read(uint32_t a, void *p, unsigned n)
{
	assert(a == 0xA920u && n == 4);
	memcpy(p, flash, n);
}
#if SETTINGS_ENABLE_SAVE
static int STORE_Put(uint32_t a, const uint8_t *p)
{
	assert(a == 0xA920u);
	writes++;
	if (fail_write)
		return -1;
	memcpy(flash, p, sizeof flash);
	return 0;
}
#endif
#include "battery_full_store.h"

static bool plugged;   /* the charger is in: the test's steps in voltage would otherwise read as the plug */

static void feed(unsigned raw, unsigned seconds, uint32_t load)
{
	while (seconds--) {
		uint8_t before = BATTERY_Full();
		s_charging = plugged;
		BATTERY_Watch(raw * 128u, load);
		batcal_save(before);
	}
}

static void fresh(void)
{
	s_charging = false;
	s_started = true;
	s_load = s_peak_load = 0;
	s_still = s_rest = 0;
	s_mvs = s_longs = 0;
	s_raw = 0;
	s_acc = 0;
	writes = 0;
	fail_write = false;
	gAppsFlashOk = true;
	memset(flash, 0xFF, sizeof flash);
	assert(BATTERY_SetFull(0));
	feed(177, 10, 1); /* establish the steady load */
}

int main(void)
{
	fresh();
	assert(BATTERY_Full() == 177);
	assert(!BATTERY_SetFull(176) && !BATTERY_SetFull(203));
	feed(190, 60, 1);
	assert(BATTERY_Full() == 177); /* 60 samples span only 59 seconds */
	feed(190, 1, 1);
	assert(BATTERY_Full() == 190);
	feed(177, 1000, 1);
	assert(BATTERY_Full() == 190); /* never lowers the learned value */

	fresh();
	feed(190, 60, 1);
	feed(202, 1, 1);
	assert(BATTERY_Full() == 190); /* the last sample is not the new reference */
	fresh();
	feed(202, 1, 1);
	feed(190, 60, 1);
	assert(BATTERY_Full() == 190); /* nor is a spike at the start */
	fresh();
	feed(190, 30, 1);
	feed(185, 31, 1);
	assert(BATTERY_Full() == 185); /* minimum over the whole window */

	for (unsigned interruption = 0; interruption < 7; interruption++) {
		fresh();
		feed(190, 60, 1);
		switch (interruption) {
		case 0: feed(177, 1, 1); break;
		case 1: BATTERY_Watch(0xFFFFFFFFu, 1); break;
		case 2: feed(203, 1, 1); break;
		case 3: feed(190, 1, 0); break;
		case 4: feed(190, 1, 2); break;
		case 5: BATTERY_Slept(); break;
		case 6: BATTERY_Sagged(); feed(190, 298, 1); break;
		}
		feed(190, 60, 1);
		assert(BATTERY_Full() == 177);
		feed(190, 5, 1);
		assert(BATTERY_Full() == 190);
	}

	fresh();
	for (unsigned i = 0; i < 1000; i++) {
		feed(190, 30, 1);
		feed(177, 1, 1);
	}
	assert(BATTERY_Full() == 177 && !writes); /* interrupted windows never add up */
	fresh();
	feed(202, 61, 1);
	feed(203, 1000, 1);
	assert(BATTERY_Full() == 202); /* bounded at the PR's upper limit */

	/* While it charges the voltage is the charger's: nothing is learned until it is off. */
	fresh();
	plugged = true;
	feed(200, 1000, 1);
	assert(BATTERY_Full() == 177 && !writes);
	plugged = false;
	feed(190, 61, 1);
	assert(BATTERY_Full() == 190);

	/* An invalid or old cleared record uses the low-end default. Valid PR #94 records carry forward. */
	fresh();
	batcal_load();
	assert(BATTERY_Full() == 177);
	const uint8_t records[][4] = {
		{ 'B', 190, (uint8_t)~190, 'C' }, { 'B', 0, 255, 'C' },
		{ 'B', 190, 190, 'C' }, { 'B', 203, (uint8_t)~203, 'C' },
		{ 'X', 190, (uint8_t)~190, 'C' }, { 'B', 190, (uint8_t)~190, 'X' }
	};
	for (unsigned i = 0; i < sizeof records / sizeof records[0]; i++) {
		assert(BATTERY_SetFull(0));
		memcpy(flash, records[i], 4);
		batcal_load();
		assert(BATTERY_Full() == (i == 0 ? 190 : 177));
	}

	fresh();
	feed(190, 61, 1);
#if SETTINGS_ENABLE_SAVE
	assert(writes == 1);
	assert(BATTERY_SetFull(0));
	batcal_load();
	assert(BATTERY_Full() == 190); /* restart restores the learned value */
	feed(190, 1000, 1);
	assert(writes == 1);
	fresh();
	fail_write = true;
	feed(190, 61, 1);
	assert(BATTERY_Full() == 177 && writes == 1);
	feed(190, 60, 1);
	assert(writes == 1); /* a failure does not cause a write every second */
	fail_write = false;
	feed(190, 1, 1);
	assert(BATTERY_Full() == 190 && writes == 2);
	fresh();
	for (unsigned raw = 178; raw <= 202; raw++)
		feed(raw, 61, 1);
	feed(202, 1000, 1);
	assert(writes == 25);
#else
	assert(!writes && BATTERY_Full() == 190);
#endif
	fresh();
	gAppsFlashOk = false;
	feed(190, 61, 1);
	assert(!writes && BATTERY_Full() == 190);

	/* Percentage remains monotonic and bounded with either factory calibration or the fallback curve. */
	for (unsigned cal = 0; cal < 2; cal++) {
		calibrated = cal;
		for (unsigned full = 177; full <= 202; full++) {
			assert(BATTERY_SetFull((uint8_t)full));
			unsigned previous = 0;
			for (unsigned raw = 140; raw <= 202; raw++) {
				s_raw = 0;
				BATTERY_Set((uint16_t)(raw * 4));
				unsigned pc = BATTERY_Percent();
				assert(pc >= previous && pc <= 100);
				if (raw >= full)
					assert(pc == 100);
				previous = pc;
			}
		}
	}
	puts("battery full: timing, spikes, interruptions, bounds, persistence and percentage passed");
	return 0;
}
