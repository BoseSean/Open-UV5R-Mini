# Optional 16-character channel names

Enable **16-character names · 9×12 scrolling** under **Programming and memory** in the web builder,
or build with `ENABLE_CHANNEL_NAMES16=1`. The default is `0`.

With the option enabled, the radio's CH NAME editor and web CPS accept up to 16 printable ASCII
characters. In NAME display mode the name occupies one 9×12 line. A long selected name waits three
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
A legacy programmer that changes RX or the prefix invalidates the suffix. Restoring exactly the
same RX and prefix can make an older suffix valid again. Keep a CPS backup of extended names.

Host tests cover storage boundaries, app-struct size, invalid records, all single-bit suffix
corruptions, write failures, disabled-mode preservation, C/JavaScript CRC agreement, cable/Bluetooth
protocol mapping, calibration fences and font/scroll pixels. All 44 default screen previews match
upstream `e89fffe` byte for byte.

The underlying implementation was tested in UI+ build `ui-names16-bb1f9bb7` on an NRF UV-5R Mini,
hardware V1.7: 249 channels, including 166 extended names, and all backed-up codeplug areas matched
after update and cold restart. The operator confirmed single-line scrolling without wrapping. This
focused extraction has additional host/build validation; its exact binary has not been tested on a
radio. NRFB hardware testing remains outstanding.

Debug builds with all default features and SDK libraries included:

| System image | Upstream e89fffe | Option off | Option on | Free with option on |
| --- | ---: | ---: | ---: | ---: |
| NRF | 225,368 B | 225,384 B | 228,216 B | 83,080 B |
| NRFB | 225,800 B | 225,800 B | 228,648 B | 82,648 B |

The enabled option adds 48 bytes of `.bss` versus upstream, with `.data` and `.ram2` unchanged.
The disabled build adds no static RAM. Core ELF files match upstream for both variants. NRF UFW
packaging and integrity checks passed; an NRFB stock container was unavailable, so NRFB was linked
but not packaged or flashed.

The host check recipe completed on macOS with a local compiler wrapper for ELF section annotations,
macOS fortify macros and deprecated-library warnings. The existing MORSE 1.5 behavior test reports
its own skip. The Linux container runtime stalled, so an unmodified Linux `make check`/CI run is
still needed. Web make-plan checks passed; these host workarounds are not part of the contribution.
