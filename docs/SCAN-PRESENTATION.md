# Scan display and display-mode ordering

The scan panel uses the existing built-in 9x12 font for SCANNING in both single
and dual views. Channel details and the progress count use the existing 6x6 font.
NAME + FREQ keeps both lines below the heading. No font upload is needed.
In dual view, two pixels separate the header from SCANNING and SCANNING from
the channel details. The detail and progress redraw areas are separate, leaving
the panel divider intact.

SHOW A AS and SHOW B AS list NAME, CH #, FREQ, NAME + FREQ on the radio and in
remote Settings. The stock-format CPS uses Name, CH #, Freq. Only presentation
changes: stored NAME=0, FREQ=1, NUMBER=2 and the separate NAME + FREQ flag keep
their meanings. Existing preferences need no migration or CHIRP driver update.

Receive, hold, transmit and frequency entry still return to the normal panel.
The optional NAME font and 16-character-name behavior are unchanged.

## Previews

These use the actual firmware renderer, enlarged 4x without smoothing.

![Original upstream and refined scan display: NAME and NAME + FREQ](scan-presentation/comparison.png)

## Validation

Host checks cover display selection and saved-value mapping on both sides.
Renderer checks compare full and incremental redraws through scan progress,
receive, hold, transmit, typing and single/dual transitions, with 16-character
names enabled and disabled. The hardware checklist is in [testing.md](../testing.md).

Linux `make check`, CPS checks (67 passed), and the real-image remote Settings
emulator (`--no-aprs`) pass. Previews were inspected for single/dual scan views
and NAME + FREQ.

NRF hardware check, 2026-12-21: installed `sp21-test` from commit `52622ad` with
16-character names enabled. The user confirmed the display looks correct. Readback
matches all 249 channels, 166 extended names, settings, VFOs, zones, DTMF, font data
and selections, and installed-app inventory from the pre-update backup. Both display
preferences remain selected. The subsequent spacing refinement is renderer-tested;
its radio check is still pending. NRFB remains build-tested only.

Matched debug builds against upstream `2543288`, with all default features and
FM/Bluetooth SDK libraries included, use the same compiler and build identifier
(`sp21-space`, including the final spacing refinement):

| System image | Upstream | This change | Difference |
| --- | ---: | ---: | ---: |
| NRF, 12-character names | 229,788 B | 229,772 B | -16 B |
| NRFB, 12-character names | 230,220 B | 230,204 B | -16 B |
| NRF, 16-character names | 231,740 B | 231,740 B | 0 B |
| NRFB, 16-character names | 232,156 B | 232,156 B | 0 B |

All fit within the 311,296-byte system limit. Static RAM and core images are
unchanged. NRF containers pass the installer's checks in both name configurations;
NRFB was linked, with no local stock container available for packaging. The host
suite skips stock-container checks and two ABI mutation checks requiring a 32-bit
host; target ABI assertions compile in the firmware builds.
