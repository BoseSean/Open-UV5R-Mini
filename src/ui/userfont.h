/* Open-UV5R-Mini: a channel name in an installed bitmap font (ui/userfont.c).
 *
 * Two font slots of 2048 bytes lie in one 4 KB sector of the external flash, 0xC8000 (EXTFLASH_FONT_LO/HI): slot 1 at
 * 0xC8000, slot 2 at 0xC8800. A slot is a 32-byte header and then its glyphs:
 *
 *   +0   'F' 'N' 'T' '1'        magic
 *   +4   width 1..15            a glyph's columns
 *   +5   height 1..14           its rows (the big line of the main screen is 14)
 *   +6   first character        uint16, little endian: 0x20
 *   +8   count                  uint16, little endian: 64 (0x20..0x5F, as the built-in font)
 *   +10  bytes per column       ceil(height / 8): 1 or 2
 *   +11  three zero bytes
 *   +14  name 16 bytes          ASCII 0x20..0x7E, zero padded
 *   +30  CRC16/XMODEM           of the 30 bytes before it and all the glyphs, little endian
 *
 * The glyphs follow, 64 one after the other, each width columns of bpc bytes. Bit 0 of the first byte of a column is
 * the top row, bit 7 is row 8, bit 0 of the second byte is row 9: the built-in gFont5x7's orientation. width * bpc *
 * 64 + 32 is at most 1952 of the 2048 bytes. A slot whose magic, size, CRC or name is wrong has no font.
 *
 * Only lowercase is different from the built-in font: it is drawn as uppercase, and a character outside 0x20..0x5F
 * is '?'. A glyph's width is its whole cell, with no column of background between glyphs.
 *
 * A slot can also be the SYSTEM font: every string drawn through UI_PrintString (ui/helper.c), in place of gFont5x7.
 * The built-in cell is 6 columns by 8 rows (5 + 1 spacing, 8 rows) and every screen's layout assumes it, so a system
 * font is at most 6 x 8. Its glyph sits in the top left of the cell and the rest of the cell is background, each font
 * pixel scaled as the built-in one is. The theme record keeps the two choices apart (ui/theme.c: the NAME font and
 * the SYSTEM font, the same slot may be both).
 */
#ifndef UI_USERFONT_H
#define UI_USERFONT_H

#include <stdbool.h>
#include <stdint.h>

#define UFONT_SLOTS     2u
#define UFONT_SLOT_SIZE 2048u
#define UFONT_HEADER    32u
#define UFONT_FIRST     0x20
#define UFONT_COUNT     64
#define UFONT_NAME_LEN  16

/* A system font's largest cell: the built-in font's 6 x 8 (ui/font.h draws 5 columns in 6). */
#define UFONT_SYS_W     6u
#define UFONT_SYS_H     8u

/* A slot's font: its name (zero terminated, 17 bytes), width and height. False for an empty slot, an empty name,
 * and a slot number other than 1 and 2. */
bool    UFONT_SlotInfo(unsigned slot, char name[17], uint8_t *w, uint8_t *h);

/* At power-on, after THEME_Init: the active slot's header, kept in a static (the header only; the glyphs are read
 * from the flash as they are drawn). */
void    UFONT_Init(void);
/* The active slot's header again, after it changed in the flash (THEME_FontSet, the remote link's font upload). */
bool    UFONT_Reload(void);

/* The SYSTEM font (THEME_SysFontGet): its 64 glyphs are read from the flash once, w bytes a glyph (the height is at
 * most 8, so a column is one byte), into 6 * 64 = 384 bytes of .bss, and UI_PrintString draws them without reading
 * the flash again. A slot that is empty or larger than 6 x 8 is no system font. */
void    UFONT_SysInit(void);            /* at power-on, after THEME_Init */
bool    UFONT_SysReload(void);          /* after the record or a slot changed; false when there is no system font */
bool    UFONT_SysReady(void);           /* a system font is loaded */
uint8_t UFONT_SysWidth(void);           /* its columns, 0 when there is none */
uint8_t UFONT_SysHeight(void);          /* its rows */

/* A character's glyph (its width bytes, bit 0 of a column the top row), with its width and height, or NULL when
 * there is no system font. Lowercase is uppercase and anything outside 0x20..0x5F is '?', as the built-in font. */
const uint8_t *UFONT_SysGlyph(unsigned c, uint8_t *w, uint8_t *h);

bool    UFONT_Ready(void);              /* the active slot has a font */
uint8_t UFONT_Width(void);              /* one glyph's columns, 0 when there is no font */
uint8_t UFONT_Height(void);             /* its rows */

/* Draws the string at (x, y) and returns the x after it. At most max_chars characters, and nothing that would go
 * past the LCD. MON_Char sees the characters, as with UI_PrintString. */
uint8_t UFONT_Print(const char *s, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg, uint8_t max_chars);

/* Draw a pixel window of a NAME font, clipping either edge of a glyph. No font-sized RAM cache. */
uint8_t UFONT_PrintWindow(const char *s, uint8_t x, uint8_t y, uint8_t width, unsigned offset,
                          uint16_t fg, uint16_t bg);
/* Changes whenever the active font is reloaded, even when its dimensions stay the same. */
uint8_t UFONT_Revision(void);

#endif
