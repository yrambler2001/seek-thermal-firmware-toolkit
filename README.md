# Seek Thermal Firmware Toolkit

A tool for Seek Thermal cameras. It can:

- **read and back up** the camera's whole flash memory (4 MiB), with the firmware inside it;
- **decrypt** that firmware, or a dump you already have;
- **write one firmware bank** (slot A, slot B or recovery R), saving that bank first;
- **raise the frame rate**: a Compact to 32 fps, a Compact PRO to 18 fps.

It runs in your browser over WebUSB, or from the command line. Nothing is uploaded anywhere: the page runs on your own machine, and the CLI talks to the camera directly. No SDK, no J-Link.

**→ [Open the web tool](https://yrambler2001.github.io/seek-thermal-firmware-toolkit/)**

![The Work with firmware slots tab on a Compact 1.3.0.0, with a Make 32 FPS button on each bank](.github/readme/slots.avif)

<!-- ![The page on an Android phone](.github/readme/phone.avif) -->

## Which cameras

The **Info** tab tells you which firmware a camera runs and which tab reads it.

<table>
  <thead>
    <tr><th>Camera and firmware</th><th>Read and back up the flash</th><th>Decrypt</th><th>Write a bank</th><th>Frame rate</th></tr>
  </thead>
  <tbody>
    <tr><th colspan="5" align="left">Compact</th></tr>
    <tr><td>Compact 0.3.0.1 to 0.6.0.4</td><td>no: the firmware has no read command (a J-Link or SPI dump decrypts)</td><td>yes</td><td>no</td><td>❌ no 8 → 32 fps patch yet</td></tr>
    <tr><td>Compact 0.7.0.7, 0.7.0.8</td><td>yes, Dump &amp; decrypt 0.x/1.x (tested on the emulator only)</td><td>yes</td><td>no</td><td>❌ no 8 → 32 fps patch yet</td></tr>
    <tr><td>Compact 0.8.0.0 to 0.10.0.0</td><td>yes, Dump &amp; decrypt 0.x/1.x (tested on the emulator only)</td><td>yes</td><td>yes</td><td>✅ 8 fps → 32 fps</td></tr>
    <tr><td>Compact 1.0.0.0, 1.2.0.0, 1.3.0.8</td><td>yes, Dump &amp; decrypt 0.x/1.x (tested on the emulator only)</td><td>yes</td><td>yes</td><td>✅ 8 fps → 32 fps</td></tr>
    <tr><td>Compact 1.3.0.0</td><td>yes, Dump &amp; decrypt 0.x/1.x</td><td>yes</td><td>yes</td><td>✅ 8 fps → 32 fps</td></tr>
    <tr><td>Compact 1.3.0.8 FF</td><td>yes, but the run leaves its patch in recovery R (tested on the emulator only)</td><td>yes</td><td>yes (boot untested)</td><td>❌ no 16 → 32 fps patch yet</td></tr>
    <tr><td>Compact 4.8.1.7, 4.8.1.9, 4.8.1.20, 4.8.2.1</td><td>yes, Dump &amp; decrypt 4.x/Nano</td><td>yes</td><td>yes</td><td>✅ 8 fps → 32 fps</td></tr>
    <tr><td>Compact 4.16</td><td>yes, Dump &amp; decrypt 4.x/Nano</td><td>yes</td><td>yes</td><td>❌ no 16 → 32 fps patch yet</td></tr>
    <tr><th colspan="5" align="left">Compact PRO</th></tr>
    <tr><td>Compact PRO 1.0.3.0</td><td>yes, Dump &amp; decrypt 0.x/1.x</td><td>yes</td><td>yes</td><td>✅ 9 fps → 18 fps</td></tr>
    <tr><td>Compact PRO 1.0.3.2</td><td>the 31 readable blocks only: no whole-flash read on this build (TODO implement whole flash read)</td><td>yes</td><td>yes</td><td>✅ 9 fps → 18 fps</td></tr>
    <tr><td>Compact PRO 4.9.1.15, 4.9.2.0</td><td>yes, Dump &amp; decrypt 4.x/Nano</td><td>yes</td><td>yes</td><td>✅ 9 fps → 18 fps</td></tr>
    <tr><td>Compact PRO 4.18</td><td>yes, Dump &amp; decrypt 4.x/Nano</td><td>yes</td><td>yes</td><td>✅ already 18 fps</td></tr>
    <tr><th colspan="5" align="left">Nano</th></tr>
    <tr><td>Nano 200</td><td>yes, Dump &amp; decrypt 4.x/Nano</td><td>yes</td><td>yes</td><td>✅ already 32 fps</td></tr>
    <tr><td>Nano 300 44.27.3.10</td><td>yes, Dump &amp; decrypt 4.x/Nano</td><td>yes</td><td>yes</td><td>✅ about 24 fps → 27 fps (stability improvements; <a href="NANO300.md">NANO300.md</a>)</td></tr>
    <tr><th colspan="5" align="left">Mosaic</th></tr>
    <tr><td>Mosaic 3.8.1.24</td><td>yes, Dump 3.x + Dump &amp; decrypt &amp; patch 3.x AES</td><td>yes</td><td>yes</td><td>✅ 8 fps → 32 fps</td></tr>
    <tr><td>Seek Scan 3.8.1.24</td><td>yes, Dump 3.x + Dump &amp; decrypt &amp; patch 3.x AES</td><td>yes</td><td>yes</td><td>✅ 8 fps → 32 fps; full resolution (103x78 → 206x156) and SDK support by turning it into a Mosaic on the Seek Scan tab</td></tr>
    <tr><td>Mosaic 3.9.2.0</td><td>yes, Dump 3.x + Dump &amp; decrypt &amp; patch 3.x AES</td><td>yes</td><td>yes</td><td>✅ 9 fps → 18 fps</td></tr>
    <tr><td>Mosaic 3.10.1.25</td><td>yes, Dump 3.x + Dump &amp; decrypt &amp; patch 3.x AES</td><td>yes</td><td>yes</td><td>✅ 7 fps → 14 or 18 fps; the temperature is measured on frames that are not displayed: every 0.5 s or every 1 s (see below)</td></tr>
    <tr><td>Mosaic 14.12.1.24</td><td>yes, Dump 3.x + Dump &amp; decrypt &amp; patch 3.x AES</td><td>yes</td><td>yes</td><td>✅ 6 fps → 25 or 32 fps; the temperature is measured on frames that are not displayed: every 0.5–0.6 s or every 1–1.3 s (see below)</td></tr>
    <tr><td>Other Mosaics not listed here (CPU PCB glued to the sensor PCB, or no gray epoxy bump on the sensor PCB)</td><td>yes, Dump 3.x + Dump &amp; decrypt &amp; patch 3.x AES</td><td>yes</td><td>yes</td><td>open a GitHub issue</td></tr>
    <tr><td>Mosaic (CPU PCB connected through a flex cable to a sensor PCB with a gray epoxy bump, see the photo below)</td><td>yes, Dump &amp; decrypt 4.x/Nano</td><td>yes</td><td>yes</td><td>❌ no patch: the sensor sets the frame rate (see below)</td></tr>
  </tbody>
</table>

If your camera runs firmware that is not in this table, or runs 1.3.0.8 FF (16 FPS), 4.16 or a Mosaic not listed here, please [open an issue on GitHub](https://github.com/yrambler2001/seek-thermal-firmware-toolkit/issues/new).

The Seek Thermal app for Android draws the picture at a constant 15 fps, whatever the camera sends. This is a bug in the Android app: seeing more than 15 fps on an Android phone needs a patched app. Either build one yourself with [seek-thermal-apk-patches](https://github.com/yrambler2001/seek-thermal-apk-patches), or register on [4pda.to](https://4pda.to/) and download the patched APK from [this post](https://4pda.to/forum/index.php?showtopic=851614&view=findpost&p=145700330). The iOS app draws every frame the camera sends.

To patch a camera with a Lightning connector (the iPhone model), plug it into the computer or an Android phone through a Lightning to USB-C adapter: see [this post](https://4pda.to/forum/index.php?showtopic=851614&view=findpost&p=141878777) and [this one](https://4pda.to/forum/index.php?showtopic=851614&view=findpost&p=141892858).

Cameras with the LPC43S30FET100 processor, a CPU with AES built in, have AES-encrypted 3.x firmware: the Seek Scan, and Mosaic and HTI cores whose sensor PCB is glued to the CPU PCB. This page reads and backs up their flash on the Dump & decrypt 4.x/Nano, dump 3.x tab and names their firmware family AES. They are decrypted and patched with the [S Advanced Firmware Toolkit](https://github.com/yrambler2001/s-advanced-firmware-toolkit) ([web page](https://yrambler2001.github.io/s-advanced-firmware-toolkit/)), which the Dump & decrypt & patch 3.x AES tab links to.

**The Mosaic 3.10.1.25 frame rate.** Its sensor delivers captures, and the firmware turns each capture into a picture (displayed), a temperature frame (sent to the app and used to measure the temperature, but not displayed) or nothing (not sent).

- **Stock: about 14 captures a second, one every 71.7 ms.** Each capture includes 76 empty rows that carry no picture data and only add time; the camera's own settings say 4 rows. In every 8 captures (0.57 s) the camera sends 4 pictures, on captures 1, 3, 5 and 7, and 1 temperature frame, on capture 8; captures 2, 4 and 6 are not sent. So pictures come every 143 ms (7 fps), and the temperature frame is an extra frame sent between two pictures: no picture is replaced and the gap between pictures does not change.
- **14 fps: still one capture every 71.7 ms** (stock's 76 empty rows), but the camera sends every capture. One capture in 7 (every 0.5 s) or one in 14 (every 1 s) is the temperature frame, sent instead of a picture, which leaves about 12 or 13 pictures a second.
- **18 fps: about 18 captures a second, one every 56.4 ms**, because the firmware then uses 4 empty rows, and the camera sends every capture. One capture in 9 (every 0.5 s) or one in 18 (every 1 s) is the temperature frame, sent instead of a picture: the gap between the two pictures around it doubles to 113 ms, which looks like a dropped frame. That leaves about 16 pictures a second (1 in 9) or 17 (1 in 18).

Two seconds of captures, one letter per capture: `P` a picture (sent and displayed), `T` a temperature frame (sent, not displayed), `x` a capture that is not sent. Within a row the letters are evenly spaced in time, as every capture takes the same time: one letter is 71.7 ms in the stock and 14 fps rows and 56.4 ms in the 18 fps rows, so each row covers about 2 seconds. Spaces only separate the repeating groups.

```text
Stock, 28 captures (2.0 s)             PxPxPxPT PxPxPxPT PxPxPxPT PxPx           14 P, 3 T, 11 x
14 fps, 1 in 7, 28 captures (2.0 s)    PPPPPPT PPPPPPT PPPPPPT PPPPPPT           24 P, 4 T
14 fps, 1 in 14, 28 captures (2.0 s)   PPPPPPPPPPPPPT PPPPPPPPPPPPPT             26 P, 2 T
18 fps, 1 in 9, 36 captures (2.0 s)    PPPPPPPPT PPPPPPPPT PPPPPPPPT PPPPPPPPT   32 P, 4 T
18 fps, 1 in 18, 36 captures (2.0 s)   PPPPPPPPPPPPPPPPPT PPPPPPPPPPPPPPPPPT     34 P, 2 T
```

The table's 7 → 14 or 18 fps is the usual gap between two pictures.

**The 14.12.1.24 frame rate (HTI HT-18).** Its sensor delivers captures, and the firmware turns each capture into a picture (displayed), a temperature frame (sent to the app and used to measure the temperature, but not displayed), a shutter frame (sent while the shutter is closed and used to calibrate the picture, but not displayed), part of the next such frame (not sent itself) or nothing (not sent). The temperature frame is made from 2 captures, so it uses 2: it is the second capture, averaged with the first only in the pixels that changed by more than 9 raw counts between the two. From time to time the camera spends 15 captures closing its shutter, calibrating and opening it again, and sends 4 shutter frames. This shutter cycle starts again every 33 captures in about the first 5 seconds of a stream, then every 97 captures until about 2 minutes, every 161 until about 15 minutes, and every 257 after that: it counts captures, not frames.

- **Stock: about 25 captures a second, one every 39.4 ms.** Each capture includes 43 empty rows that carry no picture data and only add time; the Seek Scan's 3.8.1.24, which this firmware is a rebuild of, uses none. In every 16 captures (0.63 s) the camera sends 4 pictures, on captures 4, 8, 12 and 16, and 1 temperature frame, on capture 2; the other 11 captures are not sent but go into the next picture or temperature frame. The pictures on captures 8, 12 and 16 each average up to 4 captures (a pixel keeps only its latest captures that agree within a few raw counts), and the picture on capture 4 is made from 2, as the temperature frame is. So pictures come every 158 ms (6.3 fps; the Seek Scan's 3.8.1.24, with no empty rows, gives 8), and the temperature frame is an extra frame sent between two pictures: no picture is replaced and the gap between pictures does not change. With the shutter cycles, that is 5.2 pictures a second in the first 2 minutes, 5.7 until 15 minutes and 5.9 after; the shutter cycle comes every 3.8 s, then every 6.3 s, then every 10.1 s.
- **25 fps: still one capture every 39.4 ms**, because this keeps the 43 empty rows, but the camera now sends every capture, each as a picture of its own: more pictures, each noisier, as none is averaged. In every 16 captures it sends 14 pictures and the temperature frame, which uses 2 captures, so the gap between the two pictures around it triples to 118 ms. Pictures come every 39.4 ms (25 fps, not 32). With the shutter cycles, that is 18.3 pictures a second in the first 2 minutes, 19.9 until 15 minutes and 20.7 after; the shutter cycle comes exactly as often as in stock.
- **32 fps: about 32 captures a second, one every 31.1 ms.** This also sets the empty rows to 0, as the Seek Scan's 3.8.1.24 does. It has run on one bench board only (a Mosaic core whose processor has no AES, running this firmware), never on an HT-18. The pattern is the 25 fps one, faster: pictures every 31.1 ms (32 fps), 93 ms around the temperature frame, and 23.2 pictures a second in the first 1.6 minutes, 25.2 until about 12 minutes and 26.3 after; the shutter cycle comes every 3.0 s, then every 5.0 s, then every 8.0 s. The app also has less time to ask for the next frame once one arrives: about 7 ms instead of about 15 ms; a later request loses that capture, so a busy phone or computer loses more of them (on the bench, about 1 capture in 180 to 450 instead of 1 in 1,000 to 1,400). A real HT-18 runs its 43 empty rows from the factory, and whether its temperatures stay right without them has not been checked. Taking the temperature frame from 1 capture instead of 2 gives about 2 more pictures a second (25.5 instead of 23.2 at first, measured on the same board), for a slightly noisier temperature frame.
- **Every 1 s:** each of these can send its temperature frame half as often: one in 32 captures instead of 16 (31 instead of 15 with the 1-capture temperature frame), that is every 1.3 s instead of 0.6 s at 25 fps and every 1 s instead of 0.5 s at 32 fps, for about 1 to 2 more pictures a second. The shutter cycle then starts after 49, 113, 177 and 273 captures instead of 33, 97, 161 and 257.

Two seconds of captures, starting just before a shutter cycle, one letter per capture. An uppercase letter is a capture that completes a frame, which is sent: `P` a picture (displayed), `T` a temperature frame (not displayed), `S` a shutter frame (not displayed). A lowercase letter is a capture that is not sent but goes into the next frame of its kind: `p` into the next `P`, `t` into the next `T`, `s` into the next `S`. `c` is a capture, with the shutter closed, that is not sent and only adjusts the sensor (it nudges each pixel's trim, which the camera sends to the sensor), and `x` a capture that is used for nothing (2 as the shutter closes, 2 as it opens). After the letters, each row counts its frames and the captures they are made from. Which captures go into which frame is read from the firmware's own code and checked in an emulator, pixel by pixel; it cannot be seen on the camera, which never sends those captures. The last row is the 32 fps one with the temperature frame taken from 1 capture. Within a row the letters are evenly spaced in time, as every capture takes the same time: one letter is 39.4 ms in the stock and 25 fps rows and 31.1 ms in the last two rows, so each row covers about 2 seconds. The rows hold from about 5 seconds into a stream on; before that, a shutter cycle follows every group of 16 (in the last row, every second group of 15). Spaces only separate the shutter cycle's 15 captures and the repeating groups of 16 (15 in the last row).

```text
Stock, 51 captures (2.0 s)              tT xxsssScsssSSSxx tTpPpppPpppPpppP tTpPpppPpppPpppP tT                 8 P from 28, 4 T from 8, 4 S from 10, 1 c, 4 x
25 fps, 51 captures (2.0 s)             tT xxsssScsssSSSxx tTPPPPPPPPPPPPPP tTPPPPPPPPPPPPPP tT                 28 P from 28, 4 T from 8, 4 S from 10, 1 c, 4 x
32 fps, 64 captures (2.0 s)             tT xxsssScsssSSSxx tTPPPPPPPPPPPPPP tTPPPPPPPPPPPPPP tTPPPPPPPPPPPPP    41 P from 41, 4 T from 8, 4 S from 10, 1 c, 4 x
32 fps, T from 1, 64 captures (2.0 s)   T xxsssScsssSSSxx TPPPPPPPPPPPPPP TPPPPPPPPPPPPPP TPPPPPPPPPPPPPP TPP   44 P from 44, 5 T from 5, 4 S from 10, 1 c, 4 x
```

All the figures were measured on that bench board, for 100 seconds to 17 minutes with each firmware, except stock's 5.9 after 15 minutes, which follows from the same count of captures. Every frame the board sent is the one the firmware's own frame programme gives for that capture, and an emulator of the board gives the same figures. The table's 6 → 25 or 32 fps is the usual gap between two pictures.

A Mosaic core whose sensor PCB has a gray epoxy bump and connects to the CPU PCB through a flex cable does not use AES: its firmware decrypts, but it gets no frame-rate patch. Its frame rate is limited on the sensor side by a crystal oscillator under epoxy (the gray bump in the photo), and the sensor is calibrated for that lower frequency, so raising the frequency is not straightforward.

![A Mosaic sensor PCB with a flex cable; the arrow points to the gray epoxy bump over the crystal oscillator](.github/readme/sensor-crystal.avif)

"Write a bank" is the Work with firmware slots tab, on every build from 0.8.0.0. The details per build are in [HOW_IT_WORKS.md](HOW_IT_WORKS.md#which-cameras) and [PRESERVATION.md](PRESERVATION.md#the-supported-builds).

## The seven tabs

Each tab has its own address. Connect the camera with **Connect device** at the top of a tab and pick it in Chrome's list.

The page follows your system's light or dark setting. The switch in the top right corner picks the other theme, and this browser remembers it. Pick your system's theme again to go back to following the system.

The page is in English, Čeština, Deutsch, Eesti, Español, Français, Italiano, Latviešu, Lietuvių, Magyar, Polski, Português (European), Română, Slovenčina, Slovenščina, Srpski, Български, Русский, Українська and 简体中文. It opens in your browser's language, or in English when the page does not have it. The language switch next to the theme switch picks another one, and this browser remembers it. To give someone a link in one language, put `?lang=` and the language's code (`en`, `cs`, `de`, `et`, `es`, `fr`, `it`, `lv`, `lt`, `hu`, `pl`, `pt`, `ro`, `sk`, `sl`, `sr`, `bg`, `ru`, `uk` or `zh-Hans`) before the `#`: `https://yrambler2001.github.io/seek-thermal-firmware-toolkit/?lang=de#/slots` opens the Work with firmware slots tab in German. The command-line tool, the run log and the copyable camera report stay in English.

### Info (`#/`)

![The Info tab after Read firmware version](.github/readme/info.avif)

**Read firmware version** asks the camera what it runs, how it boots, which keys it holds and what each bank holds, and names the tab for that camera. It writes nothing to the flash. On a 3.x camera it reads the bootloader block and stops there: it shows the version, the serial and the firmware family (AES when the first 8 KiB of that block are ciphertext, or "3.x, unencrypted bootloader" on a modified camera), checks none of the slots, and points to the Dump & decrypt & patch 3.x AES tab, and on 3.8.1.24 to the Seek Scan tab as well. CLI: `seek-fw info`.

### Dump & decrypt 0.x/1.x (`#/preserve`)

![The Dump & decrypt 0.x/1.x tab](.github/readme/preserve.avif)

For the 2014 to 2017 cameras. They only let 31 of their 64 flash blocks be read, so this tab backs up what it can, writes a small temporary patch, reads the whole flash, then puts the original firmware back and checks it byte for byte. The two steps that write ask first. CLI: `seek-fw preserve`.

### Dump & decrypt 4.x/Nano, dump 3.x (`#/v4`)

![The Dump & decrypt 4.x/Nano tab](.github/readme/dump-4x.avif)

For the 2018-and-later cameras. **Start dump** reads the whole flash but one block (`0x14060000`, which no request reaches and which holds no firmware bank on these cameras), decrypts the firmware and downloads it as one zip; it only reads. On a 3.x camera it saves the same plain 4 MiB dump, a backup of the whole flash, and does not decrypt it: that firmware is AES-encrypted, and the Dump & decrypt & patch 3.x AES tab links to the toolkit that decrypts and patches it. CLI: `seek-fw dump`.

### Decrypt File/Slot (`#/decrypt`)

![The Decrypt File/Slot tab](.github/readme/decrypt.avif)

No camera needed. **Choose dump file…** decrypts a whole flash dump (from this tool, J-Link or an SPI programmer), and **Choose slot file…** one 64 KiB firmware bank. This works in every browser, Safari and iOS included. CLI: `seek-fw decrypt file`, `seek-fw decrypt slot`.

### Work with firmware slots (`#/slots`)

![The Work with firmware slots tab on a Compact PRO, with Make 18 FPS](.github/readme/slots-pro.avif)

**Read slots** shows the three firmware banks (slot A, slot B and recovery R) and what each holds. A bank can be dumped, written from a decrypted image, copied into another bank, restored from a whole-flash backup, or given the frame-rate patch with **Make N FPS**. Every write asks first, saves the bank first and reads it back after. CLI: `seek-fw slots`.

### Seek Scan (`#/scan`)

A Seek Scan carries the Mosaic's 206x156 core. Its factory block (flash `0x14020000`, 64 KiB, plaintext) tells the host software it is a 103x78 part in four fields:

| Field                             | Offset in the block | Seek Scan | Mosaic 206x156 |
| --------------------------------- | ------------------- | --------- | -------------- |
| `part_number` (16 bytes)          | `+0x0C04`           | `"3150"`  | `"3070"`       |
| `operating_characteristics.scale` | `+0x131C`           | `0x1000`  | `0x0800`       |
| output width                      | `+0x1328`           | 103       | 206            |
| output height                     | `+0x132A`           | 78        | 156            |

**Read the camera** reads the block (twice; the reads must agree) on firmware 3.8.1.24 and shows the four fields. **Convert to Mosaic** is offered only when all four are exactly the Scan values, **Convert back to Scan** only when all four are exactly the Mosaic values; any other block is refused with each field's value. Only those bytes change: the serial, the calibration and every other byte of the block are written back as they were read. The write buttons stay off until the block has been downloaded as a backup. The camera erases the whole block and programs it in one commit, so a power cut in those seconds can leave it blank; the block is read back and compared byte for byte after every write. **Restore from a backup file** writes such a backup back, and accepts only a 65536-byte file whose four fields are one model and whose ids and serial are this camera's. Unplug and replug the camera after a write. The owner reports that after the conversion the camera works with Seek Simple Viewer, shows correct temperatures with SDK 4.4, and gives a full-resolution image like a Seek Thermal Compact or Mosaic C204; this tool's tests check the write, not what the host software does with it. CLI: `seek-fw scan check|to-mosaic|to-scan|restore <file>`.

### Dump & decrypt & patch 3.x AES (`#/aes`)

The tab holds two links to the [S Advanced Firmware Toolkit](https://github.com/yrambler2001/s-advanced-firmware-toolkit) ([web page](https://yrambler2001.github.io/s-advanced-firmware-toolkit/)), which dumps, decrypts and patches the AES-encrypted 3.x firmware. This site names a camera's firmware family AES when the first 8 KiB of its bootloader block (`0x14000000`) measure more than 7.90 bits per byte, whatever its version says: the AES cameras measured 7.976 to 7.980, every other bootloader 6.18 to 6.78. A 3.x camera whose bootloader is not encrypted is named "3.x, unencrypted bootloader", and one whose bootloader block could not be read is named from its version only. On all three the Info tab checks no slot, the Work with firmware slots tab refuses at once, and the Dump & decrypt 4.x/Nano, dump 3.x tab saves the plain dump without decrypting it. There is no CLI command for this tab: `seek-fw info`, `seek-fw slots` and `seek-fw dump` print its two links instead.

## Raise the frame rate (32 / 18 fps)

A stock Compact publishes one picture for every four sensor captures (8 fps), and a Compact PRO one for every two (9 fps). The patch changes a few bytes in a firmware bank so every capture is published: about 32 fps on a Compact, 18 fps on a Compact PRO. At 32 fps the picture is not averaged, so it is noisier from frame to frame, and the camera's calibration pause (about half a second every two seconds) stays, so most frames come 32 a second but the average over several seconds is about 20 to 26. The 32 fps patch also stops an Android phone from losing every other frame. [FPS_32HZ.md](FPS_32HZ.md) has how each build is patched and measured.

Read the steps once before you start, use a computer on mains power, and keep the camera plugged in.

### Compact 1.3.0.0 → 32 fps

<details>
<summary>Video: Compact 1.3.0.0, 8 → 32 → 8 fps</summary>

The video: the whole-flash backup, **Make 32 FPS** on slot A, then recovery R copied back to slot A. The preview window's title shows the frame rate: 8, then 32, then 8 fps again.

https://github.com/user-attachments/assets/008b7710-6bd9-4ebc-be95-d6ddce9901f4

<details>
<summary>Timeline</summary>

- 00:00 8 fps: baseline
- 00:18 Connect the camera to the page
- 00:22 Read the firmware version

**Dumping**

- 00:27 Go to the **Dump & decrypt 0.x/1.x** tab
- 00:29 Press **Start read & build**
- 01:20 Press **Start temporary patch & whole-flash read**
- 01:26 Press **Connect device**
- 02:57 The dump is downloaded
- 03:09 Press **Start putting the original firmware back**
- 03:15 Press **Connect device**

**Patching**

- 04:04 Go to the **Work with firmware slots** tab
- 04:06 Press **Read slots**
- 04:11 Find the booted slot and press its **Make 32 FPS**. On 1.x firmware the bootloader can switch the active slot to recovery R even on the original firmware, when the camera is reconnected to a phone's power several times while it boots, so recovery R can be the active slot on some 1.x cameras.
- 04:26 Unplug the camera and plug it back in
- 04:34 32 fps: patched

**Restoring by flashing the image from another slot**

- 04:45 Connect the camera to the page
- 04:49 Press **Read slots**
- 04:56 Find the slot you want to copy and press its **Copy to slot …** (recovery R to slot A in the video)
- 04:59 Press **Write to Slot A…**
- 05:10 Unplug the camera and plug it back in
- 05:20 8 fps: restored

</details>

</details>

1. **Back up the whole flash** on **Dump & decrypt 0.x/1.x**: [the preservation run](#back-up-a-0x1x-camera-the-preservation-run). Keep its last run file.
2. On **Info**, press **Read firmware version**: the firmware is 1.3.0.0.
3. On **Work with firmware slots**, press **Read slots**. Each bank that holds 1.3.0.0 has **Make 32 FPS**.
4. Press **Make 32 FPS in every bank**, read the plan, tick the box and press **Yes — patch … banks** (the number is how many banks offer the patch: 2 in the picture below, where slot B is empty; [what happens](#what-make-n-fps-in-every-bank-does)).
5. Unplug the camera and plug it back in. Press **Read slots** again, then watch it in the Seek app.

```sh
seek-fw preserve --out ./preserve-run      # 1: the whole-flash backup (it asks twice)
seek-fw info                               # 2: the firmware version
seek-fw slots list                         # 3: the banks
seek-fw slots patch-fps all                # 4: the plan; nothing is sent
seek-fw slots patch-fps all --write --acknowledge-risk --dump-dir ./before-fps
seek-fw slots list                         # 5: after the unplug and replug
```

![The confirmation of Make 32 FPS in every bank](.github/readme/fps-plan.avif)

![The result after the writes](.github/readme/fps-done.avif)

### Compact PRO 4.9.2.0 → 18 fps

<details>
<summary>Video: Compact PRO 4.9.2.0, 9 → 18 → 9 fps</summary>

The video: the whole-flash dump, **Make 18 FPS** on slot A, then recovery R copied back to slot A. The preview window's title shows the frame rate: 9, then 18, then 9 fps again. Two waits for the camera to restart are cut out.

https://github.com/user-attachments/assets/1360c7c6-d4eb-440c-997b-91b50668b74a

<details>
<summary>Timeline</summary>

- 00:00 9 fps: baseline
- 00:11 Connect the camera to the page
- 00:16 Read the firmware version

**Dumping**

- 00:20 Go to the **Dump & decrypt 4.x/Nano** tab
- 00:23 Press **Start dump**
- 01:07 The dump is downloaded

**Patching**

- 01:19 Go to the **Work with firmware slots** tab
- 01:22 Press **Read slots**
- 01:25 Find the booted slot and press its **Make 18 FPS**.
- 01:42 Unplug the camera and plug it back in
- 01:57 18 fps: patched

**Restoring by flashing the image from another slot**

- 02:09 Connect the camera to the page
- 02:09 Press **Read slots**
- 02:16 Find the slot you want to copy and press its **Copy to slot …** (recovery R to slot A in the video)
- 02:19 Press **Write to Slot A…**
- 02:30 Unplug the camera and plug it back in
- 02:41 9 fps: restored

</details>

</details>

<details>
<summary>Video: Compact PRO 4.9.1.15, 9 → 18 → 9 fps</summary>

The video: the whole-flash dump, **Make 18 FPS** on slot A, then recovery R copied back to slot A. The preview window's title shows the frame rate: 9, then 18, then 9 fps again.

https://github.com/user-attachments/assets/96c10fa0-8efa-4740-90de-3be0fe72bd0e

<details>
<summary>Timeline</summary>

- 00:00 9 fps: baseline
- 00:11 Connect the camera to the page
- 00:13 Read the firmware version

**Dumping**

- 00:20 Go to the **Dump & decrypt 4.x/Nano** tab
- 00:23 Press **Start dump**
- 01:07 The dump is downloaded

**Patching**

- 01:19 Go to the **Work with firmware slots** tab
- 01:22 Press **Read slots**
- 01:27 Find the booted slot and press its **Make 18 FPS**.
- 01:42 Unplug the camera and plug it back in
- 01:57 18 fps: patched

**Restoring by flashing the image from another slot**

- 02:07 Connect the camera to the page
- 02:10 Press **Read slots**
- 02:17 Find the slot you want to copy and press its **Copy to slot …** (recovery R to slot A in the video)
- 02:19 Press **Write to Slot A…**
- 02:34 Unplug the camera and plug it back in
- 02:48 9 fps: restored

</details>

</details>

1. **Back up the whole flash** on **Dump & decrypt 4.x/Nano, dump 3.x**: press **Connect device**, pick the camera and press **Start dump**. It only reads. Keep the zip it downloads: it holds the 4 MiB flash image (`flash_dump_original.bin`) and the decrypted firmware, and to undo you can pick the zip itself in **Restore from full flash backup (.bin or .zip)…**. The one block no request reaches, `0x14060000`, holds no bank on this camera ([why it costs nothing](HOW_IT_WORKS.md#known-limitation-the-0x14060000-gap-on-4x-and-nano)).
2. On **Info**, press **Read firmware version**: the firmware is 4.9.2.0.
3. On **Work with firmware slots**, press **Read slots**. Each bank that holds 4.9.2.0 has **Make 18 FPS**.
4. Press **Make 18 FPS in every bank**, read the plan, tick the box and press **Yes — patch … banks**.
5. Unplug the camera and plug it back in. Press **Read slots** again, then watch it in the Seek app.

The commands are those of the Compact 1.3.0.0, with `seek-fw dump --zip ./camera-flash.zip` as step 1. On a camera, 4.9.2.0 shows about 17.3 fps in the video, and 4.9.1.15 measured 17.70 fps.

### Compact 4.8.2.1 → 32 fps

<details>
<summary>Video: Compact 4.8.2.1, 8 → 32 → 8 fps</summary>

The video: the whole-flash dump, **Make 32 FPS** on slot A, then recovery R copied back to slot A. The preview window's title shows the frame rate: 8, then 32, then 8 fps again.

https://github.com/user-attachments/assets/1899b4b2-8aa7-4ae5-b756-0df225a5b52a

<details>
<summary>Timeline</summary>

- 00:00 8 fps: baseline
- 00:20 Connect the camera to the page
- 00:22 Read the firmware version

**Dumping**

- 00:27 Go to the **Dump & decrypt 4.x/Nano** tab
- 00:29 Press **Start dump**
- 01:15 The dump is downloaded

**Patching**

- 01:29 Go to the **Work with firmware slots** tab
- 01:31 Press **Read slots**
- 01:37 Find the booted slot and press its **Make 32 FPS**.
- 01:49 Unplug the camera and plug it back in
- 02:01 32 fps: patched

**Restoring by flashing the image from another slot**

- 02:15 Connect the camera to the page
- 02:18 Press **Read slots**
- 02:25 Find the slot you want to copy and press its **Copy to slot …** (recovery R to slot A in the video)
- 02:27 Press **Write to Slot A…**
- 02:38 Unplug the camera and plug it back in
- 02:48 8 fps: restored

</details>

</details>

The steps and commands are those of the Compact PRO 4.9.2.0 above, with **Make 32 FPS**.

### Compact PRO 1.0.3.0 → 18 fps

<details>
<summary>Video: Compact PRO 1.0.3.0, 9 → 18 → 9 fps</summary>

The video: the whole-flash backup, **Make 18 FPS** on slot A, then recovery R copied back to slot A. The preview window's title shows the frame rate: 9, then 18, then 9 fps again.

https://github.com/user-attachments/assets/cb1c8de5-d379-4a1c-b958-438e3fefb245

<details>
<summary>Timeline</summary>

- 00:00 9 fps: baseline
- 00:12 Connect the camera to the page
- 00:16 Read the firmware version

**Dumping**

- 00:24 Go to the **Dump & decrypt 0.x/1.x** tab
- 00:28 Press **Start read & build**
- 01:00 Press **Start temporary patch & whole-flash read**
- 01:07 Press **Connect device**
- 02:12 The dump is downloaded
- 02:18 Press **Start putting the original firmware back**
- 02:19 Press **Connect device**

**Patching**

- 02:54 Go to the **Work with firmware slots** tab
- 02:56 Press **Read slots**
- 03:01 Find the booted slot and press its **Make 18 FPS**. On 1.x firmware the bootloader can switch the active slot to recovery R even on the original firmware, when the camera is reconnected to a phone's power several times while it boots, so recovery R can be the active slot on some 1.x cameras.
- 03:17 Unplug the camera and plug it back in
- 03:28 18 fps: patched

**Restoring by flashing the image from another slot**

- 03:43 Connect the camera to the page
- 03:46 Press **Read slots**
- 03:53 Find the slot you want to copy and press its **Copy to slot …** (recovery R to slot A in the video)
- 03:55 Press **Write to Slot A…**
- 04:07 Unplug the camera and plug it back in
- 04:20 9 fps: restored

</details>

</details>

1. **Back up the whole flash** on **Dump & decrypt 0.x/1.x**: [the preservation run](#back-up-a-0x1x-camera-the-preservation-run). Keep its last run file.
2. On **Info**, press **Read firmware version**: the firmware is 1.0.3.0.
3. On **Work with firmware slots**, press **Read slots**. Each bank that holds 1.0.3.0 has **Make 18 FPS**.
4. Press **Make 18 FPS in every bank**, read the plan, tick the box and press **Yes — patch … banks**.
5. Unplug the camera and plug it back in. Press **Read slots** again, then watch it in the Seek app.

The commands are those of the Compact 1.3.0.0. This build measured 17.68 fps on a camera.

### Back up a 0.x/1.x camera: the preservation run

On **Dump & decrypt 0.x/1.x**, press **Connect device** and pick the camera. Then:

1. **02 Read & build** — press **Start read & build**. It reads the 31 blocks the camera lets out and keeps them as your backup, reads each bank twice, works out which bank the camera starts from next and prepares the patch. Nothing is written; it usually takes under a minute. Leave **Banks to patch** as it is.
2. **03 Temporary patch & whole-flash read** — press **Start temporary patch & whole-flash read**, then **Yes — write to the camera**. It writes a small temporary patch into that bank, restarts the camera and reads the whole 4 MiB flash. When the blue "Your turn" box asks, press **Connect device** and pick the camera again: that is expected, because the camera has no USB serial number and Chrome forgets it at every restart. This is not the last step: the camera now runs the temporary patch. When the read is done, a dialog says the whole flash is saved in the run file just downloaded and that step 04 is still required; its **Go on to step 04: put the original firmware back** opens step 04's own confirmation. **Not now** closes the dialog, and an amber box in step 03 says the same until step 04 has run.
3. **04 Put the original firmware back & verify** — this step is required. Press **Start putting the original firmware back**, then **Yes — write to the camera**. It writes your original firmware back, restarts the camera (pick it again), and reads it once more to check it matches the backup byte for byte.

So the camera is written to twice, and ends exactly as it was. The page ends with **Done — your firmware is preserved** and "matches the backup on all 31 blocks". After every step the browser downloads a run file; keep the newest (`preserve-…-verified.zip`, or press **Download the full archive (run file)**). Its `03-patch-dump/preserve_dump_original.bin` is the camera's complete original flash. A run can be continued from its run file with **Load a run file…**. On a phone, turn on airplane mode and keep the screen on before step 03. [PRESERVATION.md](PRESERVATION.md) has how the run works.

CLI: `seek-fw preserve --out ./preserve-run` runs the same steps and asks before it writes; `./preserve-run/preserve_dump_original.bin` is the complete original flash.

### What "Make N FPS in every bank" does

- **Why every bank.** The camera does not always start from the bank it ran last: the bootloader picks the bank from a boot-config word, and a warm reset can switch it to recovery R. A patched Compact 1.3.0.0 once stayed at 8 fps because slots A and B held the patch and it started from the still-stock recovery bank, and a Compact PRO 1.0.3.0 stayed at 9 fps with only recovery R patched, because it started from slot A ([FPS_32HZ.md](FPS_32HZ.md), section 9).
- **The plan.** The dialog **Make every bank run at 32 FPS?** (18 on a Compact PRO) lists each bank with its rate change, the banks left as they are and why, and the order: the bank the camera boots now goes last, so a failure stops before it. Writing that bank or recovery R needs the tick "I understand this writes …". A warning on the tab also says when a patched bank is one the camera will not run.
- **The backup.** Before anything is sent, the page reads the banks again and downloads one zip, `seek_backup_<time>_<serial>_v<firmware>_…_before-fps-patch-every-bank.zip`, with each bank as stored and its decrypted image. The write waits until the download has started; check your downloads folder.
- **The write.** The banks are written one at a time, and each is read back before the next; the first failure stops the rest. The result box says, for each bank, that it was "patched from 8 Hz to 32 Hz" (9 Hz to 18 Hz on a Compact PRO) and whether "The read-back differs from the saved bank only at the … planned byte(s)."
- **Unplug and replug.** The page says "NOW UNPLUG AND REPLUG THE CAMERA." No reset is sent, and a bank only runs after the camera starts again. The replug also ends the unlock described under [Safety and undo](#safety-and-undo).
- **The check.** After **Read slots**, each patched bank says "Frame-rate patch applied: this image runs at 32 Hz." Then open the camera in the Seek app.

**To undo**, unzip the backup and write each bank's decrypted file back with **Flash decrypted image…** on that bank (`seek-fw slots flash a <file> --acknowledge-risk`), or use **Restore from full flash backup (.bin or .zip)…** with a 4 MiB flash image, your preservation run file, or the zip of **Dump & decrypt 4.x/Nano, dump 3.x** or **Dump all selectors**, picked as it is (`seek-fw slots restore a <file> --acknowledge-risk`). Then unplug and replug the camera.

### Every build the patch supports

| Build | Rate | Measured on a camera |
| --- | --- | --- |
| Compact 0.8.0.0, 0.9.0.2, 0.9.0.6, 0.9.0.7, 0.9.1.0, 0.10.0.0, 1.0.0.0 | 32 fps | yes (TESTING.md 42.27) |
| Compact 1.2.0.0 | 32 fps | yes, 32.2 fps (42.27) |
| Compact 1.3.0.0 | 32 fps | yes, 32.17 to 32.22 fps (42.27) |
| Compact 1.3.0.8 | 32 fps | yes, 32.16 to 32.20 fps (FPS_32HZ.md, section 5) |
| Compact 4.8.1.7, 4.8.1.9 | 32 fps | no, the emulator only (32.258 Hz) |
| Compact 4.8.1.20 | 32 fps | yes, 32.2 fps (42.118) |
| Compact 4.8.2.1 | 32 fps | yes, 32.0 to 32.2 fps (42.24) |
| Compact PRO 1.0.3.0 | 18 fps | yes, 17.68 fps (42.85) |
| Compact PRO 1.0.3.2 | 18 fps | not yet (the emulator: 17.68 Hz) |
| Compact PRO 4.9.1.15 | 18 fps | yes, 17.70 fps (42.32) |
| Compact PRO 4.9.2.0 | 18 fps | yes, about 17.3 fps in [the video](#compact-pro-4920--18-fps) (the emulator: 17.68 Hz) |

The 32 fps rates were measured before the USB fix for phones joined the patch (FPS_32HZ.md), except the Compact 4.8.1.20's, whose patch has carried it from its first version; the Compact 1.3.0.0 on the bench runs the current image. Any other build is refused, with the reason.

## Safety and undo

- **A backup before every write.** Every write on the Work with firmware slots tab saves the bank first, as one zip download holding the bank as stored, its decrypted image and a note of what each file is; the CLI saves the same zip into `--dump-dir`. Nothing is sent until the download has started. The preservation run keeps its backup in the run file before its first write, and its last step puts the original back and checks it (on every build but the 1.3.0.8 FF, whose run leaves its patch in recovery R).
- **How to restore.** Write the zip's decrypted file back with **Flash decrypted image…**, or use **Restore from full flash backup (.bin or .zip)…** ([undo](#what-make-n-fps-in-every-bank-does), above).
- **What is never written.** The bootloader and the boot-config block. A bank write sends no reset, and the camera uses a written bank only after you unplug it and plug it back in (the preservation run restarts the camera itself). Writing the bank the camera boots now, or recovery R, asks for a tick (`--acknowledge-risk` on the CLI).
- **The camera stays unlocked until it is power-cycled.** To read a camera, the page and the CLI send its unlock token, and the camera stays unlocked until its next power cycle. Other tools, such as the vendor app, may misread it until then, so unplug and replug it before you use them.
- **What can go wrong.** A write that is cut off (cable pulled, computer asleep, power lost) leaves a bank the bootloader skips, which is harmless while another bank is good. An image that passes the bootloader's checks but does not run leaves the camera unable to start, and the bootloader has no USB: then only an SPI programmer or SWD/J-Link can write your backup back. That is why the steps above take a whole-flash backup first.

[HOW_IT_WORKS.md](HOW_IT_WORKS.md#risk-plainly) has the details.

## Command line

The CLI runs from a clone (the packages are not on npm):

```sh
git clone https://github.com/yrambler2001/seek-thermal-firmware-toolkit
cd seek-thermal-firmware-toolkit
npm ci && npm run build
node packages/cli/dist/bin.js --help
```

`npm link --workspace @seek-fw/cli` puts `seek-fw` on your `PATH`; otherwise use `node packages/cli/dist/bin.js` where this page says `seek-fw`. There is one command per tab: `seek-fw info` (Info), `seek-fw preserve` (Dump & decrypt 0.x/1.x), `seek-fw dump` (Dump & decrypt 4.x/Nano, dump 3.x), `seek-fw decrypt file` and `decrypt slot` (Decrypt File/Slot), `seek-fw slots` (Work with firmware slots), and `seek-fw scan` (Seek Scan). Dump & decrypt & patch 3.x AES has no command: where the page would point to that tab, the CLI prints its two links. `seek-fw <command> --help` lists each command's options, and [HOW_IT_WORKS.md](HOW_IT_WORKS.md#command-line-reference) has the common ones. On Linux the CLI needs the udev rule below.

## Browser and platform support

Reading a camera needs WebUSB: Chrome, Edge or another Chromium browser. On macOS it works out of the box, with no driver install and no admin rights. On Android it works in Chrome for Android with a USB-OTG cable, provided the phone can supply bus power to the camera. Safari, Firefox and every browser on iPhone and iPad have no WebUSB; they can still decrypt a file on the Decrypt File/Slot tab.

- **Windows:** Windows needs the WinUSB driver bound to the camera before any browser can reach it. Plug the camera in and open [Zadig](https://zadig.akeo.ie/). Tick _Options → List All Devices_ and untick _Options → Ignore Hubs or Composite Parents_. Pick your camera's own entry: the one ending in **(Composite Parent)** if there is one, for example `PIR206 Thermal Camera (Composite Parent)`, otherwise the one named after your camera, for example `CompactPRO FF`. Don't pick an entry ending in _(Interface N)_, such as `com.thermal.pir206.1 (Interface 1)`, or `iAP Interface`. Choose **WinUSB** and click **Replace Driver**, then unplug and replug the camera and reload the page. Tested with WinUSB 4.0.0 and 6.1.7600. To give the camera back to the vendor software, uninstall it in Device Manager with _Delete driver_, then replug.
- **Linux:** the camera needs a udev rule before the browser or the CLI can open it:

  ```
  # /etc/udev/rules.d/70-seek-thermal.rules
  SUBSYSTEM=="usb", ATTR{idVendor}=="289d", MODE="0666", TAG+="uaccess"
  ```

  ```sh
  sudo udevadm control --reload-rules && sudo udevadm trigger
  ```

  Then unplug and replug the camera. Snap and Flatpak Chromium builds are often sandboxed away from raw USB devices; the `.deb` or `.rpm` build is the reliable one.

- **One tab at a time.** The page runs one camera operation at a time across all its tabs and windows; a second one sends nothing and says so. That does not reach another browser or the CLI, so use one of them at a time.

The page's Info tab has these notes too, under **Platform notes**. [HOW_IT_WORKS.md](HOW_IT_WORKS.md#browser-and-platform-details) has the details.

## More

- [CHANGELOG.md](CHANGELOG.md): what changed in each version.
- [HOW_IT_WORKS.md](HOW_IT_WORKS.md): firmware families, the read-only dump, how a bank is written, the slots, how the decryption works.
- [PRESERVATION.md](PRESERVATION.md): the full-flash preservation run of the 0.x/1.x cameras.
- [DEVELOPMENT.md](DEVELOPMENT.md): the code layout, tests and end-to-end runs.
- [FPS_32HZ.md](FPS_32HZ.md): how the frame-rate patch is made for each build.
- The original single-file page (1.0.0) is kept at tag [`v1.0.0`](https://github.com/yrambler2001/seek-thermal-firmware-toolkit/tree/v1.0.0).
