/* Open-UV5R-Mini: the lights an app may drive (app/light.h). */
#include "app/light.h"
#include "driver/io.h"
#include "driver/backlight.h"

void LIGHT_Flashlight(bool on) { IO_Lamp(on); }

void LIGHT_Backlight(bool on) { BACKLIGHT_Set(on); }

void LIGHT_Led(bool red, bool green)
{
	IO_LedTx(red);
	IO_LedRx(green);
}

/* Leave, eviction, a call, sleep or the power switch: nothing an app set stays on. The backlight goes back to the
 * state the core's own timer has (on if it was on), not always on: an app cannot make it stay lit past that timer. */
void LIGHT_Reset(bool backlight)
{
	IO_Lamp(false);
	IO_LedTx(false);
	IO_LedRx(false);
	BACKLIGHT_Set(backlight);
}
