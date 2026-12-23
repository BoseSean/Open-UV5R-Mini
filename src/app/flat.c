/* Open-UV5R-Mini: the battery is empty. See flat.h. */
#include "app/flat.h"
#include "board.h"
#include "bsp/ac695n.h"
#include "driver/adc.h"
#include "driver/crash.h"
#include "driver/gpio.h"
#include "driver/irq.h"
#include "driver/keyboard.h"
#include "driver/st7735s.h"
#include "driver/backlight.h"
#include "driver/system.h"
#include "platform/jl_sdk/bt_le.h"
#include "ui/helper.h"
#include "ui/i18n.h"
#include "ui/theme.h"

#define TICK_MS  20u                     /* the clock has to be read every 24 ms */
#define LOOK_MS  2000u                   /* the battery */
#define SHOW_MS  5000u

static uint16_t millivolts(void)
{
	uint32_t sum = ADC_Sum(ADC_CH_BATTERY, 16);

	return sum == 0xFFFFFFFFu ? 0 : (uint16_t)(sum * 435u / 640u);
}

static char *put(char *o, const char *s)
{
	while (*s)
		*o++ = *s++;
	*o = 0;
	return o;
}

/* "6.04" */
static void volts(char *o, uint16_t mv)
{
	mv = (uint16_t)((mv + 5u) / 10u);
	*o++ = (char)('0' + mv / 100u % 10u);
	*o++ = '.';
	*o++ = (char)('0' + mv / 10u % 10u);
	*o++ = (char)('0' + mv % 10u);
	*o = 0;
}

static void show(uint16_t mv)
{
	char b[28];
	const char *t1 = TR(S_BATT_TITLE), *t2 = TR(S_EMPTY_TITLE);
	uint8_t x1 = UI_HasWide(t1) ? (uint8_t)((LCD_WIDTH - 12u * UI_TextCols(t1)) / 2u) : 22u;
	uint8_t x2 = UI_HasWide(t2) ? (uint8_t)((LCD_WIDTH - 12u * UI_TextCols(t2)) / 2u) : 34u;

	ST7735S_FillRect(0, 0, LCD_WIDTH, LCD_HEIGHT, COLOR_BG);
	UI_PrintString(t1, x1, 24, COLOR_TX, COLOR_BG, 2);
	UI_PrintString(t2, x2, 44, COLOR_TX, COLOR_BG, 2);
	volts(put(b, TR(S_NOW_PREFIX)), mv);
	UI_PrintString(b, 22, 72, COLOR_TEXT, COLOR_BG, 1);
	volts(put(b, TR(S_ON_FROM_PREFIX)), FLAT_BACK_MV);
	UI_PrintString(b, 22, 84, COLOR_TEXT, COLOR_BG, 1);
	UI_PrintString(TR(S_CHARGE_LINE1), 2, 104, COLOR_DIM, COLOR_BG, 1);
	UI_PrintString(TR(S_CHARGE_LINE2), 2, 115, COLOR_DIM, COLOR_BG, 1);
}

void FLAT_Run(void)
{
	uint32_t t = SYSTEM_Ms(), look = t, shown = 0;
	uint16_t mv = millivolts();
	uint8_t  good = 0, off = 0;
	bool     on = false;

	CRASH_CleanOff();                    /* however this ends, it was no crash */
	GPIO_ClearBit(PIN_POWER_HOLD);       /* on another board this may switch the radio off: just as well */
	for (;;) {
		SYSTEM_WatchdogClear();
#if BT_LE_ENABLE
		gSystemRest = !on && !BTLE_IsOn();
#else
		gSystemRest = !on;
#endif
		SYSTEM_WaitUntil(t += TICK_MS);
		if ((int32_t)(SYSTEM_Ms() - t) > 100)        /* a drawing: don't catch up */
			t = SYSTEM_Ms();
		if (GPIO_CheckBit(PIN_POWER_SENSE)) {        /* high = the switch is off: the power is gone in no time */
			if (++off >= 10)
				BOARD_PowerOff();
		} else
			off = 0;
		if ((int32_t)(t - look) >= 0) {
			look = t + LOOK_MS;
			mv = millivolts();
			good = mv >= FLAT_BACK_MV ? (uint8_t)(good + 1u) : 0;
			if (good >= 5) {                     /* 10 s of it: all over again */
				GPIO_SetBit(PIN_POWER_HOLD);
				SYSTEM_DelayMs(10);
				IRQ_GlobalOff();
				P33_Write(0xA0u, 0x10u);         /* the chip's own restart (updater.c) */
				for (;;)
					;
			}
			if (on)
				show(mv);
		}
		if (KEYBOARD_Poll() != KEY_INVALID || KEYBOARD_IsPttPressed() || KEYBOARD_IsPtt2Pressed()) {
			shown = t + SHOW_MS;
			if (!on) {
				on = true;
				ST7735S_Sleep(false);
				show(mv);
				BACKLIGHT_Set(true);
			}
		} else if (on && (int32_t)(t - shown) >= 0) {
			on = false;
			BACKLIGHT_Set(false);
			ST7735S_Sleep(true);
		}
	}
}
