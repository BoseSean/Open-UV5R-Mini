# Optional 16-character channel names

Depends on [PR #156](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/pull/156). Its built-in 9x12 font keeps extended names single-line in NAME and NAME + FREQ. This change reuses that font; no extra font installation or optional slot is required.

Enable **16-character names · 9×12 scrolling** under **Programming and memory** in the web builder,
or build with `ENABLE_CHANNEL_NAMES16=1`. The default is `0`.

With the option enabled, the radio's CH NAME editor and web CPS accept up to 16 printable ASCII
characters. In NAME and NAME + FREQ display modes the name occupies one 9×12 line. A long selected name waits three
seconds, moves in nine-pixel steps every 350 ms, holds its end for three seconds, then returns to the
start without repeating. The final step can be shorter so the last character is fully visible.
Inactive names stay at the start. Channel/display changes, typing, scanning, transmitting and font
reloads reset the scroll. Frequency and channel-number display modes retain their existing layout.

The selected optional NAME font slot is used when it contains a valid font of any size. The name is drawn
in that font's own cell and scrolls in steps of its width. Otherwise the build uses the bundled original 9×12
glyphs from `assets/fonts/ui-plus-9x12.txt`. Empty or corrupt slots do not cause wrapping. No font upload is
required; the system-font selection is independent.
`python tools/mkfont9x12.py --check` verifies the bundled table against that pixel art.

## Scrolling preview

![16-character name scrolling in NAME + FREQ](screenshots/channel-name-scroll.gif)

Rendered by the production screen code with no optional font selected, enlarged 4x
without smoothing. The active name is `KJ7IY COLTON VHF` (16 characters). Its frequency
stays fixed. Frames are taken at 0, 3000, 3350, 3700, 4050 and 7050 ms. The GIF repeats
for demonstration; the radio scrolls once per selection and returns to the start.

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

Host tests cover storage boundaries, app-struct size, invalid records, suffix corruption,
write failures, disabled-mode preservation, C/JavaScript CRC agreement, cable/Bluetooth
protocol mapping, calibration fences and font/scroll pixels. With the option disabled,
all 48 previews match PR #156's renderer byte for byte.

The underlying implementation was tested in UI+ build `ui-names16-bb1f9bb7` on an NRF
HW V1.7 radio: 249 channels, including 166 extended names, and all backed-up codeplug
areas matched after update and cold restart. The operator confirmed single-line
scrolling without wrapping. That result predates the later legacy-upload suffix
invalidation changes. The exact rebased binary still requires hardware validation;
NRFB hardware testing also remains outstanding.

## Size and checks after PR #156

Debug builds based on #156 (`ea92760`), with all default features and SDK libraries
included. Both fonts are already built in by that PR and are not duplicated.

| System image | PR #156 | Names16 off | Names16 on | Free when on |
| --- | ---: | ---: | ---: | ---: |
| NRF | 229,736 B | 229,752 B | 231,640 B | 79,656 B |
| NRFB | 230,152 B | 230,168 B | 232,056 B | 79,240 B |

Relative to #156, the enabled option adds 1,904 bytes of system image on either target
and 48 bytes of `.bss` after alignment. Disabled, it adds 16 bytes of system image and no static RAM. `.data` and
`.ram2` are unchanged. Core image prefixes match #156 for both variants. Both NRF packages passed installer integrity and wrong-kind refusal checks; NRFB is linked, not packaged or flashed.

Linux `make check` passed, including CPS, enabled/disabled storage and protocol checks,
font selection, full 16-character scroll endpoints, fixed frequency rows, one-pass
return and redraws through scan, TX, side selection, typing, RX-only and display modes.
Two existing 32-bit ABI mutation cases skip on the 64-bit host; target ABI assertions
compile. Stock-container checks need local stock files and are verified separately
for NRF. Actual-driver CHIRP checks passed with names disabled and enabled
on all three simulated links using unchanged driver commit
`02f134126cf2967766882ff86f07f20a8f3b66e3`.

The rebase includes #156’s separate display preference: CHIRP settings work with
NAME + FREQ selected, while its channel-name editor remains limited to 12 characters.
