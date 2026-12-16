# If something goes wrong

The firmware is young, and the worst failures cost a case opening. Read this page before you flash, not
after. The long version, with the recovery steps in order, is
[TESTING.md](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/blob/main/docs/TESTING.md).

## The radio restarted by itself

The watchdog restarts the radio when the app stops answering, and the screen says what crashed before it
does. If the radio restarts twice early in a row, it makes a safe start: the next start leaves the apps
alone so you can reach the menu and delete the one that caused it.

If an app is the cause, hold `EXIT` on it in the APPS menu until `DELETE?` shows, then press `MENU`. A
built-in app can be deleted the same way and comes back with a full cable update.

## The radio does not start, and the cable cannot reach it

The cable update mode is part of the app, so an app that crashes before its update check cannot be
replaced over the cable. Two routes are left, both in TESTING.md:

- **The processor's ROM USB mode from the keys.** MENU then ABOUT, `*` restarts into it. It needs the
  three pads inside the radio: the K1 plug carries only one of the two data lines.
- **Opening the case.** The `G M P` pads reach the same ROM mode. In the repository,
  `tools/jl_usbkey` builds a small ESP32 key that sends what the ROM asks for. A full read, an erase, a
  test sector write and a full restore have all been done this way on one radio.

## The flash stopped part-way

Switch the radio off, switch it on again with no keys held, and start the flash again. The loader carries
on. Nothing is lost: the file is checked before it is written.

## The page refuses the radio or the file

The web builder refuses a stock file, a loader patch or a whole file made for the other kind of radio.
That is the point: the two kinds keep their calibration and settings in different places. Check the kind
with `8` at power-on, and pick that one.

## The radio says it will not transmit

The bottom line gives the reason. These are the ones that come from the band lock and the calibration:

| Message | What it means |
| --- | --- |
| `NO TX: NOT HAM BAND` | The frequency is outside the bands TX LOCK allows. A 145 MHz station on 145.900 is fine in the US; 155 MHz is not |
| `RX ONLY CHANNEL` | The channel is marked receive only |
| `NO TX IN AM` | Transmit is not allowed in AM |
| `NO TX: NOT GMRS CH`, `NO TX: NOT PMR446`, `NO TX: NOT UHF CB` | The region's service is on, and this is not one of its channels |
| `NO TX PATH HERE` | Airband and 200 to 300 MHz have no transmit path |
| `NO TX: NO CALIB`, `NO TX: CALIB 0` | The radio has no power calibration for this frequency |
| `NO TX: BUSY` | BUSY LOCK is on and the frequency is in use |
| `TX TIME OUT` | The transmit timeout cut in. Let go of PTT |
| `TX OFF IN BUILD`, `TX LOCKED` | Transmit is off in this build, or the keys are locked |

Only transmit where you are licensed to. Transmit stays inside the amateur bands by default.

## A station is quiet or the squelch will not open

Each side has its own squelch: MENU then SQUELCH changes the selected side's. The squelch thresholds come
from your radio's own calibration, and the firmware falls back to a fixed curve when that table is
unusable. Hold `=` to open the squelch and check the signal is there. On broadcast FM in the VFO the
receiver is the processor's own, not the radio chip's.

## A warning triangle on the status bar

The external flash did not answer, so the radio is in VFO mode and your channels are not there. The
radio's channels, settings, power-on picture and installed apps all sit in that flash. A restart usually
clears it; if it does not, do not flash over it, read
[RE-NOTES](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/blob/main/docs/RE-NOTES.md) and ask in an
issue first.

## The battery is empty

The radio says `EMPTY: KEY = 5 MIN` and beeps every five seconds. A key or PTT gives five minutes more,
as often as you like. After 30 seconds without one it goes off. Back at 6.4 V for ten seconds on the
charger, it starts again.

## An app will not open

An app that was deleted, or that does not fit this system version, shows as NO SUCH APP in BUTTON MAP, or
is missing from the menu. Install it again from the Apps page; the page knows which apps your radio's
system can run.

## Getting back to stock

Flash the stock file for your radio with the loader patch, from the page or with `tools/uv5r_flasher.py`.
It has been done on one radio, both ways. On a hardware V1.0 radio, see what the way back writes in
[Installing](install.md). Read TESTING.md first: a radio of the other kind, or an NRFB
V0.05 radio given the V0.04 file, will not start.
