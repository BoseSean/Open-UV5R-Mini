# UI+ uploadable fonts

Optional pixel fonts for Open UV-5R Mini v1.0.25's font uploader. They are not
included in the default firmware build. Each file occupies one 2048-byte font slot.

| File | Cell | Use |
| --- | --- | --- |
| [ui-plus-9x12.fnt](ui-plus-9x12.fnt) | 9 x 12 | Channel names; 12 characters occupy 108 pixels |
| [ui-plus-6x6.fnt](ui-plus-6x6.fnt) | 6 x 6 | Compact text; eligible for menus and settings |

![Exported glyphs enlarged four times, not a radio screenshot](preview.png)

These are the original UI+ artwork from the
[UI+ fork](https://github.com/jnicola/Open-UV5R-Mini-UI-), exported without
resampling. Each cell includes a blank right column and bottom row. The 64 glyphs
cover ASCII space through underscore, with uppercase letters, digits and punctuation.
Zero has a slash. Lowercase is displayed as uppercase by the firmware.

## Try a font

Use a radio running firmware with the uploadable-font feature, introduced in
v1.0.25. Older UI+ firmware needs that feature integrated before accepting fonts.

1. Open the upstream [Tools page](https://megathelegend.github.io/Open-UV5R-Mini/remote.html)
   and connect to the radio in its normal operating mode.
2. In Fonts, open a `.fnt` file and inspect its preview.
3. Choose a slot. If it already contains a font you want to keep, use Read from slot
   and Download .fnt first.
4. For 9x12, choose Channel name. For 6x6, choose the intended role, then Upload and use.
5. Use built-in restores the built-in font for the selected role.

The upstream menu renderer retains its 6x8 layout and scaling even with a 6x6 font.
Uploading the font does not add UI+'s compact layout, rounded badges, 16-character
channel storage or scrolling. These are separate firmware features.

## Edit and regenerate

Edit the pixel artwork in [9x12](../ui-plus-9x12.txt) or [6x6](../ui-plus-6x6.txt),
then run from the repository root:

```sh
python tools/export_ui_plus_fonts.py
python tools/export_ui_plus_fonts.py --check
```

The exporter uses Python's standard library. No firmware build is needed.
Keep the artwork, generated files and previews together when contributing changes.

## Licence and attribution

The artwork and exports use the repository's [licence](../../../LICENSE.md),
including the Commons Clause and credit condition. They are original UI+ artwork;
no third-party font was converted. Credit
[Open UV-5R Mini](https://github.com/MegaTheLEGEND/Open-UV5R-Mini) when sharing them,
and include LICENSE.md with redistributed font packages.

The uploadable files still need a physical-radio test. Prior use of the compiled-in
UI+ fonts does not establish that the new upload and selection path works on a radio.

Host validation on 2026-12-12 against upstream v1.0.25:

- The upstream browser parser accepts both files and repacks them byte for byte.
  All 64 glyphs, including spacing, match the source artwork. A corrupted pixel is rejected.
- The upstream C reader accepts both files and renders `A` with the expected pixels.
  The temporary host-test copy omits serialguard.c's embedded-only section attribute
  for macOS compilation; the font reader itself is unchanged.
- Export and preview regeneration checks pass.
- The existing `tests/fontpack_host.mjs` checks pass. The broader `make check` run
  stops in the unchanged `appdata_host` test because macOS Clang rejects its
  embedded `.ram2.appdata` section attribute.

Run the browser-format check with Node and the upstream codec:

```sh
node tests/ui_plus_fontpack_host.mjs
```
