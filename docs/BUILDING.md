# Building the firmware

How to go from a fresh clone to a file you can put on the radio. Tested on Windows 11 in PowerShell (2026-11-22).
Check which kind your radio is first (README, "Which radio").

## 1. Install the tools (once)

| Tool | What for | Where |
| --- | --- | --- |
| Python 3.10+ | the build scripts and the flasher | python.org, or the Microsoft Store |
| `pip install pyserial` | the flasher talks to the cable | |
| git | getting the code | git-scm.com |
| MSYS2 | `make` and the small Unix tools it calls | msys2.org; then in the MSYS2 shell: `pacman -S make` |
| pi32v2-llvm | the compiler for the radio's CPU | [releases](https://github.com/jvitkauskas/pi32v2-llvm/releases) (Windows x64); unzip, e.g. to `E:\toolchains\pi32v2-llvm` |
| a host gcc (optional) | `make check` and the PC tests | MSYS2: `pacman -S mingw-w64-x86_64-gcc` |
| Node.js (optional) | the page-builder marker check in `make check`; `python web/tools/mksite.py` must have made `build/site` | nodejs.org |

## 2. Get the stock files (once)

Two files go in `firmware/` (git never stores them):

1. **The stock firmware**, `firmware/stock-nrf-v0.27-hw1.7.ufw`: the link is in README, "Which radio".
2. **MM9PDY's to-stock patch**, `firmware/uv5rmini-fw-to-stock-nrf-v0.27-hw1.7-1.1.0.patch.json`, from
   [pskillen/mm9pdy-firmware](https://raw.githubusercontent.com/pskillen/mm9pdy-firmware/main/releases/baofeng-uv5rmini/to-stock/uv5rmini-fw-to-stock-nrf-v0.27-hw1.7-1.1.0.patch.json).
   It adds the stock update loader, which the radio needs to install a file over the cable.

Then check and unpack the stock file:

```powershell
python tools/setup.py
```

It should say `NRF, firmware V0.27 ok`.

## 3. Open a terminal for building

In each new PowerShell window, add MSYS2's tools to the **end** of the path (at the front, its gcc would hide your
normal one and the PC tests would fail):

```powershell
$env:Path += ";C:\msys64\usr\bin"
```

### Linux

The same commands work in a normal shell, with `python3` in place of `python`, the system's `make` and `gcc`, and the
pi32v2-llvm release for Linux. The Makefile and the tests run `python3` outside Windows; set `PYTHON` to use another
one. `tests/updater_host.py` runs on Linux too.

## 4. Build

```powershell
make ufw TOOLCHAIN=E:/toolchains/pi32v2-llvm/bin
```

That's the one command you need. It compiles the firmware (`build/fw/firmware.bin`), makes the stock base with the
loader once (`build/stock-flashable-reference.ufw`), and writes **`build/open-uv5r-mini.ufw`**, then checks it. It
should end with `ALL OK`.

`firmware.bin` is put together from parts: the core, the system and one module per app
([PATCH-UPDATE](PATCH-UPDATE.md)). A change to an app alone can go into a running radio without a full update:
`python tools/radio_update.py apps --port COM5 --image build/fw/firmware.bin --only SNAKE`. Keep the `firmware.bin`
the radio runs: with `--from` a system update is a few KB. A new app needs a line in `src/module/modules.def`
(then `python tools/mkapi.py`); so does a function an app uses for the first time.

On Windows, `build.bat` in the repo folder does the same in one step (double-click it, or run it from a terminal;
extra arguments go to make, e.g. `build.bat ENABLE_CHIRP=0`). It expects MSYS2 at `C:\msys64` and the toolchain at
`E:/toolchains/pi32v2-llvm/bin`; set `MSYS_BIN` or `TOOLCHAIN` first if yours are elsewhere.

Other targets:

| Command | Result |
| --- | --- |
| `make TOOLCHAIN=...` | only `build/fw/firmware.bin` |
| `make ufw TOOLCHAIN=...` | the update file for the cable, `build/open-uv5r-mini.ufw` |
| `make flashimg TOOLCHAIN=... BACKUP=firmware/backups/internal-....bin` | the whole-flash image for the rescue route, `build/open-uv5r-mini-flash.bin`: your own backup with our app put in (only the app area changes) |
| `make check` | the host tests with gcc and node; no pi32v2 compiler needed, but `python web/tools/mksite.py` must have made `build/site` (the RF marker check fails loudly without its toolchain) |
| `make clean` | deletes `build/fw` |
| `make ufw-nrfb TOOLCHAIN=...` | an **NRFB (stock V0.04)** build, `build/open-uv5r-mini-nrfb.ufw` (below) |

### NRFB radios (stock V0.04)

`make ufw-nrfb` links the same compiled code, with the same switches, for the other kind of UV-5R Mini (hold `8` at
power-on: `5RMINI NRFB`). It needs `firmware/stock-nrfb-v0.04-hw1.7.ufw` and MM9PDY's NRFB to-stock patch,
`firmware/uv5rmini-fw-to-stock-nrfb-v0.04-hw1.7-1.0.0.patch.json` (in his
[mm9pdy-firmware](https://github.com/pskillen/mm9pdy-firmware) repo, `releases/baofeng-uv5rmini/to-stock/`). It
writes `build/open-uv5r-mini-nrfb.ufw` (`make nrfb`: only `build/fw/firmware-nrfb.bin`). There is one codebase,
compiled once; the linker picks `src/variant/nrf.c` or `src/variant/nrfb.c`, which hold all that differs
(`src/variant.h`).
**It has run on one NRFB radio**: someone flashed it from the web page, and it starts with its calibration read ([issue 1](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/1), 2026-12-03). Nobody on this project has one. The web page builds and flashes both
kinds; `tools/uv5r_flasher.py` takes the kind from the stock file you give it. Never put an NRFB file on an NRF radio or the other way round.

### NRFB radios shipped with V0.05

`make ufw-nrfb05 TOOLCHAIN=...` puts the same NRFB firmware into the V0.05 stock file. It needs
`firmware/stock-nrfb-v0.05-hw1.7.ufw` and `firmware/uv5rmini-fw-to-stock-nrfb-v0.05-hw1.7-1.1.2.patch.json` (a copy is in
`web/vendor/mm9pdy/`), and writes `build/open-uv5r-mini-nrfb-v0.05.ufw`. Flash it with
`tools/uv5r_flasher.py --stock firmware/stock-nrfb-v0.05-hw1.7.ufw`. A V0.05 radio must never get the V0.04 file: it then
does not start. Not tried on a radio.

## 5. Choose features (optional)

`features.mk` switches features on (1) or off (0), as in egzumer's UV-K5 firmware. Edit it and build again;
everything that uses a changed switch is rebuilt.

| Switch | Default | What it does |
| --- | --- | --- |
| `ENABLE_CHIRP` | 1 | programming with CHIRP over the cable (UV-5R Mini driver, 115200) |
| `ENABLE_SAVE` | 1 | saving channel, VFO and settings changes; off: no flash-writing code at all |
| `ENABLE_TX` | 1 | transmitting, only in the bands allowed by default |
| `ENABLE_REGIONS` | 1 | region-specific transmit modes: the hidden REGION item (US, EU/UK, AU) and the TX LOCK modes that depend on it (GMRS, PMR446, UHF CB, each region's amateur band edges); 0 = nothing region specific, TX LOCK has only LOCKED, HAM (144–146, 430–440 MHz) and UNLOCKED |
| `REGION` | 0 | lock the image to one region: 0 = chosen in the menu; 1 US, 2 EU/UK, 3 AU (needs `ENABLE_REGIONS=1`) |
| `ENABLE_TX_UNLOCK` | 1 | the UNLOCKED TX LOCK mode; 0 = the image can't transmit outside the other modes' bands |
| `ENABLE_KEYTEST` | 0 (1 until 1.0.4; out for room) | the key test (menu item KEY TEST; VM, A/B or flashlight key held at power-on) |
| `ENABLE_APP_SPECTRUM` | 1 | MENU → APPS → SPECTRUM (`src/app/spectrum.c`) |
| `ENABLE_APP_METER` | 1 | MENU → APPS → SIGNAL METER, for fox hunting (`src/app/meter.c`) |
| `ENABLE_APP_CHANNELS` | 1 | MENU → APPS → CHANNELS, the channel book (`src/app/chbook.c`) |
| `ENABLE_APP_SYSINFO` | 1 | MENU → ABOUT → 1: SYSTEM INFO (`src/app/sysinfo.c`) |
| `ENABLE_APP_WATERFALL` | 1 | MENU → APPS → WATERFALL: the band over time as colours (`src/app/waterfall.c`) |
| `ENABLE_APP_FREQLIST` | 1 | FREQ LIST: well-known frequencies, MENU tunes there (`src/app/freqlist.c`) |
| `ENABLE_APP_MARINE` | 1 | MARINE: the VHF marine channels, receive only (`src/app/marine.c`) |
| `ENABLE_APP_TIMER` | 1 | TIMER: stopwatch and countdown (`src/app/timer.c`) |
| `ENABLE_APP_HAMREF` | 1 | HAM REF: phonetic alphabet, Q codes, RST, Morse (`src/app/hamref.c`) |
| `ENABLE_APP_SNAKE` | 1 | MENU → APPS → SNAKE (`src/app/snake.c`). With every app off the APPS section goes from the menu |
| `ENABLE_APP_FM` | 1 | MENU → APPS → FM RADIO (`src/app/fmradio.c`); the receiver starts by itself. Plays through the speaker on Sean's radio (2026-11-26; ROADMAP 3.9). Needs JieLi's FM and DAC libraries from their public SDK: clone [fw-AC63_BT_SDK](https://github.com/Jieli-Tech/fw-AC63_BT_SDK), then `sh tools/sdk/fm_libs.sh <clone>` from the repo root (copies `cpu.a`, `media.a` and the Bluetooth controller `btctrler.a` into `build/sdk/`). Without them the build leaves FM out with a warning. With them the image contains JieLi's closed library code (Apache-2.0; docs/THIRD-PARTY.md) |
| `ENABLE_APP_APRS` | 1 | MENU → APPS → APRS: position beacon out, packets in through the BK4819's FSK modem (`src/app/aprs.c`, ROADMAP 3.14) |
| `ENABLE_APP_SUBGHZ` | 1 | MENU → APPS → SUB-GHZ: 315/433 MHz remote controls, receive only (`src/app/subghz.c`, ROADMAP 3.15) |
| `ENABLE_APP_FMTX` | 0 | FM RADIO's 0 key: broadcast transmit, 87.5-108 MHz, carrier / tone / Morse ID (`src/platform/jl_sdk/fmtx.c`, ROADMAP 3.11). Its output pin is PB11 (the power switch sense) with no antenna. Runs on a radio, dummy load (2026-11-29) |
| `ENABLE_APP_FCOPY` | 1 | MENU → APPS → FREQ COPY: a nearby radio's frequency and tone into the VFO or a channel, as on the UV-K5 (`src/app/fcopy.c`, ROADMAP 3.16) |
| `ENABLE_APP_WEATHER` | 1 | MENU → APPS → WEATHER: the NOAA / Canadian weather channels, receive only (`src/app/weather.c`) |
| `ENABLE_APP_HEARD` | 1 | MENU → APPS → HEARD: the last receptions, how long and how long ago (`src/app/heard.c`) |
| `ENABLE_APP_MORSE` | 1 | MENU → APPS → MORSE: Morse heard on the selected side as text, the typed text sent on the air or played on the speaker, practice groups (`src/app/morseapp.c`, ROADMAP 3.18) |
| `ENABLE_CW_DECODE` | 1 | Morse heard on receive read live on the main screen's bottom line, as DTMF is ("CW ..."; `src/radio/morse.c`, ROADMAP 3.18) |
| `ENABLE_FAST_SCAN` | 1 | scanning looks only at the level (about 4 ms a frequency or channel) until something reaches the squelch's level (ROADMAP 3.8) |
| `ENABLE_RX_PRIORITY` | 1 | a call while an app is open plays, and the app's top bar turns green with its side, name or frequency and strength until 5 s after it; never during cable programming or transmitting (ROADMAP 3.17) |
| `ENABLE_REMOTE` | 1 | remote control: screen text, state, keys and settings over the cable and over Bluetooth (BLUETOOTH in the menu), for `web/remote.html`, `tools/radiomon.py` and `tools/radio_mcp.py`. Reads, key presses, settings and the power-on picture; memory and register writes need `ENABLE_DEBUGGING` |
| `ENABLE_BT_LE` | 1 | the BLE backend: Bluetooth Low Energy on JieLi's controller library, run from our main loop (`src/platform/jl_sdk/bt_le.c`, [BLUETOOTH.md](BLUETOOTH.md)). Needs `build/sdk/btctrler.a` (`sh tools/sdk/fm_libs.sh <clone>` copies it with the FM libraries) and `ENABLE_APP_FM`; without them the build has no Bluetooth (`src/bt/bt_none.c`) and the Bluetooth apps say so. About 40 KB of code |
| `ENABLE_BT_PAIRED_ONLY` | 1 | 1 = only paired phones and PCs may use the Bluetooth serial link (BT SERIAL, BT CHIRP, installing apps over Bluetooth); pairing is in pairing mode (5 in those apps), [BLUETOOTH.md](BLUETOOTH.md#pairing-mode). 0 = pairing offered, not needed |
| `ENABLE_APP_BTSCAN` | 1 | MENU → BLUETOOTH → BLE SCAN: BLE devices nearby (`src/app/btscan.c`) |
| `ENABLE_APP_BTBEACON` | 1 | MENU → BLUETOOTH → BT BEACON: the radio's own beacon, name, iBeacon or Eddystone URL (`src/app/btbeacon.c`) |
| `ENABLE_APP_FINDHUB` | 0 | experimental: MENU → BLUETOOTH → FIND HUB: the radio as a tracker in Google's Find Hub network, 5 s a minute in the background once it has a key ([FINDHUB.md](FINDHUB.md)) |
| `ENABLE_APP_TEXT` | 1 | MENU → APPS → TEXT: text messages, 5RM packets and the UV-K5 messenger ([TEXT.md](TEXT.md)) |
| `ENABLE_APP_BTSERIAL` | 1 | MENU → BLUETOOTH → BT SERIAL: a terminal on the BLE serial link (`src/app/btserial.c`) |
| `ENABLE_APP_BTCHIRP` | 1 | MENU → BLUETOOTH → BT CHIRP: CHIRP over Bluetooth (`src/app/btchirp.c`; needs `ENABLE_CHIRP` and `ENABLE_BT_LE`; PC side `tools/ble_serial.py`) |
| `ENABLE_APP_BTINFO` | 1 | MENU → BLUETOOTH → BT INFO: backend, address, controller state (`src/app/btinfo.c`). With every Bluetooth app off the BLUETOOTH section goes from the menu |
| `ENABLE_DEBUGGING` | 0 | bring-up aids: the remote-control monitor's memory and register writes (`src/app/monitor.h`; PC side `tools/radiomon.py`, and `tools/radio_mcp.py` as MCP tools, registered in `.mcp.json`), the FM app's debug lines (step trace, heartbeat, live counters), the FM cable monitor and the FM log on the cable UART. Crash readouts (screen and cable) stay in either way. Built in, MENU → ABOUT shows DEBUG ON/OFF and MENU switches it (kept with the settings; on until first set) |
| `ENABLE_LCD_SPI` | 1 | screen and external flash through SPI1 hardware with DMA (checks itself at power-on, else bit-banged); 0 = always bit-banged |
| `ENABLE_SCREEN_TEST` | 0 | start-up check of the CHIRP cable set-up (labels on the screen) |

For one build without editing the file, put the switch on the command line:

```powershell
make ufw TOOLCHAIN=E:/toolchains/pi32v2-llvm/bin ENABLE_CHIRP=0
```

## 6. Put it on the radio

**From a web page instead**: [WEB-FLASHER.md](WEB-FLASHER.md) builds with your switches in the browser and flashes
over Web Serial (Chrome or Edge), with the same checks as below.

**With the cable** (the K1 programming cable; unplug the rescue ESP32 first if your radio has one):

```powershell
python tools/uv5r_flasher.py
```

In the window pick **From file**, choose `build/open-uv5r-mini.ufw`, pick the port, and press **Flash**. Then
switch the radio off, hold **PTT-A** and **=** and switch it on; let go at `UPDATE...`. With our firmware already
on the radio this is the same. **Stock** in the window puts the stock firmware back the same way. Loader speed
19200 worked every time; 115200 is not confirmed. If an update stops part-way: take the battery out,
put it back, switch on with **no keys** (the screen stays dark), and press Flash again; it carries on at 9600.

Without the window: `python tools/uv5r_flasher.py --cli --port COM5 --firmware build/open-uv5r-mini.ufw`.
Every run writes a byte log to `build/flash-logs/`.

**Rescue route** (case open, ESP32 wiring; [TESTING.md](TESTING.md)): `make flashimg ...` as above, then write `build/open-uv5r-mini-flash.bin` with
jl-uboot-tool. Make it again after every build.

## 7. Check your changes (before a commit)

```powershell
make check
python tests/update_host.py      # update mode against the real flasher
python tests/chirp_host.py       # CHIRP's own driver against our programming mode (needs a CHIRP checkout)
python tests/settings_host.py    # saving, against your flash dump if you have one
```

AGENTS.md, "Checks before you commit", has the full list.
