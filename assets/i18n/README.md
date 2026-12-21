# Firmware UI translations (`assets/i18n/`)

Each JSON file maps `S_*` string IDs to the text compiled into the radio firmware when that language is selected with `UI_LANG` in `features.mk`.

| `UI_LANG` | File | Generated header | Notes |
| --- | --- | --- | --- |
| `0` | `en.json` | `src/ui/i18n_en.h` | Default. Uses the built-in 5x7 ASCII font only (zero CJK overhead). |
| `1` | `zh-CN.json` | `src/ui/i18n_zh_cn.h` | Simplified Chinese. Subsets `src/ui/font_cjk.c` (11x10, Droid Sans Fallback, Apache-2.0). |

## Regenerate and check

```sh
python3 tools/mki18n.py          # regenerate headers and src/ui/font_cjk.c (needs libfreetype2 + gcc)
python3 tools/mki18n.py --check  # verify key parity, byte/column budgets, headers and glyph coverage (stdlib only)
```

## Constraints

- Do not exceed the byte limits checked by `tools/mki18n.py --check`: static `.bss` buffers (`s_title[15]`, `s_right[16]`, `UiMain_t.bottom[22]`, `UiSide_t.label[13]`, etc.) stay fixed in size because `.bss` RAM is full.
- Keep `APP_MonState` and remote protocol replies (`!set`, `!font`, etc.) in ASCII English.
- Keep `CORE_BUILD=1` unchanged (the core image does not include `font_cjk.c`).

## Add a language

1. Copy `en.json` to `<code>.json` and translate the values while keeping the exact key set and length limits.
2. Add the language to `LANGS` in `tools/mki18n.py`, `src/ui/i18n.h`, `features.mk`, `web/lib/features.js`, and `web/tools/mksite.py`.
3. Add a licensed open-source font entry to `docs/THIRD-PARTY.md` if the language needs non-ASCII glyphs.
4. Run `python3 tools/mki18n.py` and `python3 tools/mki18n.py --check`.
