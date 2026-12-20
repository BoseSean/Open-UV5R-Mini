# Channel names and NAME + FREQ

The built-in 9x12 font keeps existing 12-character channel names on one line in
NAME mode. Select **NAME + FREQ** in **SHOW A AS** or **SHOW B AS** to show the name
above its frequency, with a 6x6 supporting font for the header, frequency and status
badges. Single and dual views are supported. Similarly named VHF/UHF channels can
be distinguished without changing display modes.

Both fonts are included in the standard build. No font upload is required and
neither optional font slot is consumed. A selected NAME font still takes priority
when the complete name fits; otherwise the built-in font is used. The SYSTEM font
selection remains independent. These original UI+ glyphs use the existing optional
font character set: ASCII 0x20–0x5f, lowercase folded to uppercase and unsupported
characters displayed as question marks. Source glyphs are in `assets/fonts/`;
`python tools/mkfont9x12.py --check` verifies the generated tables.

An unnamed channel in NAME + FREQ shows its number. VFO mode keeps its frequency
display. During a scan, the name and frequency appear below SCANNING. Receive,
hold, transmit and frequency entry return to the normal panel.

The new setting appends value 3 to the existing display byte. NAME (0), FREQ (1)
and NUMBER (2) keep their meanings. Radio settings and web CPS expose the new value.
Channel names remain 12 characters, channel records and the app ABI are unchanged,
and no extra flash storage area is allocated.

The forthcoming 16-character-name proposal needs the same 9x12 font. This display
improvement stands independently of that storage change: existing channel names
benefit even if extended names are not accepted. Related: [#140](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/140)
and [#73](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/73).

## Rendering comparison

Both previews use the firmware renderer, the same 12-character names and settings,
and no optional font selection. The left image is upstream `917c2de`, not Baofeng
factory firmware. Images are enlarged 4x with no smoothing.

| Current upstream | Refined NAME display |
| --- | --- |
| ![Upstream 12-character names](screenshots/channel-name-upstream.png) | ![Single-line 12-character names](screenshots/channel-name-refined.png) |

![NAME + FREQ](screenshots/name-frequency.png)

## CHIRP

CHIRP requires a separate driver update to edit radio settings while NAME + FREQ is
selected. Firmware and CHIRP have independent release schedules. The current Mini
driver accepts display values 0–2; applying settings with value 3 fails. Select an
existing mode on both sides before downloading into CHIRP to edit settings, or
before returning to older firmware. This was reproduced through the unchanged
driver's settings functions. Channel transfers are tested separately.

## Validation and size

Host checks exercise display selection and persistence, web CPS choices, all twelve
glyphs including the last one on RX-only channels, and incremental/full redraw
agreement across NAME, NAME + FREQ, frequency, number, scan, RX/TX, typing, active-side
and single/dual transitions. `python tests/ui_preview.py` writes previews to `build/ui`.
Linux `make check` passed. The unchanged CHIRP driver passed channel transfers on
all three simulated links (cable, Bluetooth and cable in a Bluetooth build). Its existing two 32-bit ABI mutation checks skip on the
64-bit host; target ABI assertions compile. Stock-container checks need local stock
files and are validated separately for NRF.

Debug builds with all default features and the FM/Bluetooth SDK libraries included:

| System image | Upstream 917c2de | This change | Added | Free |
| --- | ---: | ---: | ---: | ---: |
| NRF | 226,488 B | 229,256 B | 2,768 B | 82,040 B |
| NRFB | 226,920 B | 229,688 B | 2,768 B | 81,608 B |

Total increase: 2.70 KiB. Static RAM is unchanged (`.data` 748 B, `.bss` 55,400 B).
The core image is unchanged for both targets. No NRFB radio test has been performed.

The bundled-font NAME + FREQ layout was tried on an NRF HW V1.7 radio with both
optional font selections disabled, and the user preferred it to the standard-font
candidate. The final build `cf20-5168de3d` was then installed on the same radio. After a cold
restart, the user confirmed both NAME and NAME + FREQ look correct with 12-character
names. See [testing.md](../testing.md) for hardware checks still outstanding.
