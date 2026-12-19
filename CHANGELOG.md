# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **Make 27 FPS** and `seek-fw slots patch-fps` offer the Nano 300 44.27.3.10 (`nano_300-44.27.3.10-to27-latearm`, under Key A), named about 24 fps → about 27 fps ([NANO300.md](NANO300.md)). The patch changes the camera's USB stream code: every request counts, an early request no longer tears the stream down, a dropped piece no longer leaks a capture slot (stock can freeze), a request up to about 4 ms late still gets its frame (stock: about 1.3 ms), and every session starts from a clean stream (an app that starts right after another quit mid-frame is no longer misaligned). Measured with the same code in the camera's RAM: 26.00 fps with Seek Nano 1.5.0 and 26.13 fps with the apk-patches Nano reader on a phone over 240 s (stock 23.9 and 23.75; an app that asks late gets about 13.5 on stock), about the camera's own ceiling of 26.05 fps. The confirm dialog and the CLI plan say what it asks of the app that reads the camera, in all 20 languages. Written to a Nano 300's three banks and run from its flash (a Mac host that asks 2 ms late: 26.93 fps, stock 13.46), then put back to stock over a J-Link (TESTING.md 42.126, 42.135, 42.136).

### Fixed

- The README's camera table said the Nano 300 already runs at 27 fps. Stock gives about 13.5 fps to an app that asks for a frame later than about 1.3 ms after the previous one, about 24 to Seek's app, and can freeze; the row now says about 24 fps → about 27 fps (stability improvements), with the details in NANO300.md.
- The `seek-fps` bench checker called a Nano 300 "unlocked by a slots command": its firmware major (44) is above the checker's plausible majors and its USB product id is the Compact PRO's, so it got the Pro init and refused control OUT 0x3C. It now names a Nano 200 or 300 and sends it no init.

## [2.4.0] - 2026-12-18

### Added

- **Seek Scan** tab (`#/scan`) and `seek-fw scan check|to-mosaic|to-scan|restore <file>`: makes a Seek Scan on firmware 3.8.1.24 present itself as a Mosaic 206x156 by rewriting four fields of its factory block (0x14020000) over USB, converts it back, and restores the block from a backup. A block whose four fields are not exactly all-Scan or all-Mosaic is refused with each field's value; every other byte is written back as read. The backup is saved before every write (the page enables the write buttons only after the download), the block is re-read before the write and read back after it, and a restore file must be a 64 KiB backup of the same camera. `seek-fw info` lists the tab in its tab map. In all 20 languages.
- **Dump & decrypt & patch 3.x AES** tab (`#/aes`): two links to the toolkit that dumps, decrypts and patches the AES-encrypted 3.x firmware (GitHub and its web page). The Info tab's tab guide has its row, which names the 3.x cameras (Seek Scan, Mosaic, HTI) and says the toolkit writes to the camera. In all 20 languages.
- Firmware family **AES**: a camera whose bootloader block's first 8 KiB measure more than 7.90 bits per byte (Shannon entropy) is named AES, whatever its version; a 3.x camera below that is "3.x, unencrypted bootloader", and a 3.x camera whose bootloader block could not be read is named from its version only. On all three, Info (`seek-fw info`) shows the version, the serial and the family and checks no slot, key table, active-slot word or acceptance sum, so the page of errors those checks printed on a 3.x camera is gone; it points to the new tab, and on 3.8.1.24 to the Seek Scan tab. The Work with firmware slots tab (`seek-fw slots`) refuses at once, and the dump (`seek-fw dump`) still saves the plain 4 MiB dump but does not decrypt it. The CLI prints the new tab's two links.
- The emulator suites run and pin the three 3.x corpus dumps: the Seek Scan 3.8.1.24 and the HT-201 3.10.1.25 read all 63 windows and are named AES; the HT-A1 3.10.1.25 stays a known gap, as the emulator has no boot for it.

### Changed

- The **Dump & decrypt 4.x/Nano** tab is now **Dump & decrypt 4.x/Nano, dump 3.x**, in all 20 languages and in the CLI's help.
- The README's camera table gives the 3.x cameras their own rows: Mosaic 3.8.1.24 and Seek Scan 3.8.1.24 (8 fps → 32 fps; the Seek Scan also gets full resolution and SDK support by becoming a Mosaic on the Seek Scan tab), Mosaic 3.10.1.25 (7 fps → 18 fps), and other Mosaics with the CPU PCB glued to the sensor PCB. All are dumped on the Dump 3.x tab and decrypted and patched with the toolkit the Dump & decrypt & patch 3.x AES tab links to. A section under the table explains the Mosaic 3.10.1.25 frame rate: which captures are pictures, temperature frames or not sent, stock and with each patch (the temperature frame every 0.5 s or every 1 s).
- The Windows driver steps, on the Info tab and in the error hint in all 20 languages, in the CLI and in the README: tick Zadig's _Options → List All Devices_, untick _Options → Ignore Hubs or Composite Parents_, and pick the camera's entry ending in **(Composite Parent)** when there is one (`PIR206 Thermal Camera (Composite Parent)`), otherwise the entry named after the camera (`CompactPRO FF`), never an entry ending in _(Interface N)_ such as `com.thermal.pir206.1 (Interface 1)`; then replug the camera and reload the page. Zadig hides composite parents by default, and the old note even named the interface-1 entry while the page uses interface 0. The note also says how to give the camera back to the vendor software.

## [2.3.0] - 2026-12-08

### Added

- **Make 32 FPS** and `seek-fw slots patch-fps` offer the Compact 4.8.1.20 (8 fps → 32 fps), under Key A like the 4.8.1.7, 4.8.1.9 and 4.8.2.1. The patch makes block 13 of its frame program publish every capture and carries the USB fix for phones from its first version, so no earlier 32 fps image of this build exists. Measured on a camera on bank A (8.0 → 32.2 fps median, 180 s without a drop, TESTING.md 42.118), and on the emulator, where the patch is written, read back and booted on banks A, B and R (8.06 → 32.26 fps median, 42.117).

## [2.2.0] - 2026-12-07

### Added

- Preserve: when the whole-flash read of step 03 finishes, a dialog says the whole flash is saved in the run file the browser just downloaded, and that step 04 is still required because the camera still runs the temporary patch. **Go on to step 04** opens step 04's usual confirmation; **Not now** closes the dialog.
- Preserve: while the camera still runs the temporary patch (the write of step 03 is done and step 04 is not), step 03 shows an amber warning that step 04 is required, and the page asks before it is left. The run file's README then starts with "Not finished: the camera still runs Preserve's temporary patch", and the CLI ends such a run with a "NOT FINISHED" line.
- The slots tab and `seek-fw slots`: a bank that holds Preserve's temporary read patch says so where it said "this image is not in the frame-rate patch table". It also gives the ways out: finish the Preserve run (load its `.zip` on the Dump & decrypt 0.x/1.x tab and run step 04), or copy another bank that holds the stock image into it. **Make N FPS in every bank** leaves such a bank out, and the Info tab's bank line names the patch too.

### Changed

- Preserve's steps say where the run ends: step 03 is "Temporary patch & whole-flash read", step 04 is "Put the original firmware back & verify", and each step shows "Step N of 4". A whole-flash read that stopped as planned shows an amber "Stopped as planned — step 04 is required".
- The README's camera table splits the Mosaic rows. Mosaic / Seek Scan with the CPU PCB glued to the sensor PCB is AES-encrypted: it does not decrypt, a bank write and a frame-rate patch are possible in theory, and there is no patch yet. A Mosaic with a flex cable to the sensor PCB decrypts, but gets no frame-rate patch, because a crystal under epoxy on the sensor side sets its frame rate.

### Fixed

- Preserve: a run started again from step 02, on a camera that a run stopped before step 04 had left with the temporary patch, no longer refuses the patched bank as "an unknown image". The run takes the stock image back out of the patch, and accepts it only if patching it again gives the bank byte for byte. It writes nothing to that bank in step 03, because the bank already holds the patch, and step 04 puts the original firmware back. When the patch cannot be taken out exactly, the run stops before anything is written and says to load the unfinished run's file and run its step 04.

## [2.1.1] - 2026-11-13

### Changed

- The Windows platform note on the Info tab, in every language: it names more Zadig entries to pick (`CompactPRO FF`, `PIR206 Thermal Camera` or `com.thermal.pir206.1`), says not to pick `iAP Interface` instead of naming the interface number to take, and says the page was tested with WinUSB 4.0.0 and 6.1.7600.

### Fixed

- Preserve on Windows: after the restart that starts the patched firmware, the read of the whole flash no longer fails with "the post-reset read window never came up". Windows can still open the camera for a moment after it has restarted, and both of the read's attempts were spent on that camera within milliseconds, before it had even left. The read now waits for the camera that comes back: it asks every second, up to 30 times, and only then counts an attempt as failed.
- Preserve on Windows, every restart (the read's, the restore's, and the ones the backup, the write, the restore and the check make when the camera's reader is not ready): the page, and the CLI on Windows, no longer reopen the device the camera has just left. They wait up to 5 s for it to go, and a camera that is already back is opened at once. Before, a session on the old device could use up all four tries of a block's start-up check in a moment, and the check then said to power-cycle the camera.

## [2.1.0] - 2026-11-02

### Changed

- The repository is now `yrambler2001/seek-thermal-firmware-toolkit`, and the page is at https://yrambler2001.github.io/seek-thermal-firmware-toolkit/. The old page address no longer works; links to the old repository address are redirected by GitHub.
- The archives name the toolkit by its new name.
- The CLI prints proper plurals ("1 byte", "2 bytes") where it printed "byte(s)", "read(s)", "block(s)", "candidate(s)" and "time(s)".
- A slot named inside a sentence is "slot A", not "Slot A": "its own upgrade writes slot B, which it is not running".
- `seek-fw slots patch-fps all`, its help and its dry run say "every bank where the patch is available" instead of "every bank that offers it".
- The hint for a camera whose version could not be read says "unplug it, plug it back in, let it finish starting up", in that order.
- A Preserve run with no bank to patch says "Patch: no patch was built: no bank holds firmware the run can patch." instead of "Patch: built for ."
- An image too long for a bank is "longer than slot A", not "longer than the Slot A bank".
- The upgrade-target warning ends in two sentences: "…, which the upgrade replaces. Slot B is left unbootable if the upgrade stops partway."
- Plainer words on the page: "Bytes changed on the flash chip" (was "Bytes that move on the part"), "(not asked)" for an upgrade target the camera was not asked for (was "(not replayed)"), "matches the backup (all 31 blocks)" (was "on all 31 blocks"), and "bootable — the bootloader accepts it" (was "can key it").
- The page leaves out a number of technical notes and explanations: the notes under the slot plan and the bank rows (the unlock token, the 2014 and 2016 boot words, the 4.x gap, how a write is staged, the 1.3.0.8 FF notes, the per-model and read-limit notes and others), why an empty bank can be written, the warning that an upgrade would replace the booted bank, the empty-bank line of a slot dump, the list of evidence behind the write keys, the Info tab's "Where the 2016 and 1.3.0.8 FF builds are" and the 4.x/Nano tab's "Read-only guarantee". The CLI still prints its notes and warnings.
- The 0.x/1.x tab is now "Dump & decrypt 0.x/1.x" (was "Dump & decrypt 0.x/1.x 2014/2016"), also in the CLI's help and in `seek-fw info`.
- The frame-rate refusal for an image of another build no longer quotes the patch id.
- The Platform notes are on the Info tab, below the read, instead of at the end of the 4.x/Nano tab.
- The 4.x/Nano tab has the same icon as the 0.x/1.x tab.

### Added

- A link to the repository in the page's top right corner.
- **The page in 20 languages:** English, Čeština, Deutsch, Eesti, Español, Français, Italiano, Latviešu, Lietuvių, Magyar, Polski, Português (European), Română, Slovenčina, Slovenščina, Srpski, Български, Русский, Українська and 简体中文. Each language other than English is downloaded only when it is used.
- The page opens in the browser's language, or in English when it does not have it. The language switch next to the theme switch picks another one, and the browser remembers it. `?lang=xx` before the `#` picks one for that visit: `…/?lang=de#/slots`.
- The command-line tool, the run log, the copyable camera report, hex values, firmware versions and file names stay in English.
- **What you get** on the Dump & decrypt 0.x/1.x tab: what the run file holds, file by file.

### Fixed

- Buttons and badges with long labels wrap instead of running off a phone screen. "Dump all selectors (0x00–0xFF)" crossed the Options panel's border even in English.
- When the booted bank has no name, the Work with firmware slots tab no longer says "the booted the booted bank".
- The Info tab's log no longer fills with blank lines while it reads (four in a row on a Compact 1.3.0.0): with the details hidden, a run of them shows as one, as the CLI prints it.
- "Restore from full flash backup (.bin or .zip)…" on the slots tab, and any other button label that takes two lines, starts beside its icon like the other buttons instead of being centred.
- The slots table's actions column was very narrow, most of all in Russian, and repeated the same reason under each greyed-out button. The table now has three columns (slot, firmware, actions): whether a bank boots is said under its name, its key, size and SHA-256 are labelled lines under its firmware, the buttons get most of the width, and a reason shared by every greyed-out button of a row is said once.
- On a phone, the last card of a table had no border.
- On a phone, a section heading no longer wraps word by word beside its badge ("Writes to flash", "Done") or runs under it: when the two do not fit on one line, the badge moves under the heading.

### Development

- i18n tests: the page in a pseudo-locale with no English left, every key used, every locale with the same keys and params as English, the case forms of bank and key names in all 22 cases and in lists, each language's plural forms held to the categories its `Intl.PluralRules` uses, the switcher's order, and no drift between core's English and its message templates.
- `npm run e2e:phone:i18n` checks the phone-width layout in every language, and that no heading's text runs under the badge beside it.

## [2.0.0] - 2026-10-27

The single-file page became a toolkit: one shared core, a web app and a command-line tool that do the same things. It now covers the 2014 to 2017 cameras as well as the 2018-and-later ones.

### Breaking

- The page is now a built web app. GitHub Pages serves it from `docs/`, so the Pages source is the `main` branch, folder `/docs`.
- The page has five tabs, each with its own address: Info (`#/`), Dump & decrypt 0.x/1.x 2014/2016 (`#/preserve`), Dump & decrypt 4.x/Nano (`#/v4`), Decrypt File/Slot (`#/decrypt`) and Work with firmware slots (`#/slots`). The old `#flash` link opens the Info tab.
- The whole-image write of the old "Firmware and flashing" view is gone. Images are written one bank at a time on the Work with firmware slots tab (`seek-fw slots flash`).
- The original single-file page is no longer in the tree. It is kept at tag `v1.0.0`.
- The dump's flash image is `flash_dump_original.bin` (1.0.0: `flash_4m_usb_partial_gap_ff.bin`), and the decrypted files are named after it. **Dump all selectors** saves `flash_dump_all_selectors.bin` (1.0.0: `flash_4m_selectorsweep_gap_ff.bin`), and its `manifest.json` mode is `all-selectors` or `all-selectors-legacy` (1.0.0: `selector-sweep`). The gap fill and whether the unlock token was used are no longer in the names; `manifest.json` records both.

### Added

- **Command-line tool** (`seek-fw`), with one command per tab: `info`, `preserve`, `dump`, `decrypt file`, `decrypt slot` and `slots`. Every command can print JSON (`--json`).
- **Info tab** (`seek-fw info`): what any camera runs — identity, boot config, banks, keys and where an upgrade would go. Before it reads, it asks the camera which protocol it speaks, with read-only requests.
- **The 2014 to 2017 cameras.** Firmware families for the Compact 0.8.0.0 to 1.3.0.8 and the Compact PRO 1.0.3.x, including the 2016 cipher and the 2014 plain chain. The 2016 Compact PRO, which 1.0.0 refused, is now read, decrypted and written.
- **Firmware families.** Every camera is sorted into one of five families, from its own answers and what its banks hold: `modern-4x`, `legacy-auth`, `compact-2016`, `early-compact` (the Compacts before 0.8.0.0) and `generic`. The Info tab and `seek-fw info` name the family; `seek-fw info --families` lists them, and `--family <id>` on `info`, `decrypt` and `slots` names one by hand. The `--json` output and `manifest.json` record it under `family`.
- **Dump & decrypt 0.x/1.x 2014/2016** (`seek-fw preserve`): a guided full-flash preservation run for sixteen builds of the 2014 to 2017 line, in six steps: backup, patch, write, drain, restore and verify. The page groups them into three: read and build, write and whole-flash read, restore and verify. The steps that write ask first. The backup reads every bank twice and compares the reads. A run file saved after every step lets a run resume.
- **Work with firmware slots** (`seek-fw slots`): list, dump, write, copy and restore one bank (Slot A, Slot B or Recovery R) on every build from 0.8.0.0 up. The bank is saved before every write and read back after it. Empty banks are listed and can be written. A bank can be restored from a whole-flash backup, a .bin or a .zip: a 4 MiB flash image, a Preserve run file, or the zip of **Dump & decrypt 4.x/Nano** or **Dump all selectors**. The plan names the kind of file, and warns when the backup looks like another camera's or another firmware.
- **Make N FPS** (`seek-fw slots patch-fps`): raises the frame rate of a bank whose image is known — 32 fps for the Compact 0.8.0.0 to 1.3.0.8 builds on the 2014 chain and for the Compact 4.8.1.7, 4.8.1.9 and 4.8.2.1 (Compact XR 4.8.2.1 too), 18 fps for the Compact PRO 4.9.1.15, 4.9.2.0, 1.0.3.0 and 1.0.3.2. **Make N FPS in every bank** patches every bank in one go, the booted bank last.
- The Compact 1.3.0.8 16 Hz FF image is written the way the vendor app writes it.
- **Decrypt File/Slot** also decrypts a single 64 KiB firmware bank from a file.
- Before every write, the plan says what the camera is expected to do and lists every warning. Risky cases are warnings, not refusals, but nothing is written before its backup is saved.
- A note that the camera stays unlocked until it is power-cycled, on both the page and the CLI.
- The page runs one camera operation at a time across all its tabs and windows.
- An Android phone layout, and `npm run dev:phone` to serve the app to a phone over Wi-Fi.
- **Light and dark themes.** The page follows the system's setting. A switch beside the camera status picks the other theme, and the browser remembers it; picking the system's own theme goes back to following the system.

### Changed

- The page's header says "Seek Thermal Firmware Toolkit", and the browser tab shows the header's thermometer as its icon.
- How a stored key maps to the cipher is worked out from each image, instead of one fixed constant for every image. This fixes the Key A that 1.0.0 reported for the Compact 1.3.0.8 build.
- A dump reads the firmware version first and uses that build's own map of readable blocks. Builds older than 0.8.0.0 have no read command, so the dump refuses them.
- On the 2014 to 2017 line the dump reads `0x14060000`, the block 1.0.0 could not reach, and lists the blocks no request can reach as gaps.
- The archive's `manifest.json` also records the firmware family used, under `family`.

### Development

- A TypeScript workspace with three packages: `@seek-fw/core`, `@seek-fw/cli` and `@seek-fw/web`.
- Unit tests; a test over real camera dumps (the facts are committed, the dumps are not); emulator suites built from the reconstructed firmware; and end-to-end runs in Chrome and Electron, on the emulator or a real camera.
- CI checks formatting, lint, types, tests with coverage, the build, and that `docs/` is up to date.
- `scripts/verify-against-legacy.mjs` compares the core with the 1.0.0 page, read from tag `v1.0.0`.
- The README is rewritten for camera owners: which cameras work, the five tabs with screenshots (`.github/readme/`, made by `npm run screenshots`), and step-by-step frame-rate guides that start with a whole-flash backup. The reference material moved to `HOW_IT_WORKS.md`, `PRESERVATION.md` and `DEVELOPMENT.md`.

### Removed

- `legacy/index.html`, the original single-file page (see tag `v1.0.0`).

## [1.0.0] - 2026-09-01

The original single-file page: `index.html`, run in the browser over WebUSB.

### Added

- Read the 4 MiB SPIFI flash of a Seek Thermal camera, block by block, and save it with the decrypted firmware as one `.zip`.
- Decrypt firmware images by recovering the key from the dump itself, with no key search.
- Offline mode: decrypt a flash image you already have, in any browser and with no camera.
- **Firmware and flashing** view (`#flash`): read what the camera runs, then write a new plaintext firmware image to it through the camera's own upgrade path. This works on the 2018-and-later cameras (Compact, Compact PRO, Compact PRO FF, Compact XR, Nano 300).

[Unreleased]: https://github.com/yrambler2001/seek-thermal-firmware-toolkit/compare/v2.4.0...HEAD
[2.4.0]: https://github.com/yrambler2001/seek-thermal-firmware-toolkit/compare/v2.3.0...v2.4.0
[2.3.0]: https://github.com/yrambler2001/seek-thermal-firmware-toolkit/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/yrambler2001/seek-thermal-firmware-toolkit/compare/v2.1.1...v2.2.0
[2.1.1]: https://github.com/yrambler2001/seek-thermal-firmware-toolkit/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/yrambler2001/seek-thermal-firmware-toolkit/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/yrambler2001/seek-thermal-firmware-toolkit/compare/v1.0.0...v2.0.0
[1.0.0]: https://github.com/yrambler2001/seek-thermal-firmware-toolkit/releases/tag/v1.0.0
