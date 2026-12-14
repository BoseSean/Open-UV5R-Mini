/* Host test of VERSION_Radio (src/app/version.c): which line ABOUT shows for the radio's stock base.
 *
 * version.c is compiled in this file, with the flash window (MAP_XIP) and the kind of radio replaced by variables, so
 * each case sets the app.bin length word the radio would hold at its mapped flash + 0x28. NRF must never read it: its
 * window points at address 0, so a read there stops the test.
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

static int fails;

static void check(const char *what, const char *got, const char *want)
{
	int ok = strcmp(got, want) == 0;
	printf("%s %s: %s\n", ok ? "ok  " : "FAIL", what, got);
	if (!ok)
		fails++;
}

static void nrfb_with(const char *what, uint32_t len, const char *want)
{
	static uint32_t dir[16];
	memset(dir, 0, sizeof dir);
	dir[0x28 / 4] = len;
	g_xip = (uintptr_t)dir;
	g_kind_var = SYS_KIND_NRFB;
	check(what, VERSION_Radio(), want);
}

int main(void)
{
	nrfb_with("NRFB, V0.05 app length 0x77D4C", 0x77D4Cu, "NRFB V0.05 HW V1.7");
	nrfb_with("NRFB, V0.04 app length 0x77D1C", 0x77D1Cu, "NRFB V0.04 HW V1.7");
	nrfb_with("NRFB, length 0 (directory not readable)", 0u, "NRFB V0.04 HW V1.7");
	nrfb_with("NRFB, length 0xFFFFFFFF (erased)", 0xFFFFFFFFu, "NRFB V0.04 HW V1.7");
	nrfb_with("NRFB, length one off V0.05", 0x77D4Du, "NRFB V0.04 HW V1.7");

	g_xip = 0;             /* a read of the length word would fault */
	g_kind_var = SYS_KIND_NRF;
	check("NRF never reads the flash", VERSION_Radio(), gVariant.target);

	printf(fails ? "%d FAILED\n" : "ALL OK\n", fails);
	return fails ? 1 : 0;
}
