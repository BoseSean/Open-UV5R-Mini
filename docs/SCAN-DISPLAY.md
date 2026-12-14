# Scan progress display

A fast scan can look slow when most channels pass between screen refreshes and only longer silent
checks are easy to see. In an NRF fork with a separate timing improvement, roughly 100 memories took
about seven seconds, yet the pauses dominated the user's impression. This display change addresses
that perception independently of the timing improvement.

While scanning silently, the selected panel shows SCANNING, the complete zone name (or MEMORY/VFO),
and the existing NAME / CH # / FREQ choice. Memory scans also show an ordinal/total and a segmented bar.
The ordinal is the current channel's position in the eligible list, not its stored channel number or
an estimated speed. It moves backward for reverse scans and wraps with the list. A paused receiver
means a paused bar; the UI never simulates progress. VFO scanning shows the frequency without a memory
counter. Reception, hold, TX, entry and scan exit use the normal channel panel immediately on the next
display service. The other side remains unchanged. Built-in fonts and normal 12-character names suffice.

Sweeps and silent candidate checks share a 100 ms wall-clock display limit. Only changed regions are
redrawn. The counter respects zones, temporary exclusions, expiry/undo and the existing zone fallback
to filled members when no SCAN ADD member remains eligible. A 125-byte filled-zone bitmap accompanies
the existing scan bitmap: zone membership is read during the initial channel enumeration, not on each
hop. Counters use RAM on display refresh; normal selected-channel loads remain. Explicit side/zone/
memory changes and programming completion rebuild the cache. RF dwell and resume policies are untouched.

`python tests/scan_view_host.py --sanitize` compares production selection against a direct-record
reference over sparse/dense lists, both directions, 999 slots, skips, zone fallback, expiry, empty lists
and VFO. It also checks redraw cadence/clock wrap and receive/hold/TX/start/stop transitions.
`python tests/ui_preview.py` checks pixel bounds and incremental/full redraw parity for both sides,
single/dual layouts, all three display modes and 999/999. Preview images are in `docs/scan-display/`.
Host checks cannot establish real scan throughput; compare the same list on hardware. A related UI+
version boots on one NRF; this upstream-font version has not been flashed. Sizes are in `testing.md`.
