# Automatic full-battery voltage

Replaces PR #94's BATT CAL menu with automatic upward learning. The percentage is still a voltage estimate,
not a measurement of the battery's capacity or the charger's completion signal.

## Behaviour

- With no valid saved record, the full reference starts at raw ADC step 177, about 7.7 V. The original
  one-step margin in the percentage curve remains. The initial percentage can overestimate charge.
- The existing one-second `BATTERY_Watch` supplies readings. After the load settles, every reading must
  exceed the reference for 60 one-second intervals (61 samples). The lowest whole ADC step in that window
  becomes the new reference. A brief peak cannot set it higher than the rest of the window.
- A reading at or below the reference, an invalid or out-of-range reading, an unknown or changed load,
  sleep, or transmit restarts qualification. The existing five-minute transmit-recovery period does not count.
  Learning runs while awake, with no open app or received audio; it does not require the inferred charging flag.
- Nothing is learned while the radio counts itself as charging, because the charger holds the voltage up. It learns
  the battery's own voltage after the plug is out.
- The reference only rises, up to the PR's raw step 202, about 8.8 V. Leave the radio awake at a steady load
  near the end of a full charge to learn it. Partial charges can raise the initial reference in steps.
- `FULL_HOLD_SECONDS` in `src/app/battery.c` sets the duration at build time, from 1 through 255 seconds.
  There is no manual calibration step.
- A replacement pack with a lower full voltage will not lower a previously learned reference by itself. The hidden
  menu item BATT RESET forgets it, and learning starts again from about 7.7 V.

The icon's bars follow the percentage: one for each quarter begun, so 100 % shows all four. The low-battery
warning still uses the factory steps.

## Storage and memory

The existing 32-byte record at `0xA920` is reused: `B`, raw value, its inverse, `C`, then zeros. Valid PR #94
records carry forward; missing, corrupt, out-of-range or previously cleared records use the default.
The RF calibration and its battery thresholds are not changed.

Only a confirmed increase calls `STORE_Put`, which preserves the other records in the same sector.
There are at most 25 successful increases from the initial value to the upper bound before the record is
reset or erased. A failed write restores the prior reference and requires a new qualifying minute before
retrying. Without saving enabled or usable flash, learning works for the current power session only.

Tracking adds two `uint8_t` variables: the candidate minimum and interval counter. It reuses the existing
sample cadence and load/recovery state; no sample history, heap allocation, timestamp or new flash record.

Matched builds against PR #94 head `3df28c9796ca8f3c3fa90e1b5b3866abd3c0dea9`, with the same build identifier,
SDK libraries and default features, using the site's pi32v2 WebAssembly toolchain:

| Build | PR #94 system bytes | Automatic system bytes | Change |
| --- | ---: | ---: | ---: |
| NRF | 220,244 | 220,084 | -160 |
| NRFB, debugging enabled | 220,884 | 220,644 | -240 |

Both builds have 55,200 bytes of `.bss`, down from 55,208; the other allocated RAM sections are unchanged.
Removing the menu offsets the tracking state. The system image limit is 311,296 bytes.

## Validation

- `python3 tests/battery_full_host.py`: passed with saving enabled and disabled. Covers duration, spikes,
  interrupted windows, invalid values, load changes, sleep, transmit recovery, bounds, saved-record validation,
  restart restoration, failed writes and bounded write counts. Percentage curves are monotonic and bounded
  with and without factory calibration. The persistence tests compile the actual load/save functions from `app.c`.
- Existing `charge_host.c`: all passed (macOS section-name mapping used for this host-only build).
- `tests/settings_host.py`: passed, including existing storage preservation tests.
- `tests/web_make_host.py`: 24 runs, no differences.
- UI preview, flasher guard and external-flash fence checks: passed (stock-image guard checks skipped in this worktree).
- NRF and NRFB debug firmware images compiled and linked with all default features and SDK libraries.
- `make check`: passed through the new battery tests and existing API/input/feature/launch checks, then stopped
  in unchanged `src/app/appdata.c`: the macOS host compiler rejects the ELF `.ram2.appdata` section name.
- No radio test or flash. Native `make ufw-nrfb` packaging was not run: this machine has the WebAssembly
  compiler and NRF stock file, but no native pi32v2 toolchain or NRFB stock file.
