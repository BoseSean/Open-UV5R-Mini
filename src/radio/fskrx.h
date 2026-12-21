/* Open-UV5R-Mini: APRS receive through the BK4819's own FSK modem (experimental, Sean asked 2026-11-27).
 *
 * The receive audio doesn't reach the MCU (radio/afsk.h), so the chip has to find the bits. Its modem is made
 * for its own packets (preamble, sync word, fixed length), not for AX.25, so it is used this way:
 *   - FFSK 1200 bits/s (1200/1800 or 1200/2400 Hz: Bell 202's 2200 Hz is between, so both are tried);
 *   - the sync word is the AX.25 flags as they sound: NRZI turns the flag 0x7E into seven bits of one tone and one
 *     of the other, 0xFEFEFEFE (or 0x01010101, depending on the tone the line was on: the two take turns);
 *   - a packet of FSKRX_LEN bytes after it is read from the FIFO and fed, as line levels, to the AX.25 receiver.
 *     Which byte of a FIFO word comes first, and which bit, isn't known, so four receivers each take one order.
 * Mode 0 uses the register values TA1JS's open UV-K5 firmware receives Bell 202 APRS with on air (the same chip): one
 * 16-bit sync word, which the chip finds in both polarities, and a packet that just stops is taken as it is. On this radio
 * it is not tried yet; the counts on the APRS screen say how far it gets.
 *
 * Mode 2, Bell 202 1200/2200 (issue 164): mode 0's set-up, but the modem only samples. Measured on an NRFB V0.05, the
 * chip's bit clock runs free from the sync it found, often in noise, so at 1 sample a bit its samples land anywhere in
 * the packet's bits: 1 frame in 10. Here it samples at 2400 (REG_72 = 24778), so one of every two samples is near the
 * middle of a bit; both sample streams are decoded (NRZI, flags, stuffing, FCS: two AX.25 receivers) and a frame is
 * passed on once. The window is the longest the chip has (REG_5D bits 7-5, about 2 kB, 6.8 s) and the sync word is
 * two flags as they look at 2 samples a bit (0xFFFC). A window ends wherever it is, maybe in a packet, and the next one
 * starts at the next sync; so one over 5 s old is started again in a quiet moment (no carrier for 300 ms, no flags
 * for 1 s). 8 to 9 of 10 frames in an app that also mends FX.25 (UV-5R-Mini-Apps tnc_ble); this driver has no room
 * for the FX.25 tables, so frames that need mending are lost here. Apps that mend FX.25 keep reading FSKRX_Raw.
 */
#ifndef RADIO_FSKRX_H
#define RADIO_FSKRX_H

#include <stdbool.h>
#include <stdint.h>

#define FSKRX_LEN 250u                   /* bytes after the sync word: about 1.7 s */

typedef struct {
	uint16_t syncs;                      /* sync words found */
	uint16_t done;                       /* packets read to the end */
	uint16_t words;                      /* FIFO words read */
	uint16_t frames;                     /* good AX.25 frames */
	uint16_t bad;                        /* frames with a bad FCS */
	uint8_t  mode;                       /* 0 FFSK 1200/1800, 1 FFSK 1200/2400, 2 Bell 202 1200/2200 at 2 samples a bit */
	uint8_t  order;                      /* which of the four orders decoded the last frame (0-3; mode 2: which of the
	                                      * two sample streams, 0-1), 0xFF none yet */
	uint16_t last[4];                    /* the first FIFO words of the last packet */
} FskRxStat_t;

#define FSKRX_BELL202 2u                 /* mode 2 */
void FSKRX_Start(uint8_t mode);          /* 0, 1 or 2 (another value: 0) */
void FSKRX_Stop(void);
/* Every main-loop tick. Returns the length of an AX.25 frame just received (FCS left off) and sets *frame. */
unsigned FSKRX_Poll(const uint8_t **frame);
const FskRxStat_t *FSKRX_Stat(void);
/* the last FSKRX_RAW FIFO words, oldest first; returns how many */
#define FSKRX_RAW 32u
unsigned FSKRX_Raw(uint16_t *out);
/* a fixed sync word instead of the two taking turns (0, 0 = take turns again); takes effect at once */
void FSKRX_SetSync(uint16_t hi, uint16_t lo);
bool FSKRX_Inverted(void);               /* the 0x0101 sync word is in use now */

#endif
