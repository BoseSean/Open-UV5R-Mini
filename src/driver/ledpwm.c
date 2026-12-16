/* Open-UV5R-Mini: see driver/ledpwm.h.
 *
 * Facts (JieLi's BR23 SDK is Apache-2.0, fw-AC63_BT_SDK: cpu/br23/mcpwm.c, br23.h JL_MCPWM_TypeDef):
 * - MCPWM at 0x1E3000. Time bases TMRn: CON +0, CNT +4, PR +8, 12 bytes each from +0. Channels CHn: CON0 +0, CON1 +4,
 *   CMPH +8, CMPL +0xC, 16 bytes each from +0x64. MCPWM_CON0 at +0xE4: bit n enables channel n, bit n+8 time base n.
 * - TMR CON: bits 1:0 = 1 count up, bits 6:3 divide by 2^n. CH CON0: bit 2 drives the H pin, bit 3 the L pin, bits
 *   4 and 5 invert (left 0). CH CON1 bits 10:8: the time base. CMP = PR * duty.
 * - Fixed pins: PB6 is channel 2's L pin, PB9 is channel 3's H pin.
 * Channel 3's L pin is PB10, the power latch: CH3 CON0 must never have bit 3 set.
 * Both dim on one NRF radio (2026-12-16). */
#include "driver/ledpwm.h"
#include "bsp/ac695n.h"

#define MCPWM 0x001E3000u
#define TMR_CON(n)  REG32(MCPWM + 0x00u + 12u * (n))
#define TMR_CNT(n)  REG32(MCPWM + 0x04u + 12u * (n))
#define TMR_PR(n)   REG32(MCPWM + 0x08u + 12u * (n))
#define CH_CON0(n)  REG32(MCPWM + 0x64u + 16u * (n))
#define CH_CON1(n)  REG32(MCPWM + 0x68u + 16u * (n))
#define CH_CMPH(n)  REG32(MCPWM + 0x6Cu + 16u * (n))
#define CH_CMPL(n)  REG32(MCPWM + 0x70u + 16u * (n))
#define MCPWM_CON0  REG32(MCPWM + 0xE4u)

#define TOP 9999u                        /* with /8: some hundred Hz, above what the eye sees */

void LEDPWM_Set(uint8_t which, uint8_t percent)
{
	uint32_t ch = which == LEDPWM_FLASH ? 2u : 3u;   /* its time base has the same number */
	uint32_t out = which == LEDPWM_FLASH ? 1u << 3 : 1u << 2;
	uint32_t on = (1u << ch) | (1u << (ch + 8u));

	if (percent == 0u || percent >= 100u) {
		if (MCPWM_CON0 & (1u << ch)) {
			CH_CON0(ch) = 0;
			MCPWM_CON0 &= ~on;
			TMR_CON(ch) = 0;
		}
		return;
	}
	CH_CON1(ch) = ch << 8;
	CH_CMPH(ch) = CH_CMPL(ch) = (TOP + 1u) * percent / 100u;
	if (MCPWM_CON0 & (1u << ch))
		return;                          /* running: only the duty changes */
	TMR_CNT(ch) = 0;
	TMR_PR(ch) = TOP;
	TMR_CON(ch) = (3u << 3) | 1u;
	CH_CON0(ch) = out;
	MCPWM_CON0 |= on;
}
