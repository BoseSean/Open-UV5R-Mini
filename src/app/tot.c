/* Open-UV5R-Mini: the transmit time-out timer (stock setting 0x05, 15 s x n, up to 12), split from app.c so the
 * host test can drive the same code. The last 10 s count down on the bottom line and blink the red LED (K5 feature
 * 4.23); at the limit RADIO_EndTx() ends the transmission. The caller keeps the two state values. */
#include <stdbool.h>
#include <stdint.h>
#include "app/tot.h"
#include "app/input.h"
#include "app/rf.h"
#include "driver/io.h"
#include "module/feature.h"
#include "radio/radio.h"
#include "ui/i18n.h"
#include "ui/theme.h"

TOT_TxState_t gTotTx;

const char *TOT_Refusal(void)
{
	return gTotTx.tx_refused ? (gTotTx.tx_why ? gTotTx.tx_why : TR(S_NO_TX_HERE)) : 0;
}

/* The exported app-facing refusal read; its implementation lives here beside the state it publishes. */
const char *APP_TxRefused(void)
{
	return TOT_Refusal();
}

bool TOT_BottomLine(char *out, uint8_t max, uint16_t *color)
{
	if (!TOT_RefusalText(out, max))
		return false;
	if (color)
		*color = COLOR_TX;
	return true;
}

bool TOT_RefusalText(char *out, uint8_t max)
{
	const char *why = TOT_Refusal();
	uint8_t n = 0;

	if (!out || !max)
		return false;
	if (!why) {
		out[0] = 0;
		return false;
	}
	while (n + 1u < max && why[n]) {
		out[n] = why[n];
		n++;
	}
	out[n] = 0;
	return true;
}

bool TOT_Tick(uint32_t *tx_ms, uint8_t *left_s, bool tx, uint8_t tot, uint32_t tick_ms)
{
	if (!tx) {
		*tx_ms = 0;
		return false;
	}
	*left_s = 0;
	if (tot && tot <= 12 && (*tx_ms += tick_ms) + 10000u >= 15000u * tot && *tx_ms < 15000u * tot) {
		/* the last 10 s: "TX ENDS 9S" and the red LED blinking */
		*left_s = (uint8_t)((15000u * tot - *tx_ms + 999u) / 1000u);
		IO_LedTx((*tx_ms / 250u) % 2u == 0);
	}
	if (tot && tot <= 12 && *tx_ms >= 15000u * tot) {
		RADIO_EndTx();
		return true;
	}
	return false;
}

bool TOT_AppTick(uint32_t *tx_ms, uint8_t *left_s, bool tx, uint8_t tot, uint32_t tick_ms)
{
	if (!TOT_Tick(tx_ms, left_s, tx, tot, tick_ms))
		return false;
	TOT_Response();
	return true;
}

void TOT_Response(void)
{
	gTotTx.tot_hit = gTotTx.tx_refused = true;
	gTotTx.tx_why = TR(S_TX_TIMEOUT);
	RADIO_Beep(400, 300);
	RF_Tick();                       /* the keyed session closes; ownership stays with the app */
#if INPUT_ENABLE
	INPUT_Release(INPUT_PTT);        /* the app keeps its other contacts; PTT can be claimed again */
#endif
}
