/* PC test of ui/userfont.c and the font parts of ui/theme.c, app/remset.c and app/program.c (tests/userfont_host.py
 * builds and runs it).
 *
 * What it asserts:
 *  - a slot's header: a good one is read, and a wrong magic, width, height, first character, count, bytes per column,
 *    name, CRC or glyph byte leaves the slot empty; slot numbers other than 1 and 2 have no font;
 *  - UFONT_Init takes the theme record's slot, UFONT_Print addresses each glyph in the flash and pushes the pixels
 *    the font says (a known 2x3 font), maps lowercase to uppercase and anything else to '?', and stops at the LCD's
 *    edge;
 *  - the theme record: version 1 has no font slot, version 2 the channel name's, version 3 both;
 *  - THEME_FontSet refuses an empty slot, a slot that is not 1 or 2, the radio transmitting, an update, and a write
 *    within a second of the last; a good one is written and used at once;
 *  - THEME_SysFontSet: the same, and only a slot of at most 6 x 8 (UFONT_SYS_W/H), which keeps the name's font;
 *  - UFONT_SysGlyph: the 64 glyphs read once, lowercase as uppercase and anything else '?', and NULL with no font;
 *  - ui/helper.c's draw_char against the fake LCD: the built-in 6 x 8 cell, pixel for pixel, when there is no system
 *    font, and a 4 x 5 font in that cell at scale 1 and 2 when there is;
 *  - the remote link's 'font w', 'font r', 'font x' and 'font end': the bytes reach the slot, a read gives them back,
 *    blanking one slot keeps the other, and the active slot falls back to 0 when its font is gone;
 *  - 'font use N': the built-in font, either slot, a slot with no font and the one-second gap; 'font use N sys':
 *    the menus' font, a slot with no font, one too big for the menus, and the gap;
 *  - 'font get': the name's slot, both names and the menus' slot, '-' for an empty slot and '_' for a space;
 *  - '@conf' says the link has two font slots;
 *  - and with a slot's image from a file on the command line (tests/fontpack_c_host.py): the header the real validator
 *    accepts and the pixels of one glyph, so the page's packer and this radio's reader agree.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "app/program.h"
#include "app/remset.h"
#include "driver/extflash.h"
#include "driver/st7735s.h"
#include "radio/radio.h"
#include "ui/helper.h"
#include "ui/theme.h"
#include "ui/userfont.h"

uint32_t gAppsUptimeMs;                  /* the clock theme.c's write gap reads */

static int fails;

static void ok(bool cond, const char *what)
{
	printf("%s %s\n", cond ? "ok  " : "FAIL", what);
	if (!cond)
		fails++;
}

/* a moment later, so the theme's one-second gap is not in the way; (THEME_FontSet)(...) is the call itself */
#define later()  (gAppsUptimeMs += 5000u)
#define THEME_FontSet(s)     (later(), (THEME_FontSet)(s))
#define THEME_SysFontSet(s)  (later(), (THEME_SysFontSet)(s))

/* ------------------------------------------------------------------------------------------- the radio's side */
static RadioState_t s_state = RADIO_RX;
static bool         s_upd;
static int          s_redraws;

RadioState_t RADIO_State(void) { return s_state; }
bool UPD_Busy(void) { return s_upd; }
void APP_ThemeChanged(void) { s_redraws++; }
void program_test_screen(const char *what) { (void)what; }
void program_test_wait_ms(uint32_t ms) { (void)ms; }

/* the cable and the monitor: this test runs the link's commands itself */
void UART_Init(uint32_t baud) { (void)baud; }
void UART_PauseRx(int pause) { (void)pause; }
void UART_Send(const uint8_t *p, uint32_t n) { (void)p; (void)n; }
int  UART_Receive(uint8_t *buf, int max, uint32_t timeout_ms) { (void)buf; (void)max; (void)timeout_ms; return 0; }
void MON_ResetCableInput(void) { }
void IO_LinkTaken(void) { }
void RF_LinkTaken(void) { }
uint32_t SYSTEM_Ms(void) { return gAppsUptimeMs; }

/* remset.c's settings list: this test asks about the fonts only */
int         SETLIST_Sections(void) { return 0; }
const char *SETLIST_Section(int sec) { (void)sec; return ""; }
int         SETLIST_Row(int sec, int r) { (void)sec; (void)r; return -1; }
bool        SETLIST_Get(int id, SetRow_t *o) { (void)id; (void)o; return false; }
const char *SETLIST_Option(int id, int k, char b[24]) { (void)id; (void)k; (void)b; return ""; }
const char *SETLIST_Put(int id, const char *v) { (void)id; (void)v; return "no"; }

/* the monitor link's answers */
static char     s_lines[8][170];
static unsigned s_nlines;

void MON_Line(const char *s)
{
	if (s_nlines < sizeof s_lines / sizeof s_lines[0]) {
		strncpy(s_lines[s_nlines], s, sizeof s_lines[0] - 1);
		s_lines[s_nlines][sizeof s_lines[0] - 1] = 0;
	}
	s_nlines++;
}

/* the LCD text shadow (ui/userfont.c's MON_Char) */
static char     s_mon[32];
static unsigned s_mon_n;

void MON_Char(char c, uint8_t x, uint8_t y, uint8_t scale)
{
	(void)x; (void)y; (void)scale;
	if (s_mon_n < sizeof s_mon - 1)
		s_mon[s_mon_n++] = c;
}

/* ------------------------------------------------------------------------------------------- the fake flash */
static uint8_t s_flash[0x200000u];
static int     s_erases, s_programs;
static bool    s_erase_ok = true, s_program_ok = true;

void EXTFLASH_Read(uint32_t addr, uint8_t *buf, uint32_t len)
{
	memcpy(buf, s_flash + addr, len);
}

int EXTFLASH_Erase4K(uint32_t addr)
{
	s_erases++;
	if (!s_erase_ok || (addr & 0xFFFu))
		return -1;
	memset(s_flash + addr, 0xFF, 0x1000);
	return 0;
}

int EXTFLASH_Program(uint32_t addr, const uint8_t *buf, uint32_t len)
{
	s_programs++;
	if (!s_program_ok)
		return -1;
	memcpy(s_flash + addr, buf, len);
	return 0;
}

/* ------------------------------------------------------------------------------------------- the fake LCD */
static uint16_t s_px[256];
static unsigned s_npx, s_bad, s_windows;
static uint8_t  s_lx, s_ly, s_lw, s_lh;
static unsigned s_wpos;
static unsigned s_cur_w, s_cur_h;

void ST7735S_SetWindow(uint8_t x, uint8_t y, uint8_t w, uint8_t h)
{
	if (!w || !h || x + w > LCD_WIDTH || y + h > LCD_HEIGHT)
		s_bad++;
	s_windows++;
	s_lx = x; s_ly = y; s_lw = w; s_lh = h;
	s_cur_w = w; s_cur_h = h;
	s_wpos = 0;
}

void ST7735S_PushPixel(uint16_t c)
{
	if (s_wpos >= s_cur_w * s_cur_h)
		s_bad++;
	else if (s_npx < sizeof s_px / sizeof s_px[0])
		s_px[s_npx] = c;
	s_npx++;
	s_wpos++;
}

void ST7735S_End(void)
{
	if (s_wpos != s_cur_w * s_cur_h)
		s_bad++;
}

/* ------------------------------------------------------------------------------------------- a font's bytes */
static uint16_t crc16(uint16_t crc, const uint8_t *p, unsigned n)
{
	while (n--) {
		crc ^= (uint16_t)(*p++ << 8);
		for (int i = 0; i < 8; i++)
			crc = (crc & 0x8000u) ? (uint16_t)((crc << 1) ^ 0x1021u) : (uint16_t)(crc << 1);
	}
	return crc;
}

static uint8_t *slot_mem(unsigned slot)
{
	return s_flash + EXTFLASH_FONT_LO + (slot - 1u) * UFONT_SLOT_SIZE;
}

/* one slot as ui/userfont.h says: magic, 2 x 3, 0x20, 64, 1, a name, and the CRC of the header and the glyphs */
static void font_build(unsigned slot, const char *name, unsigned w, unsigned h, const uint8_t *glyphs)
{
	uint8_t *b = slot_mem(slot);
	unsigned bpc = (h + 7u) / 8u, n = w * bpc * UFONT_COUNT;
	uint16_t crc;

	memset(b, 0, UFONT_SLOT_SIZE);
	b[0] = 'F'; b[1] = 'N'; b[2] = 'T'; b[3] = '1';
	b[4] = (uint8_t)w;
	b[5] = (uint8_t)h;
	b[6] = 0x20; b[7] = 0;
	b[8] = 64; b[9] = 0;
	b[10] = (uint8_t)bpc;
	for (unsigned i = 0; name[i] && i < UFONT_NAME_LEN; i++)
		b[14 + i] = (uint8_t)name[i];
	if (glyphs)
		memcpy(b + UFONT_HEADER, glyphs, n);
	crc = crc16(0, b, 30);
	crc = crc16(crc, b + UFONT_HEADER, n);
	b[30] = (uint8_t)crc;
	b[31] = (uint8_t)(crc >> 8);
}

/* the theme record, version 3: magic, 3, 10 colors, the name's font slot, the menus' font slot, the CRC of the 28
 * bytes before it */
static void record3(uint8_t *b, const uint16_t *c, unsigned slot, unsigned sys)
{
	uint16_t crc;

	memset(b, 0, 30);
	b[0] = 'T'; b[1] = 'H'; b[2] = 'M'; b[3] = '1'; b[4] = 3; b[5] = THEME_COUNT;
	for (unsigned i = 0; i < THEME_COUNT; i++) {
		b[6 + 2u * i] = (uint8_t)c[i];
		b[7 + 2u * i] = (uint8_t)(c[i] >> 8);
	}
	b[26] = (uint8_t)slot;
	b[27] = (uint8_t)sys;
	crc = crc16(0, b, 28);
	b[28] = (uint8_t)crc;
	b[29] = (uint8_t)(crc >> 8);
}

static const uint16_t DEFAULTS[THEME_COUNT] = {
	THEME_DEFAULT_BG, THEME_DEFAULT_BAR, THEME_DEFAULT_TEXT, THEME_DEFAULT_DIM, THEME_DEFAULT_FAINT,
	THEME_DEFAULT_ACCENT, THEME_DEFAULT_INFO, THEME_DEFAULT_RX, THEME_DEFAULT_TX, THEME_DEFAULT_WARN,
};

/* the tiny font: 2 columns, 3 rows, one byte a column; 'A' and '?', everything else empty */
static uint8_t s_tiny[2 * 1 * 64];

/* the system font: 4 columns, 5 rows; 'A' its top left and bottom right corners, '?' a cross in column 1 */
static uint8_t s_wide[4 * 1 * 64];

/* a font as large as a slot allows (15 x 14, two bytes a column): too big for the menus, fine for a name */
static uint8_t s_big[15 * 2 * 64];

/* a font of the menus' whole cell: 6 columns by 8 rows */
static uint8_t s_sys6[6 * 1 * 64];

static void tiny(void)
{
	memset(s_tiny, 0, sizeof s_tiny);
	s_tiny[(0x41 - 0x20) * 2] = 0x07;          /* 'A': rows 0, 1, 2 and then 0, 2 */
	s_tiny[(0x41 - 0x20) * 2 + 1] = 0x05;
	s_tiny[(0x3F - 0x20) * 2] = 0x02;          /* '?': row 1 */
	s_tiny[(0x3F - 0x20) * 2 + 1] = 0x02;
	font_build(1, "TINY", 2, 3, s_tiny);
}

static void wide(void)
{
	unsigned a = (0x41 - 0x20) * 4, q = (0x3F - 0x20) * 4;

	memset(s_wide, 0, sizeof s_wide);
	s_wide[a] = 0x11;                  /* rows 0 and 4 */
	s_wide[a + 3] = 0x11;
	s_wide[q + 1] = 0x0A;              /* rows 1 and 3 */
	font_build(1, "MENU", 4, 5, s_wide);
}

/* the fake LCD's last window as 48 characters, rows of six: '#' a foreground pixel */
static void grid(char *out, unsigned w, unsigned h)
{
	unsigned i = 0;

	for (unsigned r = 0; r < h; r++)
		for (unsigned c = 0; c < w; c++)
			out[i++] = s_px[r * w + c] ? '#' : '.';
	out[i] = 0;
}

/* the answer of a command that may have taken it (0) */
static const char *why(const char *p)
{
	return p ? p : "(ok)";
}

static void blank_flash(void)
{
	memset(s_flash, 0xFF, sizeof s_flash);
}

/* the theme record with its font slots set, and the system started as app.c does */
static void start(unsigned slot, unsigned sys)
{
	uint8_t b[30];

	record3(b, DEFAULTS, slot, sys);
	memset(s_flash + EXTFLASH_THEME_LO, 0xFF, 0x1000);
	memcpy(s_flash + EXTFLASH_THEME_LO, b, sizeof b);
	THEME_Init(true);
	UFONT_Init();
}

/* the base64 of a 'w' line */
static void b64(const uint8_t *d, unsigned n, char *o)
{
	static const char B[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

	for (unsigned i = 0; i < n; i += 3u) {
		uint32_t v = (uint32_t)d[i] << 16 | (i + 1u < n ? (uint32_t)d[i + 1u] << 8 : 0) | (i + 2u < n ? d[i + 2u] : 0u);
		*o++ = B[v >> 18];
		*o++ = B[v >> 12 & 63u];
		*o++ = i + 1u < n ? B[v >> 6 & 63u] : '=';
		*o++ = i + 2u < n ? B[v & 63u] : '=';
	}
	*o = 0;
}

static unsigned unb64(const char *s, uint8_t *d)
{
	static const char B[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
	uint32_t acc = 0, bits = 0, n = 0;

	for (; *s && *s != '='; s++) {
		const char *p = strchr(B, *s);
		if (!p)
			return 0;
		acc = acc << 6 | (uint32_t)(p - B);
		bits += 6u;
		if (bits >= 8u) {
			bits -= 8u;
			d[n++] = (uint8_t)(acc >> bits);
		}
	}
	return (unsigned)n;
}

/* the theme's colors through the record again */
static bool colors_are(const uint16_t *c)
{
	THEME_Init(true);
	for (unsigned i = 0; i < THEME_COUNT; i++)
		if (THEME_Get(i) != c[i])
			return false;
	return true;
}

/* A slot's image from a file (tests/fontpack_c_host.py packs one with node): the header as the real validator reads it,
 * and the pixels of 'A', a '#' for a lit one. */
static int file_mode(unsigned slot, const char *path)
{
	char    name[17];
	uint8_t w, h;
	FILE   *f;
	uint8_t b[30];

	setvbuf(stdout, NULL, _IONBF, 0);
	if (slot < 1 || slot > UFONT_SLOTS) {
		printf("no such slot\n");
		return 2;
	}
	f = fopen(path, "rb");
	if (!f) {
		printf("no such file\n");
		return 2;
	}
	blank_flash();
	{
		uint8_t img[UFONT_SLOT_SIZE];
		size_t  n = fread(img, 1, sizeof img, f);
		if (n != UFONT_SLOT_SIZE || fgetc(f) != EOF) {
			fclose(f);
			printf("not a slot\n");
			return 2;
		}
		memcpy(slot_mem(slot), img, sizeof img);
	}
	fclose(f);
	record3(b, DEFAULTS, slot, 0);
	memcpy(s_flash + EXTFLASH_THEME_LO, b, sizeof b);
	THEME_Init(true);
	UFONT_Init();
	if (!UFONT_SlotInfo(slot, name, &w, &h)) {
		printf("empty\n");
		return 0;
	}
	printf("name=%s width=%u height=%u\n", name, w, h);
	if (!UFONT_Ready()) {
		printf("not in use\n");
		return 0;
	}
	s_npx = 0;
	UFONT_Print("A", 0, 0, 1, 0, 1);
	for (unsigned r = 0; r < h; r++) {
		for (unsigned c = 0; c < w; c++)
			putchar(r * w + c < s_npx && s_px[r * w + c] ? '#' : '.');
		putchar('\n');
	}
	return 0;
}

int main(int argc, char **argv)
{
	char    name[17], cmd[400], enc[300];
	uint8_t w, h;

	if (argc == 3)                       /* a slot image and the slot to try it in */
		return file_mode((unsigned)strtoul(argv[1], 0, 10), argv[2]);

	blank_flash();
	memset(s_tiny, 0, sizeof s_tiny);
	tiny();

	/* a good header */
	ok(UFONT_SlotInfo(1, name, &w, &h), "a good header: a font");
	ok(strcmp(name, "TINY") == 0 && w == 2 && h == 3, "its name, width and height");
	ok(!UFONT_SlotInfo(0, name, &w, &h) && !UFONT_SlotInfo(3, name, &w, &h), "slot 0 and slot 3 have no font");
	font_build(2, "SECOND", 2, 3, s_tiny);
	ok(UFONT_SlotInfo(2, name, &w, &h) && strcmp(name, "SECOND") == 0, "slot 2 has its own");

	/* every way a header is wrong */
	font_build(1, "TINY", 2, 3, s_tiny);
	slot_mem(1)[0] = 'X';
	ok(!UFONT_SlotInfo(1, 0, 0, 0), "wrong magic: no font");
	font_build(1, "TINY", 2, 3, s_tiny);
	slot_mem(1)[4] = 0;
	ok(!UFONT_SlotInfo(1, 0, 0, 0), "width 0: no font");
	font_build(1, "TINY", 2, 3, s_tiny);
	slot_mem(1)[4] = 16;
	ok(!UFONT_SlotInfo(1, 0, 0, 0), "width 16: no font");
	font_build(1, "TINY", 2, 3, s_tiny);
	slot_mem(1)[5] = 0;
	ok(!UFONT_SlotInfo(1, 0, 0, 0), "height 0: no font");
	font_build(1, "TINY", 2, 3, s_tiny);
	slot_mem(1)[5] = 15;
	ok(!UFONT_SlotInfo(1, 0, 0, 0), "height 15: no font");
	font_build(1, "TINY", 2, 3, s_tiny);
	slot_mem(1)[6] = 0x21;
	ok(!UFONT_SlotInfo(1, 0, 0, 0), "a first character that is not 0x20: no font");
	font_build(1, "TINY", 2, 3, s_tiny);
	slot_mem(1)[8] = 63;
	ok(!UFONT_SlotInfo(1, 0, 0, 0), "a count that is not 64: no font");
	font_build(1, "TINY", 2, 3, s_tiny);
	slot_mem(1)[10] = 2;
	ok(!UFONT_SlotInfo(1, 0, 0, 0), "bytes per column that do not follow the height: no font");
	font_build(1, "TINY", 2, 3, s_tiny);
	slot_mem(1)[14] = 0x01;
	ok(!UFONT_SlotInfo(1, 0, 0, 0), "an unprintable name: no font");
	font_build(1, "ABCDEFGHIJKLMNOP", 2, 3, s_tiny);
	ok(!UFONT_SlotInfo(1, 0, 0, 0), "a name of 16 bytes with no zero: no font");
	font_build(1, "TINY", 2, 3, s_tiny);
	slot_mem(1)[30] ^= 1;
	ok(!UFONT_SlotInfo(1, 0, 0, 0), "a bad CRC: no font");
	font_build(1, "TINY", 2, 3, s_tiny);
	slot_mem(1)[UFONT_HEADER + (0x41 - 0x20) * 2] ^= 0x80;
	ok(!UFONT_SlotInfo(1, 0, 0, 0), "a glyph byte the CRC does not cover: no font (the CRC covers the glyphs)");
	font_build(1, "TINY", 2, 3, s_tiny);
	font_build(2, "", 2, 3, s_tiny);
	ok(UFONT_SlotInfo(2, 0, 0, 0), "an empty name is still a font");

	/* the record's slot and the draw */
	start(0, 0);
	ok(!UFONT_Ready() && UFONT_Width() == 0 && UFONT_Height() == 0, "a record with slot 0: the built-in font");
	start(1, 0);
	ok(UFONT_Ready() && UFONT_Width() == 2 && UFONT_Height() == 3, "slot 1: the font is ready, 2 x 3");

	s_npx = s_bad = s_windows = s_mon_n = 0;
	ok(UFONT_Print("a?!", 100, 5, 0x1234, 0, 3) == 106, "three glyphs of 2 columns: the x moves on by 6");
	ok(s_windows == 3 && s_bad == 0, "three windows, each ended with its pixels");
	ok(s_lx == 104 && s_ly == 5 && s_lw == 2 && s_lh == 3, "the last one at the third glyph's place");
	{
		static const uint16_t want[18] = {
			0x1234, 0x1234, 0x1234, 0x0000, 0x1234, 0x1234,      /* 'A', mapped from 'a' */
			0x0000, 0x0000, 0x1234, 0x1234, 0x0000, 0x0000,      /* '?' */
			0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,      /* '!' */
		};
		ok(s_npx == 18 && memcmp(s_px, want, sizeof want) == 0, "the pixels are the font's, top row first");
	}
	ok(s_mon_n == 3 && memcmp(s_mon, "A?!", 3) == 0, "the PC screen's text sees the characters");

	/* the end of the LCD */
	s_npx = s_bad = s_windows = 0;
	ok(UFONT_Print("A", 127, 5, 0x1234, 0, 1) == 127 && s_windows == 0, "past the right edge: nothing drawn");
	ok(UFONT_Print("A", 126, 5, 0x1234, 0, 1) == 128 && s_windows == 1, "the last column that fits: drawn");
	s_windows = 0;
	ok(UFONT_Print("A", 0, 126, 0x1234, 0, 1) == 0 && s_windows == 0, "past the bottom: nothing drawn");
	s_windows = 0;
	ok(UFONT_Print("AA", 0, 0, 0x1234, 0, 1) == 2 && s_windows == 1, "max_chars stops the string");
	ok(s_bad == 0, "every window stayed on the LCD");

	{
		bool match = true;
		for (unsigned fw=1;fw<=15;fw++) for (unsigned fh=1;fh<=14;fh++) {
			unsigned bpc=(fh+7)/8;
			for (unsigned i=0;i<fw*bpc*64;i++) s_big[i]=(uint8_t)(i*37u+19u);
			font_build(1,"WINDOW",fw,fh,s_big);start(1,0);
			for (unsigned off=0;off<fw;off++) for(unsigned width=1;width<=fw-off;width++) {
				s_npx=s_bad=s_windows=s_mon_n=0;
				unsigned end=UFONT_PrintWindow("a",127-width,128-fh,(uint8_t)width,off,0x1234,0);
				match &= end==127 && s_bad==0 && s_npx==width*fh;
				for(unsigned row=0;row<fh;row++) for(unsigned col=0;col<width;col++) {
					unsigned bit=(s_big[('A'-32)*fw*bpc+(col+off)*bpc+row/8]>>(row%8))&1;
					match &= s_px[row*width+col]==(bit?0x1234:0);
				}
			}
			s_npx=s_bad=s_windows=s_mon_n=0;
			UFONT_PrintWindow("AB",127,0,113,fw-1,0x1234,0);
			match &= !s_bad && s_npx==fh; /* right edge clipped to one column */
			s_npx=s_bad=s_windows=0;
			UFONT_PrintWindow("AB",0,0,113,2*fw,0x1234,0);
			match &= !s_npx && !s_windows; /* offset past string */
		}
		ok(match,"pixel windows: all 210 font sizes, both clipped edges and skipped glyphs");
		tiny();start(1,0);
	}

	/* ui/helper.c's draw_char: with no system font the built-in 6 x 8 cell, pixel for pixel (the grid each character
	 * has always drawn: 'A' and '?', 6 columns a row) */
	s_npx = s_bad = s_windows = 0;
	UI_PrintString("A", 0, 0, 0x1234, 0, 1);
	{
		char g[64];
		grid(g, 6, 8);
		ok(s_npx == 48 && s_bad == 0 && s_lw == 6 && s_lh == 8, "the built-in font fills the 6 x 8 cell");
		ok(strcmp(g, ".###..#...#.#...#.#...#.#####.#...#.#...#.......") == 0, "'A' as it has always been drawn");
	}
	s_npx = 0;
	UI_PrintString("?", 0, 0, 0x1234, 0, 1);
	{
		char g[64];
		grid(g, 6, 8);
		ok(strcmp(g, ".###..#...#.....#....#....#...........#.........") == 0, "'?' as it has always been drawn");
	}

	/* the system font: 4 columns by 5 rows, 'A' its top left and bottom right corners, '?' a cross in column 1 */
	wide();
	start(1, 1);
	ok(UFONT_SysReady() && UFONT_SysWidth() == 4 && UFONT_SysHeight() == 5, "a 4 x 5 font in slot 1 is the system font");
	{
		uint8_t w = 0, h = 0;
		const uint8_t *g = UFONT_SysGlyph('a', &w, &h);
		ok(g && w == 4 && h == 5 && g[0] == 0x11 && g[3] == 0x11, "lowercase 'a' is 'A''s glyph");
		g = UFONT_SysGlyph('~', &w, &h);
		ok(g && g[1] == 0x0A && g[0] == 0 && g[2] == 0, "a character outside 0x20..0x5F is '?'");
	}
	s_npx = s_bad = s_windows = 0;
	UI_PrintString("A", 0, 0, 0x1234, 0, 1);
	{
		char g[64];
		grid(g, 6, 8);
		ok(s_npx == 48 && s_bad == 0 && s_lw == 6 && s_lh == 8, "the system font is drawn in the same 6 x 8 cell");
		ok(strcmp(g, "#..#....................#..#....................") == 0, "its glyph in the top left, the rest of the cell background");
	}
	s_npx = s_bad = s_windows = 0;
	UI_PrintString("a", 0, 0, 0x1234, 0, 2);
	{
		unsigned lit = 0;
		for (unsigned i = 0; i < 12u * 16u; i++)
			lit += s_px[i] == 0x1234;
		ok(s_windows == 1 && s_lw == 12 && s_lh == 16 && s_bad == 0, "at scale 2 the cell is 12 x 16");
		ok(s_npx == 12u * 16u && lit == 16, "and each of its 4 set pixels is 2 x 2");
	}
	later();
	ok(THEME_SysFontSet(0) && !UFONT_SysReady() && UFONT_SysGlyph('A', 0, 0) == 0, "the built-in menus again: no system font");
	s_npx = s_bad = 0;
	UI_PrintString("A", 0, 0, 0x1234, 0, 1);
	{
		char g[64];
		grid(g, 6, 8);
		ok(strcmp(g, ".###..#...#.#...#.#...#.#####.#...#.#...#.......") == 0, "and the built-in font is drawn as before");
	}

	/* THEME_FontSet */
	later();
	ok(THEME_FontSet(3) == false && THEME_FontGet() == 1, "slot 3: refused");
	ok(THEME_FontSet(0), "slot 0 (the built-in font): accepted");
	ok(THEME_FontGet() == 0 && !UFONT_Ready(), "and it is used at once");
	memset(slot_mem(2), 0xFF, UFONT_SLOT_SIZE);
	later();
	ok(!THEME_FontSet(2), "an empty slot 2: refused");
	later();
	ok(THEME_FontSet(1) && THEME_FontGet() == 1, "slot 1, which has a font: accepted");
	ok(UFONT_Ready(), "and the font is there at once");
	start(1, 0);
	ok(THEME_FontGet() == 1 && UFONT_Ready(), "a restart: slot 1 again");
	{
		int r = s_redraws;
		s_state = RADIO_TX;
		later();
		ok(!THEME_FontSet(0) && s_redraws == r, "transmitting: refused");
		s_state = RADIO_RX;
		s_upd = true;
		later();
		ok(!THEME_FontSet(0), "an update coming in: refused");
		s_upd = false;
		later();
		ok(THEME_FontSet(1), "the gap: a write");
		ok(!(THEME_FontSet)(1), "within a second of it: refused, nothing written");
		later();
		ok((THEME_FontSet)(1), "a second later: accepted");
	}

	/* THEME_SysFontSet: the same rules, and a slot of at most 6 x 8 */
	font_build(1, "MENU6", 6, 8, s_sys6);
	font_build(2, "BIG", 15, 14, s_big);
	start(1, 0);
	later();
	ok(!THEME_SysFontSet(2), "a 15 x 14 slot for the menus: refused");
	later();
	ok(THEME_FontSet(2) && UFONT_Width() == 15 && UFONT_Height() == 14, "15 x 14 for the channel name: fine");
	later();
	ok(THEME_SysFontSet(1) && THEME_SysFontGet() == 1, "a 6 x 8 slot for the menus: accepted");
	ok(THEME_FontGet() == 2, "and the channel name's font stays");
	ok(UFONT_SysReady() && UFONT_SysWidth() == 6 && UFONT_SysHeight() == 8, "and it is the system font at once");
	ok(colors_are(DEFAULTS), "the colors are still the ones it had");
	start(0, 0);
	later();
	ok(!THEME_SysFontSet(3) && THEME_SysFontGet() == 0, "slot 3 for the menus: refused");
	memset(slot_mem(2), 0xFF, UFONT_SLOT_SIZE);
	later();
	ok(!THEME_SysFontSet(2), "an empty slot for the menus: refused");
	later();
	ok(THEME_SysFontSet(1) && THEME_SysFontGet() == 1, "slot 1 for the menus: accepted");
	ok(!(THEME_SysFontSet)(1), "within a second of it: refused, nothing written");
	later();
	ok((THEME_SysFontSet)(1), "a second later: accepted");
	{
		int r = s_redraws;
		s_state = RADIO_TX;
		later();
		ok(!THEME_SysFontSet(0) && s_redraws == r, "transmitting: refused");
		s_state = RADIO_RX;
		s_upd = true;
		later();
		ok(!THEME_SysFontSet(0), "an update coming in: refused");
		s_upd = false;
	}
	start(1, 1);
	ok(THEME_SysFontGet() == 1 && UFONT_SysReady(), "a restart: the menus' font again");

	/* the link's commands, from a blank sector */
	blank_flash();
	start(0, 0);
	s_erase_ok = s_program_ok = true;
	{
		uint8_t *want = s_flash + 0x100000;      /* a copy of the font on its way, away from the slots */
		uint8_t *got = s_flash + 0x110000;

		memset(want, 0xFF, 0x10000);
		font_build(2, "TINY", 2, 3, s_tiny);     /* the pattern, in slot 2 for now */
		memcpy(want, slot_mem(2), UFONT_SLOT_SIZE);
		memset(s_flash + EXTFLASH_FONT_LO, 0xFF, 0x1000);

		ok(strcmp(why(REMSET_Font("w 1 0")), "outside the font slot") == 0, "no bytes in the line: refused");
		ok(strcmp(why(REMSET_Font("w 3 0 AAAA")), "no such font slot") == 0, "slot 3: no such font slot");
		ok(strcmp(why(REMSET_Font("w 1 2046 AAAA")), "outside the font slot") == 0, "past the slot's end: refused");

		later();
		for (unsigned off = 0; off < UFONT_SLOT_SIZE; off += 96u) {
			unsigned n = UFONT_SLOT_SIZE - off < 96u ? UFONT_SLOT_SIZE - off : 96u;
			b64(want + off, n, enc);
			snprintf(cmd, sizeof cmd, "w 1 %u %s", off, enc);
			if (REMSET_Font(cmd) != 0) {
				ok(false, "a full font in 96-byte lines");
				break;
			}
		}
		ok(memcmp(s_flash + EXTFLASH_FONT_LO, "\xFF\xFF\xFF\xFF", 4) == 0, "nothing written before 'font end'");
		ok(REMSET_Font("end") == 0, "'font end': the flash takes it");
		ok(memcmp(slot_mem(1), want, UFONT_SLOT_SIZE) == 0, "the slot is the font, byte for byte");
		ok(!UFONT_Ready(), "the built-in font is the active one: nothing changes");
		ok(UFONT_SlotInfo(1, name, &w, &h) && strcmp(name, "TINY") == 0, "and the slot has a font now");

		later();
		ok(THEME_FontSet(1) && UFONT_Ready(), "slot 1 through the theme: accepted and used");

		/* the link's 'font get' and 'font use' */
		s_nlines = 0;
		ok(REMSET_Font("get") == 0 && s_nlines == 1, "'font get': one line");
		ok(strcmp(s_lines[0], "@font 1 TINY|- 0") == 0,
		   "the active slot, the slot's name, '-' for the empty one and the menus' slot");
		later();
		ok(REMSET_Font("use 0") == 0 && THEME_FontGet() == 0 && !UFONT_Ready(), "'font use 0': the built-in font");
		ok(strcmp(why(REMSET_Font("use 0")), "not saved, try again in a moment") == 0 && THEME_FontGet() == 0,
		   "within a second of the write: not saved, try again");
		later();
		ok(REMSET_Font("use 1") == 0 && THEME_FontGet() == 1 && UFONT_Ready(), "'font use 1': the slot's font again");
		ok(strcmp(why(REMSET_Font("use 2")), "that slot has no font") == 0 && THEME_FontGet() == 1,
		   "'font use 2' with no font in it: that slot has no font");
		ok(strcmp(why(REMSET_Font("use 3")), "no such font slot") == 0, "'font use 3': no such font slot");

		/* 'font use N sys': the menus' font, which has to fit 6 x 8 */
		later();
		ok(REMSET_Font("use 1 sys") == 0 && THEME_SysFontGet() == 1 && UFONT_SysReady(),
		   "'font use 1 sys': the slot draws the menus");
		ok(strcmp(why(REMSET_Font("use 2 sys")), "that slot has no font") == 0 && THEME_SysFontGet() == 1,
		   "'font use 2 sys' with no font in it: that slot has no font");
		ok(strcmp(why(REMSET_Font("use 3 sys")), "no such font slot") == 0, "'font use 3 sys': no such font slot");
		font_build(2, "BIG", 15, 14, s_big);
		later();
		ok(strcmp(why(REMSET_Font("use 2 sys")), "that font is too big for menus (6 x 8 at most)") == 0,
		   "'font use 2 sys' on a 15 x 14 font: that font is too big for menus");
		later();
		ok(REMSET_Font("use 1") == 0 && THEME_FontGet() == 1 && THEME_SysFontGet() == 1,
		   "'font use 1' is still the channel name's, and the menus keep theirs");
		memset(slot_mem(2), 0xFF, UFONT_SLOT_SIZE);

		s_nlines = 0;
		ok(REMSET_Font("r 1 0 1") == 0 && s_nlines == 1, "'font r': one line");
		ok(strncmp(s_lines[0], "@d 0 ", 5) == 0, "the line says where it starts");
		{
			unsigned n = unb64(s_lines[0] + 5, got);
			ok(n == 96 && memcmp(got, want, 96) == 0, "and its bytes are the font's first 96");
		}

		/* blanking: the theme goes back to the built-in font, and the other slot is kept */
		later();
		ok(REMSET_Font("x 1") == 0, "'font x 1': the slot blank again");
		ok(slot_mem(1)[0] == 0xFF && slot_mem(1)[UFONT_SLOT_SIZE - 1] == 0xFF, "all 0xFF");
		ok(THEME_FontGet() == 0 && !UFONT_Ready(), "the active slot was that font: back to the built-in one");
		ok(THEME_SysFontGet() == 0 && !UFONT_SysReady(), "and the menus' slot was it too: back to the built-in font");
		ok(colors_are(DEFAULTS), "and the record's colors are still the ones it had");
		ok(REMSET_Font("x 1") == 0 && THEME_FontGet() == 0, "blanking it again changes nothing");

		/* a name with a space in it, and the active slot in the answer */
		memset(s_flash + EXTFLASH_FONT_LO, 0xFF, 0x1000);
		font_build(1, "MY FONT", 2, 3, s_tiny);
		font_build(2, "SECOND", 2, 3, s_tiny);
		start(0, 0);
		s_nlines = 0;
		ok(REMSET_Font("get") == 0 && s_nlines == 1 && strcmp(s_lines[0], "@font 0 MY_FONT|SECOND 0") == 0,
		   "'font get': a space in a name is '_', and the slots in use are 0");

		/* slot 2 crossed by slot 1's blanking */
		memset(s_flash + EXTFLASH_FONT_LO, 0xFF, 0x1000);
		font_build(1, "ONE", 2, 3, s_tiny);
		font_build(2, "TWO", 2, 3, s_tiny);
		ok(REMSET_Font("x 1") == 0, "slot 1 blanked while slot 2 has a font");
		ok(slot_mem(1)[0] == 0xFF && UFONT_SlotInfo(2, name, &w, &h) && strcmp(name, "TWO") == 0,
		   "slot 2 survives it");
	}

	/* the radio's side */
	s_state = RADIO_TX;
	ok(strcmp(why(REMSET_Font("w 1 0 AAAA")), "transmitting") == 0, "a write while transmitting: refused");
	s_state = RADIO_RX;
	s_upd = true;
	ok(strcmp(why(REMSET_Font("end")), "an update is coming in") == 0, "and while an update is coming in");
	s_upd = false;
	ok(strcmp(why(REMSET_Font("nonsense")),
	          "font r SLOT OFF, font w SLOT OFF base64, font x SLOT, font use N [sys], font get, font end") == 0,
	   "anything else: the commands");
	/* '@conf' */
	s_nlines = 0;
	ok(REMSET_Command("") == 0, "the settings command answers");
	ok(s_nlines >= 1 && strstr(s_lines[0], "font=2") != 0, "'@conf' says there are two font slots");

	/* the flash refusing */
	s_program_ok = false;
	ok(REMSET_Font("w 1 0 AAAA") == 0
	   && strcmp(why(REMSET_Font("end")), "the flash did not take it") == 0,
	   "a failed program: 'font end' says so");
	s_program_ok = true;

	printf(fails ? "FAIL: %d\n" : "all ok\n", fails);
	return fails != 0;
}
