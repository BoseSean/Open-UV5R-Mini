#!/usr/bin/env python3
"""The external flash's write limits (src/driver/extflash.c), compiled for the PC and asked for every sector.

    python tests/extflash_fence_host.py

The calibration at 0xF000 exists nowhere else, so it must be refused. Also: nothing but the two drivers selects the
chip, and every file of the core is in .github/protected-paths.txt.
"""
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, '.github'))
import guard  # noqa: E402

# what may be written: channels and settings, the theme, the zone table, the power-on picture, the channel-name
# fonts, UI+ name extensions, a waiting update, the apps
ALLOWED = [(0x000000, 0x00B000), (0x00B000, 0x00C000), (0x00C000, 0x00D000), (0x0BE000, 0x0C0000), (0x0C0000, 0x0C8000), (0x0C8000, 0x0C9000), (0x0C9000, 0x100000), (0x100000, 0x200000)]

GPIO_H = '''#include <stdbool.h>
#include <stdint.h>
static inline void GPIO_SetBit(uint8_t p) { (void)p; }
static inline void GPIO_ClearBit(uint8_t p) { (void)p; }
static inline bool GPIO_CheckBit(uint8_t p) { (void)p; return false; }
static inline void GPIO_Write(uint8_t p, bool on) { (void)p; (void)on; }
void GPIO_ConfigOutput(uint8_t p, bool on);
void GPIO_ConfigInput(uint8_t p, bool up);
'''
BOARD_H = '''#define PIN_LCD_CS 1
#define PIN_LCD_SCK 2
#define PIN_LCD_MOSI 3
#define PIN_XF_CS 4
#define PIN_XF_MISO 5
'''
MAIN_C = r'''
#include <stdio.h>
#include <stdbool.h>
#include <stdint.h>
#include "driver/extflash.h"
/* a bus with no chip on it: a request that passes the limits stops at the wrong ID, with nothing sent */
bool SPI1_Ok(void) { return true; }
void SPI1_Put(uint8_t b) { (void)b; }
uint8_t SPI1_Get(void) { return 0; }
void SPI1_Wait(void) {}
void GPIO_ConfigOutput(uint8_t p, bool on) { (void)p; (void)on; }
void GPIO_ConfigInput(uint8_t p, bool up) { (void)p; (void)up; }

static void ask(char what, uint32_t a, uint32_t n)
{
	static const uint8_t b[1];
	if (what == 'e') EXTFLASH_Erase4K(a); else EXTFLASH_Program(a, b, n);
	printf("%c %u %u %d\n", what, (unsigned)a, (unsigned)n, EXTFLASH_LastError() != EXTFLASH_ERR_FENCE);
}

int main(void)
{
	static const uint32_t edge[] = { 0, 0xB000, 0xC000, 0xD000, 0xF000, 0x10000, 0xBE000, 0xC0000, 0xC8000, 0xC9000, 0x100000, 0x200000 };
	static const uint32_t len[] = { 1, 2, 16, 0x1000, 0x10000, 0x200000, 0xFFFFFFFFu };
	for (uint32_t a = 0; a < 0x1000000u; a += 0x1000u) ask('e', a, 0x1000);
	ask('e', 0xFFFFF000u, 0x1000);
	for (unsigned i = 0; i < sizeof edge / sizeof *edge; i++)
		for (int d = -2; d <= 1; d++)
			for (unsigned j = 0; j < sizeof len / sizeof *len; j++)
				if (edge[i] || d >= 0) ask('p', edge[i] + (uint32_t)d, len[j]);
	for (uint32_t a = 0xF000; a < 0x10000; a += 0x100) ask('p', a, 0x100);
	return 0;
}
'''

fails = 0


def check(cond, what):
    global fails
    print('%-60s %s' % (what, 'ok' if cond else 'FAIL'))
    fails += not cond


def main():
    tmp = os.path.join(ROOT, 'build', 'tmp', 'xfence')
    os.makedirs(os.path.join(tmp, 'driver'), exist_ok=True)
    for name, text in (('driver/gpio.h', GPIO_H), ('board.h', BOARD_H), ('main.c', MAIN_C)):
        with open(os.path.join(tmp, name), 'w', newline='\n') as f:
            f.write(text)
    exe = os.path.join(tmp, 'fence.exe')
    for enabled in (0, 1):
        subprocess.run(['gcc', '-std=c11', '-DCHANNEL_NAMES16=%d' % enabled, '-Wall', '-I', tmp, '-I', os.path.join(ROOT, 'src'), '-o', exe,
                        os.path.join(tmp, 'main.c'), os.path.join(ROOT, 'src', 'driver', 'extflash.c')], check=True)
        out = subprocess.run([exe], capture_output=True, text=True, check=True).stdout.split('\n')

        wrong, calib, n = [], [], 0
        for line in filter(None, out):
            what, a, length, passed = line.split()
            a, length, passed = int(a), int(length), passed == '1'
            want = any(lo <= a and a + length <= hi for lo, hi in ALLOWED if enabled or lo != 0x0BE000)
            n += 1
            if passed and a < 0x10000 and a + length > 0xF000:
                calib.append(line)
            if passed != want:
                wrong.append(line)
        check(not calib, 'the calibration (0xF000-0xFFFF) is never written')
        check(n > 4000 and not wrong, 'only the allowed areas pass (%d requests)%s' % (n, ': ' + wrong[0] if wrong else ''))

    users = set()
    for d, _, files in os.walk(os.path.join(ROOT, 'src')):
        for f in files:
            if f.endswith(('.c', '.h', '.S')):
                with open(os.path.join(d, f), encoding='utf-8', errors='replace') as h:
                    if 'PIN_XF_CS' in h.read():
                        users.add(os.path.relpath(os.path.join(d, f), ROOT).replace(os.sep, '/'))
    check(users <= {'src/board.h', 'src/driver/extflash.c', 'src/driver/spi1.c'},
          'only the two drivers select the external flash: ' + ', '.join(sorted(users)))

    with open(os.path.join(ROOT, 'Makefile'), encoding='utf-8') as f:
        make = f.read().replace('\r\n', '\n').replace('\\\n', ' ')
    core = [w for ln in re.findall(r'^CORE_(?:SRC|ASM) := (.*)$', make, re.M) for w in ln.split()]
    missing = [f for f in core if not guard.protected(f, guard.paths())]
    check(len(core) > 10 and not missing, 'every file of the core is protected %s' % ' '.join(missing))
    print('ALL OK' if not fails else '%d FAILED' % fails)
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
