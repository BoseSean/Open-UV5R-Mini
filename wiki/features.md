# Features

What the firmware can do, and what has actually been tried on a radio. The badges mean:

| Badge | Meaning |
| --- | --- |
| [[have]] | a person has used it on one radio |
| [[pc]] | written and tested on a PC or in the emulator only |
| [[exp]] | experimental, off by default in the web builder |
| [[todo]] | not started, or only part of it |

One radio and one person is what "on a radio" means so far. Treat even those as lightly tested.

## Everyday radio

| Feature | State | Notes |
| --- | --- | --- |
| Receive: frequency entry, squelch, S-meter, audio | [[have]] | Each side (A and B) has its own squelch |
| Transmit | [[have]] | PTT-A transmits on A and PTT-B on B |
| Band lock | [[have]] | HAM by default: 144 to 148 and 420 to 450 MHz in the US. GMRS, PMR446 and UHF CB by region, or unlocked ([the hidden menu](hidden.md)) |
| Channels | [[pc]] | 999 stock channels, read and written the stock way, with names |
| CTCSS and DCS | [[pc]] | The stock tone tables, tone and code scan |
| DTMF | [[pc]] | Sending from the keypad, decoding on receive, PTT-ID |
| Scanning | [[pc]] | VFO range and marked channels, TIME, CARRIER and SEARCH resume, fast scan |
| Zones | [[pc]] | Groups of channels, set up in the web page's CPS, one chosen per side |
| MIC GAIN and a microphone meter | [[have]] | What is sent, and a level bar while transmitting |
| AWAKE LED and the sleep flash | [[have]] | Red flash asleep, optional green flash awake |
| Screen BRIGHTNESS setting | [[have]] | 100, 50, 25 and 10 %; fades out at the timeout and at switch-off |
| Light brightness for apps | [[have]] | Screen, flashlight and green LED; the red LED is on or off |
| Dual watch | [[have]] | The second side is checked while the first is quiet |
| Broadcast FM in the VFO | [[have]] | 87.5 to 108 MHz plays through the radio's own FM receiver, with RDS |
| Broadcast FM app | [[have]] | Presets, RDS, seek |
| AM, and AM FIX | [[pc]] | Airband AM, with the gain held where AM does not distort |
| SSB receive | [[pc]] | MODULATION then USB, receive only, with finer tuning steps |
| Battery save and sleep | [[pc]] | Sleep after 1 hour by default, wake on a signal, a key or PTT |
| Battery empty handling | [[pc]] | A warning and five minutes more on a key, then off |
| Crash handling | [[pc]] | The watchdog restarts the radio, a note says what crashed, and two early restarts in a row give a safe start |

## Apps and modes

| Feature | State | Notes |
| --- | --- | --- |
| Apps in the external flash | [[pc]] | Installed from the web page, run from a slot of the main flash |
| Apps up to 48 KB, apps that play sound | [[pc]] | Decoded P25 and NXDN voice on the speaker |
| A call while an app is open | [[have]] | The call plays, the app keeps its top bar and carries on afterwards |
| Apps in the background | [[have]] | BITCHAT keeps running and shows an envelope |
| An app as a MODULATION mode | [[pc]] | RX-P25, NXDN48 and APRS on the main screen |
| FREQ COPY | [[have]] | Finds a nearby transmitting radio's frequency and tone |
| SPECTRUM, SIGNAL METER, CHANNELS, SNAKE | [[have]] | Used on a radio before apps moved out of the build; now installed from the Apps page |

## Bluetooth

| Feature | State | Notes |
| --- | --- | --- |
| BLE scanner, beacon, info | [[have]] | The radio's own Bluetooth controller, run from the main loop |
| Serial link and pairing | [[have]] | Pairing by code, from the menu, BT SERIAL or BT CPS |
| Remote control over Bluetooth | [[have]] | With a PC so far, not yet with a phone |
| CHIRP over Bluetooth | [[pc]] | Through `tools/ble_serial.py` on the PC |
| FIND HUB | [[exp]] | A tracker signal reported by Android phones nearby, off by default |

## Cable, computer and updates

| Feature | State | Notes |
| --- | --- | --- |
| Cable update mode | [[have]] | PTT-A + `=` at power-on (V1.0 radios: PTT-B + `=`), 9600 baud, ours in and stock back |
| Web builder and flasher | [[have]] | Builds in the browser, flashes over Web Serial |
| Apps and system updates into a running radio | [[have]] | Single apps and system patches, by cable or Bluetooth |
| CPS on the web page | [[have]] | Channels, zones and settings, by cable or Bluetooth |
| CHIRP over the cable | [[pc]] | CHIRP's own UV-5R Mini driver works against ours |
| Remote control and screen mirror | [[have]] | Over the cable and, from a PC, over Bluetooth |
| Settings and the power-on picture from the web page | [[pc]] | The Tools tab |
| Your own app, built on the web page | [[pc]] | Write C, build it in the browser, put it in the radio |

## Not there yet

| Feature | State | Notes |
| --- | --- | --- |
| Clock on the screen | [[todo]] | Needs RDS or another time source running in the background |
| Digital voice, M17 first | [[todo]] | Research only |
| Priority channels and scan lists | [[todo]] | Dual watch A and B works |
| Per-channel TX lock | [[todo]] | Receive-only channels work |
| POCSAG, SSTV, ACARS and the other audio decoders | [[todo]] | Received audio does not reach the processor on this board |
| Calibration backup and restore over the cable | [[todo]] | Reading it works |

The full list, including what each of the UV-K5's firmwares does and where we stand on it, is in
[K5-FEATURES.md](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/blob/main/docs/K5-FEATURES.md). The
order of work and the dates are in
[ROADMAP.md](https://github.com/MegaTheLEGEND/Open-UV5R-Mini/blob/main/docs/ROADMAP.md).
