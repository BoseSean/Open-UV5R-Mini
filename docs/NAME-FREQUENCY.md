# Name and frequency display

Select **NAME + FREQ** in **SHOW A AS** or **SHOW B AS**. Memory mode shows the
channel name above its frequency, with the channel number or zone in the header.
Single and dual views are supported. An unnamed channel shows its number; VFO
mode keeps the frequency display. During a scan, both the name and frequency
appear below SCANNING. Receive, hold, transmit and typing return to the normal panel.

The setting appends value `3` to the existing display byte. Values `0` (name),
`1` (frequency) and `2` (number) keep their meaning and menu order. Both radio
settings and web CPS expose the new value. Channel names in this contribution remain
12 characters.

CHIRP requires a separate driver update to edit radio settings while NAME + FREQ is
selected. Firmware and CHIRP have independent release schedules. The current Mini
driver accepts only display values 0–2; applying its settings with value 3 fails.
Select an existing mode on both sides before downloading into CHIRP to edit settings,
or before returning to older firmware. This limitation was reproduced through the
unchanged driver's settings functions, not through the desktop UI. Channel transfers
are tested separately.

## Optional compact fonts

Select **Compact NAME + FREQ fonts** under **Display** in the web builder, or use
`ENABLE_UI_PLUS_FONT=1`. The default is off. This bundles the original 9x12 name
font and 6x6 supporting font for NAME + FREQ, including compact status badges.
No font upload is required. A selected NAME font is used if the name fits; the
bundled font is the fallback in a compact build. Without the option, the existing
system font is used as the fallback. The SYSTEM font selection is independent.

Existing NAME, FREQ and NUMBER screens retain their rendering with the compact
option on or off. This contribution does not include 16-character storage,
scrolling, changes to the app channel interface, or new flash allocations.
It can be reviewed independently of the extended-name proposal in issue #140.

## Validation

The display host test exercises the production selection functions, stored values,
both sides, zones, scan states, unnamed channels and VFO fallback. Settings tests
check save/reload of value 3 alongside existing values. Web CPS tests check both
display-choice lists. Renderer tests compare incremental and complete redraws
through mode, frequency, name, RX-only, RX/TX, typing, scan, active-side, single/dual,
zone-label and tone changes, including the return transition and unchanged frames.

All 44 existing upstream previews match byte for byte with either font option.
Run `python tests/ui_preview.py` and `python tests/ui_preview.py --compact` to
generate the normal and compact examples. The exact extracted contribution has
not been tested on hardware. Build size and complete check results are recorded
with the submission.


Debug builds against upstream `917c2de`, with all default features and SDK
libraries present:

| System image | Upstream | NAME + FREQ | With compact fonts |
| --- | ---: | ---: | ---: |
| NRF | 226,504 B | 226,984 B | 229,080 B |
| NRFB | 226,936 B | 227,416 B | 229,512 B |

The display mode adds 480 B. Compact fonts add another 2,096 B. Static RAM is
unchanged. The complete Linux `make check` recipe passed; its ABI mutation check
reports two pre-existing 32-bit-only cases skipped on the 64-bit host. Target builds
retain the actual ABI size assertions. The original UI+ layout was tested on NRF;
these extracted builds still require hardware validation.
