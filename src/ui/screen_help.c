/* Open-UV5R-Mini: the key help as a table (ui/screen_help.h). */
#include <stdbool.h>
#include "ui/screen_help.h"
#include "driver/st7735s.h"
#include "ui/helper.h"
#include "ui/i18n.h"
#include "ui/status.h"
#include "ui/theme.h"

#define KEY_COLS  9u                /* characters of the keys column */
#define ACT_COLS  11u               /* ... and of what they do */
#define NOTE_COLS 20u
#define ACT_X     60u
#define ROW_Y     13u
#define ROW_H     11u

static const char *const KEY_WORDS[] = { "MENU", "EXIT", "UP", "DN", "DOWN", "UP/DN", "UP/DOWN", "LAMP", "PTT", "HOLD",
                                         "TAP", "F", "A/B", "V/M", "X2"
#if UI_FONT_CJK
                                         , "\351\225\277\346\214\211", "\345\217\214\346\214\211"
#endif
                                       };

static bool is_digit(char c) { return c >= '0' && c <= '9'; }

/* is s[0..n) the name of a key */
static bool key_word(const char *s, unsigned n)
{
	if (n == 1u && (is_digit(s[0]) || s[0] == '*' || s[0] == '#' || s[0] == '='))
		return true;
	if (n == 3u && is_digit(s[0]) && s[1] == '-' && is_digit(s[2]))
		return true;
	for (unsigned i = 0; i < sizeof KEY_WORDS / sizeof *KEY_WORDS; i++) {
		const char *w = KEY_WORDS[i];
		unsigned k = 0;

		while (k < n && w[k] && w[k] == s[k])
			k++;
		if (k == n && !w[k])
			return true;
	}
	return false;
}

/* How much of the line s[0..n) is key names (to the end of the last one). 0: a note. Two spaces or more after a key
 * name end the keys: what follows is the action even if it begins like one ("1 7     SCAN STEP", "#  F ON/OFF"). */
static unsigned keys_in(const char *s, unsigned n)
{
	unsigned i = 0, end = 0;

	while (i < n) {
		unsigned j = i;

		while (j < n && s[j] != ' ')
			j++;
		if (!key_word(s + i, j - i))
			break;
		end = j;
		for (i = j; i < n && s[i] == ' ';)
			i++;
		if (i - j >= 2u)
			break;
	}
	return end;
}

/* The next row's worth of s[*at..n), at most `cols` columns, split at a space where there is one. */
static unsigned take(const char *s, unsigned n, unsigned *at, unsigned cols, char *out)
{
	unsigned i = *at, len;

	while (i < n && s[i] == ' ')
		i++;
#if !CORE_BUILD && UI_FONT_CJK
	{
		unsigned pos = i, c = 0, sp = 0, fit = i;

		while (pos < n) {
			const char *p = s + pos;
			uint16_t cp = UI_Utf8Next(&p);
			unsigned step = (unsigned)(p - (s + pos));
			unsigned cw = cp < 0x80u ? 1u : 2u;

			if (pos + step > n)
				step = n - pos;
			if (c + cw > cols && pos > i)
				break;
			if (cp == ' ')
				sp = pos;
			pos += step;
			c += cw;
			fit = pos;
		}
		if (pos < n && sp > i)
			len = sp - i;
		else
			len = fit - i;
	}
#else
	{
		unsigned cut;
		len = n - i;
		if (len > cols) {
			for (cut = cols; cut && s[i + cut] != ' ';)
				cut--;
			len = cut ? cut : cols;
		}
	}
#endif
	*at = i + len;
	while (len && s[i + len - 1u] == ' ')
		len--;
	for (unsigned k = 0; k < len; k++)
		out[k] = s[i + k];
	out[len] = 0;
	return len;
}

static bool left(const char *s, unsigned n, unsigned at)
{
	while (at < n)
		if (s[at++] != ' ')
			return true;
	return false;
}

static void table(const char *p, unsigned top, unsigned *row)
{
	bool note = true;               /* what an indented line continues */

	while (p && *p) {
		unsigned n = 0, k, kat = 0, aat = 0;
		bool first = true, indented = *p == ' ';

		while (p[n] && p[n] != '\n')
			n++;
		k = indented ? 0u : keys_in(p, n);
		if (!indented)
			note = !k;
		const char *act = p + k;
		unsigned an = n - k;
		/* a line of key names alone ("TAP", "SCAN") is a heading */
		bool head = k && !left(act, an, 0);

		if (head)
			note = true;
		while (n && (first || left(p, k, kat) || left(act, an, aat))) {
			bool on = *row >= top && *row < top + UI_HELP_ROWS;
			uint8_t y = (uint8_t)(ROW_Y + (*row - top) * ROW_H);
#if !CORE_BUILD && UI_FONT_CJK
			char b[NOTE_COLS * 3u + 1u];
#else
			char b[NOTE_COLS + 1u];
#endif

			if (note) {
				take(p, n, &aat, NOTE_COLS, b);
				if (on)
					UI_PrintString(b, 2, (uint8_t)(y + 2), COLOR_DIM, COLOR_BG, 1);
			} else {
				bool key = take(p, k, &kat, KEY_COLS, b) != 0;

				if (on) {
					if (first)
						ST7735S_FillRect(0, y, 124, 1, COLOR_FAINT);
					if (key)
						UI_PrintString(b, 2, (uint8_t)(y + 2), COLOR_INFO, COLOR_BG, 1);
					ST7735S_FillRect(ACT_X - 3, y, 1, ROW_H, COLOR_FAINT);
				}
				take(act, an, &aat, ACT_COLS, b);
				if (on)
					UI_PrintString(b, ACT_X, (uint8_t)(y + 2), COLOR_TEXT, COLOR_BG, 1);
			}
			(*row)++;
			first = false;
		}
		p += n;
		if (*p)
			p++;
	}
}

static unsigned s_top, s_rows;

void UI_HelpBegin(const char *title, unsigned top)
{
	s_top = top;
	s_rows = 0;
	ST7735S_FillRect(0, 0, LCD_WIDTH, LCD_HEIGHT, COLOR_BG);
	UI_TitleBar(TR(S_KEYS), title);
}

void UI_HelpAdd(const char *text) { table(text, s_top, &s_rows); }

unsigned UI_HelpEnd(void)
{
	if (s_rows > UI_HELP_ROWS) {     /* where in the list this is */
		unsigned all = UI_HELP_ROWS * ROW_H, h = all * UI_HELP_ROWS / s_rows;

		ST7735S_FillRect(126, ROW_Y, 2, (uint8_t)all, COLOR_FAINT);
		ST7735S_FillRect(126, (uint8_t)(ROW_Y + all * s_top / s_rows), 2, (uint8_t)h, COLOR_ACCENT);
	}
	UI_PrintString(s_rows > UI_HELP_ROWS ? TR(S_HELP_MORE) : TR(S_EXIT_BACK), 2, 118, COLOR_DIM, COLOR_BG, 1);
	return s_rows;
}
