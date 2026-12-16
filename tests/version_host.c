/* Host test of VERSION_Radio (src/app/version.c): which line ABOUT shows for the radio's stock base.
 *
 * version.c is compiled in this file, with the flash window (MAP_XIP) and the kind of radio replaced by variables, so
 * each case sets the app.bin length word the radio would hold at its mapped flash + 0x28, and FLASH_Read gives the
 * per-radio record the hardware version comes from.
 *
 *   python tests/version_host.py
 */
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "module/map.h"
#include "variant.h"
#undef MAP_XIP
static uintptr_t g_xip;
#define MAP_XIP g_xip
static uint32_t g_kind_var;
#define gVariantKind g_kind_var   /* after variant.h, so its declaration stays */
#define FW_BUILD "test"

#include "app/version.c"

const Variant_t gVariant = { "NRFB V0.04 HW V1.7", 0, 0, 0, 0 };

static uint8_t g_rec[8];
static uint32_t g_rec_at;

uint32_t FLASH_Read(uint32_t addr, uint8_t *buf, uint32_t len)
{
	g_rec_at = addr;
	memcpy(buf, g_rec, len);
	return FLASH_OK;
}

static int fails;

static void check(const char *what, const char *got, const char *want)
{
	int ok = strcmp(got, want) == 0;
	printf("%s %s: %s\n", ok ? "ok  " : "FAIL", what, got);
	if (!ok)
		fails++;
}

static const uint8_t V17[8] = { 0x24, 0x00, 0x30, 0x20, 0x07, 0x01, 0x00, 0x00 };
static const uint8_t V17_B6[8] = { 0x24, 0x00, 0x30, 0x20, 0x07, 0x01, 0x5A, 0x00 };
static const uint8_t V10[8] = { 0xA4, 0x00, 0x30, 0x20, 0x04, 0x01, 0x00, 0x00 };
static const uint8_t BLANK[8] = { 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF };

static void radio(const char *what, uint32_t kind, uint32_t len, const uint8_t *rec, const char *want)
{
	static uint32_t dir[16];
	memset(dir, 0, sizeof dir);
	dir[0x28 / 4] = len;
	g_xip = (uintptr_t)dir;
	g_kind_var = kind;
	memcpy(g_rec, rec, 8);
	check(what, VERSION_Radio(), want);
}

int main(void)
{
	radio("NRF, V0.27, V1.7", SYS_KIND_NRF, 0x77AC8u, V17, "NRF V0.27 HW V1.7");
	radio("NRF, V0.27, V1.0", SYS_KIND_NRF, 0x77AC8u, V10, "NRF V0.27 HW V1.0");
	radio("NRF, V0.26, V1.0", SYS_KIND_NRF, 0x77A48u, V10, "NRF V0.26 HW V1.0");
	radio("NRF, record blank", SYS_KIND_NRF, 0x77AC8u, BLANK, "NRF V0.27");
	radio("NRFB, V0.04", SYS_KIND_NRFB, 0x77D1Cu, V17, "NRFB V0.04 HW V1.7");
	radio("NRFB, V0.05, byte 6 differs", SYS_KIND_NRFB, 0x77D4Cu, V17_B6, "NRFB V0.05 HW V1.7");
	radio("NRFB, length erased", SYS_KIND_NRFB, 0xFFFFFFFFu, V17, "NRFB V0.04 HW V1.7");
	check("NRFB reads its own record", g_rec_at == 0x94FE0u ? "yes" : "no", "yes");

	printf(fails ? "%d FAILED\n" : "ALL OK\n", fails);
	return fails ? 1 : 0;
}
