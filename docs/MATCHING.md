# Matching build: stock V0.27 rebuilt from source

`tools/build_matching.py` turns the stock `app.bin` into assembly that the open toolchain (clang, ld.lld) rebuilds byte for byte. It
proves that the toolchain and `tools/mkufw.py` are right. It is not how our firmware is built, and `make ufw` doesn't need it.

```powershell
python tools/build_matching.py --toolchain E:/toolchains/pi32v2-llvm/bin --isa E:/pi32v2-isa
```

You need `firmware/stock-nrf-v0.27-hw1.7.ufw`, MM9PDY's to-stock patch in `firmware/` ([BUILDING](BUILDING.md), section 2), the toolchain
and a pi32v2-isa checkout. It takes about 2 minutes and stops at the first step that doesn't match:

| Step | Output | Check |
| --- | --- | --- |
| Source from `app.bin` (`tools/mkasm.py`) | `build/stock/app.S` | each text line assembles to the stock bytes; the rest stays `.byte` (data, block openers, encodings the assembler would shorten) |
| clang + ld.lld (`matching/stock.ld`) | `build/stock/app.rebuilt.bin` | identical to stock `app.bin` (490,184 bytes) |
| `tools/mkufw.py` | `build/stock-rebuilt-v0.27.ufw` | identical to the stock file, sha256 `811b4b37…9128` |
| + the loader from MM9PDY's patch 1.1.0 | `build/open-uv5r-mini-nrf-v0.27-flashable.ufw` | identical to the published to-stock image, sha256 `adaef30b…5670` |
| `tools/flashcheck.py` | | the flasher's image checks pass |

`build/stock/app.S` and every image here are Baofeng's code: they stay in `build/`. Only the tools and `tools/symbols.txt` (names and
addresses) are in git.
