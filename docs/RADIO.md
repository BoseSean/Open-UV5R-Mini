# The radio app

How the firmware is used, and where each part is. Written fresh for this radio from the hardware facts in [RE-NOTES](RE-NOTES.md); the UV-K5 open firmware
was a reference for the BK4819's registers, no code was copied. What has been tried on a radio: [ROADMAP](ROADMAP.md).

## What it does

| Part | Where | What |
| --- | --- | --- |
| Radio core | `src/radio/radio.c` | one VFO; band switch as stock; FM or AM (airband 108–136 MHz is AM on "AUTO"); the BK4819's own squelch (thresholds in `REG_78`, result in `REG_0C` bit 1, as stock); speaker amp, AF unmute and green LED when it opens; key beeps |
| Screen and keys | `src/app/app.c`, `src/ui/screen_main.c` | both sides at once, each with its badge, channel label, frequency, receive/transmit icon, S-meter and tags (FM/AM, W/N, power bars, shift, CTCSS/DCS); a status bar with volume, squelch, dual watch, scan, lamp, warning and battery icons; 6-digit frequency entry; menu in sections (CHANNEL, SCAN, TRANSMIT, APPS, BLUETOOTH, SYSTEM; ABOUT on the first page), items numbered on across them, a number typed on any menu page goes to that item (two digits, or one and MENU); CHANNEL has FREQUENCY (UP/DOWN steps, or 6 digits) and CH NAME (typed with the keypad letters, [below](#typing-text); MENU saves it to the channel); an RX/TX timer on the bottom line. Each side with nothing on it shows how long ago it was last heard (`42S`, green, up to a minute, then `5M`, `2H`), kept for the 48 channels and frequencies heard last until power-off. A running TIMER shows in the battery's place on every screen (3 s battery, 5 s timer; the countdown in yellow, the stopwatch in blue). Preview on the PC: `python tests/ui_preview.py` |
| Stock behaviours | `src/app/app.c` | from the stock settings: backlight time-out (5–20 s as stock, or 30 s, 1, 2 or 5 min; first key press only lights the screen), transmit time-out (n × 15 s), busy lockout in VFO mode, key beep |
| A/B and dual watch | `src/app/app.c`, `src/radio/dualwatch.c` | two sides as stock (each with its own VFO or channel), MENU → A/B switches; MENU → WATCH MODE: SINGLE VFO shows the active side alone, SINGLE WATCH shows both, DUAL WATCH (the stock setting) also listens to both; with DUAL WATCH, the other side is checked while the active one is quiet and shown in green when it opens; PTT-A transmits on A and PTT-B on B whichever side is selected, and the selection stays (only A/B changes it); the other side shows in small text under the frequency |
| = key, monitor, 1750 Hz | `src/app/app.c` (`eq_tick`), `src/radio/radio.c` (`RADIO_Monitor`) | `=` has a press, double-press and hold action, chosen in MENU → SYSTEM → BUTTON MAP (below): NONE, MONITOR, SCAN, A/B, VFO/MR, W/N, POWER, LAMP, DUAL WATCH, KEY LOCK, SPECTRUM, SIG METER, SQUELCH +, SQUELCH -. Hold is MONITOR by default: the squelch is open while `=` is held. While transmitting, `=` held sends 1750 Hz. Battery on the status bar as an icon, percent or volts (MENU → BATTERY). LOCK PTT: the key lock holds PTT too. The last 10 s before the TX time-out show "TX ENDS IN 9S" with the red LED blinking |
| Apps | `src/app/apps.h`, one file each; screens `src/ui/screen_apps.c` | MENU → APPS: FM RADIO (UP/DOWN 100 kHz, digits a frequency, `=` seek, `*`/`#` volume), SPECTRUM (64 steps round the VFO; digits tune the centre, `*`/`#` step, UP/DOWN move, `=` listens on the centre, MENU tunes to the peak, PTT transmits on its centre), SIGNAL METER (the selected side: VM switches, UP/DOWN step, digits tune; dBm, S-units, peak (`#` clears), history, `*` tick sound; PTT transmits there), CHANNELS (MENU picks one), and the others: the flashlight key held shows each one's keys. SYSTEM INFO is in MENU → ABOUT (1). Apps that aren't built in go into the external flash ([PATCH-UPDATE](PATCH-UPDATE.md)) |
| Bluetooth | `src/bt/`, `src/app/bt*.c`, `src/platform/jl_sdk/bt_le.c` | MENU → BLUETOOTH, a section of its own: BLE SCAN (devices nearby, strongest first; MENU details, 1 active/passive, 0 clear), BT BEACON (1 name, 2 iBeacon, 3 Eddystone URL; MENU on/off, UP/DOWN interval), BT SERIAL (a terminal on the BLE serial link; MENU types a line), BT CHIRP (CHIRP over Bluetooth, through `tools/ble_serial.py` on the PC), BT INFO. In BT SERIAL and BT CHIRP, 5 is pairing mode for 60 s: a phone or PC pairs, typing the six digits the radio shows. BLUETOOTH (ON / OFF) keeps a link for paired phones and PCs. [BLUETOOTH.md](BLUETOOTH.md) |
| Power saving | `src/app/app.c` (`sleep_tick`), `src/radio/radio.c` (`RADIO_RxSleep`), `src/driver/st7735s.c` (`ST7735S_Sleep`) | MENU → SYSTEM → BAT SAVE (OFF, 1:1, 1:2, 1:4): after 10 s idle on the main screen the receiver listens 100 ms and is off n × 100 ms (A and B in turn with dual watch). SLEEP (OFF, 1, 5, 10, 15, 30 min, 1 h, 2 h; default 1 h), as F4HWN's SetOff, and SLEEP NOW: the backlight blinks for 10 s, then the screen goes off and the receiver listens 200 ms every 3 s; the green LED blinks every 5 s; a signal that opens the squelch (asleep again 15 s after it), a key (not acted on) or PTT wakes it, and so does the charger being plugged in. CHG SLEEP (default ON): OFF, it doesn't sleep by itself while it is charged. The same in the menus and apps; one that plays or records something keeps the receiver on. **Low battery**: under 5 % "BATTERY LOW" and a beep every minute, and transmit is refused unless the radio was switched on with `=` held |
| DTMF | `src/radio/radio.c`, `src/driver/bk4819.c` | DTMF heard while receiving shows above the key help (`DTMF 123*`), up to 16 characters, cleared after the stock hang time (3 s and up) |
| Scanning | `src/radio/scan.c` | MENU → SCAN: the VFO over the stock scan range (400–470 MHz by default), or the channels marked for scan; resume by the stock SCAN MODE (TIME 5 s, CARRIER 2 s after the signal goes, SEARCH stops); EXIT stops it and goes back where it started, any other key stops it on what it found, UP/DOWN turn it round |
| Battery empty | `src/app/flat.c`, `flat_tick` in `src/app/app.c` | At 6.0 V or less for 30 s (not while transmitting, charging or updating) it says `EMPTY: KEY = 5 MIN` with a beep every 5 s, 30 s later everything goes off; a key or PTT before that gives five minutes more, as often as one likes; asleep it goes off after the 30 s. Off: settings saved, panel, backlight, receiver, amplifier and Bluetooth off, the CPU resting, PB10 low so that the power switch cuts the power by itself. A key or PTT shows `BATTERY EMPTY` and the voltage for 5 s. Back at 6.4 V for 10 s (the charger) it restarts |
| Battery | `src/driver/adc.c`, `src/app/battery.c` | PB3 (ADC channel 6) about once a second, volts bottom right as the stock voltage screen shows them; red and blinking below the second calibrated threshold, as stock blinks its icon |
| Board I/O | `src/driver/io.c` | amp PB8, RX LED PB9, TX LED PR0, lamp PB6 |
| BK4819 | `src/driver/bk4819.c` | audio mode, volume, filter, REG_33 GPIOs, squelch registers, interrupts, CTCSS and DCS, PA, TX on, beep |
| Tones | `src/radio/tones.c` | CTCSS and DCS in the stock encoding and tables; the DCS word; tone squelch in `src/radio/radio.c`; MENU → TONE SCAN finds the tone a signal carries (kept in RX, TX or both by TSCAN SAVE, the stock setting) |
| Calibration | `src/store/calib.c` | the radio's own PA bias and squelch thresholds from the external flash (`0xF000`) |
| Stock settings | `src/store/settings.c` | the stock VFO A/B and settings logs (external flash `0x8010`, `0x9010`), read and written the stock way |
| Channels | `src/store/channels.c` | the stock channel memory (external flash `0x0000`, 999 × 32 bytes): read, store, delete |
| External flash | `src/driver/extflash.c` | read; erase and program only in fixed windows (channels, settings, the picture, the apps), read back |
| About | `src/app/version.h`, `src/app/version.c` | MENU → ABOUT: name, version, git build id, the kind of radio the build is for and, on NRFB, the stock base (V0.04 or V0.05) from the installed app's length; `1` SYSTEM INFO; `*` restarts into the boot ROM's USB rescue mode (every build since 1.0.1; the PC must be on the radio's USB lines; the next power-on boots normally; [RE-NOTES](RE-NOTES.md#boot-rom-entering-the-usb-download-rescue-mode-from-software-2026-11-27); not yet seen to work) |
| Key test | `src/app/keytest.c` | the old test screen, the menu item KEY TEST in builds with `ENABLE_KEYTEST=1` (runs until switched off) |
| Typing | `src/ui/textentry.c` | one keypad typing service for every text field ([below](#typing-text)) |
| CHIRP | `src/app/program.c` | CHIRP's UV-5R Mini driver over the cable at 115200 (any screen), or over Bluetooth with BT CHIRP |
| Remote control | `src/app/monitor.c` | the PC reads the screen and state and presses keys over the cable or Bluetooth ([below](#remote-control-from-the-pc)) |
| Update mode | `src/update/update_radio.c` | kept: PTT-A + `=` at power-on |

Settings are kept the stock way (`ENABLE_SAVE`, on): at power-on the app reads the stock app's own settings: the
squelch, key beep, each side's VFO (frequency, tones, power, width, step, shift) and channel, and our own extra bytes
(volume, FM station, APRS settings). Each side keeps its own squelch (MENU → SQUELCH, the side's own settings, or
F + UP/DOWN change the selected side's), kept in byte 31 of that side's VFO record; stock's one squelch byte holds the
selected side's, and a side with nothing in byte 31 yet (a log stock wrote) starts with that.

Broadcast FM in the VFO (with `ENABLE_APP_FM`): tune the VFO into 87.5–108 MHz and it switches to the **WFM**
bandwidth and plays the station through the MCU's own FM receiver, without opening FM RADIO; tune out of 64–108 MHz
and it is back on the BK4819 with W or N. MENU → BANDWIDTH picks WIDE, NARROW or (64–108 MHz) BROADCAST by hand.
Receive only: PTT is refused there. The side shows `WFM`, the FM level and the station's RDS name once heard. Changes are written back once a key is let go, and at power-off. Without stock
settings it starts at 145.520 MHz in VFO mode. MENU → MEMORY switches to the radio's
own stock channels: UP/DOWN go through the filled slots, three digits pick a channel, and the channel's RX and TX
frequencies, RX and TX tones (CTCSS or DCS), power and width are used. Checked against a dump of one radio on the PC: 76 channels
decoded with their names. If the external flash doesn't answer, MEMORY stays on VFO and the status bar shows a red
warning triangle.

## Keys

Every key was checked on a radio (KEY TEST ROWS readout, then each key pressed, 2026-11-21). Codes are in
`src/driver/keyboard.h`, actions in `src/app/keys.h`:

| Key (code) | Action |
| --- | --- |
| MENU (5) | open the menu; in the menu, edit / confirm; in frequency entry, accept |
| UP (6) / DOWN (7) | step up / down; menu up / down |
| EXIT (8) | cancel entry; leave the menu |
| `*` (12) | wide / narrow; held 1 s: key lock (the lock printed on the key); F then `*`: tone scan |
| `0` / `1` while scanning | holding on a signal: `0` skips it for SKIP TIME (SESSION, 5/10/15 min); `1` clears all skips. BUTTON MAP offers TEMP SKIP for the same action |
| F then A/B | reverse: receive and transmit frequencies (and tones) swapped; again: back |
| F then V/M | the channel into the VFO, to tune or change |
| F then 4 | FREQ COPY |
| `#` (20) | F (the function key, as the UV-K5's): a tap turns it on and off, shown as a yellow F at the left of every top bar; held on the main screen: scan |
| A/B (3) | side A / B |
| V/M (2) | VFO / channel mode |
| flashlight (4) | lamp off, on, strobe (as stock; strobe rate is a guess); on the main screen what BUTTON MAP says; held: the key help page for that screen, EXIT leaves it |
| 0–9 | frequency entry: six digits, MHz then kHz (`145520` = 145.520 MHz), or `*` as the point after one to four digits of MHz (`1296*5` then MENU = 1296.500); held, or F then the digit: see below; in a text field, letters ([Typing text](#typing-text)) |

Held (half a second), or F then the key, on the main screen (after the UV-K5 open firmware's layout; ours where the
radio has no such thing): 1 step, 2 A/B, 3 VFO/MR, 4 signal meter, 5 spectrum, 6 power, 7 VOX (F then 7 only; "VOX ON" stays on the bottom line), 8 dual watch,
9 monitor, 0 FM radio, F then UP/DOWN squelch. Keys with a held job act when let go. In an app, F then UP/DOWN stand for
the app's `#` and `*` (FM volume up/down, spectrum step). F goes off after the next key on every screen.

MENU → SYSTEM → **BUTTON MAP** sets what these do on the main screen: `=` pressed, pressed twice and held, the flashlight key
pressed, and A/B, V/M and MENU held. The choices are the actions (monitor, scan, key lock, dual watch, squelch, reverse …) and
every app in the radio. A key held with nothing set works as a press. MONITOR on a hold is open while the key is down.
With an action on the flashlight key, the keys locked lock it too. An app that was deleted shows as NO SUCH APP.

The receiver tunes 18–660 and 840–1300 MHz, which is what the BK4819 covers; UP / DOWN step over the gap. The UV-K5's wide
firmwares do the same thing in software only: they lift the limits. Above 660 MHz the 400–520 MHz front end is all there is, so
only strong signals are heard, and the radio never transmits there, whatever the TX LOCK says. Frequencies from 1000 MHz on
can't be saved (stock's channel and VFO records hold eight digits), and the VFO scan stays within 18–660 MHz.

In builds with `ENABLE_KEYTEST=1`: hold A/B, V/M or the flashlight key at power-on (PTT not held) to open KEY TEST.

## Typing text

Every text field (a channel name, the APRS call sign, a BT SERIAL line) types the same way, as on an old phone
(`src/ui/textentry.c`; PC test `python tests/textentry_host.py`):

| Key | In a text field |
| --- | --- |
| 2–9 | letters: 2 = A B C 2, 3 = D E F 3, … 7 = P Q R S 7, 9 = W X Y Z 9. Press again within 1 s for the next one; another key, or a pause, moves on |
| 0 | space, then 0 |
| 1 | marks: `. - / , ? ! ' + # * ( )`, then 1 |
| F (`#`) | letters ↔ numbers. A field starts in letters (`ABC` shows); in numbers (`123`) each key types its digit |
| `*` | delete the last character |
| UP / DOWN | change the last character through everything the field allows |
| MENU | done (save, send) |
| EXIT | cancel |

A field only offers what it can hold: a call sign takes capitals, digits and `-`; a channel name also takes a space
and `. / + # * ( )`. While typing, `#` is the field's F, not the radio's F.

## Remote control from the PC

The [web page](https://megathelegend.github.io/Open-UV5R-Mini/remote.html#remote) shows the radio's screen and presses its keys. From a program, the radio answers
text commands on the cable while it runs (`src/app/monitor.h`): the screen's text, its state, key presses, BK4819 reads, and the open app's own
commands. Memory and register writes are only in builds with `ENABLE_DEBUGGING=1`. CHIRP still works on the same cable: a monitor command is a line that starts with `!`.

1. Plug in the cable and switch the radio on.
2. Start the monitor (it owns the COM port): `python tools/radiomon.py serve --port COM7`.
3. Send commands from another window: `python tools/radiomon.py send "state"`, `"screen"`, `"key MENU"`,
   `"app help"`. `python tools/radiomon.py log` shows the end of the log (`build/radiomon.log`).
4. For an AI agent: `tools/radio_mcp.py` offers the same as MCP tools (registered in `.mcp.json` as `uv5r-radio`).
5. Stop the monitor before CHIRP or the flasher use the port.

Sub-GHz helpers: `python tools/subget.py remote.sub` saves the radio's last SUB-GHZ capture as a Flipper Zero `.sub`
file (through the monitor); `python tools/sdr_ook.py record` records a remote with SDRangel and an RTL-SDR and
decodes it on the PC, to compare with the radio's own capture.

## Transmit

On by default (`ENABLE_TX`, features.mk; transmits on a radio since 2026-11-24). Mic gain comes from the radio's
calibration and VOX works as stock (stock VOX setting; the mic level on PA1). Transmit is guarded:

- only where the TX lock allows (`src/radio/txlock.h`): HAM by default (144–148 and 420–450 MHz in the US), or LOCKED, GMRS / PMR446 / UHF CB by region, HAM + that service, UNLOCKED. Switch on with `=` held: the menu opens at its hidden items, REGION, TX LOCK and PC INSTALL ([PATCH-UPDATE](PATCH-UPDATE.md)). Never AM, never airband or 200–300 MHz (no TX path there);
- the PA bias and gain come from the radio's own calibration (High or Low, by frequency), as the stock app does it;
  no calibration for a frequency (or none at all) means no transmit;
- a channel's own TX frequency is checked the same way, and receive-only channels never transmit;
- TX path through BK4819 GPIO3 (VHF) or GPIO4 (UHF), as stock.

## Tests on the PC

```powershell
python tests/radio_host.py
```

This builds `src/radio/radio.c` with stand-in drivers, with transmit compiled off and then on. It checks the band-switch
outputs, the squelch opening and closing (fallback and calibrated), AM on airband, the PA rows and gain bytes, the
transmit guard at the band edges, channel TX frequencies, receive-only channels, and channel-record decoding. The
calibration in the test is made up: no radio's own data is kept in the repo.
