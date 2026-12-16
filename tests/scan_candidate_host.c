/* Production app scheduler + scan.c. Inputs are receiver events, not simulated RF performance. */
#include <assert.h>
#include <stdio.h>
#include "radio/radio.h"
#include "radio/scan.h"

#define APP_TICK_MS 10u
#define SWEEP_N 4
Vfo_t gVfo;
static bool s_sweep, carrier, overlay, broadcast, probe_hit, have_next;
static uint16_t s_scan_wait;
static unsigned hops, probes, applies, carrier_reads;
static RadioState_t state;

bool RADIO_Carrier(void) { carrier_reads++; return carrier; }
bool RADIO_OverlayOn(void) { return overlay; }
RadioState_t RADIO_State(void) { return state; }
bool RADIO_IsAm(void) { return gVfo.mod == MOD_AM || (gVfo.mod == MOD_AUTO && gVfo.freq == 12500000u); }
void RADIO_ProbeBegin(void) {}
bool RADIO_ProbeHit(void) { probes++; return probe_hit; }
void RADIO_Apply(void) { applies++; }
static bool bc_mode(const Vfo_t *v) { (void)v; return broadcast; }
static void sweep_end(void) { s_sweep = false; }
static bool scan_next(void)
{
	if (!have_next) { SCAN_Stop(); return false; }
	hops++;
	return true;
}
#include "app_scan.inc"

static void start(unsigned mod, bool tone, ScanResume_t mode)
{
	gVfo = (Vfo_t){ .freq = 14652000u, .mod = mod, .squelch = 3, .rx_tone = tone ? 1 : 0 };
	s_sweep = carrier = overlay = broadcast = false;
	probe_hit = have_next = true;
	state = RADIO_RX;
	hops = probes = applies = carrier_reads = s_scan_wait = 0;
	SCAN_Start(1, mode, APP_TICK_MS);
}

static void wait_until_hop(unsigned ms)
{
	unsigned before = hops;
	for (unsigned t = 10; t < ms; t += 10) {
		scan_tick();
		assert(hops == before);
	}
	scan_tick();
	assert(hops == before + 1);
}

int main(void)
{
	/* Normal dwell, including a build without the fast sweep, stays 60 ms. */
	start(MOD_FM, false, SCAN_RESUME_CARRIER);
	gVfo.squelch = 0;
	scan_hop();
	assert(applies == 1 && probes == 0);
	wait_until_hop(60);
#if FAST_SCAN
	/* A tone setting by itself must not make a noise-only check longer. */
	for (unsigned tone = 0; tone < 2; tone++) {
		start(MOD_FM, tone, SCAN_RESUME_CARRIER);
		scan_hop();
		wait_until_hop(120);
		assert(s_scan_wait == 0);
	}
	start(MOD_AUTO, false, SCAN_RESUME_CARRIER);
	scan_hop();
	wait_until_hop(120);
	/* AM, automatic airband, USB and broadcast FM retain their former window. */
	for (unsigned mode = 0; mode < 4; mode++) {
		start(mode == 0 ? MOD_AM : mode == 1 ? MOD_USB : mode == 2 ? MOD_AUTO : MOD_FM,
		      false, SCAN_RESUME_CARRIER);
		if (mode == 2) gVfo.freq = 12500000u;
		broadcast = mode == 3;
		scan_hop();
		wait_until_hop(300);
	}
	/* A carrier on the last short-window tick keeps 300 ms even if it immediately fades. */
	start(MOD_FM, false, SCAN_RESUME_CARRIER);
	scan_hop();
	for (unsigned i = 0; i < 11; i++) scan_tick();
	carrier = true; scan_tick();
	carrier = false;
	assert(hops == 1);
	wait_until_hop(180);
	/* A sustained carrier with no matching tone still gets the entire 400 + 300 ms budget. */
	start(MOD_FM, true, SCAN_RESUME_CARRIER);
	scan_hop(); carrier = true;
	wait_until_hop(700);
	/* Late audio / tone acquisition must win over the timer. */
	for (unsigned tone = 0; tone < 2; tone++) {
		start(MOD_FM, tone, SCAN_RESUME_CARRIER);
		scan_hop(); carrier = true;
		for (unsigned i = 0; i < (tone ? 69u : 29u); i++) scan_tick();
		assert(hops == 1 && !SCAN_Holding());
		state = RADIO_RX_OPEN; scan_tick();
		assert(SCAN_Holding() && hops == 1);
		for (unsigned i = 0; i < 600; i++) scan_tick();
		assert(SCAN_Holding() && hops == 1);
		state = RADIO_RX; carrier = false;
		wait_until_hop(2000);
		assert(!SCAN_Holding());
	}
	/* TIME and SEARCH resume semantics survive the new candidate path. */
	start(MOD_FM, false, SCAN_RESUME_TIME); scan_hop();
	state = RADIO_RX_OPEN; carrier = true; scan_tick();
	wait_until_hop(5000);
	start(MOD_FM, false, SCAN_RESUME_SEARCH); scan_hop();
	state = RADIO_RX_OPEN; carrier = true; scan_tick();
	assert(!SCAN_Active() && hops == 1);
	/* No receiver polling added to quiet probe batches, overlays or stopped scans. */
	start(MOD_FM, false, SCAN_RESUME_CARRIER); probe_hit = false; scan_hop();
	assert(s_sweep && probes == SWEEP_N);
	scan_tick(); assert(probes == 2 * SWEEP_N && carrier_reads == 0);
	overlay = true; scan_tick(); assert(probes == 2 * SWEEP_N && carrier_reads == 0);
	overlay = false; SCAN_Stop(); scan_tick(); assert(carrier_reads == 0);
	/* Skip/restart cannot carry a prior candidate's longer dwell into the next one. */
	start(MOD_FM, false, SCAN_RESUME_CARRIER); scan_hop();
	carrier = true; scan_tick(); carrier = false;
	SCAN_Skip(); wait_until_hop(60); wait_until_hop(120);
	SCAN_Stop(); SCAN_Start(-1, SCAN_RESUME_CARRIER, APP_TICK_MS);
	assert(SCAN_Dir() == -1); wait_until_hop(60); wait_until_hop(120);
	/* Empty/exhausted scan lists remain stopped. */
	have_next = false; scan_hop(); assert(!SCAN_Active() && !s_sweep);
#else
	start(MOD_FM, true, SCAN_RESUME_CARRIER); scan_hop();
	wait_until_hop(60);
	assert(applies == 2 && probes == 0);
#endif
	printf("scan candidates (FAST_SCAN=%d): timing, mode guards, tone waits, resume and sweep checks passed\n", FAST_SCAN);
	return 0;
}
