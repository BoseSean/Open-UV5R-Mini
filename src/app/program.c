/* Open-UV5R-Mini: programming over the cable in normal mode (roadmap 5.3), so CHIRP's existing UV-5R Mini driver
 * (chirp/drivers/baofeng_uv17Pro.py, class UV5RMini) works unchanged.
 *
 * The protocol, as that driver speaks it (115200 8N1, the same cable UART on the USB pins as the update mode):
 *   PC "PROGRAMCOLORPROU"           radio 06                (stock compares it in sub_01E3DFF0)
 *   PC "F"                          radio 16 bytes          (stock: the band limits at external 0xF230, sub_01E4CCDA)
 *   PC "M"                          radio 15 bytes          (stock 0x01E4D00A: 6 bytes from RAM, "  +L", then
 *                                                            external 0xF251-0xF255; CHIRP ignores the content)
 *   PC "SEND!" + 20 bytes           radio 06
 *   PC "R" addr16 len8              radio "R" addr16 len8 + len bytes, scrambled
 *   PC "W" addr16 len8 + len bytes  radio 06 (anything else: CHIRP stops with "bad ack")
 *   PC "E"                          end (stock); CHIRP just stops, so 3 s of quiet ends the session too.
 * Ours, not stock's (the web page's picture upload, web/lib/radio.js; CHIRP never sends them):
 *   PC "P" off16 len8 + len bytes   radio 06: write the power-on picture at external 0x0C0000 + off (plain bytes,
 *                                   len <= 0x80; through the same 4 KB sector buffer, so only changed sectors erase)
 *   PC "Q" off16 len8               radio "Q" off16 len8 + len bytes: read it back (plain)
 * Scrambling: XOR with "CO 7" (CHIRP _crypt, symbol 1), byte by byte cycling the 4 key bytes, except where the key
 * byte is a space or the data byte is 00, FF, the key byte or its inverse. It is its own inverse.
 *
 * Addresses are CHIRP's, which are the stock external-flash addresses: channels 0x0000-0x803F (999 x 32 bytes; the
 * last 64 at 0x8000 are VFO A and B), settings 0x9000 (64 bytes), DTMF and ANI 0xA000-0xA1BF. Channels and 0xA000
 * are written in place, through a 4 KB sector buffer (a sector is erased only if a byte in it changed); VFO and
 * settings live in stock's two logs (store/settings.h), so 0x8000 and 0x9000 read and write the current slot.
 * The zone table, 0xC000-0xCFFF (store/zones.h), is read and written the same way, as MM9PDY's Codeplug Studio does it
 * on stock-based firmware: a write at 0xC000 empties the whole sector first, so the header goes first.
 * Extended names advertise UIN1 at 0x9044; virtual 0xD000-0xEFFF maps to physical 0xBE000-0xBFFFF for name suffixes.
 * Physical zone-extension sectors and calibration at 0xF000 remain unwritable.
 *
 * Two links (PROGRAM_BT, the Bluetooth edition only): the same protocol also comes over Bluetooth SPP, as stock's
 * "Wireless Cps" (docs/BLUETOOTH.md). The SPP glue hands received bytes to PROGRAM_BtReceive, which queues them; the
 * hello is looked for on each link on its own, the session runs on the link it came from, and every reply goes back
 * over that link (stock: one reply function, sub_01E4CA10, picks SPP or the UART by a "link is Bluetooth" flag).
 * Without PROGRAM_BT (the open build) only the cable is read, exactly as before.
 *
 * PC test: tests/chirp_host.py runs CHIRP's own driver against this file (PROGRAM_HOST_TEST stubs the hardware),
 * over the cable and, built with PROGRAM_BT, over the Bluetooth queue.
 */
#include <stdbool.h>
#include "app/program.h"
#include "app/io.h"
#include "app/monitor.h"
#include "app/rf.h"
#include "app/serial.h"
#include "app/serialguard.h"
#include "driver/uart.h"
#include "driver/system.h"
#include "driver/extflash.h"
#include "radio/txlock.h"
#include "store/settings.h"
#include "store/channels.h"
#include "ui/userfont.h"
#if PROGRAM_BT
#include "bt/bt.h"
#if BT_LE_ENABLE && !defined PROGRAM_HOST_TEST
#include "driver/system.h"
#include "platform/jl_sdk/bt_le.h"
/* The BLE backend runs from the main loop: while a session waits for bytes, keep the controller running. */
static void bt_wait_ms(uint32_t ms)
{
	uint32_t t0 = SYSTEM_Ms();
	do {
		BTLE_Tick();
		SYSTEM_WatchdogClear();
	} while ((uint32_t)(SYSTEM_Ms() - t0) < ms);
}
#define PROGRAM_WAIT_MS(ms) bt_wait_ms(ms)
#endif
#endif
#ifndef PROGRAM_HOST_TEST
#include "driver/system.h"
#include "driver/st7735s.h"
#include "ui/helper.h"
#include "ui/theme.h"
#define WATCHDOG()  SYSTEM_WatchdogClear()
/* Waiting for Bluetooth bytes: the BLE build keeps its controller running (above); otherwise BT_WaitMs (bt.h), the
 * OS delay in the SDK edition so the stack runs meanwhile (a plain delay in the open stubs). */
#ifndef PROGRAM_WAIT_MS
#if PROGRAM_BT
#define PROGRAM_WAIT_MS(ms) BT_WaitMs(ms)
#else
#define PROGRAM_WAIT_MS(ms) SYSTEM_DelayMs(ms)
#endif
#endif
static void screen(const char *what)
{
	ST7735S_FillRect(0, 0, 128, 128, COLOR_BG);
	UI_PrintString("PROGRAMMING", 31, 52, COLOR_TEXT, COLOR_BG, 1);
	UI_PrintString(what, 40, 68, COLOR_ACCENT, COLOR_BG, 1);
}
#else
void program_test_screen(const char *what);
void program_test_wait_ms(uint32_t ms);
#define WATCHDOG()  ((void)0)
#define screen(w)   program_test_screen(w)
#define PROGRAM_WAIT_MS(ms) program_test_wait_ms(ms)
#endif

#define IDLE_END_MS 3000u
#define SECTOR      0x1000u
#define CH_END      0x8000u          /* channels, written in place */
#define VFO_ADDR    0x8000u          /* 64 bytes: VFO A, B (the VFO log's current slot) */
#define SET_ADDR    0x9000u          /* 64 bytes: settings (the settings log's current slot) */
#define NAMES_CAP 0x9044u            /* read-only capability: UIN1 */
#define NAMES_VIRT 0xD000u           /* 8 KB virtual window mapped to CHANNEL_NAMES_ADDR */
#define LOCK_ADDR   0x9040u          /* 4 bytes, read only, ours: 'T', TX lock mode, region, 0 (radio/txlock.h) */
#define PIC_ADDR    EXTFLASH_PIC_LO  /* the power-on picture, 128 x 128 RGB565 low byte first ("P"/"Q", ours) */
#define PIC_END     EXTFLASH_PIC_HI
#define DTMF_ADDR   0xA000u          /* written in place, up to the end of its sector */
#define DTMF_END    0xB000u
#define BAND_ADDR   0xF230u          /* band limits for the F reply (read only) */

static const uint8_t IDENT[16] = { 'P', 'R', 'O', 'G', 'R', 'A', 'M', 'C', 'O', 'L', 'O', 'R', 'P', 'R', 'O', 'U' };
static const uint8_t KEY[4] = { 'C', 'O', ' ', '7' };
#define SEND_LEN 25u                 /* "SEND!" and 20 more bytes */

enum { LINK_UART, LINK_BT };
enum { CABLE_UNREADY, CABLE_READY, CABLE_PAUSED };
static uint8_t  s_link;              /* the link the current session came over; replies go back on it */
static uint8_t  s_window[16];        /* the last 16 bytes from the cable, for the hello */
static uint8_t  s_in[4 + 0x80];
static uint32_t s_in_n;
static uint8_t  s_sec[SECTOR];
static int32_t  s_sec_addr = -1;
static bool     s_sec_dirty, s_failed, s_written;
#if CHANNEL_NAMES16
static bool     s_names_aware;       /* this session probed UIN1; its editor manages suffixes */
#endif
static uint8_t  s_cable;             /* readiness and the wired receive pause (PROGRAM_Ready, app/serial.c) */

#ifndef PROGRAM_HOST_TEST
/* ------------------------------------------------------------------------------------------- pin clash finder
 * On a radio (2026-11-22) the screen went blank and the external flash read empty once CHIRP's UART was set up in
 * normal mode, although the update mode does the same set-up and its screen works. The flash shares its clock and
 * data pins (PB0, PB1) with the LCD, so its ID is our probe: if it is wrong after UART_Init, leave the routing's bits
 * alone one at a time (then a whole register) until it reads right again, and keep that one off. The result is shown
 * for 3 s at start-up: "PINS OK", "SKIP Rr Bbb" (register r of UART_RouteBits, bit bb), "SKIP Rr ALL", or "PINS ??"
 * (nothing helped: the routing is undone and CHIRP stays off). */
static bool        s_off;
static const char *s_diag = "PINS OK";
static char        s_diag_buf[12];
static uint32_t    s_check_ms;

static bool xf_ok(void)
{
	return EXTFLASH_ReadId() == EXTFLASH_ID;
}

static void diag(int reg, int bit)
{
	char *p = s_diag_buf;
	*p++ = 'S'; *p++ = 'K'; *p++ = 'I'; *p++ = 'P'; *p++ = ' '; *p++ = 'R'; *p++ = (char)('0' + reg); *p++ = ' ';
	if (bit < 0) {
		*p++ = 'A'; *p++ = 'L'; *p++ = 'L';
	} else {
		*p++ = 'B'; *p++ = (char)('0' + bit / 10); *p++ = (char)('0' + bit % 10);
	}
	*p = 0;
	s_diag = s_diag_buf;
}

static void find_clash(void)
{
	if (xf_ok())
		return;
	for (int r = 0; r < UART_ROUTE_REGS; r++)
		for (int b = 0; b < 32; b++) {
			uint32_t m = 1u << b;
			if (!(UART_RouteBits(r) & m))
				continue;
			UART_RouteSkip(r, m);
			if (xf_ok()) {
				diag(r, b);
				return;
			}
			UART_RouteSkip(r, 0);
		}
	for (int r = 0; r < UART_ROUTE_REGS; r++) {
		UART_RouteSkip(r, 0xFFFFFFFFu);
		if (xf_ok()) {
			diag(r, -1);
			return;
		}
		UART_RouteSkip(r, 0);
	}
	for (int r = 0; r < UART_ROUTE_REGS; r++)
		UART_RouteSkip(r, 0xFFFFFFFFu);
	s_off = true;
	s_diag = "PINS ??";
}

#if PROGRAM_SCREEN_TEST
/* Screen test (features.mk ENABLE_SCREEN_TEST): a big label for 2 s, the LCD re-initialised first. */
static void lcd_step(const char *label)
{
	ST7735S_Init();
	UI_PrintString(label, 4, 40, COLOR_TEXT, COLOR_BG, 2);
	UI_PrintString(xf_ok() ? "FLASH OK" : "FLASH BAD", 4, 72, xf_ok() ? COLOR_ACCENT : COLOR_WARN, COLOR_BG, 1);
	for (int i = 0; i < 20; i++) {
		SYSTEM_DelayMs(100);
		WATCHDOG();
	}
}
#endif

/* The blank screen (radio, 2026-11-22), found in three test rounds: with the UART on the screen went white, with it
 * off it was fine, whatever the IO-map routing; UART1's own fixed pins (0x1E5124 bit 7, set at start) were left on.
 * UART_FixedPinsOff clears it, as stock does. With the screen test on: T1 BOOT, then W1 FIXED with the UART on
 * (shows only if the fix works). The "CHIRP CABLE" result screen shows only when the pin check found a problem. */
void PROGRAM_Init(void)
{
	s_cable = CABLE_READY;
#if PROGRAM_SCREEN_TEST
	lcd_step("T1 BOOT");
#endif
	UART_Init(PROGRAM_BAUD);
	UART_FixedPinsOff();
#if PROGRAM_SCREEN_TEST
	lcd_step("W1 FIXED");
#endif
	ST7735S_Init();
	find_clash();
	if (s_off || s_diag == s_diag_buf || PROGRAM_SCREEN_TEST) {
		ST7735S_FillRect(0, 0, 128, 128, COLOR_BG);
		ST7735S_SetBacklight(true);      /* power-on keeps the LCD dark until the picture (app.c) */
		UI_PrintString("CPS CABLE", 37, 52, COLOR_TEXT, COLOR_BG, 1);
		UI_PrintString(s_diag, 34, 68, s_off ? COLOR_WARN : COLOR_ACCENT, COLOR_BG, 1);
		for (int i = 0; i < 30; i++) {
			SYSTEM_DelayMs(100);
			WATCHDOG();
		}
	}
}
#else
#define s_off false
void PROGRAM_Init(void)
{
	UART_Init(PROGRAM_BAUD);
	s_cable = CABLE_READY;
}
#endif

static void scramble(uint8_t *p, uint32_t n)
{
	for (uint32_t i = 0; i < n; i++) {
		uint8_t k = KEY[i & 3u];
		if (k != ' ' && p[i] != 0 && p[i] != 0xFF && p[i] != k && p[i] != (uint8_t)~k)
			p[i] ^= k;
	}
}

/* ------------------------------------------------------------------------------------------- the sector buffer */
static int flush(void)
{
	int r = 0;

	if (s_sec_addr >= 0 && s_sec_dirty) {
#if SETTINGS_ENABLE_SAVE
		r = EXTFLASH_Erase4K((uint32_t)s_sec_addr);
		if (!r)
			r = EXTFLASH_Program((uint32_t)s_sec_addr, s_sec, SECTOR);
		s_written = true;
#else
		r = -1;                           /* built without saving (features.mk): nothing is written */
#endif
	}
	s_sec_dirty = false;
	if (r)
		s_failed = true;
	return r;
}

#if SETTINGS_ENABLE_SAVE
static int load_sector(uint32_t addr)
{
	uint32_t a = addr & ~(SECTOR - 1u);

	if (s_sec_addr == (int32_t)a)
		return 0;
	if (flush())
		return -1;
	EXTFLASH_Read(a, s_sec, SECTOR);
	s_sec_addr = (int32_t)a;
	return 0;
}
#endif

static bool in_place(uint32_t a, uint32_t n)
{
	return (a + n <= CH_END) || (a >= DTMF_ADDR && a + n <= DTMF_END)
	       || (a >= EXTFLASH_ZONES_LO && a + n <= EXTFLASH_ZONES_HI)

#if CHANNEL_NAMES16
	       || (a >= CHANNEL_NAMES_ADDR && a < CHANNEL_NAMES_END && n <= CHANNEL_NAMES_END - a)
#endif
	       ;
}

/* ------------------------------------------------------------------------------------------- blocks */
static void read_block(uint32_t a, uint8_t *d, uint32_t n)
{
#if CHANNEL_NAMES16
	if (a >= NAMES_VIRT && a < 0xF000u && n <= 0xF000u - a)
		a = CHANNEL_NAMES_ADDR + a - NAMES_VIRT;
#endif
	uint32_t i;

	if (in_place(a, n)) {
		if (s_sec_addr >= 0 && (a & ~(SECTOR - 1u)) == (uint32_t)s_sec_addr && ((a + n - 1u) & ~(SECTOR - 1u)) == (uint32_t)s_sec_addr)
			for (i = 0; i < n; i++)
				d[i] = s_sec[(a & (SECTOR - 1u)) + i];
		else
			EXTFLASH_Read(a, d, n);
		return;
	}
	for (i = 0; i < n; i++)
		d[i] = 0xFF;
	if (a == VFO_ADDR && n <= 64) {
		uint8_t rec[64];
		for (i = 0; i < 64; i++)
			rec[i] = gStock.vfo_raw[i];
		if (gStock.have_vfo) {            /* the VFOs as they are now, not as last saved */
			SETTINGS_EncodeVfo(rec, &gStock.vfo[0]);
			SETTINGS_EncodeVfo(rec + 32, &gStock.vfo[1]);
		}
		for (i = 0; i < n; i++)
			d[i] = rec[i];
	} else if (a == SET_ADDR && n <= sizeof gStock.raw) {
		for (i = 0; i < n; i++)
			d[i] = gStock.raw[i];
#if CHANNEL_NAMES16
	} else if (a == NAMES_CAP && n == 4u) {
		s_names_aware = true;
		d[0] = 'U'; d[1] = 'I'; d[2] = 'N'; d[3] = '1';
#endif
	} else if (a == LOCK_ADDR && n == 4u) {          /* so the web page can say what would not transmit */
		d[0] = 'T';
		d[1] = (uint8_t)TXLOCK_Mode();
		d[2] = (uint8_t)TXLOCK_Region();
		d[3] = 0;
	}
}

static bool write_block(uint32_t a, const uint8_t *d, uint32_t n)
{
#if CHANNEL_NAMES16
	if (a >= NAMES_VIRT && a < 0xF000u && n <= 0xF000u - a)
		a = CHANNEL_NAMES_ADDR + a - NAMES_VIRT;
#endif
#if !SETTINGS_ENABLE_SAVE
	(void)a; (void)d; (void)n;
	return false;                         /* built without saving (features.mk): CHIRP's upload stops at once */
#else
	if (in_place(a, n)) {
		if (a == EXTFLASH_ZONES_LO && n) {   /* a new table: nothing of the old one stays */
			if (load_sector(a))
				return false;
			for (uint32_t i = 0; i < SECTOR; i++)
				s_sec[i] = 0xFF;
			s_sec_dirty = true;
		}
		for (uint32_t i = 0; i < n; i++) {
			if (load_sector(a + i))
				return false;
			uint8_t *p = &s_sec[(a + i) & (SECTOR - 1u)];
			if (*p != d[i]) {
#if CHANNEL_NAMES16
				uint32_t slot = (a + i) / CHANNEL_SIZE, off = (a + i) % CHANNEL_SIZE;
				if (!s_names_aware && slot < CHANNEL_COUNT && (off < 4u || off >= 20u)) {
					/* A legacy identity edit must not revive an old tail on a later restore.
					 * Clear its first byte before changing the channel. NOR needs no erase;
					 * other tails in the sector stay intact. Capability-aware CPS manages
					 * both records itself and must retain its exact read-back semantics. */
					uint32_t tail_addr = CHANNEL_NAMES_ADDR + slot * 8u;
					uint8_t first, zero = 0;
					EXTFLASH_Read(tail_addr, &first, 1);
					if (first != 0 && first != 0xFFu) {
						if (EXTFLASH_Program(tail_addr, &zero, 1)) {
							s_failed = true;
							return false;
						}
						s_written = true;
					}
				}
#endif
				*p = d[i];
				s_sec_dirty = true;
			}
		}
		return true;
	}
	if (a == VFO_ADDR && n == 64) {
		s_written = true;
		return SETTINGS_SaveVfoRaw(d) == 0;
	}
	if (a == SET_ADDR && n == sizeof gStock.raw) {
		for (uint32_t i = 0; i < n; i++)
			gStock.raw[i] = d[i];
		gStock.have_settings = true;
		s_written = true;
		return SETTINGS_SaveSettings() == 0;
	}
	return false;                         /* outside what CHIRP writes: refused */
#endif
}

/* The power-on picture (app.c splash): written in place like the channels, so a sector is erased only if it changed.
 * The whole picture written as FF (blank) turns it off. */
static bool write_picture(uint32_t off, const uint8_t *d, uint32_t n)
{
#if !SETTINGS_ENABLE_SAVE
	(void)off; (void)d; (void)n;
	return false;
#else
	if (PIC_ADDR + off + n > PIC_END)
		return false;
	for (uint32_t i = 0; i < n; i++) {
		if (load_sector(PIC_ADDR + off + i))
			return false;
		uint8_t *p = &s_sec[(PIC_ADDR + off + i) & (SECTOR - 1u)];
		if (*p != d[i]) {
			*p = d[i];
			s_sec_dirty = true;
		}
	}
	s_written = true;
	return true;
#endif
}

static bool sector_end(void)
{
	int r = flush();

	s_sec_addr = -1;                     /* nothing kept: CHIRP's session, the next picture or font reads it fresh */
	s_failed = false;
	return r == 0;
}

bool PROGRAM_PictureEnd(void)
{
	return sector_end();
}

bool PROGRAM_PictureWrite(uint32_t off, const uint8_t *d, uint32_t n)
{
	return write_picture(off, d, n);
}

void PROGRAM_PictureRead(uint32_t off, uint8_t *d, uint32_t n)
{
	flush();                             /* what was just written, from the flash itself */
	EXTFLASH_Read(PIC_ADDR + off, d, n);
}

/* The two font slots (ui/userfont.h) at 0xC8000-0xC8FFF, 2048 bytes each: written in place through the same sector
 * buffer, so only a sector that changed is erased. */
static uint32_t font_at(unsigned slot)
{
	return EXTFLASH_FONT_LO + (slot - 1u) * UFONT_SLOT_SIZE;
}

static bool write_font(unsigned slot, uint32_t off, const uint8_t *d, uint32_t n)
{
#if !SETTINGS_ENABLE_SAVE
	(void)slot; (void)off; (void)d; (void)n;
	return false;
#else
	uint32_t base;

	if (slot < 1u || slot > UFONT_SLOTS || off + n > UFONT_SLOT_SIZE)
		return false;
	base = font_at(slot) + off;
	for (uint32_t i = 0; i < n; i++) {
		if (load_sector(base + i))
			return false;
		uint8_t *p = &s_sec[(base + i) & (SECTOR - 1u)];
		if (*p != d[i]) {
			*p = d[i];
			s_sec_dirty = true;
		}
	}
	s_written = true;
	return true;
#endif
}

bool PROGRAM_FontWrite(unsigned slot, uint32_t off, const uint8_t *d, uint32_t n)
{
	return write_font(slot, off, d, n);
}

/* A slot blank again. Erasing the sector would take the other slot with it, and programming FF over programmed bits
 * changes nothing, so the sector is erased and written back with the other slot's bytes as they were. */
bool PROGRAM_FontBlank(unsigned slot)
{
#if !SETTINGS_ENABLE_SAVE
	(void)slot;
	return false;
#else
	uint32_t base;
	uint8_t *p;

	if (slot < 1u || slot > UFONT_SLOTS)
		return false;
	base = font_at(slot) - EXTFLASH_FONT_LO;
	if (load_sector(font_at(slot)))
		return false;
	p = &s_sec[base];
	for (uint32_t i = 0; i < UFONT_SLOT_SIZE; i++)
		if (p[i] != 0xFFu) {
			p[i] = 0xFFu;
			s_sec_dirty = true;
		}
	s_written = true;
	return true;
#endif
}

void PROGRAM_FontRead(unsigned slot, uint32_t off, uint8_t *d, uint32_t n)
{
	if (slot < 1u || slot > UFONT_SLOTS || off + n > UFONT_SLOT_SIZE)
		return;
	flush();                             /* what was just written, from the flash itself */
	EXTFLASH_Read(font_at(slot) + off, d, n);
}

bool PROGRAM_FontEnd(void)
{
	return sector_end();
}

/* ------------------------------------------------------------------------------------------- the two links */
#if PROGRAM_BT
/* Bytes from Bluetooth, queued by PROGRAM_BtReceive (the Bluetooth stack's task) and taken here (the radio task):
 * one writer, one reader, so the two counters need no lock. Stock stages 1100 bytes; CHIRP waits for each reply,
 * so the longest it sends at once is one write (4 + 0x40 bytes). When full, the rest is dropped. */
#define BT_Q 1024u
#ifdef PROGRAM_HOST_TEST
static volatile uint8_t  s_bt_q[BT_Q];
#else
static volatile uint8_t  s_bt_q[BT_Q] __attribute__((section(".ram2.program")));   /* .bss is full */
#endif
static volatile uint32_t s_bt_w, s_bt_r;
static uint8_t           s_bt_window[16];

void PROGRAM_BtReceive(const uint8_t *data, uint16_t len)
{
	uint32_t w = s_bt_w;

	for (uint16_t i = 0; i < len && w - s_bt_r < BT_Q; i++)
		s_bt_q[w++ % BT_Q] = data[i];
	s_bt_w = w;
}

static int bt_take(uint8_t *b, int max)
{
	uint32_t r = s_bt_r;
	int n = 0;

	while (n < max && r != s_bt_w)
		b[n++] = s_bt_q[r++ % BT_Q];
	s_bt_r = r;
	return n;
}
#endif

/* Up to max bytes from the session's link, waiting up to timeout_ms for the first; 0 = none came. */
static int link_receive(uint8_t *b, int max, uint32_t timeout_ms)
{
#if PROGRAM_BT
	if (s_link == LINK_BT)
		for (;;) {
			int n = bt_take(b, max);
			uint32_t step = timeout_ms < 10u ? timeout_ms : 10u;
			if (n || !timeout_ms)
				return n;
			PROGRAM_WAIT_MS(step);
			timeout_ms -= step;
		}
#endif
	return UART_Receive(b, max, timeout_ms);
}

/* ------------------------------------------------------------------------------------------- replies */
static void send(const uint8_t *p, uint32_t n)
{
#if PROGRAM_BT
	if (s_link == LINK_BT) {
		BT_Send(p, (uint16_t)n);
		return;
	}
#endif
	UART_Send(p, n);
}

static void ack(bool ok)
{
	uint8_t b = ok ? 0x06 : 0x15;
	send(&b, 1);
}

/* As stock: the 21 bytes at 0xF230 from the second on, leaving out bytes 5, 10 and 15 (mask 0x18420), the first 16. */
static void reply_bands(void)
{
	uint8_t in[21], out[20];
	unsigned r = 1, o = 0;

	EXTFLASH_Read(BAND_ADDR, in, sizeof in);
	while (r <= 20 && o < sizeof out) {
		if (r <= 16 && (0x18420u >> r & 1u))
			r++;
		out[o++] = in[r++];
	}
	send(out, 16);
}

/* How many bytes the command at s_in[0] needs; 0 = not a command (drop the byte). */
static uint32_t needed(void)
{
	switch (s_in[0]) {
	case 'F': case 'M': case 'E':
		return 1;
	case 'S':
		return SEND_LEN;
	case 'R': case 'Q':
		return 4;
	case 'W': case 'P':
		return s_in_n >= 4 ? 4u + s_in[3] : 4u;
	default:
		return 0;
	}
}

/* Act on one whole command. false = the session is over. */
static bool command(void)
{
	uint8_t out[4 + 0x80];
	uint32_t a = (uint32_t)s_in[1] << 8 | s_in[2], n = s_in[3];

	switch (s_in[0]) {
	case 'F':
		reply_bands();
		break;
	case 'M': {
		/* Stock's first 6 bytes come from RAM 0x198C0+295 (not traced); ours name the radio instead. */
		uint8_t m[15] = { '5', 'R', 'M', 'I', 'N', 'I', ' ', ' ', '+', 'L' };
		EXTFLASH_Read(0xF251u, m + 10, 5);
		send(m, sizeof m);
		break;
	}
	case 'S':
		ack(true);
		break;
	case 'R':
		if (n > 0x80u)
			n = 0x80u;
		out[0] = 'R';
		out[1] = s_in[1];
		out[2] = s_in[2];
		out[3] = (uint8_t)n;
		read_block(a, out + 4, n);
		scramble(out + 4, n);
		send(out, 4 + n);
		break;
	case 'W':
		scramble(s_in + 4, n);
		ack(!s_failed && write_block(a, s_in + 4, n));
		break;
	case 'P':
		ack(!s_failed && write_picture(a, s_in + 4, n));
		break;
	case 'Q':
		if (n > 0x80u)
			n = 0x80u;
		flush();                         /* what was just written, from the flash itself */
		out[0] = 'Q';
		out[1] = s_in[1];
		out[2] = s_in[2];
		out[3] = (uint8_t)n;
		if (PIC_ADDR + a + n <= PIC_END)
			EXTFLASH_Read(PIC_ADDR + a, out + 4, n);
		else
			for (uint32_t i = 0; i < n; i++)
				out[4 + i] = 0xFF;
		send(out, 4 + n);
		break;
	case 'E':
		return false;
	}
	return true;
}

static int session(void)
{
	uint32_t idle = 0;

	screen(s_link == LINK_BT ? "CPS BT" : "CPS");
	s_failed = s_written = s_sec_dirty = false;
#if CHANNEL_NAMES16
	s_names_aware = false;
#endif
	s_sec_addr = -1;
	s_in_n = 0;
	for (;;) {
		uint8_t b[64];
		int got = link_receive(b, sizeof b, 50);

		WATCHDOG();
		if (got <= 0) {
			if ((idle += 50u) >= IDLE_END_MS)
				break;
			continue;
		}
		idle = 0;
		for (int i = 0; i < got; i++) {
			uint32_t need;
			s_in[s_in_n++] = b[i];
			need = needed();
			/* A hello sent again inside a session ("PROGRAMCOLORPROU" has a P at 0 and at 12) would read as a picture
			 * write to address 0x524F. The web page's blocks are 0x80-aligned: drop it. */
			if (s_in_n == 3u && s_in[0] == 'P' && s_in[1] == 'R' && s_in[2] == 'O') {
				s_in_n = 0;
				continue;
			}
			if (!need) {
				s_in_n = 0;              /* not a command: skip it */
				continue;
			}
			if ((s_in[0] == 'W' || s_in[0] == 'P') && s_in_n >= 4 && s_in[3] > 0x80u) {
				s_in_n = 0;              /* longer than we take: drop it */
				continue;
			}
			if (s_in_n >= need) {
				s_in_n = 0;
				if (!command())
					goto end;
			}
		}
	}
end:
	flush();
	return s_written ? PROGRAM_DONE_WRITTEN : PROGRAM_DONE_READ;
}

/* Slide the bytes through a link's 16-byte window; true when it holds the hello (the window is then cleared). */
static bool hello(uint8_t *window, const uint8_t *b, int got)
{
	for (int i = 0; i < got; i++) {
		for (int j = 0; j < 15; j++)
			window[j] = window[j + 1];
		window[15] = b[i];
		bool match = true;
		for (int j = 0; j < 16; j++)
			if (window[j] != IDENT[j])
				match = false;
		if (match) {
			for (int j = 0; j < 16; j++)
				window[j] = 0;
			return true;
		}
	}
	return false;
}

static bool s_busy;                    /* inside a session: PROGRAM_Busy, for the app's serial session */

bool PROGRAM_Busy(void) { return s_busy; }

bool PROGRAM_Ready(void) { return PROGRAM_ENABLE && s_cable == CABLE_READY && !s_off; }

void PROGRAM_PauseCable(bool pause)
{
	uint8_t state = pause ? CABLE_PAUSED : CABLE_READY;

	if (s_cable == state || s_cable == CABLE_UNREADY || s_off || s_busy)
		return;
	s_cable = state;
	UART_PauseRx(pause);
	for (unsigned i = 0; i < sizeof s_window; i++)
		s_window[i] = 0;
	SERIALGUARD_Reset();
#if MON_ENABLE
	MON_ResetCableInput();
#endif
}

static int start(uint8_t link)
{
	int r;

	s_link = link;
	s_busy = true;
	SERIAL_LinkTaken();                /* programming has the cable: an app's session ends here (app/serial.c) */
	IO_LinkTaken();                   /* and its pin, stream and clock go with it (app/io.c) */
	RF_LinkTaken();                   /* and the radio (app/rf.c) */
	ack(true);
	r = session();
	s_busy = false;
	return r;
}

int PROGRAM_Poll(void)
{
	uint8_t b[32];
	int got;

#if PROGRAM_BT
	if ((got = PROGRAM_PollBt()) != PROGRAM_IDLE)
		return got;
#endif
	if (s_off || s_cable == CABLE_PAUSED)
		return PROGRAM_IDLE;
	got = UART_Receive(b, sizeof b, 0);
	return PROGRAM_PollBytes(b, got);
}

#if PROGRAM_BT
int PROGRAM_PollBt(void)
{
	uint8_t b[32];
	int got = bt_take(b, sizeof b);      /* Bluetooth does not use the cable's pins: read even when they clash */

	if (hello(s_bt_window, b, got))
		return start(LINK_BT);
	return PROGRAM_IDLE;
}
#endif

int PROGRAM_PollBytes(const uint8_t *b, int got)
{
	if (s_off || s_cable == CABLE_PAUSED)
		return PROGRAM_IDLE;
	SERIALGUARD_Feed(b, (unsigned)got, SYSTEM_Ms());   /* cable, or noise on an unplugged plug (app/serialguard.c) */
#ifndef PROGRAM_HOST_TEST
	if (++s_check_ms >= 200u) {          /* every 200 polls: has something else broken the flash since start-up? */
		s_check_ms = 0;
		if (!xf_ok()) {
			find_clash();
			screen(s_diag);              /* "PROGRAMMING" + the result; the caller redraws the main screen */
			for (int i = 0; i < 30; i++) {
				SYSTEM_DelayMs(100);
				WATCHDOG();
			}
			return PROGRAM_DONE_READ;
		}
	}
#endif
	if (hello(s_window, b, got))
		return start(LINK_UART);
	SERIAL_Feed(b, (uint16_t)got);     /* not programming's: the open app's session, if it has one (app/serial.c) */
	return PROGRAM_IDLE;
}
