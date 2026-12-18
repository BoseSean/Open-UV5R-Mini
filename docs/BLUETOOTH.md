# Bluetooth

The UV-5R Mini's Bluetooth (stock uses it for **Wireless CPS**) is the AC695N's own. JieLi's controller is a closed library,
`btctrler.a`, Apache-2.0, from their public [fw-AC63_BT_SDK](https://github.com/Jieli-Tech/fw-AC63_BT_SDK). `tools/sdk/fm_libs.sh` copies it
from your clone into `build/sdk/`; it is never in this repository ([THIRD-PARTY.md](THIRD-PARTY.md)). Everything on top (GATT, pairing,
the apps) is our own.

| Build | Bluetooth |
| --- | --- |
| `ENABLE_BT_LE` and `build/sdk/` | BLE: scanner, beacon, the serial link, remote control, CHIRP, BITCHAT, FIND HUB |
| without `build/sdk/` | none (`src/bt/bt_none.c`); the Bluetooth apps say so |

**On the radio:** MENU → BLUETOOTH has BLUETOOTH ON/OFF ([below](#bluetooth-on-the-link-that-stays)), BLE SCAN, BT BEACON, BT SERIAL,
BT CHIRP, BT INFO and FIND HUB. With it off, Bluetooth is on only while one of them is open or BITCHAT is in the background, and 5 s a minute
when FIND HUB has a key ([FINDHUB.md](FINDHUB.md)).

| Part | State |
| --- | --- |
| BLE SCAN, BT BEACON, BT INFO | work on Sean's radio (2026-11-27) |
| Serial link, remote control, app installs, pairing by code, reconnecting | work on Sean's radio with a Windows PC (2026-11-30); not tried with a phone |
| BITCHAT, the public chat | used with Sean's phone (2026-11-29, [BITCHAT.md](BITCHAT.md)) |
| BT CHIRP, FIND HUB | PC and emulator only |

There was also a try at building our radio code into JieLi's whole SDK, for classic Bluetooth (SPP). It links but was never made into an image
or run, and BLE does what it was for; [tools/sdk/README.md](../tools/sdk/README.md) says how far it got.

## Stock's Wireless CPS, read from its code (2026-11-26)

Facts from the stock app (NRF V0.27), not tried with a phone or PC yet.

| What | Stock | Where |
| --- | --- | --- |
| Services it advertises (SDP records) | SPP (UUID `0x1101`) on RFCOMM channel 2, name `JL_SPP`; Device ID (`0x1200`: vendor `0x05D6` JieLi, product `0x000A`, version `0x0240`); AVRCP (`0x110E`, `0x110F`, `0x110C`) | data at `0x01E0AEC4`-`0x01E0B0CC` |
| Bytes received over Bluetooth | a callback with the event number in its second argument (events 6-35); **event 34 = data**: the bytes are copied into the same command buffer the cable uses (RAM `0x198C0`+3553, length at +3548) and checked for `PROGRAMCOLORPROU` (`sub_01E3DFF0`), then programming mode starts as for the cable (state bytes +2781 = 8, +2782 = 1) and the flag at +2876 is set to 1 ("link is Bluetooth") | `0x01E41DD6` (data path `0x01E41EC8`) |
| Bytes received on the cable | UART events `URF` / `URT` (`0x55524600` / `0x55525400`: buffer full, time-out) read up to 2048 bytes into `0x18134`, then `sub_01E4C940` appends them (1100-byte staging buffer at +8008); the main loop moves them into the command buffer only while the flag at +2876 is 0 | `0x01E54F60`, `sub_01E52FAE` |
| Replies | one function for both: `sub_01E4CA10(data, len)` sends over Bluetooth (`sub_01E3DECE(34, data, len, 0)`, after a ready check `sub_01E3DFCC`) when +2876 is set, else to the UART | `0x01E4CA10` |
| The protocol itself | the same command handler as the cable (`sub_01E4CCDA`): "PROGRAMCOLORPROU", "F", "M", reads, writes, "E" | as `src/app/program.c` |

## The API and the apps

An app can put a GATT server of its own in place of the serial one: `gBtRaw` in `src/bt/bt.h`, used by BITCHAT
([BITCHAT.md](BITCHAT.md)), which also connects to others itself.

### The API: `src/bt/bt.h`

One header for every backend. `BT_Caps()` says what the linked backend can do, so an app shows what is missing
instead of failing. All calls are from the main loop; received data and scan reports are polled.

| Part | Calls | Backend that has it |
| --- | --- | --- |
| What is there | `BT_Caps`, `BT_Backend`, `BT_GetAddress` | all |
| Serial link | `BT_IsAvailable`, `BT_Init`, `BT_IsConnected`, `BT_Send` | BLE backend (Nordic UART Service, `bt_le.c` + `src/bt/gatt.c`) |
| BLE scanning | `BT_LeScanStart`, `BT_LeScanStop`, `BT_LePoll` (`BT_LeReport_t`: address, RSSI, 31 bytes of data) | BLE backend |
| BLE advertising (the radio's own beacon) | `BT_LeAdvStart`, `BT_LeAdvStop` | BLE backend |

`src/bt/le_adv.c` reads advertising data (name, flags, TX power, service UUID, company ID, a guess at the kind of
device: iBeacon, Eddystone, Apple, Microsoft, Google, Samsung, Tile, HID, heart rate) and keeps the list of devices
heard (16, strongest first, aged out after 30 s). Pure C, tested on the PC: `python tests/btle_host.py`.

### Can the Bluetooth radio be an SDR? No.

- **No raw IQ.** The radio is run by JieLi's closed baseband and controller (`btctrler.a`). What comes out is
  packets, plus an RSSI for each packet. No register or library call hands out samples.
- **Only 2.4 GHz.** The synthesiser code (`bta_pll_*`) tunes the 2.402–2.480 GHz Bluetooth channels, and the antenna
  is a PCB trace sized for 2.4 GHz. Nothing known tunes it anywhere else.
- **Only Bluetooth modulations:** GFSK (BLE, BR), π/4-DQPSK and 8DPSK (EDR). The controller has test modes (LE
  receiver and transmitter tests on one of the 40 channels, a single carrier) and a per-channel RSSI. At most that
  gives a coarse 2.4 GHz activity meter: not a spectrum analyser, and it decodes nothing but Bluetooth.
- The FM receiver in the same chip (64–108 MHz, RE-NOTES) hands out demodulated audio, not IQ, so it is not an SDR
  either.

### Flipper Zero's Bluetooth features on this radio

| Feature | Possible? | Why / what it needs | State |
| --- | --- | --- | --- |
| BT info: backend, links, address, the stock BTIF bytes | yes | nothing more | **app `BT INFO`** (`ENABLE_APP_BTINFO`) |
| BLE scanner: devices nearby, name, RSSI, kind, raw data | yes | LE scanning on the controller (the BLE backend below) | **app `BLE SCAN`** (`ENABLE_APP_BTSCAN`); **works on Sean's radio** (2026-11-27). Debug builds also take made-up reports on the cable (`!app adv`) |
| The radio's own beacon (its name, an iBeacon or an Eddystone URL) | yes | LE advertising (the BLE backend) | **app `BT BEACON`** (`ENABLE_APP_BTBEACON`); **works on Sean's radio** (2026-11-27) |
| Find Hub tracker (Google's network, with a key from GoogleFindMyTools) | yes | LE advertising, in the background | **app `FIND HUB`** (`ENABLE_APP_FINDHUB`, off by default, experimental, [FINDHUB.md](FINDHUB.md)); PC- and emulator-tested only |
| Serial link to a PC or phone | yes | BLE: our own small GATT server with the Nordic UART Service (`src/bt/gatt.c`). | **app `BT SERIAL`** (`ENABLE_APP_BTSERIAL`): a terminal, MENU types a line; works on Sean's radio with a PC |
| CHIRP programming over Bluetooth (stock's Wireless CPS, done our way) | yes | the serial link, and a PC bridge (`tools/ble_serial.py`) | **app `BT CHIRP`** (`ENABLE_APP_BTCHIRP`); CHIRP's side PC-tested; not over the radio's own link yet |
| BLE remote / keyboard for your own phone (media keys, camera shutter) | yes, later | HID over GATT: a host stack (`btstack.a` has it; the SDK's `hid` app) | todo |
| Classic device discovery (inquiry) | probably | the controller has inquiry; needs the classic HCI commands | todo |
| Connection sniffer (following other devices' links) | no | the controller reports only advertisements and our own links: no promiscuous mode, no raw packets | — |
| "BLE spam" (fake pairing pop-ups on nearby phones) | not built | it floods other people's devices; not something this project ships | — |

### The BLE backend

`ENABLE_BT_LE` (features.mk, on when `build/sdk/btctrler.a` is there and the FM glue is built):
`src/platform/jl_sdk/bt_le.c` (bt/bt.h on the controller) and `bt_glue.c` (the stand-ins). What reading the library
showed, and what we did:

- **No OS needed.** The SDK's controller task (`btctrler_task`, read from the library's LLVM bitcode with
  `clang -S -emit-llvm`) is `hci_controller_init()`, then a loop: take a message (`os_taskq_pend`), hand it to
  `ll_hci_cmd_handler` / `ll_event_handler`, run `hci_controller_run_loop()`. The controller's own work runs in
  cooperative "threads" inside the library. So `BTLE_Tick` (called from `APP_Tick`) runs that loop body from our
  main loop, and `os_taskq_post_type` is a 16-message queue (`bt_glue.c`). No second stack, no context switch.
- **JieLi's own host interface, as their host uses it** (`config_btctler_hci_standard = 0`): `ll_hci_scan_set_params`,
  `ll_hci_scan_enable`, `ll_hci_adv_set_params`, `ll_hci_adv_set_data`, `ll_hci_adv_enable`. Events come back as
  standard HCI event packets to `hci_packet_handler` (the in-chip transport `hci_transport_h4_controller_instance`),
  where LE Advertising Reports (0x3E/0x02) become `BT_LePoll` reports.
- **Settings are ours** (`config_*` in `bt_glue.c`): BLE only; scanning, advertising and one connection as a
  peripheral (for the serial link); normal mode. `bt_glue.c` is compiled as LLVM bitcode (`-flto`), so link-time
  optimisation sees these values with the library and drops classic Bluetooth, TWS and the test modes: **Bluetooth
  adds about 40 KB of code** instead of about 285 KB, and 3.8 KB of RAM.
- **RAM:** the controller's variables are in low RAM 0x3000..0xC000 (`btram`, firmware.ld; stock's RAM code ran
  there, ours does not), cleared and filled at every Bluetooth start; the rest of that region is the Bluetooth heap
  (`malloc` takes from it while Bluetooth runs, `free` goes by address, so the key beeps' DAC keeps the FM heap).
 
- **Interrupts:** the controller asks for 38 (receive) and 39 (events), priority 2; they are real interrupt
  functions in the library. The Bluetooth start switches interrupts on; FM's open and close (key beeps) leave the
  table alone while Bluetooth runs.
- **Kept out:** two symbols would have pulled JieLi's start-up code and its settings-flash driver (`vm.c`, which
  erases the VM area) out of `cpu.a`; `bt_glue.c` defines harmless stand-ins (`__BT_UPDATA_JUMP`,
  `spi_cache_way_switch`). Storage calls (`syscfg_*`) read nothing and write nothing (AGENTS.md rule 6). The address
  is a random static one made at start, not the stock one.
- **Clocks and power** as stock's Bluetooth start-up: CLK_CON1 radio clocks, VDC13 1.40 V, `bt_pll_para(24 MHz,
  48 MHz)`, `bt_max_pwr_set(…, BLE 7)` (+2.1 dBm).
- **Starts only on demand:** the first `BT_LeScanStart`, `BT_LeAdvStart` or `BT_Init` (BLE SCAN, BT BEACON,
  BT SERIAL, BT CHIRP) starts it, and leaving the app stops it. BT INFO shows CONTROL: OFF, STEP n (where a start stopped) or ON with the events seen.
  Debug builds: `!app bt` in BLE SCAN prints the same.
- **Tested in the emulator** (`python emu/bt_ours.py --isa ../pi32v2-isa --quiet --adv --serial`): the start runs to the
  end (about 190 000 instructions, with JieLi's calibration delays skipped and the SAR ADC's done bit faked), the
  scan and advertising commands reach the controller (1 and 5 messages), stopping works. The analog block
  (WLA_CON 0x1E1900..) gets the same 16 registers as stock's Bluetooth start-up (build/bt_init.txt); 9 end on
  the same value, the others on calibration results, which come from the real chip. The emulator has no radio,
  so no packets.

### BT SERIAL and BT CHIRP: the BLE serial link

The serial link needs a GATT server, and JieLi's is in `btstack.a` (a whole host stack). We wrote a small one
instead: **`src/bt/gatt.c`**, pure C, about 300 lines, from the Bluetooth Core Specification. It serves two services:

| Service | Characteristics |
| --- | --- |
| GAP (0x1800) | device name (the radio's, `src/store/name.c`), appearance |
| Nordic UART Service `6E400001-B5A3-F393-E0A9-E50E24DCCA9E` | RX `6E400002-…` (the phone writes), TX `6E400003-…` (the radio notifies; switched on by its CCCD) |

The Nordic UART Service is what most "BLE serial" phone apps (Serial Bluetooth Terminal, nRF Connect, Bluefruit
Connect) and Web Bluetooth pages speak. ATT MTU stays 23, so a notification carries 20 bytes and every packet fits
one 27-byte link-layer packet. Pairing is our own too ([below](#pairing-mode)); nothing is written to
flash. `python tests/btle_host.py` walks a phone's discovery, writes and notifications through it (73 checks with
the advertising parser).

How it runs (`bt_le.c`): `BT_Init(handler)` starts Bluetooth and advertises connectable (`ADV_IND`, every 100 ms)
with the name, and the service UUID in the scan response. A phone or PC connects (LE Connection Complete); its ACL
packets arrive at `hci_packet_handler`, are put together into L2CAP frames, queued, and answered by the GATT server
from the main loop (`BTLE_Tick`). Answers and notifications go back with the library's `le_hci_send_acl_packet`,
at most 6 in flight (credits come back with Number Of Completed Packets). `BT_Send` splits data into 20-byte
notifications. When the link drops, advertising starts again. `BT_Init(0)` disconnects and stops.

**BT SERIAL** (MENU → BLUETOOTH): shows what comes in (9 lines), RX/TX byte counts, LINKED or WAITING. MENU types a
line with the keypad (the [typing service](RADIO.md#typing-text)) and MENU again sends it with CR LF; 1 sends
`PING`, 2 the frequency, 0 clears.

**BT CHIRP** (MENU → BLUETOOTH): the cable's CHIRP protocol (`src/app/program.c`) on the BLE link
(`PROGRAM_BT`, `PROGRAM_PollBt`). It stays open for several downloads and uploads; after an upload the radio loads
the new channels and settings at once. CHIRP can't open a BLE device itself, so a small bridge on the PC turns the
link into a TCP port:

1. On the PC, once: `pip install bleak`.
2. On the radio: MENU → BLUETOOTH → BT CHIRP. It shows WAITING.
3. On the PC: `python tools/ble_serial.py`. It finds the radio, connects, and says `listening on 127.0.0.1:5005`.
   The radio shows LINKED.
4. In CHIRP: Radio → Download from radio. Port: **Custom…**, type `socket://localhost:5005`. Vendor Baofeng, model
   UV-5R Mini.
5. Upload the same way. Leave BT CHIRP with EXIT when done.

The build only lets paired PCs in (`ENABLE_BT_PAIRED_ONLY=1`, the default), so pair once first: press 5 on the radio (pairing
mode), then Windows Settings → Bluetooth → Add a device → the radio's name (MENU → SYSTEM → RADIO NAME), and type the six digits the radio shows.

`python tools/ble_serial.py --scan` lists radios in range; `-v` prints the bytes both ways. The same bridge works for
BT SERIAL with any TCP terminal (`ncat localhost 5005`).

### Speed

| | |
| --- | --- |
| Connection interval | 30 to 50 ms for the battery; 15 ms is asked for while much goes over the link (8 packets in half a second), until 5 s after. A phone that is faster by itself is left alone meanwhile |
| Update data | three lines on their way (`UPD_AHEAD`, told in `@sys ahead=`); older systems get one at a time. The cable stays at one |
| Receive queue | 32 packets (`IN_N`), 48 buffers in the controller |
| Not there | longer packets and the 2M mode: they need parts of the library that are left out (27 KB) |

`tests/btrate_host.c` plays the controller. On one NRF radio with a Windows PC (2026-11-30), old system and new, 25 reads of 384 bytes one after
another: 108 and 62 ms each (median). A ping on a quiet link: 94 ms with both. After 5 minutes without a byte the new one answered on the same
link. An app of 10368 bytes, three lines on their way: 13.0 s, no line sent twice. Windows sends one packet a connection event when each
write is waited for, so three lines were no quicker there than one (about 115 ms a line); with eight writes on their way a line took 15 ms (about 9 KB/s), but the link was lost in all of 6 runs, after 29 to 704 lines.
Not measured: phones, the battery.

**Links that seem to stop (2026-12-01, wrong until then here).** Runs with a Windows test program ended after 500, 1000 or 2000
packets with the link still up. It was the program: .NET had thrown its Bluetooth objects away, so it no longer heard the answers. The radio's own
counts (`!bt` on the monitor) went on: every packet came, was decrypted and answered. With the objects kept, 3 of 4 runs of 600
update-long lines went through, the fourth lost its link.

**Links that are lost** end with 0x08, the supervision timeout, on the radio's side. Probably the receive buffers: the library takes a new one for each packet
(`__ble_rx_buf_process_conn`), and once it got none nothing ever comes in again. 16 are about 40 ms of a fast sender while the main loop
does something else. Now 48 (14 KB of the Bluetooth heap). Not tried on a radio.

**The check of a packet.** The library decrypts with a counter of its own (`le_hw_upload_data`), computes the check and throws the result away.
`__wrap_ccm_memory_v2` (`bt_le.c`) looks at it, tries the counters near it after a wrong one, and ends the link after four wrong in a row. On the radio 40,000 packets were
right and none was wrong, so this was not a cause of anything; it stays as a guard. `tests/btrate_host.c`.

`sendData` in `web/lib/updater.js` connects again after a lost link and goes on where the radio was (`BleRemote.revive`); tested on the PC only (`tests/updater_web.mjs`).

### BLUETOOTH ON: the link that stays

Asked for 2026-11-30: pair once, then it always works, without a name or an address anybody could follow. On Sean's radio with a Windows PC (2026-11-30): 18 of 18 reconnects
while waiting, also after a restart; 5 of 5 with BITCHAT in the background; a sleeping radio answers; an unpaired PC is refused. At 500 ms between
adverts the PC's dongle got stuck after a few reconnects, so it is 100 ms. Not tried: phones, the 20 s, battery life.

| Part | How |
| --- | --- |
| The switch | MENU → BLUETOOTH → BLUETOOTH (`s_bt_on`, bit 6 of `EXT_BATT`), also on the page's Tools tab; BT SERIAL's 9 is the same switch. On at the next power-on too (not after two early crashes). Off while the FM radio plays: one radio block |
| Pairing | switched on, the radio can be paired for 2 minutes: name and its own (static random) address in the air, `CODE 123456` on the main screen. Only with the code (`SMP_NeedKey`). After that nothing more to do; off and on again pairs another phone |
| Who may use it | only an encrypted link (`BT_Private` → `GATT_Secure`): a phone without the key gets "insufficient authentication" and has to go after 20 s. The radio sends a Security Request, so a paired phone encrypts by itself |
| What is in the air | flags, and the serial service's UUID when asked; no name. Every 100 ms, under a resolvable private address that changes every 15 minutes (`air_new`). Paired phones have the radio's identity key (IRK, made from ER like the other keys, nothing stored) and know it under all of them |
| BT SERIAL, BT CHIRP open | with the name, under the radio's own address; with `ENABLE_BT_PAIRED_ONLY=1` (the default) only a paired phone or PC gets in, as above |
| BITCHAT beside it | `BT_Raw`: its own advertisement, under a non-resolvable address (`gBtRaw.addr` 0, the default; 1 is a static random address of this radio's own, 2 the controller's own as a public address, for centrals that drop private addresses, such as Garmin watches), takes turns with the link's every 2 s; who connects belongs to what was in the air. Events and data go to whose connection it is |
| BEACON, scanning, BITCHAT's own connections | a random address from each Bluetooth start |

Paired with an older build (its address was a public one): remove the radio on the phone or PC and pair again.

### Pairing mode

`src/bt/smp.c`, our own Security Manager (Bluetooth Core Vol 3 Part H), the radio as the responder:

| Part | How |
| --- | --- |
| Pairing mode | **5** in BT SERIAL or BT CHIRP: on for 60 s (the line shows `PAIRING ON 59S`), 5 again for off; it ends by itself once a phone has paired. Outside it a pairing request gets "pairing not supported" |
| Method | LE legacy pairing. The radio is DisplayOnly. A phone or PC that can type and asks for protection (Windows, Android, iOS do) gets **passkey entry**: the radio shows `KEY 123456`, typed on the phone or PC. Others get Just Works |
| Bonding with no key store | The long-term key we hand out is AES(ER, EDIV‖Rand), and the phone keeps EDIV and Rand with it. When it comes back it sends them, and the radio makes the same key again. ER is a secret made at each Bluetooth start from this radio's own BTIF block (0xFE000) and calibration bytes, never written, so a paired phone reconnects encrypted after power cycles with nothing stored (AGENTS.md rule 6) |
| Encryption | the controller's (LE Encryption feature on: `config_btctler_le_features = 1`); the key comes from `SMP_LongTermKey` on each LE Long Term Key Request |
| Paired only (on by default) | `ENABLE_BT_PAIRED_ONLY=1`: the serial service answers "insufficient authentication" until the link is encrypted, so only a paired phone or PC can use BT SERIAL, install apps over Bluetooth or program the radio with BT CHIRP. 0 = anybody may |
| Line on screen | `5 PAIRING MODE`, `PAIRING ON nnS`, `KEY nnnnnn`, `PAIRED, ENCRYPTED`, `PAIR FAILED` |

Limits: no LE Secure Connections (it needs P-256 ECDH, not written), so the pairing is the old kind: someone who
records the pairing itself over the air can work the key out (more work with a passkey). Phones that insist on
Secure Connections only won't pair. Forgetting a phone: remove the radio on the phone; the radio keeps nothing. A
radio's ER changes only if its BTIF or calibration bytes change. Random numbers come from AES under ER of a counter,
the time and the radio's own Bluetooth events. `python tests/btle_host.py` runs whole pairings (passkey, wrong
passkey, Just Works, a reconnect with the kept key) against the module.

### What kept links from working (found 2026-11-30)

Three faults, found on Sean's radio over the cable with a PC's dongle at the other end. Before them connections failed (0x3E) or died after a
few packets (0x08). Bluetooth also runs at the FM radio's 160 MHz clock: the controller has to answer 150 us after the phone's packet, and at
48 MHz it seems to miss that. The cable monitor reads `gBtLe` (`bt_le.h`), which keeps the last 8 Bluetooth events. `get_syscfg_btif_ops` must
return a real table, every item "not there": the controller calls through it.

**The crystal.** The 24 MHz crystal's load capacitors were at 0. The
library's `clk_set_default_osc_cap` (called at the end of its Bluetooth and FM starts) sets what `clk_init_osc_cap` was given, the SDK's
boards give it `(0x0a, 0x0a)`, and nothing in our build did; the optimiser made it "clear `0x1E1920` bits 11-18". Stock
(`sub_01E69B5C`) sets 10 and 10, and its FM start's `0x1E1920 = 0x371D524D` has them too. So all of 2.4 GHz was off frequency, by how much
is not measured. It fits a PC that never hears the radio, scan responses a phone misses, 0x3E, the timeouts, and on 1.0.5 a
BITCHAT that looks for minutes and finds no phone that the PC hears at -73 dBm. Now `__wrap_clk_set_default_osc_cap` (`fm_glue.c`, the Makefile's `--wrap`) sets stock's values. With the
fix the PC's scanner hears the radio (-42 to -48 dBm), its scan response too, for the first time.

**Receive buffers.** `config_btctler_hci_standard`
is 0, JieLi's private mode: the library hands us each received data packet and leaves the buffer ours. `le_hw_upload_data` frees it only in the
standard mode; the host has to call `ll_hci_private_free_dma_rx(packet)`, and ours never did. There are 8 buffers (`config_btctler_le_rx_nums`),
so after 8 packets the radio could receive nothing: the `ble4_hw` receive pointers (+0x180) were 0, each connection event ran on to its end, and
the supervision timeout (0x08) came. That it happened at a faster interval was chance: the 8th packet is in service discovery. Advertising again
after a disconnect failed for the same reason. Tried over the cable with a routine in RAM that frees them: the link held through three interval
changes (50, 20, 50 ms) for the 25 s of the test, the PC found both services and subscribed, and the radio advertised again afterwards. The fix
itself is in `hci_packet_handler` (`def124f`), on Sean's radio.

**A hang.** A command over Bluetooth whose answer is more than one packet: `BT_Send` runs `BTLE_Tick`, which ran `serve()` again for the
frame still being handled, and so on without end: `!ping` answered in 45 ms, then `@err` for ever and a hung radio. `serve()` now refuses to run
inside itself.

**Pairing.** The confirm values take both addresses with their types. `adv_serial` advertises ours as public, and `SMP_Reset` was told
random, so Windows got as far as the code and failed. Now it is told public.

**Measured on Sean's radio, the PC's dongle and Windows as the other end:**

| What | Result |
| --- | --- |
| A link, a command every 5 s for 5 minutes | 60 of 60 answered, 77 to 279 ms, no drop |
| Remote over Bluetooth: ping, state, screen, a long reply, keys | work; REMOTE stays on after EXIT from BT SERIAL; 4 of 4 reconnects |
| An app put in over Bluetooth (the page's own updater; MENU on the radio) | works, right checksum after the restart |
| BITCHAT, the PC as the phone | services found, subscribed, its signed announce of 168 bytes came, 20 s up |
| BITCHAT with Sean's phone (2.1) | linked within 3 s, up to 7.5 ms without dropping, messages from the phone arrive, over 8 minutes; the phone's name was lost after two minutes (2.2 keeps it) |
| Pairing with Windows, passkey | paired and encrypted, 2 of 2; the paired PC back again, 5 of 6 (one 0x3E straight after connecting) |


**Not yet:** a phone on the serial link, the web page's own Bluetooth, the live picture and a system update over Bluetooth, BT CHIRP
over Bluetooth (the CHIRP protocol is tested on the PC, `tests/chirp_host.py`), pairing with a phone. The BLE remote (HID over GATT) is the next one the
same GATT server could carry; classic device discovery stays off (classic is switched off to save 260 KB).
