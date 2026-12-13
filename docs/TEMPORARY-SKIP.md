# Temporary scan skip

MENU → SCAN → SKIP TIME selects SESSION, 5 MIN, 10 MIN or 15 MIN. SESSION preserves the previous
until-power-off behavior. Changing the setting affects new skips; existing timers keep their remaining time.
Each timed exclusion starts when that entry is skipped, not when scanning starts.

While scanning is holding on a signal:

- Press `0` to skip the current channel or VFO frequency and continue scanning.
- Or set MENU → SYSTEM → BUTTON MAP → `= PRESS` or `= DOUBLE` to TEMP SKIP, then use that gesture.
- Press `1` while scanning to clear all exclusions, including session and timed entries.

Stopping and restarting a scan retains the exclusions. Power-off clears them. The duration preference and
button mapping are saved; temporary exclusions are not. Skipping never changes SCAN ADD or zone membership.
TEMP SKIP does nothing unless the scanner is holding on a signal. Side-button dispatch retains the existing
key-lock, TX/PTT, menu and frequency-entry guards. SEARCH mode ends scanning on a signal, so this action is
intended for TIME or CARRIER resume mode, where scanning is still active while holding.

## Capacity and timing

Session memory-channel skips use the existing bitmap and cover all 999 channels. A shared pool of 10 words holds
VFO frequencies and timers: a timed memory-channel skip uses one word, a session VFO skip uses one, and a timed
VFO skip uses two. Thus the pool holds 10 timed memory-channel skips or 5 timed VFO skips, or a mixture. With a
full pool, a new exclusion is refused with SKIP LIST FULL and scanning stays on that signal. Existing exclusions
are preserved. This replaces the old VFO-only list's automatic restoration of its oldest entry when full.

Timers use one-second resolution, rounded up, and run in the existing periodic service outside the scan loop.
Normally an entry returns within about two seconds after its selected duration, never early. A long TX, sleep or
other operation that delays service is caught up using elapsed time; starting a scan also catches up before the
first candidate. The unsigned millisecond calculation handles clock wraparound. No expiry causes a flash write.

## Storage and scan work

The duration selector occupies MODE_REC bytes 27–28 (value 0–3, then `T`). Older or invalid records default to
SESSION. TEMP SKIP uses action ID 18, leaving all existing IDs and app action IDs unchanged.

The memory-channel bitmap lookup and the VFO frequency lookup are unchanged. `scan_next`, `scan_hop` and `skipped`
are identical to upstream `775adb0`'s source. There are no per-candidate timestamp checks,
extra flash reads, added scan delays or changes to the probe/dwell constants. Periodic timer service is bounded by
10 words; it still takes some CPU time, so zero wall-clock impact has not been established on physical hardware.
Removing an expired VFO fills its slot with the last frequency and retargets that frequency's timer, instead of
shifting the frequency list. The list order has no meaning to the scan lookup.

Measured against upstream `775adb0` with the SDK libraries and all default features enabled:

| Resource | Upstream baseline | With timed skip | Change |
| --- | ---: | ---: | ---: |
| NRF system image | 218,868 bytes | 219,620 bytes | +752 bytes |
| NRFB debug system image | 219,540 bytes | 220,292 bytes | +752 bytes |
| Skip state | 196 bytes | 172 bytes | −24 bytes |
| System `.bss` section | 55,200 bytes | 55,200 bytes | 0 |
| System `.ram2` section | 35,044 bytes | 35,020 bytes | −24 bytes |

The full app image remains 424,800 bytes because its layout has fixed slots. The NRF system has 91,676 bytes
free; NRFB debug has 91,004. The smaller pool saves RAM, and placing the counters in alignment padding
accommodates timer bookkeeping. The duration preference fits existing `.bss` padding. RAM2 has 36 bytes
remaining; program-flash headroom must not be mistaken for RAM headroom.

## Validation

- `python tests/scanskip_host.py --sanitize`: per-entry durations, session behavior, renewal, invalid values,
  mixed/full pools, simultaneous expiry, clock wrap, delayed service and clearing; ASan/UBSan pass.
- The same command tests extracted production app functions: saved duration and button mappings, absent/invalid
  records, no redundant record writes, single/double-click dispatch, guard conditions and full-list feedback.
- Help checks pass. NRF release and NRFB debug link with all default features and SDK libraries.
- The NRF UFW passes CRC, pinned loader, write-range and stock-byte checks.
- The broader `make check` stops in unchanged `appdata_host` on macOS Clang's rejection of embedded section
  attributes. Full-image key emulation was not run: this checkout lacks the native pi32v2 tools/ISA checkout needed by `keys_emu.mjs`.
- Physical button timing, expiry and scan-speed checks are pending in testing.md. This build has not been flashed.
