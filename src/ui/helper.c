/* Open-UV5R-Mini: text drawing. */
#include "ui/helper.h"
#include "driver/gpio.h"
#include "driver/st7735s.h"
#include "board.h"
#include "ui/font.h"
#if !CORE_BUILD
#include "ui/userfont.h"          /* the system font: the core image has the built-in one only */
#if UI_FONT_CJK
#include "ui/font_cjk.h"
#endif
#endif
#include "app/monitor.h"

static void draw_char(char c, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg, uint8_t scale)
{
	if (c >= 'a' && c <= 'z')
		c -= 'a' - 'A';
	if (c < FONT_FIRST || c > FONT_LAST)
		c = '?';
#if !CORE_BUILD
	uint8_t  sw, sh;
	const uint8_t *sg = UFONT_SysGlyph(c, &sw, &sh);   /* a slot used as the system font, if any */
#endif
	const uint8_t *glyph = gFont5x7[c - FONT_FIRST];
#if MON_ENABLE
	MON_Char(c, x, y, scale);            /* what the screen says, for the PC (!screen) */
#endif

#if !CORE_BUILD
	/* The system font puts its glyph in the top left of the same 6 x 8 cell: the columns and rows it does not cover
	 * are background, and each of its pixels is scale x scale, as the built-in font's are. */
	if (sg) {
		ST7735S_SetWindow(x, y, 6 * scale, 8 * scale);
		for (uint8_t row = 0; row < 8 * scale; row++) {
			for (uint8_t col = 0; col < 6 * scale; col++) {
				uint8_t gc = col / scale, gr = row / scale;
				int on = gc < sw && gr < sh && (sg[gc] >> gr) & 1;
				ST7735S_PushPixel(on ? fg : bg);
			}
		}
		ST7735S_End();
		return;
	}
#endif

	/* 6 columns (5 + 1 spacing) by 8 rows, row-major as the panel expects */
	ST7735S_SetWindow(x, y, 6 * scale, 8 * scale);
	for (uint8_t row = 0; row < 8 * scale; row++) {
		for (uint8_t col = 0; col < 6 * scale; col++) {
			uint8_t gc = col / scale, gr = row / scale;
			int on = gc < 5 && (glyph[gc] >> gr) & 1;
			ST7735S_PushPixel(on ? fg : bg);
		}
	}
	ST7735S_End();
}

#if !CORE_BUILD && UI_FONT_CJK
static void draw_cjk(uint16_t cp, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg, uint8_t scale)
{
	uint8_t w = (uint8_t)(FONT_CJK_ADV * scale), h = (uint8_t)(FONT_CJK_H * scale);
	uint8_t y0 = y >= scale ? (uint8_t)(y - scale) : 0u;
	const uint16_t *rows = FONT_CjkGlyph(cp);

	if ((unsigned)y0 + h > LCD_HEIGHT)
		y0 = (uint8_t)(LCD_HEIGHT - h);
	if ((unsigned)x + w > LCD_WIDTH)
		return;
#if MON_ENABLE
	MON_Char('#', x, y, scale);
	MON_Char('#', (uint8_t)(x + 6u * scale), y, scale);
#endif
	ST7735S_SetWindow(x, y0, w, h);
	if (!rows) {
		const uint8_t *q = gFont5x7['?' - FONT_FIRST];
		for (uint8_t row = 0; row < h; row++) {
			int gr = (int)(row / scale) - 1;
			for (uint8_t col = 0; col < w; col++) {
				uint8_t gc = col / scale;
				int on = gc < 5u && gr >= 0 && gr < 8 && ((q[gc] >> gr) & 1);
				ST7735S_PushPixel(on ? fg : bg);
			}
		}
	} else {
		for (uint8_t row = 0; row < h; row++) {
			uint16_t mask = rows[row / scale];
			for (uint8_t col = 0; col < w; col++) {
				uint8_t gc = col / scale;
				int on = gc < FONT_CJK_W && ((mask >> (FONT_CJK_W - 1u - gc)) & 1u);
				ST7735S_PushPixel(on ? fg : bg);
			}
		}
	}
	ST7735S_End();
}

static void draw_char_padded10(char c, uint8_t x, uint8_t y, uint8_t y0, uint16_t fg, uint16_t bg)
{
	uint8_t sw, sh;
	const uint8_t *sg;
	const uint8_t *glyph;

	if (c >= 'a' && c <= 'z')
		c -= 'a' - 'A';
	if (c < FONT_FIRST || c > FONT_LAST)
		c = '?';
	sg = UFONT_SysGlyph(c, &sw, &sh);
	glyph = gFont5x7[c - FONT_FIRST];
#if MON_ENABLE
	MON_Char(c, x, y, 1);
#endif
	ST7735S_SetWindow(x, y0, 6, FONT_CJK_H);
	for (uint8_t row = 0; row < FONT_CJK_H; row++) {
		int gy = (int)y0 + row - (int)y;
		for (uint8_t col = 0; col < 6; col++) {
			int on = 0;
			if (gy >= 0 && gy < 8) {
				if (sg)
					on = col < sw && gy < sh && ((sg[col] >> gy) & 1);
				else
					on = col < 5 && ((glyph[col] >> gy) & 1);
			}
			ST7735S_PushPixel(on ? fg : bg);
		}
	}
	ST7735S_End();
}
#endif

uint8_t UI_PrintString(const char *str, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg, uint8_t scale)
{
#if !CORE_BUILD && UI_FONT_CJK
	while (*str) {
		uint16_t cp = UI_Utf8Next(&str);
		uint8_t adv = (uint8_t)((cp < 0x80u ? 6u : FONT_CJK_ADV) * scale);

		if ((unsigned)x + adv > LCD_WIDTH)
			break;
		if (cp < 0x80u)
			draw_char((char)cp, x, y, fg, bg, scale);
		else
			draw_cjk(cp, x, y, fg, bg, scale);
		x = (uint8_t)(x + adv);
	}
#else
	while (*str && x + 6 * scale <= LCD_WIDTH) {
		draw_char(*str++, x, y, fg, bg, scale);
		x += 6 * scale;
	}
#endif
	return x;
}

void UI_DrawIcon(const Icon_t *icon, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg)
{
	uint8_t stride = (uint8_t)((icon->w + 7u) / 8u);

	if (x + icon->w > LCD_WIDTH || y + icon->h > LCD_HEIGHT)
		return;
	ST7735S_SetWindow(x, y, icon->w, icon->h);
	for (uint8_t row = 0; row < icon->h; row++)
		for (uint8_t col = 0; col < icon->w; col++)
			ST7735S_PushPixel((icon->bits[row * stride + col / 8u] >> (7u - col % 8u)) & 1u ? fg : bg);
	ST7735S_End();
}

uint8_t UI_PrintPadded(const char *str, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg, uint8_t width)
{
#if !CORE_BUILD && UI_FONT_CJK
	uint8_t y0 = y >= 1u ? (uint8_t)(y - 1u) : 0u;
	uint8_t cx = x, cols = 0;

	if ((unsigned)y0 + FONT_CJK_H > LCD_HEIGHT)
		y0 = (uint8_t)(LCD_HEIGHT - FONT_CJK_H);
	while (str && *str) {
		uint16_t cp = UI_Utf8Next(&str);
		uint8_t cw = cp < 0x80u ? 1u : 2u;
		uint8_t adv = (uint8_t)(cw * 6u);

		if (cols + cw > width || (unsigned)cx + adv > LCD_WIDTH)
			break;
		if (cp < 0x80u)
			draw_char_padded10((char)cp, cx, y, y0, fg, bg);
		else
			draw_cjk(cp, cx, y, fg, bg, 1);
		cx = (uint8_t)(cx + adv);
		cols = (uint8_t)(cols + cw);
	}
	if (cols < width && cx < LCD_WIDTH) {
		unsigned rem = (unsigned)(width - cols) * 6u;
		if ((unsigned)cx + rem > LCD_WIDTH)
			rem = LCD_WIDTH - cx;
		if (rem) {
			ST7735S_FillRect(cx, y0, (uint8_t)rem, FONT_CJK_H, bg);
#if MON_ENABLE
			MON_Clear(cx, y0, (uint8_t)rem, FONT_CJK_H);
#endif
			cx = (uint8_t)(cx + rem);
		}
	}
	return cx;
#else
	char p[22];
	uint8_t i = 0;

	for (; i < width && i < sizeof p - 1 && str[i]; i++)
		p[i] = str[i];
	for (; i < width && i < sizeof p - 1; i++)
		p[i] = ' ';
	p[i] = 0;
	return UI_PrintString(p, x, y, fg, bg, 1);
#endif
}

char *UI_FormatDec(char *buf, uint32_t value, uint8_t digits)
{
	buf[digits] = 0;
	while (digits--) {
		buf[digits] = '0' + value % 10;
		value /= 10;
	}
	return buf;
}

char *UI_FormatHex(char *buf, uint32_t value, uint8_t digits)
{
	buf[digits] = 0;
	while (digits--) {
		buf[digits] = "0123456789ABCDEF"[value & 15];
		value >>= 4;
	}
	return buf;
}
