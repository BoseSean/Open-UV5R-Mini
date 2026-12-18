/* External SPI flash allocations. Keep these disjoint; tests/extflash_map_host.py checks every pair. */
#ifndef DRIVER_EXTFLASH_MAP_H
#define DRIVER_EXTFLASH_MAP_H

#define EXTFLASH_WRITE_LO 0x0000u      /* only these areas may be erased or programmed */
#define EXTFLASH_WRITE_HI 0xB000u
#define EXTFLASH_THEME_LO 0xB000u      /* the screen's colors (ui/theme.c), one sector */
#define EXTFLASH_THEME_HI 0xC000u
#define EXTFLASH_ZONES_LO 0xC000u      /* and the zone table's sector (store/zones.h), written by programming only */
#define EXTFLASH_ZONES_HI 0xD000u
#define EXTFLASH_NAMES_LO 0x0BE000u   /* optional channel name suffixes; store/channels.h */
#define EXTFLASH_NAMES_HI 0x0C0000u
#define EXTFLASH_PIC_LO   0x0C0000u    /* the power-on picture */
#define EXTFLASH_PIC_HI   0x0C8000u
#define EXTFLASH_FONT_LO  0x0C8000u    /* two font slots of 2048 bytes (ui/userfont.h), one sector */
#define EXTFLASH_FONT_HI  0x0C9000u
#define EXTFLASH_STAGE_LO 0x0C9000u    /* a system patch on its way (module/map.h MAP_XSTAGE_MARK) */
#define EXTFLASH_STAGE_HI 0x100000u
#define EXTFLASH_APPS_LO  0x100000u    /* apps: what is blank between the picture and here is kept for new features */
#define EXTFLASH_APPS_HI  0x200000u

/* Reserve the suffix sectors even in a build that cannot write them. Changing this allocation needs migration. */
_Static_assert((EXTFLASH_NAMES_LO & 4095u) == 0 && (EXTFLASH_NAMES_HI & 4095u) == 0, "name sector alignment");
_Static_assert(EXTFLASH_NAMES_LO >= 0x8C000u && EXTFLASH_NAMES_HI <= EXTFLASH_PIC_LO,
               "name sectors overlap stock resources or picture: migration required");

#endif
