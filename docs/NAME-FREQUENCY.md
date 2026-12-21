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

NAME + FREQ is selected through the radio menu or the web remote Settings page.
Both list NAME, CH #, FREQ, NAME + FREQ in that order. The stock-format CPS lists
Name, CH #, Freq; its option values keep their original meanings. Existing saved
preferences select the same display after updating. [Scan presentation](SCAN-PRESENTATION.md).
Stock setting bytes `0x0D`/`0x0E` retain NAME (0), FREQ (1) and NUMBER (2);
NAME + FREQ stores the NAME fallback there. Its per-side flags occupy bytes 29–31
of the existing Open-only `MODE_REC` at `0xA900`: two flag bits, their bytewise
complement, and marker `D`. Old or invalid records have no override. Earlier PR
builds with value 3 migrate the choice before saving the stock-compatible fallback.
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

The unchanged CHIRP driver can read and apply settings with NAME + FREQ selected.
CHIRP and the stock-format web CPS show NAME; an unchanged upload preserves the
Open preference. Selecting FREQ or NUMBER clears that side's override when Open
reloads the settings. Selecting NAME when it already shows NAME cannot distinguish
a request to clear the override; use the radio menu or remote Settings for that.
A CHIRP driver update is only needed to offer NAME + FREQ as an editable choice.

Stock receives only its supported display values. Its behavior with the old value 3
was not established, and a physical rollback to stock has not been tested.

## Validation and size

Host checks exercise display selection and persistence, web CPS choices, all twelve
glyphs including the last one on RX-only channels, and incremental/full redraw
agreement across NAME, NAME + FREQ, frequency, number, scan, RX/TX, typing, active-side
and single/dual transitions. `python tests/ui_preview.py` writes previews to `build/ui`.
Linux `make check` passed. The unchanged CHIRP driver passed channel transfers on
all three simulated links (cable, Bluetooth and cable in a Bluetooth build), including
reading/applying settings and preserving the Open display flags during uploads. Its existing two 32-bit ABI mutation checks skip on the
64-bit host; target ABI assertions compile. Stock-container checks need local stock
files and are validated separately for NRF.

Debug builds with all default features and the FM/Bluetooth SDK libraries included:

| System image | Upstream cd03b36 | This change | Added | Free |
| --- | ---: | ---: | ---: | ---: |
| NRF | 226,552 B | 229,736 B | 3,184 B | 81,560 B |
| NRFB | 226,968 B | 230,152 B | 3,184 B | 81,144 B |

Total increase: 3.11 KiB. Static RAM adds 8 B after alignment (`.data` 748 B, `.bss` 55,408 B).
The core image is unchanged for both targets. No NRFB radio test has been performed.

The bundled-font NAME + FREQ layout was tried on an NRF HW V1.7 radio with both
optional font selections disabled, and the user preferred it to the standard-font
candidate. The final build `cf20-5168de3d` was then installed on the same radio. After a cold
restart, the user confirmed both NAME and NAME + FREQ look correct with 12-character
names. See [testing.md](../testing.md) for hardware checks still outstanding.

The separate display storage and migration fix is host-tested; its hardware check is pending.
