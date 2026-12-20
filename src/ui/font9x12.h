/* UI+ optional original font: 9x12 cells, including right and bottom spacing. */
#ifndef UI_FONT9X12_H
#define UI_FONT9X12_H
#include <stdint.h>

#define UI_FONT9X12_WIDTH 9u
#define UI_FONT9X12_HEIGHT 12u

/* Opaque pixel window, including partial edge glyphs and blank space past the text.
 * ASCII 0x20..0x5f; lowercase folded to uppercase, other bytes drawn as question marks. */
void UI_PrintWindow9x12(const char *str, uint8_t x, uint8_t y, uint8_t width, unsigned offset,
                      uint16_t fg, uint16_t bg);
#endif
