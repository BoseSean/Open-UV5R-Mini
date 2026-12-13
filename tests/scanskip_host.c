#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "radio/scanskip.h"

static ScanSkip_t s;
struct PreviousSkipState { uint8_t map[CHANNEL_COUNT / 8u + 1u]; uint32_t f[16]; uint8_t n; };
_Static_assert(sizeof(ScanSkip_t) + 24u == sizeof(struct PreviousSkipState), "ten-slot state saves 24 bytes");
static bool channel(unsigned ch) { return !!(s.map[ch >> 3] & (1u << (ch & 7))); }
static bool frequency(uint32_t f) {
	for (unsigned i = 0; i < s.n; i++) if (s.f[i] == f) return true;
	return false;
}
static void valid(void) {
	assert(s.n + s.timers <= SKIP_F);
	for (unsigned i = SKIP_F - s.timers; i < SKIP_F; i++) {
		unsigned key = s.f[i] & 1023u;
		assert(key < CHANNEL_COUNT + s.n);
		if (key < CHANNEL_COUNT) assert(channel(key));
		assert(s.f[i] >> 10);
	}
}

int main(void)
{
	memset(&s, 0xff, sizeof s);
	SCANSKIP_Clear(&s, 0);
	for (unsigned i = 0; i < CHANNEL_COUNT; i++) assert(SCANSKIP_Channel(&s, i, 0, 0));
	SCANSKIP_Tick(&s, 3600000u);
	for (unsigned i = 0; i < CHANNEL_COUNT; i++) assert(channel(i));
	assert(!s.n && !s.timers); /* session skips do not consume timed slots */
	SCANSKIP_Clear(&s, 0);
	for (unsigned i = 0; i < CHANNEL_COUNT; i++) assert(!channel(i));
	for (unsigned minutes = 5; minutes <= 15; minutes += 5) {
		SCANSKIP_Clear(&s, 0);
		assert(SCANSKIP_Channel(&s, 998, minutes, 0));
		assert(SCANSKIP_Frequency(&s, 14652000u, minutes, 0));
		SCANSKIP_Tick(&s, minutes * 60000u - 1u);
		assert(channel(998) && frequency(14652000u));
		SCANSKIP_Tick(&s, minutes * 60000u + 1000u);
		assert(!channel(998) && !frequency(14652000u));
	}
	/* Independently timed entries, including duplicates, renewals and session conversion. */
	SCANSKIP_Clear(&s, 0);
	assert(SCANSKIP_Channel(&s, 1, 5, 0));
	assert(SCANSKIP_Channel(&s, 2, 5, 60123));
	assert(SCANSKIP_Channel(&s, 3, 10, 0 + 60123));
	assert(SCANSKIP_Channel(&s, 1, 5, 120000));
	assert(s.timers == 3);
	SCANSKIP_Tick(&s, 362000);
	assert(channel(1) && !channel(2) && channel(3));
	assert(SCANSKIP_Channel(&s, 3, 0, 362000));
	SCANSKIP_Tick(&s, 1000000);
	assert(!channel(1) && channel(3));
	assert(!s.timers);
	/* Clear/reset empties volatile state and can restart the clock. */
	SCANSKIP_Clear(&s, 7);
	assert(!channel(3));
	/* Timer at clock wrap; long service gaps (sleep, TX or another app). */
	uint32_t start = 0xffffff00u;
	SCANSKIP_Clear(&s, start);
	assert(SCANSKIP_Channel(&s, 0, 15, start));
	assert(SCANSKIP_Frequency(&s, 44600000u, 0, start));
	SCANSKIP_Tick(&s, start + 900000u);
	assert(channel(0));
	SCANSKIP_Tick(&s, start + 3600000u);
	assert(!channel(0) && frequency(44600000u));
	/* Mixed pool, full list refuses a new item without changing existing skips. */
	SCANSKIP_Clear(&s, 0);
	for (unsigned i = 0; i < 4; i++) {
		assert(SCANSKIP_Frequency(&s, 14000000u + i, i & 1 ? 0 : 5, 0));
	}
	for (unsigned i = 0; i < SKIP_F - 6u; i++) assert(SCANSKIP_Channel(&s, i, i & 1 ? 10 : 5, 0));
	assert(!SCANSKIP_Channel(&s, 99, 5, 0));
	assert(!SCANSKIP_Frequency(&s, 45000000u, 5, 0));
	assert(!channel(99));
	assert(SCANSKIP_Channel(&s, 998, 0, 0));
	assert(SCANSKIP_Channel(&s, 3, 15, 0)); /* renew while full */
	SCANSKIP_Tick(&s, 301000);
	valid();
	assert(s.n == 2 && s.timers == (SKIP_F - 6u) / 2u);
	assert(frequency(14000001u) && frequency(14000003u));
	for (unsigned i = 0; i < SKIP_F - 6u; i++) assert(channel(i) == !!(i & 1));
	assert(SCANSKIP_Frequency(&s, 45000000u, 5, 301000));
	SCANSKIP_Tick(&s, 901000);
	valid();
	assert(s.n == 2 && !s.timers && channel(998));
	/* All timed entries expire together; removal must not miss moved entries. */
	SCANSKIP_Clear(&s, 0);
	for (unsigned i = 0; i < SKIP_F; i++) assert(SCANSKIP_Channel(&s, i, 5, 0));
	SCANSKIP_Tick(&s, 301000);
	assert(!s.timers);
	for (unsigned i = 0; i < SKIP_F; i++) assert(!channel(i));
	/* Every timed VFO has its own slot reference, repaired after earlier ones expire. */
	SCANSKIP_Clear(&s, 0);
	for (unsigned i = 0; i < SKIP_F / 2; i++)
		assert(SCANSKIP_Frequency(&s, 14500000u + i, 5u * (1u + i % 3u), 0));
	assert(!SCANSKIP_Frequency(&s, 14700000u, 5, 0));
	SCANSKIP_Tick(&s, 301000);
	for (unsigned i = 0; i < SKIP_F / 2; i++) assert(frequency(14500000u + i) == (i % 3u != 0));
	valid();
	SCANSKIP_Tick(&s, 601000);
	for (unsigned i = 0; i < SKIP_F / 2; i++) assert(frequency(14500000u + i) == (i % 3u == 2));
	SCANSKIP_Tick(&s, 901000);
	assert(!s.n && !s.timers);
	for (unsigned i = 0; i < SKIP_F; i++) assert(SCANSKIP_Frequency(&s, 14500000u + i, 0, 901000));
	assert(s.n == SKIP_F && !s.timers);
	SCANSKIP_Tick(&s, 10000000u);
	assert(s.n == SKIP_F);
	assert(!SCANSKIP_Channel(&s, CHANNEL_COUNT, 5, 0));
	assert(!SCANSKIP_Channel(&s, 0, 7, 0));
	assert(!SCANSKIP_Frequency(&s, 1, 7, 0));
	printf("scanskip: session, 5/10/15 min, independent expiry, renewal, mixed/full lists, clock wrap passed; state %zu bytes\n", sizeof s);
	return 0;
}
