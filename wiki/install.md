# Installing the firmware

The stock firmware is closed. Ours replaces it and keeps the stock channels, settings and calibration
where they are. Read this page before the first flash; it takes about ten minutes, and the backup is the
part you cannot skip.

## Which radio you have

Two things decide what you flash: the hardware version and the kind. On stock firmware, read both before the first
flash, and write them down. Ours replaces the screens that show them.

| Where | What it shows |
| --- | --- |
| MENU, then Radio Info | the Hardware line, `V1.7` or `V1.0`, and the Firmware line, for example `V0.27` |
| Hold `8` while switching on | the kind, for about a second: `5RMINI NRF` or `5RMINI NRFB` |

| Hardware | Kind | Stock firmware | Status here |
| --- | --- | --- | --- |
| V1.7 | NRF | V0.27 | the kind our firmware is used on every day |
| V1.7 | NRFB | V0.04 | builds, and has started on one radio |
| V1.7 | NRFB | V0.05 | builds, never tried on a radio |
| V1.0 | NRF | V0.27 | experimental; owners report that it works ([issue 62](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/62)) |
| V1.0 | NRF | V0.26 | experimental, never tried on a radio |

NRF and NRFB lay out their flash differently, so a file made for one is refused for the other. A V0.05 radio that is
sent the V0.04 stock file erases its firmware and does not start. Keep the file that matches your radio.

## Hardware V1.0 and V1.7

| | V1.7 | V1.0 |
| --- | --- | --- |
| Update mode (cable) | PTT-A + `=` at power-on | **PTT-B + `=`** at power-on |
| PTT-A and PTT-B | as labelled | need **Swap PTT-A and PTT-B** on; the page turns it on when you pick V1.0 |
| Stock versions seen | V0.27, and V0.04 or V0.05 on NRFB | V0.27 and V0.26, both NRF |

The swap changes which button keys which side once the firmware runs. It does not change the update mode, which stays
on PTT-B + `=`.

**Going back to stock on V1.0.** We have no file that Baofeng made for a V1.0 radio.

- **V0.26:** the page writes a V0.26 file that we assembled from a flash dump of another V1.0 radio. It has not been
  tried on a radio.
- **V0.27:** the page writes the V1.7 file. Expect PTT-A and PTT-B to be reversed on stock.

**A V0.26 radio flashed with a V0.27 build.** Earlier versions of the page allowed this. Flash it again over the cable
with V1.0 and V0.26 picked. An update over Bluetooth or the Apps page does not replace what the V0.27 build wrote over.

**Already running our firmware.** In releases after 1.0.25, MENU then ABOUT names the hardware, `HW V1.7` or
`HW V1.0`, from a record the factory wrote on the chip. If it names no hardware, and your radio needed the swap, it is
a V1.0.

## Back up the radio first

A full dump of the flash holds your radio's calibration, which no other radio's data can replace. The
[backup guide](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/blob/main/docs/DUMP.md) has the steps.
Keep the file somewhere you will find it.

## Two ways to install

**The web flasher.** Open [the build and flash page](../flash.html) in Chrome or Edge on a desktop
computer. Pick your hardware version, stock version and kind, then the apps and the features, and the page builds the firmware in
the browser. It fetches the stock file and the loader patch it needs by itself and checks them. Then
press Flash, pick the cable's port, and switch the radio on with PTT-A and `=` held (PTT-B and `=`
on a V1.0 radio). Nothing is
uploaded: the compiler runs in the page.

**Your own build.** The [build guide](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/blob/main/docs/BUILDING.md)
covers the toolchain, `make ufw TOOLCHAIN=...`, and putting the file on the radio.

## The update mode

The radio's cable update mode is part of the app, not of a separate bootloader. It is entered with
**PTT-A + `=` at power-on**, or **PTT-B + `=`** on a V1.0 radio. The cable's UART is routed to the USB pins there: RX is pin 61 (D+) and TX
is pin 62 (D-). The flasher and the web page both use this mode, and so does `tools/uv5r_flasher.py`.

If a flash stops part-way, take the battery out, put it back, switch on with no keys held (the screen
stays dark), and press Flash again. The loader carries on.

## The first start

The radio reads the settings the stock app left behind: the squelch, the key beep, each side's VFO and
channel, and our own extra bytes. Without stock settings it starts at 145.520 MHz in VFO mode.

The menu is in sections and opens on the first page. `MENU` opens it and confirms an item, `EXIT`
leaves it, and `UP`/`DOWN` move. A number typed on any menu page jumps to that item. [The menu](menu.md)
has every item.

> Note: transmit is limited to the amateur bands by default. Switch the radio on with `=` held to open
> [the hidden menu](hidden.md) at the end of SYSTEM, where REGION and TX LOCK live. Only transmit where
> you are licensed to.
