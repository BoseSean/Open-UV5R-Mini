/* Optional UI+ supporting text: five ink rows, with one spacing row/column. */
#ifndef UI_FONT6X6_H
#define UI_FONT6X6_H
#include <stdint.h>
#define UI_FONT6X6_WIDTH 6u
#define UI_FONT6X6_HEIGHT 6u
/* Same character coverage and opaque/whole-cell clipping as UI_PrintString9x12. */
uint8_t UI_PrintString6x6(const char *str, uint8_t x, uint8_t y, uint16_t fg, uint16_t bg);
/* Optional filled rounded badge: width = 6 * characters + 3, height = 7.
 * fg is the text, fill the badge, around the four rounded corner pixels.
 * Returns the right edge (no gap); empty or non-fitting labels draw nothing and return x. */
uint8_t UI_PrintBadge6x6(const char *str, uint8_t x, uint8_t y, uint16_t fg, uint16_t fill, uint16_t around);
#endif
