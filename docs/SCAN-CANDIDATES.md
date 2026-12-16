# Shorter checks for silent FM scan candidates

An RSSI hit is a reason to check a channel, not proof that usable audio is present. The fast scanner
already separates quick level probes from full candidate checks. A candidate whose hardware squelch
never opens currently consumes 300 ms even when it remains silent.

FM candidates now start with a 120 ms check. Any observed hardware carrier promotes that check to the
existing 300 ms budget without restarting its elapsed timer; that promotion survives a fading carrier.
A real carrier with an RX tone retains the existing additional 400 ms tone allowance. Audio opening
wins over timeout. AM, USB and broadcast FM retain 300 ms, and the non-fast/squelch-zero path retains
60 ms. Probe settling, thresholds and frequency steps are unchanged. There is no per-channel history,
additional static RAM, flash write or new setting.

This follows the quick-probe/longer-confirmation approach used by
[UV-K1/K5 V3 firmware](https://github.com/armel/uv-k1-k5v3-firmware-custom/blob/f8dc1c4e4a01508ddcb2b92ed6f4860a06a205e6/App/app/chFrScanner.c#L1013-L1017).
That project's optional faster channel scan uses 90 ms and
[notes missed signals around 60 ms or below](https://github.com/armel/uv-k1-k5v3-firmware-custom/blob/f8dc1c4e4a01508ddcb2b92ed6f4860a06a205e6/App/app/chFrScanner.c#L1169-L1173).
Our 120 ms proposal leaves a larger initial window while retaining longer confirmation for carriers.
This is a design comparison, not proof of equivalent sensitivity or a recovered Icom scan algorithm.
No code from another firmware is included.

The rejected-candidate budget is 180 ms shorter (60%). In an NRF fork carrying this change, one user
reported approximately seven seconds for roughly 100 memories and said it seemed faster. That is an
informal full-pass observation, not a controlled before/after test or evidence that weak signals cannot
be missed. A carrier first opening after 120 ms can still be missed. Weak/fading FM, correct/wrong
CTCSS/DCS, antenna conditions and NRFB reception need hardware comparison before treating this timing
as validated for all conditions. The change affects dwell, not frequency/channel resolution.

`python tests/scan_candidate_host.py --sanitize` executes the production app scheduler and scan timer
with controlled receiver events: mode eligibility, carrier at the short deadline, fading, tone/audio
arrival, full wrong-tone budget, resume modes, skip/restart, and FAST_SCAN on/off. Target sizes and
platform limitations are recorded in `testing.md`.
