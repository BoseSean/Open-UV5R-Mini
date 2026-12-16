/* Open-UV5R-Mini: the screen's backlight (PB7), full or dimmed. Dimmed, Timer 0's interrupt switches the pin (software
 * PWM). Full and off stop the timer, so at 100 % nothing runs. The system only: the core's screen is always full. */
#ifndef DRIVER_BACKLIGHT_H
#define DRIVER_BACKLIGHT_H

#include <stdbool.h>
#include <stdint.h>

#define BACKLIGHT_LEVELS 4
extern uint8_t gBacklightLevel;          /* 0 = 100 %, 1 = 50 %, 2 = 25 %, 3 = 10 % */

void BACKLIGHT_Set(bool on);
/* Call every tick: applies a changed level, and takes the interrupt back after the FM radio or Bluetooth, which turn
 * every interrupt off when they start (IRQ_Init). */
void BACKLIGHT_Refresh(void);

#endif
