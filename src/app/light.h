/* Open-UV5R-Mini: the radio's lights for the open app (app/light.c).
 *
 * The flashlight (PB6), the LCD backlight (PB7) and the red/green LEDs (PR0/PB9) belong to the core. This is the
 * app-facing table behind SYS_Feature(SYS_FEATURE_LIGHT, LIGHT_FEATURE_REV): the open app may drive them, and
 * LIGHT_Reset puts them back when it goes (leave, eviction, a call, sleep, the power switch).
 *
 * level() sets a brightness: the screen's light by Timer 0 (driver/backlight.c), the flashlight and the green LED by
 * the motor PWM (driver/ledpwm.c). The red LED (PR0) has no PWM: any level above 0 is full. A light the app has dimmed
 * stays at that level until the app changes it or closes, whatever the radio writes to it meanwhile.
 *
 * The radio drives the LEDs itself (red while transmitting, green while the squelch is open); an app that holds one
 * on is not fighting a rule, but the next RADIO_StartTx/EndTx or squelch change may write it. Set it again, and clear
 * it in leave(), as with a transmission. */
#ifndef APP_LIGHT_H
#define APP_LIGHT_H

#include <stdbool.h>
#include <stdint.h>

#define LIGHT_SCREEN     0u
#define LIGHT_FLASHLIGHT 1u
#define LIGHT_RED        2u
#define LIGHT_GREEN      3u

#define LIGHT_FEATURE_REV 2u
#define LIGHT_FEATURE_MEMBERS 4u       /* flashlight, backlight, led, level: a member added at the end raises the revision */

/* SYS_Feature(SYS_FEATURE_LIGHT, LIGHT_FEATURE_REV). Size first, then the revision; members are only added at the
 * end. The table is the open app's: a background app's tick gets the same calls, but the core may reset them. */
typedef struct {
	uint16_t size;
	uint16_t rev;
	void (*flashlight)(bool on);       /* PB6, the LAMP light: on or off */
	void (*backlight)(bool on);        /* PB7, the LCD light: on or off (level() for brightness) */
	void (*led)(bool red, bool green); /* PR0 and PB9: red and green, each on or off */
	void (*level)(uint8_t light, uint8_t percent); /* LIGHT_*, 0 off to 100 full (revision 2) */
} LightFeature_t;

/* The core's side: after an app goes (or the radio takes over), the flashlight and both LEDs are off and the
 * backlight is put back as the core had it (on if it was on), so an app cannot leave it in the other state. */
void LIGHT_Reset(bool backlight);
void LIGHT_Flashlight(bool on);
void LIGHT_Backlight(bool on);
void LIGHT_Led(bool red, bool green);
void LIGHT_Level(uint8_t light, uint8_t percent);

#endif
