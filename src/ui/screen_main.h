/* Open-UV5R-Mini: the main screen. Both sides, A and B, are shown at once, each in its own panel.
 *
 *   y 0-10    status bar: F, dual watch, scan, lamp, warning, battery (ui/status.h)
 *   y 13-60   side A: badge, channel label, receive/transmit icon and S-meter; the frequency; mode tags, squelch at the right
 *   y 64-111  side B: the same
 *   y 116-127 bottom line: DTMF heard and notifications (TX refused, saved, tone match); blank otherwise
 *
 * With `single` set only the active side is shown, in the middle of the screen, with more room between its rows.
 * NAME + FREQ puts a memory name above its frequency. ENABLE_UI_PLUS_FONT adds bundled 9x12 name glyphs
 * and 6x6 supporting text for that mode; existing display modes keep their layout.
 *
 * A side with nothing on it now shows how long ago it was last heard where its receive icon and S-meter would be.
 *
 * The app fills a UiMain_t with what should be on screen and calls UI_MainDraw; only what changed is drawn again
 * (the LCD is slow). Nothing here reads the radio: the screen can be drawn on the PC (tests/ui_preview.py). */
#ifndef UI_SCREEN_MAIN_H
#define UI_SCREEN_MAIN_H

#include <stdbool.h>
#include <stdint.h>

enum { UI_STATE_IDLE = 0, UI_STATE_RX = 1, UI_STATE_TX = 2 };
enum { UI_TONE_NONE = 0, UI_TONE_CTCSS = 1, UI_TONE_DCS = 2 };

#define UI_METER_BARS 7
#define UI_MIC_SEGS   12   /* segments of the microphone meter on the bottom line while transmitting */

typedef struct {
	uint32_t freq;          /* receive frequency, 10 Hz units */
	char     big[13];       /* shown instead of the frequency when set (channel name or number): large up to 9
	                         * characters, longer on two smaller lines */
	char     label[13];     /* small text by the badge: channel name or "CH-012"; "" shows "VFO" */
	char     tone[14];      /* tone text ("88.5", "D023N", "88.5/D023N"); "" when none */
	uint8_t  tone_kind;     /* UI_TONE_* */
	int8_t   shift;         /* repeater shift: -1, 0, +1 */
	uint8_t  am;                         /* 0 FM, 1 AM, 2 USB */
	bool     narrow, high_power;
	bool     name_freq;     /* memory name and frequency on separate rows */
	bool     rx_only;       /* a channel (or VFO) with no transmit: a crossed-out "TX" icon left of the big line */
	uint8_t  squelch;       /* this side's own, 0..9: the "SQ3" tag */
	bool     wfm;           /* broadcast FM on the MCU's FM receiver: one "WFM" tag instead of FM/AM and W/N */
	char     mode[9];       /* an app's mode (MODULATION): its name instead of FM/AM; "" = none */
	uint8_t  state;         /* UI_STATE_IDLE, UI_STATE_RX, UI_STATE_TX */
	char     since[5];      /* how long ago something was heard there: "42S", "5M", "2H"; "" = not since power-on */
	bool     since_new;     /* less than a minute */
	int8_t   meter;         /* 0..UI_METER_BARS bars lit; -1 = this side isn't tuned now, no meter */
} UiSide_t;

typedef struct {
	UiSide_t side[2];       /* 0 = A, 1 = B */
	uint8_t  active;        /* the side keys act on */
	bool     single;        /* WATCH MODE SINGLE VFO: only the active side is drawn, with more room */
	char     entry[10];     /* typed digits, shown large on the active side; "" when not typing */
	uint8_t  fkey;          /* UI_F_ (ui/status.h) */
	bool     dual_watch, scan, scan_hold, lamp, strobe, warning, locked;
	int8_t   battery;       /* 0..4 bars, -1 unknown */
	bool     battery_low, battery_hide;
	uint16_t timer;         /* as in UiStatus_t */
	char     battery_text[6];   /* "84%" or "4.1V" shown instead of the battery icon; "" = the icon */
	uint8_t  mic;           /* microphone meter while transmitting: 0 = none, else 1 + the segments lit (0..UI_MIC_SEGS) */
	char     bottom[22];
	uint16_t bottom_color;
	uint16_t scan_pos, scan_total;
} UiMain_t;

/* Draw what differs from the last call; full = everything (after another screen was shown). */
void UI_MainDraw(const UiMain_t *v, bool full);

/* "145.52000" from 10 Hz units (9 characters, a leading space below 100 MHz). */
char *UI_FormatFreq(char *buf, uint32_t freq);

#endif
