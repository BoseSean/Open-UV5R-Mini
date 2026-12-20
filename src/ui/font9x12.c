/* Original UI+ glyphs and a reusable optional system text renderer. */
#include "ui/font9x12.h"
#include "driver/st7735s.h"
#include "app/monitor.h"
#include "ui/font9x12.inc"

void UI_PrintWindow9x12(const char *str, uint8_t x, uint8_t y, uint8_t width, unsigned offset,
                      uint16_t fg, uint16_t bg)
{
	if (!width || x >= LCD_WIDTH || y + UI_FONT9X12_HEIGHT > LCD_HEIGHT)
		return;
	if (x + width > LCD_WIDTH)
		width = LCD_WIDTH - x;
	unsigned len = 0;
	while (str[len]) len++;
#if MON_ENABLE
	MON_Clear(x, y, width, UI_FONT9X12_HEIGHT);
	/* Only complete glyphs belong in the monitor's coarser text shadow. */
	for (unsigned i = (offset + 8u) / 9u; i < len && (i + 1u) * 9u <= offset + width; i++)
		MON_Char(str[i], x + i * 9u - offset, y, 1);
#endif
	ST7735S_SetWindow(x, y, width, UI_FONT9X12_HEIGHT);
	for (unsigned row = 0; row < UI_FONT9X12_HEIGHT; row++)
		for (unsigned col = 0; col < width; col++) {
			unsigned pos = offset + col, cell = pos / 9u, bit = pos % 9u;
			unsigned char c = cell < len ? (unsigned char)str[cell] : ' ';
			if (c >= 'a' && c <= 'z') c -= 'a' - 'A';
			if (c < 0x20 || c > 0x5f) c = '?';
			ST7735S_PushPixel(row < 11u && bit < 8u && (font9x12[c - 0x20][row] & (0x80u >> bit)) ? fg : bg);
		}
	ST7735S_End();
}
