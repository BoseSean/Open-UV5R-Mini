# The menu

`MENU` opens the menu. The first page lists the sections, with ABOUT at the bottom. Each section holds
its items, the current value is shown on the right, and the item's number sits in the corner as `NN/MM`.
Items are numbered on from one section to the next, so a number typed on any page goes straight to that
item: two digits, or one digit then `MENU`.

> Note: CHANNEL is items 1 to 14, SCAN is 15 to 27 and TRANSMIT is 28 to 39. Everything after them
> moves as apps are installed, because the APPS and BLUETOOTH sections have one row per app.

A menu left alone closes after the time set in MENU EXIT. Hold the flashlight key on any page to see what
the menu's keys do; `EXIT` goes back. [Keys and shortcuts](keys.md) has that page for every screen.

## CHANNEL

What a channel keeps. SAVE CH writes the current VFO settings into the memory channel.

| Item | Values | What it does |
| --- | --- | --- |
| FREQUENCY | a frequency | `UP` and `DOWN` step, or type six digits. `MENU` accepts |
| CH NAME | text | The channel's name, typed on the keypad. `MENU` saves it to the channel |
| RX TONE | OFF, a CTCSS or DCS tone | The tone the receiver opens on |
| TX TONE | OFF, a CTCSS or DCS tone | The tone sent while transmitting |
| SHIFT | OFF, +, - | Repeater shift. A receive-only channel shows RX ONLY |
| OFFSET | 0 to 99.9 MHz | The shift amount, 100 kHz a step |
| TX POWER | HIGH, LOW, OFF | The radio's calibration holds the levels for each band |
| BANDWIDTH | WIDE, NARROW, BROADCAST | BROADCAST appears between 64 and 108 MHz only |
| MODULATION | AUTO, FM, AM, USB, and modes from apps | AUTO is AM on airband and FM everywhere else. USB is receive only |
| STEP | 2.5 to 100 kHz | In USB the steps are a 25th of that, 0.1 to 4 kHz |
| SQUELCH | 0 to 9 | Each side has its own, kept with that side |
| SCAN ADD | on, off | Marks the channel for the channel scan |
| SAVE CH | | Writes the VFO's settings to the channel |
| DEL CH | | Deletes the channel |

An app can add a mode to MODULATION. With the P25 and NXDN apps installed the list gains RX-P25 and
NXDN48, and the main screen then decodes that voice on its frequency. APRS can be a mode too, and the
main screen then shows the stations it hears.

## SCAN

| Item | Values | What it does |
| --- | --- | --- |
| A/B | A, B | Which side is selected, and which side the next keys act on |
| MEMORY | VFO, MEMORY | Switches between the radio's own VFO and its memory channels |
| WATCH MODE | SINGLE VFO, SINGLE WATCH, DUAL WATCH | SINGLE VFO shows only the selected side. DUAL WATCH also checks the other side while the selected one is quiet |
| SCAN | | Starts scanning: the VFO over everything it receives (or between SCAN FROM and SCAN TO), or the channels marked for it |
| SCAN MODE | TIME, CARRIER, SEARCH | How the scan resumes: 5 seconds after a signal, 2 seconds after it goes, or not at all |
| SCAN FROM | ALL, or a frequency in MHz | The low end of the VFO scan. ALL scans the whole receive range. UP and DOWN change it by 1 MHz, three digits type it, 000 or going past an end of the receiver is ALL |
| SCAN TO | ALL, or a frequency in MHz | The high end of the VFO scan, the same way |
| TONE SCAN | | Finds the CTCSS or DCS tone a signal carries |
| TSCAN SAVE | RX+TX, RX, TX | Where the tone found goes |
| ZONE | ALL, or a zone's name | UP, DOWN and the channel scan stay in the zone. Each side has its own |
| SKIP TIME | SESSION, 5 MIN, 10 MIN, 15 MIN | Duration for new temporary skips; SESSION lasts until power-off or clearing skips |

Zones are groups of channels, set up in the web page's [CPS](computer.md). A channel typed by number still
works from outside the zone. The line under the channel shows its number and the zone's name.

A VFO scan goes through everything the radio receives, 18 to 660 MHz and 840 to 1300 MHz, and round again.

## TRANSMIT

| Item | Values | What it does |
| --- | --- | --- |
| TX TIMEOUT | OFF, 15 to 180 s | Cuts the transmitter after this long. The last ten seconds say `TX ENDS IN 9S` and the red LED blinks |
| BUSY LOCK | ON, OFF | Refuses to transmit on a busy VFO frequency |
| ROGER | ON, OFF | The roger beep at the end of a transmission |
| TAIL ELIM | ON, OFF | The tone that closes the other radio's squelch |
| RPT TAIL | 0 to 1000 ms | How long the transmitter stays on after the tail |
| PTT ID | OFF, BOT, EOT, BOTH | Sends the DTMF ID at the start, the end or both |
| SIDETONE | OFF, KEYS, ID, BOTH | Plays the DTMF tones you send on the speaker |
| VOX | ON, OFF | Transmits when the microphone hears you |
| VOX LEVEL | 1 to 9 | How loud that has to be |
| VOX DELAY | 500 to 2000 ms | How long it waits after you stop |
| DTMF HOLD | 3 to 10 s | How long received DTMF digits stay on the screen |
| MIC METER | ON, OFF | A level bar for the microphone on the bottom line while you transmit |

Transmit is also guarded by the radio's calibration and by the band lock. When PTT is refused, the
bottom line says why: `NO TX: NOT HAM BAND`, `RX ONLY CHANNEL`, `NO TX IN AM`, `NO TX: BUSY`,
`TX TIME OUT`, `TX LOCKED`, `NO TX PATH HERE` or `NO TX: NO CALIB`.

## APPS

One row per app in the radio, the radio's own apps first. `MENU` opens the selected one. `EXIT` held on
an app that came from the external flash asks whether to delete it, and `MENU` does it. [Apps](apps.md)
describes them.

## BLUETOOTH

BLUETOOTH (ON or OFF) comes first: it keeps a link for paired phones and PCs and brings it up at every
start. Then the Bluetooth apps. [Bluetooth](bluetooth.md) has the detail.

## SYSTEM

| Item | Values | What it does |
| --- | --- | --- |
| VOLUME | 0 to 15 | The receiver's audio level |
| MIC GAIN | -15 to +15 | How loud your voice is sent. 0 is the radio's calibrated level, and a step is about 0.5 dB |
| BEEP | ON, OFF | The key beep |
| BACKLIGHT | ALWAYS, 5S, 10S, 15S, 20S | The first key press only lights the screen. When the time is up, and at switch-off, the light dims out over 3/4 s |
| BRIGHTNESS | 100 %, 50 %, 25 %, 10 % | How bright the screen's light is. Apps can set their own while they are open |
| SHOW A AS | NAME, FREQ, NUMBER | What side A shows for a channel |
| SHOW B AS | NAME, FREQ, NUMBER | The same for side B |
| BATTERY | ICON, PERCENT, VOLTS | What the status bar shows |
| BAT SAVE | OFF, 1:1, 1:2, 1:4 | After ten seconds idle the receiver listens 100 ms, then rests for n times that |
| SLEEP | OFF, 1 to 30 min, 1 and 2 hours | Turns the screen and the receiver off when nothing happens |
| CHG SLEEP | ON, OFF | OFF: the radio does not sleep by itself while it charges |
| AWAKE LED | ON, OFF | The green LED flashes every 5 s while the radio is awake. Off by default |
| SLEEP NOW | | Sleeps once the keys are let go. The backlight blinks for ten seconds first |
| AUTO LOCK | ON, OFF | Locks the keys by itself after a while |
| LOCK PTT | ON, OFF | The key lock holds PTT too |
| AM FIX | ON, OFF | Holds the gain where AM does not distort, as airband does |
| MENU EXIT | 5 to 60 s | How long the menu waits for a key |
| RADIO NAME | text | The name other radios and phones see |
| BUTTON MAP | | The page that sets what six key gestures do |
| TASK MANAGER | | Memory, flash, what is running and the apps |
| HOME APP | NORMAL or an app | An app that takes the main screen's place, such as SIMPLE HOME. `EXIT` held at power-on starts the normal screen |

A sleeping radio flashes the red LED every 5 s.

A radio woken from sleep shows nothing until a key is pressed; the key that wakes it does nothing else.
A signal that opens the squelch, PTT and the charger being plugged in also wake it.

### The hidden items

Switch the radio on with `=` held and the menu opens at three more items at the end of SYSTEM: REGION,
TX LOCK and PC INSTALL. They go again when the menu is left. [The hidden menu](hidden.md) has the values
and what each one does.

## BUTTON MAP

A page of its own under SYSTEM. It sets what these do on the main screen: `=` pressed, `=` pressed
twice, `=` held, the flashlight key pressed, and `A/B`, `V/M` and `MENU` held. The choices are the
actions, including TEMP SKIP, and every app in the radio. [Keys and shortcuts](keys.md) lists them.

## ABOUT

The first page has ABOUT at the bottom. It shows the name, the version, the build it came from, and the
kind of radio the build is for.

| Key | What it does |
| --- | --- |
| `1` | SYSTEM INFO: battery, calibration, flash, channels, TX lock, uptime, build |
| `*` | Restarts into the processor's ROM USB mode, for a flash backup or recovery |

The ROM mode needs the three pads inside the radio; the K1 plug carries only one of the two data lines.
