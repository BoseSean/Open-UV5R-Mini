/* Open-UV5R-Mini: text and icon drawing. */
#ifndef UI_HELPER_H
#define UI_HELPER_H

#include <stdbool.h>
#include <stdint.h>
#include "ui/i18n.h"
#include "ui/icons.h"

/* Decode one UTF-8 codepoint from *p and advance *p; malformed or >U+FFFF sequences return '?'. */
static inline uint16_t UI_Utf8Next(const char **p)
{
#if !CORE_BUILD && UI_FONT_CJK
	const uint8_t *s = (const uint8_t *)*p;
	uint8_t c = s[0];

	if (c < 0x80u) {
		*p = (const char *)(s + 1);
		return c;
	}
	if ((c & 0xE0u) == 0xC0u && (s[1] & 0xC0u) == 0x80u) {
		uint16_t cp = (uint16_t)(((uint16_t)(c & 0x1Fu) << 6) | (s[1] & 0x3Fu));
		*p = (const char *)(s + 2);
		return cp >= 0x80u ? cp : '?';
	}
	if ((c & 0xF0u) == 0xE0u && (s[1] & 0xC0u) == 0x80u && (s[2] & 0xC0u) == 0x80u) {
		uint16_t cp = (uint16_t)(((uint16_t)(c & 0x0Fu) << 12) | ((uint16_t)(s[1] & 0x3Fu) << 6) | (s[2] & 0x3Fu));
		*p = (const char *)(s + 3);
		return cp >= 0x800u ? cp : '?';
	}
	if ((c & 0xF8u) == 0xF0u && (s[1] & 0xC0u) == 0x80u && (s[2] & 0xC0u) == 0x80u && (s[3] & 0xC0u) == 0x80u) {
		*p = (const char *)(s + 4);
		return '?';
	}
	*p = (const char *)(s + 1);
	return '?';
#else
	const uint8_t *s = (const uint8_t *)*p;
	*p = (const char *)(s + 1);
	return s[0];
#endif
}

/* Display width in 6px columns (ASCII = 1, wide/non-ASCII = 2 when CJK is enabled). */
static inline unsigned UI_TextCols(const char *s)
{
	unsigned n = 0;

	if (!s)
		return 0;
#if !CORE_BUILD && UI_FONT_CJK
	while (*s)
		n += UI_Utf8Next(&s) < 0x80u ? 1u : 2u;
#else
	while (s[n])
		n++;
#endif
	return n;
}

static inline bool UI_HasWide(const char *s)
{
#if !CORE_BUILD && UI_FONT_CJK
	if (!s)
		return false;
	while (*s)
		if ((uint8_t)*s++ >= 0x80u)
			return true;
#else
	(void)s;
#endif
	return false;
}

/* Draw `str` at pixel (x, y), each font pixel `scale` x `scale` screen pixels; returns the next x. */
uint8_t UI_PrintString(const char *str, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg, uint8_t scale);
/* `str` at scale 1, then spaces to `width` characters, so older, longer text is covered without a clear. */
uint8_t UI_PrintPadded(const char *str, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg, uint8_t width);
/* A 1-bit icon (src/ui/icons.h, made from assets/icons/): lit pixels in fg, the rest in bg. */
void    UI_DrawIcon(const Icon_t *icon, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg);
/* Format a number as `digits` decimal digits (zero padded) or hex into buf; returns buf. */
char   *UI_FormatDec(char *buf, uint32_t value, uint8_t digits);
char   *UI_FormatHex(char *buf, uint32_t value, uint8_t digits);

#endif
