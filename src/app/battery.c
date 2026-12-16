/* Open-UV5R-Mini: battery voltage and level. See app/battery.h. */
#include "app/battery.h"
#include "store/calib.h"

static uint8_t s_raw;
static int32_t s_acc;            /* the value in 1/16 steps, smoothed */

void BATTERY_Set(uint16_t adc10)
{
	int32_t v = adc10 == 0xFFFFu ? 0 : (int32_t)(adc10 >> 2) * 16;

	/* a little smoothing: the voltage sags while transmitting and with the speaker */
	s_acc = s_raw ? s_acc + (v - s_acc) / 4 : v;
	s_raw = (uint8_t)((s_acc + 8) / 16);
}

uint8_t BATTERY_Raw(void) { return s_raw; }

uint8_t BATTERY_Tenths(void)
{
	return (uint8_t)((uint32_t)s_raw * 435u / 1000u);
}

uint8_t BATTERY_Level(void)
{
	uint8_t n = 0;

	if (!CALIB_Present() || CALIB_Byte(0x200) == 0xFF)
		return 0xFF;
	for (uint16_t i = 0; i < 6; i++) {
		uint8_t t = CALIB_Byte((uint16_t)(0x200 + i));
		if (t != 0xFF && (i == 0 ? s_raw >= t : s_raw > t))     /* as stock sub_01E46D1C */
			n++;
	}
	return n;
}

bool BATTERY_Low(void)
{
	return BATTERY_Raw() && BATTERY_Level() <= 1;
}

/* Millivolts from the smoothed value: 43.5 mV a step (stock 435 / 10000 V), s_acc in 1/16 steps. */
uint16_t BATTERY_Millivolts(void)
{
	return s_raw ? (uint16_t)((uint32_t)s_acc * 435u / 160u) : 0;
}

static uint8_t s_full_raw;       /* learned full voltage; 0 uses FULL_MIN */
static uint8_t s_full_candidate, s_full_seconds;

#define FULL_MIN  177u           /* 7.7 V: 3.85 V a cell. Lower is not a charged battery, and would hide an empty one */
#define FULL_MAX  202u           /* 8.8 V */
#define FULL_HOLD_SECONDS 60u    /* one-second watch intervals; keep within 1..255 */

bool BATTERY_SetFull(uint8_t raw)
{
	if (raw && (raw < FULL_MIN || raw > FULL_MAX))
		return false;
	s_full_raw = raw;
	s_full_candidate = 0;
	return true;
}

uint8_t BATTERY_Full(void) { return s_full_raw ? s_full_raw : FULL_MIN; }

/* Keep the lowest whole ADC step seen throughout the interval. A last-second peak must not become full.
 * No sample buffer or clock: BATTERY_Watch already runs once a second. The first sample starts the interval. */
static void full_watch(uint32_t sum32)
{
	uint32_t raw = sum32 / 128u;     /* 32 ten-bit readings -> one eight-bit step, rounded down */

	if (raw <= BATTERY_Full() || raw > FULL_MAX) {
		s_full_candidate = 0;
		return;
	}
	if (!s_full_candidate) {
		s_full_candidate = (uint8_t)raw;
		s_full_seconds = 0;
		return;
	}
	if (raw < s_full_candidate)
		s_full_candidate = (uint8_t)raw;
	if (++s_full_seconds >= FULL_HOLD_SECONDS)
		(void)BATTERY_SetFull(s_full_candidate);
}

/* a step under what was read counts as full too, so it reads 100 % through the usual ripple */
static int32_t full_acc(void) { return ((int32_t)BATTERY_Full() - 1) * 16; }

/* Percent. With the radio's calibration: from its battery thresholds, so it agrees with the bars. The first
 * threshold is 0 % and the fifth 100 % (stock counts 5 passed as full, 4 bars; the sixth, 8.9 V on Sean's radio, is
 * only reached on the charger), 25 % between each, straight lines in 1/16 steps. On a radio (2026-11-24) the
 * thresholds were 6.09 / 6.31 / 6.74 / 7.18 / 7.96 / 8.92 V: a two-cell pack, so a one-cell table showed 100 % at
 * 6.2 V. Without calibration: a typical Li-ion curve per cell, two cells above 5 V. */
uint8_t BATTERY_Percent(void)
{
	static const uint16_t MV[] = { 4150, 4050, 3950, 3850, 3780, 3720, 3680, 3600, 3450, 3300 };
	static const uint8_t  PC[] = {  100,   90,   80,   65,   50,   35,   20,   10,    3,    0 };
	uint16_t mv = BATTERY_Millivolts();

	if (!s_raw)
		return 0;
	if (BATTERY_Level() != 0xFF) {
		int32_t t[5];
		for (uint16_t i = 0; i < 5; i++)
			t[i] = (int32_t)CALIB_Byte((uint16_t)(0x200 + i)) * 16;
		if (full_acc() > t[0] && t[4] > t[0]) {    /* the steps between move with the full one */
			int32_t f = full_acc(), was = t[4] - t[0];

			for (uint16_t i = 1; i < 5; i++)
				t[i] = t[0] + (t[i] - t[0]) * (f - t[0]) / was;
		}
		if (s_acc <= t[0])
			return 0;
		for (unsigned i = 1; i < 5; i++)
			if (t[i] > t[i - 1] && s_acc < t[i])
				return (uint8_t)(25 * (i - 1) + (s_acc - t[i - 1]) * 25 / (t[i] - t[i - 1]));
		return 100;
	}
	/* the curve stretched: full reads as MV[0] a cell */
	mv = (uint16_t)((uint32_t)mv * (2u * MV[0]) / ((uint32_t)full_acc() * 435u / 160u));
	if (mv > 5000u)
		mv /= 2u;                        /* two cells */
	if (mv >= MV[0])
		return 100;
	for (unsigned i = 1; i < sizeof MV / sizeof MV[0]; i++)
		if (mv >= MV[i])
			return (uint8_t)(PC[i] + (uint32_t)(mv - MV[i]) * (PC[i - 1] - PC[i]) / (MV[i - 1] - MV[i]));
	return 0;
}

/* ---- charging. On Sean's radio (2026-11-30, 7.55 V, main screen's load): the charger in, +65 mV within a second, then
 * +30 mV in 45 s; out, -65 mV, then -20 mV in a minute. The backlight, the lamp or another screen: 10 to 25 mV, which is why the
 * load must stay the same. Seen otherwise, it would be a transmission's recovery: hence the waits. */
#define EDGE  35            /* mV in some seconds: the charger came or went */
#define TREND 15            /* mV up in three minutes: it charges, though nobody saw it start */
#define FALL  12            /* mV down in three minutes: it doesn't */
#define DROP  25            /* mV under the highest since, at the same load: it was pulled while nothing could be compared */

static bool     s_charging;
static int16_t  s_peak;                  /* the highest of the 30 s values while charging, at load s_peak_load */
static uint32_t s_peak_load;
static uint32_t s_load;
static uint16_t s_still, s_rest;         /* seconds the load is the same; seconds until a transmission is forgotten */
static int16_t  s_mv[6], s_long[7];      /* the last seconds; every 30 s. Newest first */
static uint8_t  s_mvs, s_longs;

bool BATTERY_Charging(void) { return s_charging; }
/* It was charging, at so many mV: over a restart (an update's), which happens without the plug's jump. Not cleared at start-up, at
 * the same place in every build. */
#define KEPT 0x43484721u
static volatile struct { uint32_t magic; int32_t mv; uint32_t check; } s_kept __attribute__((section(".keepram"), used));
static bool s_started;

static void keep(int16_t mv)
{
	s_kept.magic = s_charging ? KEPT : 0;
	s_kept.mv = mv;
	s_kept.check = ~(KEPT ^ (uint32_t)(int32_t)mv);
}

/* the first reading after power-on: still about as high, it still charges. Without the charger it is 50 to 65 lower, with the light on 20 */
static void start(int16_t mv)
{
	s_started = true;
	if (s_kept.magic == KEPT && s_kept.check == ~(KEPT ^ (uint32_t)s_kept.mv) && mv > s_kept.mv - 30 && mv < s_kept.mv + 60)
		s_charging = true;
}

void BATTERY_Sagged(void)   { s_rest = 300; s_peak_load = 0; s_full_candidate = 0; }

static void push(int16_t *a, uint8_t *n, uint8_t max, int16_t v)
{
	for (uint8_t i = (uint8_t)(max - 1u); i; i--)
		a[i] = a[i - 1];
	a[0] = v;
	if (*n < max)
		(*n)++;
}

void BATTERY_Watch(uint32_t sum32, uint32_t load)
{
	int16_t mv = (int16_t)(sum32 * 435u / 1280u);   /* 10.875 mV a step, 32 of them */

	if (s_rest)
		s_rest--;
	if (sum32 == 0xFFFFFFFFu || !load || load != s_load || s_rest > 270u) {
		s_load = load;
		s_still = 0;
		s_mvs = s_longs = 0;
		s_full_candidate = 0;
		return;
	}
	if (s_still < 0xFFFFu)
		s_still++;
	if (s_still < 4)                     /* it has only just changed */
		return;
	if (s_rest || s_charging)            /* the charger holds the voltage up: learn the battery's own */
		s_full_candidate = 0;
	else
		full_watch(sum32);
	if (!s_started)
		start(mv);
	keep(mv);
	push(s_mv, &s_mvs, 6, mv);
	if (s_mvs == 6) {                    /* the last two against two from before, which agree with each other */
		int now = (s_mv[0] + s_mv[1]) / 2, was = (s_mv[4] + s_mv[5]) / 2, calm = s_mv[4] - s_mv[5], sure = s_mv[0] - s_mv[1];
		if (calm < 16 && calm > -16 && sure < 16 && sure > -16 && (now - was >= EDGE || was - now >= EDGE)) {
			s_charging = now > was;
			s_mvs = s_longs = 0;
			return;
		}
	}
	if (s_still % 30u || s_rest)
		return;
	if (!s_charging)
		s_peak_load = 0;
	else if (load != s_peak_load) {
		if (!s_peak_load) {              /* only one load is followed: the first */
			s_peak_load = load;
			s_peak = mv;
		}
	} else if (mv > s_peak)
		s_peak = mv;
	else if (s_peak - mv >= DROP) {
		s_charging = false;
		s_peak_load = 0;
	}
	push(s_long, &s_longs, 7, mv);
	if (s_longs == 7) {
		if (s_long[0] - s_long[6] >= TREND && s_long[3] > s_long[6] && s_long[0] > s_long[3])
			s_charging = true;
		else if (s_long[6] - s_long[0] >= FALL)
			s_charging = false;
	}
}

/* asleep: two readings that agree against four before that do, so 0.2 s after the plug; up to six in between may be anything
 * (one taken as the plug goes in). Those before may be from before a listen window, when nothing is read */
#define DOZE 12
static int16_t s_doze[DOZE];
static uint8_t s_dozes, s_settle;

void BATTERY_Slept(void)
{
	s_full_candidate = 0;
	s_dozes = 0;
	s_settle = 20;                       /* 2 s: the screen has only just gone off */
}

bool BATTERY_WatchSleep(uint32_t sum16)
{
	int16_t mv = (int16_t)(sum16 * 435u / 640u);
	int d, rise;

	if (sum16 == 0xFFFFFFFFu || s_rest > 270u)
		return false;
	if (s_settle) {
		s_settle--;
		return false;
	}
	push(s_doze, &s_dozes, DOZE, mv);
	d = s_dozes > 1 ? s_doze[0] - s_doze[1] : 99;
	if (d > 16 || d < -16)
		return false;
	for (int at = 2; at + 4 <= s_dozes; at++) {
		int lo = s_doze[at], hi = lo, sum = 0;
		for (int i = at; i < at + 4; i++) {
			sum += s_doze[i];
			lo = s_doze[i] < lo ? s_doze[i] : lo;
			hi = s_doze[i] > hi ? s_doze[i] : hi;
		}
		rise = s_doze[0] - sum / 4;
		if (hi - lo > 16 || (rise < EDGE && rise > -EDGE) || (rise > 0 ? rise - d < EDGE : rise - d > -EDGE))
			continue;                        /* both of them */
		bool was = s_charging;
		s_dozes = 0;
		s_charging = rise > 0;
		s_kept.magic = 0;                /* awake again, the next second writes it */
		return s_charging && !was;
	}
	return false;
}
