/* Open-UV5R-Mini: the lights an app may drive (app/light.h). */
#include "app/light.h"
#include "driver/io.h"
#include "driver/backlight.h"
#include "driver/ledpwm.h"

void LIGHT_Flashlight(bool on)
{
	LEDPWM_Set(LEDPWM_FLASH, 0);
	IO_Lamp(on);
}

void LIGHT_Backlight(bool on) { BACKLIGHT_Set(on); }

void LIGHT_Led(bool red, bool green)
{
	IO_LedTx(red);
	LEDPWM_Set(LEDPWM_GREEN, 0);
	IO_LedRx(green);
}

void LIGHT_Level(uint8_t light, uint8_t percent)
{
	switch (light) {
	case LIGHT_SCREEN:
		BACKLIGHT_App(percent);
		break;
	case LIGHT_FLASHLIGHT:
		IO_Lamp(percent != 0u);
		LEDPWM_Set(LEDPWM_FLASH, percent);
		break;
	case LIGHT_RED:
		IO_LedTx(percent != 0u);
		break;
	case LIGHT_GREEN:
		IO_LedRx(percent != 0u);
		LEDPWM_Set(LEDPWM_GREEN, percent);
		break;
	}
}

/* Leave, eviction, a call, sleep or the power switch: nothing an app set stays on. The backlight goes back to the
 * state the core's own timer has (on if it was on), not always on: an app cannot make it stay lit past that timer. */
void LIGHT_Reset(bool backlight)
{
	LEDPWM_Set(LEDPWM_FLASH, 0);
	LEDPWM_Set(LEDPWM_GREEN, 0);
	IO_Lamp(false);
	IO_LedTx(false);
	IO_LedRx(false);
	BACKLIGHT_AppEnd();
	BACKLIGHT_Set(backlight);
}
