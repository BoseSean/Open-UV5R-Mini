# The hidden menu

Three settings are not in the ordinary menu: REGION, TX LOCK and PC INSTALL. They appear only when the
radio is switched on with `=` held. The first two decide where the radio may transmit; PC INSTALL decides
whether an app can go in over the cable without anyone touching the radio. They are kept out of the normal
menu because a change to the first two can take the radio outside the bands it was built for, and the
third lets a computer put code on it.

## Opening it

1. Switch the radio off.
2. Hold the side key `=` and switch the radio on. Keep it held until the menu appears.
3. The menu opens on SYSTEM with REGION selected. The three items are at the end of SYSTEM, after the
   ordinary items.
4. Let go of `=`. That press does not act on the menu.

![SYSTEM with the hidden items, REGION selected and its number in yellow](img/menu_hidden.png)

The numbers of the three items, and the item number in the corner, are yellow. That is how they are told
apart from the ordinary menu. The menu does not close by itself while they are open, so MENU EXIT does
not apply here: leave with `EXIT`.

They stay until the menu is left for the main screen. Open the menu again and they are gone.

Hold PTT-A as well and the radio starts the cable update mode instead (PTT-A + `=`), not this menu. On a hardware V1.0
radio that button is PTT-B ([Installing](install.md)).

> Note: a radio switched on with `=` held also transmits with the battery under 5 % until the next start.
> Normally it refuses below 5 %. The hidden menu and that exception come from the same key.

## REGION

REGION sets the amateur band edges and the personal radio service that TX LOCK offers.

| REGION | Amateur bands | Local service |
| --- | --- | --- |
| ITU | 144 to 146 MHz, 430 to 440 MHz | none |
| US | 144 to 148 MHz, 420 to 450 MHz | GMRS |
| EU/UK | 144 to 146 MHz, 430 to 440 MHz | PMR446 |
| AU | 144 to 148 MHz, 420 to 450 MHz | UHF CB |

ITU is the part common to the three ITU regions. It has no local service, so TX LOCK there offers only
LOCKED, HAM and UNLOCKED, and a build without UNLOCKED leaves LOCKED and HAM.

Changing the region keeps the TX LOCK mode if the new region has it. Otherwise the radio falls back to HAM,
so a radio left in GMRS that is changed to EU/UK does not stay on GMRS.

A build can decide the region itself. With `REGION=1`, `2` or `3` the item beeps and will not change. With
`ENABLE_REGIONS=0` there is no region choice and the radio uses ITU.

## TX LOCK

TX LOCK says what the transmitter may do. HAM is the default.

| Value | What it allows |
| --- | --- |
| LOCKED | Nothing. PTT is refused with `TX LOCKED` |
| HAM | The region's two amateur bands |
| GMRS, PMR446 or UHF CB | Only the region's local service channels, with their power and width rules |
| HAM plus that service | Both of the above |
| UNLOCKED | Any frequency the radio has a transmit path and calibration for |

The list follows the region: ITU has LOCKED, HAM and UNLOCKED; US has GMRS and HAM+GMRS in place of the
ITU service; EU/UK has PMR446 and HAM+PMR446; AU has UHF CB and HAM+UHF CB. The choice is written with the
settings when the key is let go and is kept across a power-off.

HAM checks the band, not a licence. In the US, 145.900 MHz is inside 144 to 148 and transmits; in Europe
the same frequency is outside 144 to 146 and is refused with `NO TX: NOT HAM BAND`. Nothing outside the
two bands is allowed in this mode, whatever the radio can tune.

The local services have their own channel, power and width rules:

| Service | Channels | Rules |
| --- | --- | --- |
| GMRS (US) | 1 to 7 at 462.5625 to 462.7125 MHz, 15 to 22 at 462.5500 to 462.7250, repeater inputs at 467.5500 to 467.7250 | Channels 8 to 14 at 467.5625 to 467.7125 need LOW power and NARROW |
| PMR446 (EU/UK) | 16 channels of 12.5 kHz from 446.00625 to 446.19375 MHz | LOW power and NARROW |
| UHF CB (AU) | 80 channels of 12.5 kHz from 476.425 to 477.4125 MHz | NARROW. Channels 22 and 23 are data only, and 61 to 63 are reserved, so they are refused |

A frequency off the channel grid is refused with `NO TX: NOT GMRS CH`, `NO TX: NOT PMR446` or
`NO TX: NOT UHF CB`, or with the combined message when HAM plus the service is set. A channel that has
the right frequency but the wrong power or width says so: `GMRS 8-14: LOW PWR`, `GMRS 8-14: NARROW`,
`PMR446: LOW PWR`, `PMR446: NARROW`, `UHF CB: NARROW` or `UHF CB 22/23: DATA`.

UNLOCKED removes the band lock, not the rest of the checks. The radio still refuses AM, airband and 200 to
300 MHz (there is no transmit path there), receive-only channels, and frequencies without calibration, with
`NO TX IN AM`, `NO TX PATH HERE`, `RX ONLY CHANNEL`, `NO TX: NO CALIB` or `NO TX: CALIB 0`.

The TX lock counts for apps too: an app that asks to transmit goes through the same check.

A build can leave modes out. `ENABLE_REGIONS=0` gives LOCKED, HAM on the ITU bands, and UNLOCKED only.
`ENABLE_TX_UNLOCK=0` removes UNLOCKED.

> Note: the local services have licence, power, type approval and antenna rules of their own. The radio
> checks the channel, the power setting and the width; everything else is the operator's responsibility.
> This radio is not type approved for any of them.

## PC INSTALL

PC INSTALL decides what an update may do over the cable without a key on the radio. Its value is ASK,
APPS or APPS+SYS.

| Value | What goes in without a key |
| --- | --- |
| ASK | Nothing. Every update waits for MENU on the radio |
| APPS | An app for the external flash, over the cable |
| APPS+SYS | Also a system patch and apps in the chip's flash, when the update named them |

The rest still asks. Deleting an app is always asked for, and every update over Bluetooth is asked for.
The cable update mode, and the core it writes, are not reachable this way.

Only the radio's own keys change PC INSTALL. A key sent over the cable or Bluetooth is ignored and the
radio beeps. It is not in the web page's Tools tab either. The value is kept across a power-off.

> Warning: with APPS, any program on a PC with the cable in can put an app on the radio, and an app runs with
> the firmware's access to the flash and the radio. Set it back to ASK when the install is done.

## From the web page

While the hidden menu is open, the web page's Tools tab lists REGION and TX LOCK and can change them over
the cable or the Bluetooth serial link. PC INSTALL is never listed there. The menu on the radio does the
same, and the setting is saved the same way.

## What has been tested

- `tests/ui_preview.py` draws the SYSTEM page with the three hidden rows, their yellow numbers and
  REGION's value, on the PC.
- `tests/radio_host.py` builds the transmit lock with stand-in drivers and checks every mode at the band
  edges, and the local services' channel, power and width rules.
- `tests/pcinst_emu.mjs` runs a built image in the emulator: PC INSTALL starts at ASK, a key over the link
  does not change it, the radio's own key does, it is kept over a power-off, and with APPS an app over the
  cable is let in while the system is still asked for.

The hidden menu itself has not been tried on a radio. The repository's roadmap has it as PC-checked, from
the build and the host tests, and not tried on hardware. Treat the menu, and transmit in GMRS, PMR446 or
UHF CB, as untested until someone reports otherwise.

[Keys and shortcuts](keys.md) has the menu keys, and [The menu](menu.md) has the ordinary items.
