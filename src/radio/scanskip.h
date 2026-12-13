/* Temporary scan exclusions. The scanner reads map/f/n directly, as before.
 * Expiry is serviced outside the hop path. No flash writes and no allocation.
 * Session channel skips use the bitmap; VFO skips and timed channel skips share
 * 10 words (one per channel timer or session VFO, two per timed VFO). A full list
 * refuses a new entry rather than silently restoring one.
 */
#ifndef RADIO_SCANSKIP_H
#define RADIO_SCANSKIP_H

#include <stdbool.h>
#include <stdint.h>
#include "store/channels.h"

#define SKIP_F 10u
typedef struct {
	uint8_t map[CHANNEL_COUNT / 8u + 1u];
	uint8_t n, timers;          /* use the old bitmap-to-frequency alignment padding */
	uint32_t f[SKIP_F];          /* VFO frequencies at the front; timers at the back */
	uint32_t at;                /* last whole-second service, unsigned millisecond clock */
} ScanSkip_t;

void SCANSKIP_Clear(ScanSkip_t *s, uint32_t now);
void SCANSKIP_Tick(ScanSkip_t *s, uint32_t now);
bool SCANSKIP_Channel(ScanSkip_t *s, unsigned ch, unsigned minutes, uint32_t now);
bool SCANSKIP_Frequency(ScanSkip_t *s, uint32_t freq, unsigned minutes, uint32_t now);

#endif
