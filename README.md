# Open-UV5R-Mini

Open-source firmware for the **Baofeng UV-5R Mini** (NRF kind, stock V0.27), written in C and built only with open
tools. The idea is the same as the UV-K5's open firmware: a radio you can change yourself.

## Flash it from your browser

**[Open the web flasher](https://megathelegend.github.io/Open-UV5R-Mini/flash.html)** in Chrome or Edge on a computer. Pick the apps
you want, plug in the K1 cable, and it builds the firmware and puts it on the radio. There is nothing to install. After that,
[the Apps page](https://megathelegend.github.io/Open-UV5R-Mini/remote.html#apps) adds, updates and removes apps over the cable or
Bluetooth, and you can [make your own](docs/MAKE-APPS.md) there too.

**If you like the project, please star this repo.** It helps other people with this radio find it.

**Release 1.0.26 is not a finished radio.** Our build runs on one radio: screen,
every key, receive and squelch, transmit, the apps, FM broadcast and the Bluetooth scanner were each checked on it.
Much else is tested on the PC only ([docs/ROADMAP.md](docs/ROADMAP.md) says
which). No build is known to be safe to flash. Before you try it, read [docs/TESTING.md](docs/TESTING.md) and be
ready to open the case and use the ROM rescue route.

The firmware is our own code plus third-party code whose licence allows it ([docs/THIRD-PARTY.md](docs/THIRD-PARTY.md)):
JieLi's Apache-2.0 libraries for the FM receiver, audio and Bluetooth. Baofeng's stock firmware is used only as a
reference for how the hardware works; none of it is in this repo or in our builds.

## Which radio

**The firmware is made for radios whose MENU › Radio Info says `Hardware:V1.7`.** A `V1.0` radio that shipped with
stock NRF `V0.26` has its own build (`nrfhw10`, `make ufw-nrfhw10 ENABLE_SWAP_PTT=1`, or V1.0 and V0.26 on the web
page). **People report successful flashes of V0.26 radios ([issue 127](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/127), [issue 161](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/161)), but we have not tried it and cannot guarantee it will work the first time, so flash it at your own risk.** What differs on such a radio
([issue 43](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/43), [issue 62](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/62)):

- Its app slot is 128 bytes shorter than V0.27's. The build keeps the voice and tone files where V0.26 has them. A
  build for V0.27 (`V1.7`) does not, so don't flash that one onto it.
- The two PTT buttons are the other way round (the build swaps them), and update mode is PTT-B + `=`.
- It uses its own stock file, `stock-nrf-v0.26-hw1.0.ufw`, from the
  [stock files folder](https://mega.nz/folder/R25ngQJK#OpOpTyoHMnsCIPoTMHCykw), with the loader of the V0.27 patch.
  We assembled that file from a flash dump of a V0.26 radio; Baofeng publishes none that we know of. The page downloads
  it, and the Stock choice puts it back.

A `V1.0` radio that shipped with `V0.27` takes the normal NRF build (people report on
[issue 43](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/43) that it works). Its PTT buttons need swapping
([issue 62](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/62)), and the page turns the swap on. Going back to stock
with the page's V0.27 file, which is V1.7's, is expected to leave them reversed. If yours shows another version, say so on issue 43 first.

There are two kinds of UV-5R Mini with `Hardware:V1.7`: the same radio with two builds of the stock firmware. To see
which one you have:
- **MENU › Radio Info** shows the Firmware line.
- Switch the radio off, then hold **8** while you switch it on. For about a second the screen shows the suffix.

| Suffix | Firmware | Stock file | Status here |
| --- | --- | --- | --- |
| `5RMINI NRF` | `V0.27` | [stock-nrf-v0.27-hw1.7.ufw](https://mega.nz/folder/R25ngQJK#OpOpTyoHMnsCIPoTMHCykw) | the kind our firmware is tried on |
| `5RMINI NRFB` | `V0.04` | [stock-nrfb-v0.04-hw1.7.ufw](https://mega.nz/folder/R25ngQJK#OpOpTyoHMnsCIPoTMHCykw) | builds (`make ufw-nrfb`, and on the web page), runs on one radio: someone flashed it from the web page, it starts and its calibration reads OK ([issue 1](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/1), 2026-12-03) |
| `5RMINI NRFB` | `V0.05` | [stock-nrfb-v0.05-hw1.7.ufw](https://mega.nz/folder/R25ngQJK#OpOpTyoHMnsCIPoTMHCykw) | builds (`make ufw-nrfb05`, and on the web page). Users report it works; one radio got stuck after flashing 1.0.24 ([issue 51](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/issues/51)) |

**On an NRFB radio, check whether it shipped with V0.04 or V0.05.** A V0.05 radio that is sent the V0.04 file erases
its firmware and does not start ([MM9PDY's recovery notes](https://github.com/pskillen/mm9pdy-firmware/blob/main/docs/baofeng-uv5rmini/recovery.md)).
Our firmware is the same on both and shows V0.04 on both.

NRFB's `VM` area (JieLi SDK state) sits 4 KB further on, so **never flash a file made for one kind onto the other**.
The web flasher (both kinds) and `tools/setup.py` accept only the stock file whose SHA-256 they know.

The stock files are unofficial copies shared by a third party, the same ones
[Codeplug Studio](https://codeplug.mm9pdy.net) links to. This repo only links to them.

## What 1.0.26 has

| Part | State |
| --- | --- |
| Receive: frequency entry, squelch, S-meter, audio | **works on a radio** (2026-11-21) |
| Screen and keypad: A and B together, icons, menu in sections, typing text on the keypad | **works on a radio** |
| Transmit, with a TX lock (ham bands by default; GMRS / PMR446 / UHF CB by region; unlocked) | **transmits on a radio** (2026-11-24); the roger beep, DTMF sidetone and PTT-ID on a channel **work on a radio** since 1.0.26; VOX written, not tried |
| AM with AM FIX (less distortion), and SSB as USB, receive only | AM as stock; AM FIX and USB since 1.0.5; the airband audio register fixed in 1.0.26 (tried on a radio, issue 60); USB PC-tested |
| Each VFO (A, B) with its own squelch | PC-tested |
| Broadcast FM in the VFO: tune to 87.5–108 MHz and it plays on the chip's FM receiver (WFM), back on the BK4819 when tuned away | **works on a radio** |
| Channels, A/B, scanning, CTCSS/DCS, DTMF, battery save and sleep, saving settings the stock way | written the stock way; PC-tested, not all tried on a radio |
| Dual watch | **works on a radio** |
| WATCH MODE (one or both VFOs shown), key lock (hold `*`), scan (hold `#`) | since 1.0.25; **works on a radio** |
| Screen BRIGHTNESS (100, 50, 25, 10 %) and a fade-out at the timeout and at switch-off; a restart at once if the radio is switched on again during it | since 1.0.26; **works on a radio** |
| Scan through the whole receive range, UP/DOWN to change direction | since 1.0.26; **works on a radio** |
| Home apps (SIMPLE HOME): an app as the home screen, settings and scan for apps | since 1.0.26; **works on a radio** (the `=` monitor key too) |
| Screen colors and uploaded fonts (THEME) | since 1.0.25; tried through the cable monitor only |
| Crash handling: watchdog restart, a note on what crashed, a safe start after early restarts in a row | PC-checked only |
| Cable update mode (PTT-A + `=` at power-on), so the radio can be flashed again | **works on one radio at 9600** (2026-11-22), ours in and stock back, both ways |
| Web builder and flasher (build in the browser, flash over Web Serial) | **flashed one radio from stock to ours** (2026-11-27) |
| CHIRP programming, over the cable or Bluetooth | CHIRP's own UV-5R Mini driver works against ours on the PC (`tests/chirp_host.py`); not yet on a radio |
| Apps: spectrum, signal meter, channel book, snake; system info | **work on a radio** (2026-11-24) |
| FM broadcast radio app, with RDS | **plays on a radio** (2026-11-26); RDS decodes, weakly |
| APRS (beacon out, packets in); sub-GHz remotes (receive only) | written, PC-tested; the sub-GHz receiver saw a remote on a radio but couldn't decode it |
| Text messages to other radios (TEXT); an AES research mode with servers and channels, for a dummy load only | written, PC and emulator tested; not on a radio |
| Bluetooth (BLE): scanner, beacon, info | **work on a radio** (2026-11-27) |
| Bluetooth (BLE): serial link, CHIRP over Bluetooth, pairing | pairing by code, the remote control and reconnecting **work on a radio** with a PC (2026-11-30), not yet tried with a phone. CHIRP over Bluetooth: PC- and emulator-tested only |
| Updates in parts into a running radio (single apps, system patches) by cable or Bluetooth; task manager ([docs](docs/PATCH-UPDATE.md)) | **used on a radio** |
| Apps added later kept in the external flash | since 1.0.8; PC- and emulator-tested only |
| Apps up to 48 KB, and apps that play sound (decoded P25 and NXDN voice) | since 1.0.10; PC- and emulator-tested only |
| Modes from apps: MODULATION can be P25, NXDN48 or NXDN96, decoded on the main screen | since 1.0.11; emulator-tested only |
| MODULATION can be APRS: stations and messages on the main screen, the beacon from there | new in 1.0.12; emulator-tested only |
| Settings and power-on picture from the web page (Tools tab) | written, tested in the emulator and the browser only |
| Remote control from a PC over the cable or Bluetooth, also as MCP tools | **works on a radio**; not tried with a phone |
| Clock on the screen, digital voice | to do |

What was tried on a radio was tried on one radio, by one person. Details and the order of work:
**[docs/ROADMAP.md](docs/ROADMAP.md)**.

## What's on the radio

| Menu | What |
| --- | --- |
| CHANNEL, SCAN, TRANSMIT, SYSTEM | the radio's settings, as stock's, numbered on across the sections |
| APPS | FM RADIO, SPECTRUM, SIGNAL METER, CHANNELS, APRS, SUB-GHZ, SNAKE, MORSE, FREQ COPY, WEATHER, HEARD, WATERFALL, FREQ LIST, MARINE, TIMER, HAM REF, TEXT ([docs/TEXT.md](docs/TEXT.md)) |
| Apps to add | BITCHAT, BREAKOUT, CW BEACON, ANTENNA, DODGE, REFLEX, GLASS, LEVEL, SAT, MDC ID, TONECALL, P25 and NXDN (voice on the speaker; they need a wire inside the radio, [RX-WIRE](docs/RX-WIRE.md)), CALC, METRONOME, MINES, AES TEXT (research only, for a dummy load): put into the external flash from the [Apps page](https://megathelegend.github.io/Open-UV5R-Mini/remote.html#apps), source in [UV-5R-Mini-Apps](https://github.com/MegaTheLEGEND/UV-5R-Mini-Apps) |
| BLUETOOTH | BLE SCAN, BT BEACON, BT SERIAL, BT CHIRP, BT INFO ([docs/BLUETOOTH.md](docs/BLUETOOTH.md)), FIND HUB (experimental, off by default, [docs/FINDHUB.md](docs/FINDHUB.md)) |
| ABOUT | name, version, build, radio kind; **1** opens SYSTEM INFO |

Bandwidth (MENU › BANDWIDTH or the BW key) is WIDE, NARROW, or BROADCAST between 64 and 108 MHz. Text (channel
names, call signs) is typed on the keypad as on a phone: 2 = A B C, F switches to numbers. Each app has its own
switch in `features.mk`; the web flasher starts with SUB-GHZ and APRS off, as experimental (Bluetooth is on). Keys, menus
and typing: **[docs/RADIO.md](docs/RADIO.md)**.

## Screenshots

Drawn on a PC by the firmware's own screen code (`python tests/ui_preview.py --screenshots`), 4x size.

| Main screen | Receiving, long channel name on B | Typing a frequency | Broadcast FM in the VFO |
| --- | --- | --- | --- |
| ![Main screen](docs/screenshots/main_idle.png) | ![Receiving](docs/screenshots/main_rx.png) | ![Typing a frequency](docs/screenshots/main_entry.png) | ![Broadcast FM on A](docs/screenshots/main_wfm.png) |

| Channels by name | A long name on two lines |
| --- | --- |
| ![Channels by name](docs/screenshots/main_names.png) | ![Receiving on a named channel](docs/screenshots/main_names_rx.png) |

| Menu: sections | A section, numbered on from the last | Typing a channel name (ABC: letters) | Hidden items (switched on with `=` held) |
| --- | --- | --- | --- |
| ![Menu](docs/screenshots/menu.png) | ![Channel section](docs/screenshots/menu_channel.png) | ![Channel name](docs/screenshots/menu_name.png) | ![Hidden menu items](docs/screenshots/menu_hidden.png) |

| FM radio | Spectrum | Signal meter | Channel book | System info | Snake |
| --- | --- | --- | --- | --- | --- |
| ![FM radio](docs/screenshots/app_fm.png) | ![Spectrum](docs/screenshots/app_spectrum.png) | ![Signal meter](docs/screenshots/app_meter.png) | ![Channel book](docs/screenshots/app_channels.png) | ![System info](docs/screenshots/app_sysinfo.png) | ![Snake](docs/screenshots/app_snake.png) |

## Getting it on a radio

Read [docs/TESTING.md](docs/TESTING.md) first: back up your radio's flash ([how](docs/DUMP.md); it holds your calibration) and know the
rescue route. Then either:

- **The web flasher** (Chrome or Edge on a desktop): <https://megathelegend.github.io/Open-UV5R-Mini/flash.html>
  (the site's front page, <https://megathelegend.github.io/Open-UV5R-Mini/>, says what the project is). It builds
  the firmware in your browser with the switches you pick, fetches the stock file and MM9PDY's loader patch itself,
  checks everything and flashes over the K1 cable. How it works: [docs/WEB-FLASHER.md](docs/WEB-FLASHER.md).
- **Your own build**: [docs/BUILDING.md](docs/BUILDING.md) has every step, from the tools to a file on the radio. In
  short, after the one-time set-up: `make ufw TOOLCHAIN=<pi32v2-llvm>/bin`.

A release tag (`v1.0.22`) makes a draft GitHub release with `firmware.bin` for a few switch sets, never a `.ufw` (that
would hold Baofeng's loader); `tools/mkufw.py` or the web flasher combines one with your own stock file.

## Working on it

Download the stock file for your radio (links above) into `firmware/`. It isn't in this repo, because it's
Baofeng's code.

```powershell
python tools/setup.py                                                      # check and unpack it into build/
python tools/uv5r_flasher.py                                               # flasher, with an emulated radio to practise on
```

Using Claude Code or another AI agent? Point it at [AGENTS.md](AGENTS.md): the rules, the context and how to
contribute.

| Folder | What's in it |
| --- | --- |
| `src/` | The radio firmware: `driver/` (chips), `radio/` (radio behaviour), `store/` (calibration, channels, settings), `app/` (keys, main loop, apps), `ui/` (screens, icons), `update/` (cable update mode), `bt/` (Bluetooth), `platform/jl_sdk/` (glue for JieLi's libraries), `bsp/` |
| `assets/` | Icons as editable pixel-art text, turned into C by `tools/mkassets.py` |
| `tools/` | Unpack, build, check and flash `.ufw` files; disassembler; `tools/lift/` turns stock code into C for reading; remote control (`radiomon.py`), Bluetooth bridge for CHIRP (`ble_serial.py`), sub-GHz helpers |
| `web/` | The web builder and flasher |
| `emu/` | Emulator: runs our image for tests, and traces what the stock code does |
| `tests/` | Tests run on the PC, and a preview of the screen (`tests/ui_preview.py`) |
| `docs/` | Everything else, listed below |
| `build/` | Generated locally; never committed (it holds stock-derived files) |

Folder rules, naming and how assets are stored: **[docs/LAYOUT.md](docs/LAYOUT.md)**.

## Docs

| Doc | Read it for |
| --- | --- |
| [ROADMAP](docs/ROADMAP.md) | What's done, what was tried on a radio, and what's next |
| [RADIO](docs/RADIO.md) | Using the firmware: keys, menus, typing text, remote control from the PC |
| [TESTING](docs/TESTING.md) | Flashing a radio safely, crashes, and getting back to stock |
| [DUMP](docs/DUMP.md) | A full backup of your radio (flash dump) before you flash anything, step by step |
| [BUILDING](docs/BUILDING.md) | Building the firmware and putting it on a radio: tools, commands, feature switches |
| [WEB-FLASHER](docs/WEB-FLASHER.md) | The web builder and flasher: use, what the site holds, tests |
| [MAKE-APPS](docs/MAKE-APPS.md) | Make your own app on the web page and install it |
| [BLUETOOTH](docs/BLUETOOTH.md) | Bluetooth: the apps, CHIRP over Bluetooth, pairing, how the BLE backend works |
| [PATCH-UPDATE](docs/PATCH-UPDATE.md) | Apps and system updates in a running radio, and where they sit in the flash |
| [BITCHAT](docs/BITCHAT.md), [TEXT](docs/TEXT.md), [FINDHUB](docs/FINDHUB.md) | Those apps |
| [LAYOUT](docs/LAYOUT.md) | Where code goes, naming, and how icons and other assets are stored |
| [MATCHING](docs/MATCHING.md) | The byte-for-byte stock rebuild |
| [RE-NOTES](docs/RE-NOTES.md) | Hardware findings: pins, chips, memory |
| [FIRMWARE](docs/FIRMWARE.md) | The `.ufw` file format |
| [UPDATE-MODE](docs/UPDATE-MODE.md) | How the radio receives new firmware |
| [EMULATOR](docs/EMULATOR.md) | The emulator |
| [LIFTER](docs/LIFTER.md) | Reading the stock code as C |
| [K5-FEATURES](docs/K5-FEATURES.md) | The features of the UV-K5 and other firmwares, and which of them we have |
| [THIRD-PARTY](docs/THIRD-PARTY.md) | Third-party code and libraries, and their licences |

## Licence

[MIT with the Commons Clause](LICENSE.md). If you share it or something made from it, credit this project and link to
the original repository. You may use, copy, change and share this, also inside a business. You may
not sell it, or sell a product or service whose value comes mostly from it. This summary is not the licence; the text
in [LICENSE.md](LICENSE.md) is.

Third-party parts keep their own licences ([docs/THIRD-PARTY.md](docs/THIRD-PARTY.md)).
