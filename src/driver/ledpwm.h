/* Open-UV5R-Mini: the flashlight (PB6) and the green LED (PB9), dimmed in hardware by the SoC's motor PWM (MCPWM).
 * The system only. */
#ifndef DRIVER_LEDPWM_H
#define DRIVER_LEDPWM_H

#include <stdint.h>

#define LEDPWM_FLASH 0u                  /* PB6 */
#define LEDPWM_GREEN 1u                  /* PB9 */

/* 1-99: the channel drives the pin at that duty. 0 or 100 and up: the channel lets go, and the pin is plain GPIO
 * again. The caller sets the GPIO (an output, driver/io.c). */
void LEDPWM_Set(uint8_t which, uint8_t percent);

#endif
