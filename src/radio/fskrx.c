/* Open-UV5R-Mini: APRS receive through the BK4819's FSK modem (experimental). See radio/fskrx.h. */
#include "radio/fskrx.h"
#include "driver/bk4819.h"
#include "driver/system.h"
#include "radio/ax25.h"
#include "radio/radio.h"

#define FULL_WORDS   4u                  /* "almost full" interrupt every 4 words (8 bytes, 53 ms) */
#define TAIL_MS      400u                /* no bytes this long in a packet: it is over (the chip's byte count stops with the
                                          * carrier, so the packet's end often never comes): take what is left */
#define TAIL_WORDS   8u
#define FLIP_MS      1500u               /* no sync this long: try the other sync word */
#define SYNC_2X      0xFFFCu             /* mode 2: two flags at 2 samples a bit */
#define CLOCK_2X     24778u              /* REG_72: the bit clock at 2400 (0x3065 = 1200) */
#define WIN_MS       5000u               /* mode 2: a window this old is started again in a quiet moment */
#define QUIET_MS     300u                /* ... no carrier this long */
#define FLAGS_MS     1000u               /* ... and no two flags in a row this long (RADIO_Carrier alone missed some) */
#define DUP_MS       3000u               /* mode 2: the other stream's copy of a frame comes within this */

static Ax25Rx_t    s_rx[4];              /* byte order x bit order */
static uint8_t     s_out[AX25_MAX_FRAME];
static FskRxStat_t s_st;
static bool        s_on, s_inv, s_in_packet;
static uint16_t    s_got;                /* words of this packet */
static uint32_t    s_t;                  /* SYSTEM_Ms of the last arming or sync */
static uint16_t    s_raw[FSKRX_RAW];
static uint8_t     s_raw_i, s_raw_n;
static uint16_t    s_fix_hi, s_fix_lo;   /* a fixed sync word (debug), 0 = the AX.25 flags, taking turns */
static uint8_t     s_ph;                 /* mode 2: the stream the next sample goes to */
static uint8_t     s_fl[2];              /* mode 2: bits since each stream's last flag */
static uint16_t    s_dup;                /* mode 2: FCS of the last frame passed on, and when */
static uint32_t    s_dup_ms, s_win, s_quiet, s_flag_ms;   /* mode 2: window start, last carrier, last two flags */

static void arm(void)
{
	const uint8_t chip = s_st.mode == 1u;   /* mode 2 is mode 0's set-up */
	uint16_t w = s_st.mode == FSKRX_BELL202 ? SYNC_2X : s_inv && s_st.mode ? 0x0101u : 0xFEFEu;
	if (s_fix_hi || s_fix_lo)
		BK4819_FskRxOn(chip, s_fix_hi, s_fix_lo, (uint8_t)FSKRX_LEN, FULL_WORDS);
	else
		BK4819_FskRxOn(chip, w, w, (uint8_t)FSKRX_LEN, FULL_WORDS);
	if (s_st.mode == FSKRX_BELL202) {   /* 2 samples a bit, the longest window, and the FIFO started again with them */
		BK4819_WriteRegister(BK4819_REG_72, CLOCK_2X);
		BK4819_WriteRegister(BK4819_REG_5D, (uint16_t)(BK4819_ReadRegister(BK4819_REG_5D) | 0x00E0u));
		BK4819_WriteRegister(BK4819_REG_59, 0x4000u);
		BK4819_WriteRegister(BK4819_REG_59, 0x1000u);
		s_win = s_quiet = SYSTEM_Ms();
	}
	s_in_packet = false;
	s_got = 0;
	s_t = SYSTEM_Ms();
}

void FSKRX_Start(uint8_t mode)
{
	for (int k = 0; k < 4; k++)
		AX25_RxInit(&s_rx[k]);
	s_st.mode = mode <= FSKRX_BELL202 ? mode : 0u;
	s_st.order = 0xFF;
	s_ph = 0;
	s_fl[0] = s_fl[1] = 0;
	s_on = true;
	arm();
}

void FSKRX_Stop(void)
{
	if (s_on)
		BK4819_FskRxOff();
	s_on = false;
}

const FskRxStat_t *FSKRX_Stat(void)
{
	return &s_st;
}

unsigned FSKRX_Raw(uint16_t *out)
{
	unsigned start = (s_raw_i + FSKRX_RAW - s_raw_n) % FSKRX_RAW;
	for (unsigned k = 0; k < s_raw_n; k++)
		out[k] = s_raw[(start + k) % FSKRX_RAW];
	return s_raw_n;
}

void FSKRX_SetSync(uint16_t hi, uint16_t lo)
{
	s_fix_hi = hi;
	s_fix_lo = lo;
	if (s_on)
		arm();
}

bool FSKRX_Inverted(void)
{
	return s_inv;
}

/* one byte to receiver k, its bits high first (k bit 0 clear) or low first */
static unsigned feed(int k, uint8_t b)
{
	unsigned n = 0, got;
	for (int i = 0; i < 8; i++) {
		int bit = (k & 1) ? (b >> i & 1) : (b >> (7 - i) & 1);
		got = AX25_RxBit(&s_rx[k], bit != 0);
		if (got) {
			for (unsigned j = 0; j < got; j++)
				s_out[j] = s_rx[k].buf[j];
			n = got;
		}
	}
	return n;
}

/* mode 2: the word's 16 samples, the low byte first and its high bit first, to the two streams in turn */
static unsigned word2x(uint16_t w)
{
	unsigned n = 0;
	const uint8_t b[2] = { (uint8_t)w, (uint8_t)(w >> 8) };

	for (unsigned i = 0; i < 2u; i++)
		for (int k = 7; k >= 0; k--) {
			Ax25Rx_t *r = &s_rx[s_ph];
			uint16_t bad = r->bad_fcs;
			unsigned got = AX25_RxBit(r, (b[i] >> k & 1u) != 0);
			if (r->sr == 0x7Eu) {        /* a flag; seven bits after the last one: two in a row, a packet is on */
				if (s_fl[s_ph] == 7u)
					s_flag_ms = SYSTEM_Ms();
				s_fl[s_ph] = 0;
			} else if (s_fl[s_ph] < 255u)
				s_fl[s_ph]++;
			if (r->bad_fcs != bad)
				s_st.bad++;
			if (got) {
				uint16_t f = AX25_Fcs(r->buf, got);
				if (f != s_dup || SYSTEM_Ms() - s_dup_ms >= DUP_MS) {   /* not the other stream's copy */
					for (unsigned j = 0; j < got; j++)
						s_out[j] = r->buf[j];
					n = got;
					s_st.order = s_ph;
					s_st.frames++;
				}
				s_dup = f;
				s_dup_ms = SYSTEM_Ms();
			}
			s_ph ^= 1u;
		}
	return n;
}

static unsigned word(uint16_t w)
{
	unsigned n = 0, got;
	uint8_t hi = (uint8_t)(w >> 8), lo = (uint8_t)w;

	if (s_got < 4u)
		s_st.last[s_got] = w;
	s_raw[s_raw_i] = w;
	s_raw_i = (uint8_t)((s_raw_i + 1u) % FSKRX_RAW);
	if (s_raw_n < FSKRX_RAW)
		s_raw_n++;
	s_got++;
	s_st.words++;
	if (s_st.mode == FSKRX_BELL202)
		return word2x(w);
	for (int k = 0; k < 4; k++) {        /* k bit 1: low byte first */
		uint16_t bad = s_rx[k].bad_fcs;
		got = feed(k, (k & 2) ? lo : hi);
		{
			unsigned g2 = feed(k, (k & 2) ? hi : lo);   /* always both bytes */
			if (g2)
				got = g2;
		}
		if (s_rx[k].bad_fcs != bad)
			s_st.bad++;
		if (got) {
			n = got;
			s_st.order = (uint8_t)k;
			s_st.frames++;
		}
	}
	return n;
}

unsigned FSKRX_Poll(const uint8_t **frame)
{
	uint16_t f;
	unsigned n = 0, got;

	if (!s_on)
		return 0;
	if (!BK4819_FskRxArmed()) {          /* RADIO_Apply or the DTMF decoder took the chip back */
		arm();
		return 0;
	}
	f = BK4819_TakeFlags(BK4819_INT_FSK_RX);
	if (f & BK4819_INT_FSK_SYNC) {
		s_st.syncs++;
		s_in_packet = true;
		s_got = 0;
		s_t = SYSTEM_Ms();
		for (int k = 0; k < 4; k++)
			AX25_RxInit(&s_rx[k]);
		s_ph = 0;
		s_fl[0] = s_fl[1] = 0;
		s_win = s_t;
	}
	if (f & BK4819_INT_FSK_FULL) {
		s_t = SYSTEM_Ms();
		for (unsigned i = 0; i < FULL_WORDS; i++)
			if ((got = word(BK4819_FskRead())) != 0)
				n = got;
	}
	if (f & BK4819_INT_FSK_RX_DONE) {
		/* the rest of the packet still in the FIFO */
		while (s_got < (FSKRX_LEN + 1u) / 2u)
			if ((got = word(BK4819_FskRead())) != 0)
				n = got;
		s_st.done++;
		arm();
	} else if (s_in_packet && SYSTEM_Ms() - s_t > TAIL_MS) {
		for (unsigned i = 0; i < TAIL_WORDS; i++)
			if ((got = word(BK4819_FskRead())) != 0)
				n = got;
		arm();
	} else if (!s_in_packet && s_st.mode == 1u && SYSTEM_Ms() - s_t > FLIP_MS) {
		s_inv = !s_inv;
		arm();
	} else if (s_st.mode == FSKRX_BELL202) {
		uint32_t now = SYSTEM_Ms();
		if (RADIO_Carrier())
			s_quiet = now;
		if (now - s_win >= WIN_MS && now - s_quiet >= QUIET_MS && now - s_flag_ms >= FLAGS_MS)
			arm();                       /* a window ends wherever it is: start the next one while nothing is on */
	}
	if (n)
		*frame = s_out;
	return n;
}
