/* Open-UV5R-Mini: the build id (see app/version.h). The Makefile rebuilds this file every time. */
#include "driver/flash.h"
#include "app/version.h"
#include "module/map.h"

#ifndef FW_BUILD
#define FW_BUILD "dev"
#endif

/* in the system header (module/map.h): <tag|sha>[-dirty][-web-<compiler>][-c<switches>] (docs/PATCH-UPDATE.md) */
const char gSysBuild[40] __attribute__((section(".syshead.build"), used)) = FW_BUILD;
_Static_assert(sizeof(FW_BUILD) <= sizeof(gSysBuild), "FW_BUILD is longer than .syshead.build");

const char *VERSION_Build(void) { return FW_BUILD; }

/* What the radio shows as its version: the release's number when built from a tag, else the commit (FW_SHOW, made
 * from FW_BUILD by the Makefile). FW_VERSION (version.h) stays the number apps are checked against. */
#ifndef FW_SHOW
#define FW_SHOW FW_VERSION
#endif
const char *VERSION_Show(void) { return FW_SHOW; }

/* The app area's directory is mapped at MAP_XIP. Its app.bin entry retains the stock length after an update. */
#define APP_LEN_ENTRY (*(const volatile uint32_t *)(MAP_XIP + 0x28u))
#define APP_LEN_NRFB_V005 0x77D4Cu
#define APP_LEN_NRF_V026  0x77A48u

/* The hardware version. Stock's "Hardware:V1.7" is text in the stock app, which ours replaces. What stays on the chip is
 * the factory's per-radio record at the end of the stock data area (read only; RADIO ID shows it). Its first 6 bytes are
 * the same on every radio of one hardware version that we have seen; bytes 6 and 7 are not (docs/RE-NOTES.md). Anything
 * else: not named. */
#define REC_NRF   0x93FE0u
#define REC_NRFB  0x94FE0u

static unsigned hardware(void)          /* 0 unknown, 1 V1.7, 2 V1.0 */
{
	uint8_t r[8];

	if (FLASH_Read(gVariantKind == SYS_KIND_NRFB ? REC_NRFB : REC_NRF, r, sizeof r) != FLASH_OK ||
	    r[1] != 0x00 || r[2] != 0x30 || r[3] != 0x20 || r[5] != 0x01)
		return 0;
	if (r[0] == 0x24 && r[4] == 0x07)
		return 1;
	return r[0] == 0xA4 && r[4] == 0x04 ? 2u : 0u;
}

#define LINES(base) { base, base " HW V1.7", base " HW V1.0" }

const char *VERSION_Radio(void)
{
	static const char *const line[4][3] = { LINES("NRF V0.27"), LINES("NRF V0.26"), LINES("NRFB V0.04"),
	                                        LINES("NRFB V0.05") };
	unsigned base;

	if (gVariantKind == SYS_KIND_NRFB)
		base = APP_LEN_ENTRY == APP_LEN_NRFB_V005 ? 3u : 2u;
	else
		base = APP_LEN_ENTRY == APP_LEN_NRF_V026 ? 1u : 0u;
	return line[base][hardware()];
}
