/* Open-UV5R-Mini: the screen's backlight. See driver/backlight.h. */
#include "driver/backlight.h"
#include "board.h"
#include "bsp/ac695n.h"
#include "driver/crash.h"
#include "driver/gpio.h"
#include "driver/irq.h"

#define T0_CON REG32(0x001E0400u)        /* as Timers 1-3 (driver/wire.c, system.c) */
#define T0_CNT REG32(0x001E0404u)
#define T0_PRD REG32(0x001E0408u)
#define IRQ_TIMER0 4
#define PERIOD (375000u / 400u)          /* 24 MHz / 64; 400 Hz, above what the eye sees */
static const uint8_t PERCENT[BACKLIGHT_LEVELS] = { 100, 50, 25, 10 };

uint8_t gBacklightLevel;

static uint32_t on_ticks(void) { return PERIOD * PERCENT[gBacklightLevel & 3u] / 100u; }

static bool lit(void)
{
	return (GPIO_PIN_TO_PORT(PIN_LCD_BACKLIGHT)->OUT & GPIO_PIN_TO_BIT(PIN_LCD_BACKLIGHT)) != 0;
}

/* The pin says which part of the period this is, so there is nothing else to keep. */
static IRQ_HANDLER void timer0_irq(void)
{
	bool on = !lit();

	GPIO_Write(PIN_LCD_BACKLIGHT, on);
	T0_PRD = on ? on_ticks() : PERIOD - on_ticks();
	T0_CON |= 1u << 14;
}

static bool running(void) { return (T0_CON & 1u) != 0; }

void BACKLIGHT_Set(bool on)
{
	if (!on || !(gBacklightLevel & 3u) || CRASH_Safe()) {
		if (running()) {
			IRQ_Free(IRQ_TIMER0);
			T0_CON = 1u << 14;
		}
		GPIO_Write(PIN_LCD_BACKLIGHT, on);
		return;
	}
	if (!IRQ_GlobalIsOn())
		IRQ_InitKeep();                  /* every interrupt off first, as driver/wire.c does */
	if (!running()) {
		GPIO_Write(PIN_LCD_BACKLIGHT, true);
		T0_CON = 1u << 14;
		T0_CNT = 0;
		T0_PRD = on_ticks();
		T0_CON = 1u << 0 | 2u << 2 | 3u << 4;
	}
	IRQ_Request(IRQ_TIMER0, 1, timer0_irq);
	IRQ_GlobalOn();
}

void BACKLIGHT_Refresh(void)
{
	if (running() || lit())
		BACKLIGHT_Set(true);
}
