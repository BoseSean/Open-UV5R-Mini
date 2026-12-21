/* Open-UV5R-Mini: external SPI flash. See driver/extflash.h. */
#include "driver/extflash.h"
#include "store/settings.h"        /* SETTINGS_ENABLE_SAVE */
#include "board.h"
#include "driver/gpio.h"
#include "driver/spi1.h"

void EXTFLASH_Init(void)
{
	GPIO_ConfigOutput(PIN_XF_CS, true);
	GPIO_ConfigInput(PIN_XF_MISO, true);
}

/* SPI mode 0, MSB first: data set while SCK is low, sampled on the rising edge. */
static uint8_t xfer(uint8_t out)
{
	uint8_t in = 0;

	if (SPI1_Ok()) {                   /* SPI1's hardware, as stock (driver/spi1.h) */
		SPI1_Put(out);
		return 0xFF;
	}

	for (int i = 7; i >= 0; i--) {
		GPIO_Write(PIN_LCD_MOSI, (out >> i) & 1u);
		GPIO_SetBit(PIN_LCD_SCK);
		in = (uint8_t)(in << 1 | (GPIO_CheckBit(PIN_XF_MISO) ? 1u : 0u));
		GPIO_ClearBit(PIN_LCD_SCK);
	}
	return in;
}

/* a byte read: in receive mode on SPI1 (as stock reads the flash), else clocked in with 0 out */
static uint8_t rx(void)
{
	return SPI1_Ok() ? SPI1_Get() : xfer(0);
}

static void select(void)
{
	SPI1_Wait();                       /* an LCD transfer still going */
	GPIO_SetBit(PIN_LCD_CS);           /* the LCD must not listen */
	GPIO_ClearBit(PIN_LCD_SCK);
	GPIO_ClearBit(PIN_XF_CS);
}

static void deselect(void)
{
	GPIO_SetBit(PIN_XF_CS);
}

uint32_t EXTFLASH_ReadId(void)
{
	uint32_t id;

	select();
	xfer(0x9F);
	id = (uint32_t)rx() << 16;
	id |= (uint32_t)rx() << 8;
	id |= rx();
	deselect();
	return id;
}

void EXTFLASH_Read(uint32_t addr, uint8_t *buf, uint32_t len)
{
	select();
	xfer(0x03);
	xfer((uint8_t)(addr >> 16));
	xfer((uint8_t)(addr >> 8));
	xfer((uint8_t)addr);
	while (len--)
		*buf++ = rx();
	deselect();
}

#if SETTINGS_ENABLE_SAVE
/* ------------------------------------------------------------------------------------------- writing (fenced)
 * Standard SPI NOR commands, as the stock app sends them (sub_01E40586 erase: write enable 06, 20 + address, then
 * status 05 until bit 0 clears; sub_01E404A6 program: 06, 02 + address + data). */
static uint8_t s_err;

uint8_t EXTFLASH_LastError(void)
{
	return s_err;
}

static int fail(uint8_t why)
{
	s_err = why;
	return -1;
}

static int fenced(uint32_t addr, uint32_t len)
{
	if (len && addr + 1u > EXTFLASH_WRITE_LO && addr < EXTFLASH_WRITE_HI && len <= EXTFLASH_WRITE_HI - addr)
		return 1;
#if CHANNEL_NAMES16
	if (len && addr >= EXTFLASH_NAMES_LO && addr < EXTFLASH_NAMES_HI && len <= EXTFLASH_NAMES_HI - addr)
		return 1;
#endif
	if (len && addr >= EXTFLASH_THEME_LO && addr < EXTFLASH_THEME_HI && len <= EXTFLASH_THEME_HI - addr)
		return 1;
	if (len && addr >= EXTFLASH_ZONES_LO && addr < EXTFLASH_ZONES_HI && len <= EXTFLASH_ZONES_HI - addr)
		return 1;
	if (len && addr >= EXTFLASH_FONT_LO && addr < EXTFLASH_FONT_HI && len <= EXTFLASH_FONT_HI - addr)
		return 1;
	if (len && addr >= EXTFLASH_APPS_LO && addr < EXTFLASH_APPS_HI && len <= EXTFLASH_APPS_HI - addr)
		return 1;
	if (len && addr >= EXTFLASH_STAGE_LO && addr < EXTFLASH_STAGE_HI && len <= EXTFLASH_STAGE_HI - addr)
		return 1;
	return len && addr >= EXTFLASH_PIC_LO && addr < EXTFLASH_PIC_HI && len <= EXTFLASH_PIC_HI - addr;
}

static void command(uint8_t c)
{
	select();
	xfer(c);
	deselect();
}

static int wait_idle(void)
{
	for (uint32_t i = 0; i < 2000000u; i++) {
		uint8_t st;
		select();
		xfer(0x05);
		st = rx();
		deselect();
		if (!(st & 1u))
			return 0;
	}
	return -1;
}

static void address(uint8_t c, uint32_t addr)
{
	xfer(c);
	xfer((uint8_t)(addr >> 16));
	xfer((uint8_t)(addr >> 8));
	xfer((uint8_t)addr);
}

int EXTFLASH_Erase4K(uint32_t addr)
{
	uint8_t back[16];

	if ((addr & 0xFFFu) || !fenced(addr, 0x1000u))
		return fail(EXTFLASH_ERR_FENCE);
	if (EXTFLASH_ReadId() != EXTFLASH_ID)
		return fail(EXTFLASH_ERR_ID);
	command(0x06);
	select();
	address(0x20, addr);
	deselect();
	if (wait_idle())
		return fail(EXTFLASH_ERR_BUSY);
	EXTFLASH_Read(addr, back, sizeof back);           /* an erase that didn't happen (write-protected chip) */
	for (unsigned i = 0; i < sizeof back; i++)
		if (back[i] != 0xFF)
			return fail(EXTFLASH_ERR_ERASE);
	return 0;
}

uint8_t EXTFLASH_ReadStatus(void)
{
	uint8_t st;

	select();
	xfer(0x05);
	st = rx();
	deselect();
	return st;
}

static int program_page(uint32_t addr, const uint8_t *buf, uint32_t n)
{
	uint8_t back[16];

	command(0x06);
	select();
	address(0x02, addr);
	for (uint32_t i = 0; i < n; i++)
		xfer(buf[i]);
	deselect();
	if (wait_idle())
		return fail(EXTFLASH_ERR_BUSY);
	for (uint32_t i = 0; i < n; i += sizeof back) {          /* read back */
		uint32_t m = n - i < sizeof back ? n - i : sizeof back;
		EXTFLASH_Read(addr + i, back, m);
		for (uint32_t j = 0; j < m; j++)
			if (back[j] != buf[i + j])
				return fail(EXTFLASH_ERR_VERIFY);
	}
	return 0;
}

int EXTFLASH_Program(uint32_t addr, const uint8_t *buf, uint32_t len)
{
	if (!fenced(addr, len))
		return fail(EXTFLASH_ERR_FENCE);
	if (EXTFLASH_ReadId() != EXTFLASH_ID)
		return fail(EXTFLASH_ERR_ID);
	while (len) {
		uint32_t n = 0x100u - (addr & 0xFFu);
		if (n > len)
			n = len;
		if (program_page(addr, buf, n))
			return -1;
		addr += n;
		buf += n;
		len -= n;
	}
	return 0;
}
#endif
