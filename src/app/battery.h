/* Open-UV5R-Mini: battery voltage and level, the stock way.
 *
 * Stock sub_01E46A30: the battery value is the ADC result of channel 6 (PB3) with its two low bits dropped (8 bits);
 * the voltage screen shows value * 435 / 10000 volts (" %d.%dV"). The level compares the value with the radio's six
 * calibrated thresholds at external flash 0xF200 (Codeplug Studio calibration.md; 0xFF = blank). The first threshold
 * counts as passed at >=, the others at > (stock sub_01E46D1C).
 */
#ifndef APP_BATTERY_H
#define APP_BATTERY_H

#include <stdbool.h>
#include <stdint.h>

void    BATTERY_Set(uint16_t adc10);       /* a 10-bit ADC result of channel 6 (0xFFFF: no reading) */
uint8_t BATTERY_Raw(void);                 /* the stock 8-bit value, 0 if none */
uint8_t BATTERY_Tenths(void);              /* volts * 10 */
uint8_t BATTERY_Level(void);               /* 0..6 thresholds passed; 0xFF without calibration */
/* Below the second threshold: stock makes its battery icon blink there (levels 0 and 1; stock codes 4 and 5,
 * 0x01E4F0B6). */
bool    BATTERY_Low(void);
uint16_t BATTERY_Millivolts(void);         /* smoothed, 0 if none */
/* Whether it is being charged. No pin tells (docs/RE-NOTES.md): only the voltage does, which jumps when the charger comes or
 * goes. Once a second: 32 results of the battery's channel added up, and what draws current now as a number of the
 * caller's: two voltages are only compared when it is the same. 0: too much is going on to compare */
void    BATTERY_Watch(uint32_t sum32, uint32_t load);
void    BATTERY_Sagged(void);              /* it transmits: the voltage recovers for minutes after that */
bool    BATTERY_Charging(void);
/* The same while the radio sleeps, where nearly nothing draws current: every 100 ms with the receiver off, 16 results added up.
 * Slept: it has just gone to sleep. true: the charger has just come */
void    BATTERY_Slept(void);
bool    BATTERY_WatchSleep(uint32_t sum16);
uint8_t BATTERY_Percent(void);            /* 0..100 from the calibrated thresholds (battery.c) */
/* Full voltage starts at about 7.7 V and rises after 60 seconds above it at a steady awake load.
 * The lowest reading in that interval is kept. TX recovery and sleep do not count. app.c saves increases.
 * SetFull restores the saved eight-bit ADC value (177..202); 0 resets the default, invalid values return false. */
bool    BATTERY_SetFull(uint8_t raw);
uint8_t BATTERY_Full(void);

#endif
