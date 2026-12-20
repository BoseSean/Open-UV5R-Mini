# Optional 16-character channel names

Enable **16-character names · 9×12 scrolling** under **Programming and memory** in the web builder,
or build with `ENABLE_CHANNEL_NAMES16=1`. The default is `0`.

With the option enabled, the radio's CH NAME editor and web CPS accept up to 16 printable ASCII
characters. In NAME and NAME + FREQ display modes the name occupies one 9×12 line. A long selected name waits three
seconds, moves in nine-pixel steps every 350 ms, holds its end for three seconds, then returns to the
start without repeating. The final step can be shorter so the last character is fully visible.
Inactive names stay at the start. Channel/display changes, typing, scanning, transmitting and font
reloads reset the scroll. Frequency and channel-number display modes retain their existing layout.

The selected optional NAME font slot is used when it contains a valid 9×12 font. Otherwise the build
uses the bundled original 9×12 glyphs from `assets/fonts/ui-plus-9x12.txt`. Empty, corrupt or differently
sized slots do not cause wrapping. No font upload is required; the system-font selection is independent.
`python tools/mkfont9x12.py --check` verifies the bundled table against that pixel art.

## Storage and compatibility

This implements the separate-storage approach discussed in [issue #73](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/73).

| Interface or area | Format |
| --- | --- |
| Stock channel | 32 bytes, with the existing 12-byte name at offsets 20–31 |
| Installed app interface | `Channel_t` remains 36 bytes, including `name[13]`; apps and CHIRP see the stock prefix |
| Extra characters | 999 records of 8 bytes at physical `[0xBE000, 0xC0000)`: four suffix bytes followed by a little-endian CRC32 |
| Programming capability | Read four bytes at virtual `0x9044`: `UIN1` when enabled, `FF FF FF FF` when disabled |
| Programming suffix window | Virtual `[0xD000, 0xF000)` maps to the physical suffix allocation only when enabled |

The CRC covers the four stock RX bytes, the exact twelve stock name bytes and four suffix bytes,
with seed `0x55494E31`, polynomial `0xEDB88320` and final XOR `0xFFFFFFFF`. Invalid suffixes fall back
to the stock name. Ordinary app channel edits retain a matching suffix; renaming and deleting handle
it explicitly. The existing sector buffer is reused, with no font-sized RAM cache.

The centralized map in `src/driver/extflash_map.h` reserves these two sectors even when disabled.
The disabled build neither advertises nor reads/writes the extension, and its flash fence refuses
suffix writes. Stored suffixes remain available after re-enabling. Host checks verify alignment,
bounds and non-overlap with declared allocations, stock resources and calibration. Changing this
allocation later requires migration. Other forks with different allocations must be checked separately.

Web CPS keeps suffixes through edits, CSV, sorting, moving and compaction. Backup version 2 includes
them; version 1 backups still load. Before uploading changes involving suffixes it checks the radio's
capability and refuses unsupported firmware before any channel write, with instructions to enable
the build option. It does not silently truncate a long name.

## Limits and validation

Suffix sectors use the existing erase/rewrite mechanism, not a journal. Interrupted sector writes
can lose other suffixes in that sector; a valid stock prefix remains independently readable.
A legacy programming session that changes RX or the prefix clears the first suffix byte before
changing the channel. This only clears NOR bits, without erasing the sector or neighboring suffixes.
Restoring that channel through CHIRP cannot revive the cleared suffix. A failed suffix clear refuses
the write. Keep a CPS backup of extended names.

### CHIRP uploads, moves and deletion

CHIRP reads and writes the stock channel records. It does not transfer suffixes.
A session that reads the `UIN1` capability manages suffixes itself, as both web editors already do.
Other sessions are treated as legacy writers; the distinction resets at every programming handshake.
The firmware also checks each suffix against the current record when reading a name:

| Operation | Result |
| --- | --- |
| Unchanged upload or edit of tone, power or scan inclusion | The matching suffix remains readable. |
| Change RX frequency or the first 12 name bytes through CHIRP | The old suffix is cleared; only the uploaded prefix is displayed. |
| Delete through CHIRP | The suffix is cleared and the stock record is empty, so no name is displayed. |
| Move or swap through CHIRP | Only stock prefixes move. A changed destination identity clears its suffix; CHIRP cannot preserve the moved tail. |
| Move, sort, swap or delete through this web CPS | The suffix follows its channel, or is cleared with deletion. |
| Rename/delete on the radio | The suffix is updated/cleared explicitly. |

The checksum identifies content, not a unique channel or upload generation. Two
channels with identical RX bytes and 12-byte prefixes cannot be distinguished by
this check. Changes made with this option disabled, by other firmware, or by a capability-aware writer
that fails to maintain its suffixes can still expose an old suffix when the exact identity is restored. This is a documented format limitation, not a promise
that all channel moves retain 16 characters. Use the extended-name CPS backup to
preserve the complete names.

`python tests/chirp_host.py --names16 --chirp /path/to/chirp` exercises CHIRP's
unchanged UV5RMini driver against real `program.c` and `channels.c` using simulated
flash. It covers unrelated edits, RX/name edits, deletion, move/swap, unchanged
reuploads, restoration after deletion or identity edits, sector boundaries and slot 999, over cable, Bluetooth, and cable in a
Bluetooth-enabled build. The regular command still checks the default build.

Host tests cover storage boundaries, app-struct size, invalid records, all single-bit suffix
corruptions, write failures, disabled-mode preservation, C/JavaScript CRC agreement, cable/Bluetooth
protocol mapping, calibration fences and font/scroll pixels. All 44 default screen previews match current upstream `917c2de` byte for byte.

The underlying implementation was tested in UI+ build `ui-names16-bb1f9bb7` on an NRF UV-5R Mini,
hardware V1.7: 249 channels, including 166 extended names, and all backed-up codeplug areas matched
after update and cold restart. The operator confirmed single-line scrolling without wrapping. This
focused extraction has additional host/build validation; its exact binary has not been tested on a
radio. NRFB hardware testing remains outstanding.

Debug builds stacked on the NAME + FREQ contribution (`0c92535`), with all default
features and SDK libraries included. Both features share the bundled 9×12 renderer;
neither requires occupying an optional font slot.

| System image | NAME + FREQ, compact off | Names16, compact off | Names16 + compact fonts | Free with both |
| --- | ---: | ---: | ---: | ---: |
| NRF | 226,984 B | 229,992 B | 231,032 B | 80,264 B |
| NRFB | 227,416 B | 230,424 B | 231,448 B | 79,848 B |

With names16 disabled, sizes are 226,984/227,416 B without compact fonts and
229,096/229,528 B with them (NRF/NRFB). The latter is 16 B above the standalone
NAME + FREQ compact build; disabled features are not advertised to programmers.

The enabled option adds 56 bytes of `.bss` versus the NAME + FREQ base, with `.data` and `.ram2`
unchanged. The disabled build adds no static RAM. Core ELF files match upstream for
both variants. NRF packaging and installer integrity checks passed; NRFB was linked
but not packaged or flashed because no corresponding stock container was available.

The full Linux `make check` recipe passed. Its ABI mutation check reports two
pre-existing 32-bit-only cases skipped on the 64-bit host; target builds retain
the actual ABI size assertions. Both `python tests/chirp_host.py` and its `--names16` variant passed on all
three simulated links using unchanged CHIRP commit
`02f134126cf2967766882ff86f07f20a8f3b66e3`. `node tests/cps_host.mjs` passed.

All four combinations of the long-name and compact-font switches are covered by
renderer tests and NRF/NRFB builds. Combined-view tests check the full 16-character
name, the final scroll pixels, a fixed frequency row, one-pass return and transitions
through scan, TX, side selection, typing, RX-only and display modes. `make check`
runs these tests. Exact-build hardware validation remains pending.
