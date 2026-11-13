/**
 * The full-flash preservation pipeline for the v1 locked line (Compact
 * 1.0.0.0 / 1.2.0.0 / 1.3.0.0 and the other builds the patch table covers):
 * read everything the camera can serve, patch the chosen banks IN PLACE (by
 * default the bank the next start enters), dump the whole part through the
 * widened window, put the original banks back — and prove, byte for byte,
 * that the delivered image is the camera's own flash content.
 *
 * The four phases, and what each one is allowed to touch:
 *
 *   P1  backup — the 31 stock windows (modes 3..9 with the 18-byte token,
 *       0x0A..0x21 plain), 64 KiB each, 0x14010000..0x141FFFFF. Read-only.
 *       Every window must come back complete: this is the copy the pipeline
 *       restores from, and a short one is refused, not gap-filled. Every
 *       bank is read TWICE — two independent captures that must agree byte
 *       for byte — and each bank's factory plaintext is DERIVED from its
 *       agreed capture (`solve.ts`): there is no manual image input anywhere.
 *       The boot-config record (mode 3), the active-slot word and each bank's
 *       check name the bank the next start enters (`banks.ts`).
 *
 *   P2  in-place patch — every chosen bank's image was already gated (the
 *       build table's detect hooks and before-bytes) BEFORE anything is
 *       written; conjugate the plaintext patch into the ciphertext capture
 *       (`patch.ts`); stage IMAGE LENGTH ONLY in 64-byte chunks (the commit
 *       erases the whole 64 KiB block and programs exactly the staged bytes,
 *       and a full 64 KiB stage would overrun the descriptor's staging
 *       buffer); commit (0x51 with the u16 sum). NO bootcfg write: the part's
 *       only change is the enumerated patch bytes inside the chosen banks.
 *
 *   P3  full dump — after the warm reset the camera boots the bank the
 *       bootloader picks; the active-slot word says which, and a bank this
 *       run did not patch stops the phase before anything is armed. The
 *       PATCHED image's mode-2 window spans the whole 4 MiB part. A fresh
 *       session (the post-reset quirk: re-enumerate, probe once, then drain —
 *       retry once on a still-dead window and NEVER re-send the commit)
 *       drains the part at 64 B per call (READ_CHUNK; sec. 28.3). The RAW dump
 *       equals the post-write part; the DELIVERED dump has every written
 *       bank's 64 KiB replaced from the P1 backup, so it is the camera's
 *       original flash content, byte-clean.
 *
 *   P4  restore — commit each bank's ORIGINAL content back (the patched image
 *       still runs from SRAM, so the write is inert to the running code),
 *       reset, then re-read the 31 windows and compare every one against the
 *       P1 backup.
 *
 * The same operation also exists as SIX RESUMABLE STEPS (`steps.ts`), and
 * `runPreservationPipeline` at the bottom of this file is composed from them.
 * The one behavioural difference: the wire-89 reset that boots the patched
 * image belongs to the drain step's own first session — the commit session
 * stays reset-free, so it can stop politely and its post-commit flash state
 * is the ground truth (TESTING.md sec. 23.8). Use the steps when a run must
 * survive the process that started it; use this when one call is enough.
 *
 * ---- The honest risk -------------------------------------------------------
 *
 * P2 and P4 write boot banks on whatever camera runs them. On real hardware a
 * bank whose write is interrupted fails the bootloader's check, and the start
 * then falls to the next bank of the boot word's order; the last one is
 * entered unchecked. The pipeline mitigates what it can (P1's backup exists
 * before the first write; P2 writes the bank the bootloader tries first last,
 * and P4 restores it first; P4 puts every original back; the delivered dump
 * is post-processed to the original content), but a power loss mid-commit on
 * silicon can still need an SPI programmer. The emulator's copy-on-write
 * overlay is a safety net real flash does not have.
 */

import { hexUp, isoStamp, sha256hex } from '../bytes.js';
import type { CoreMessage } from '../message.js';
import { PROGRESS_WORDS } from '../progress-words.js';
import { bankWordsOf } from '../profiles/locked-boot.js';
import { blockSweepWords } from './words.js';
import { CancelledError, errorMessage, SeekError } from '../errors.js';
import type { LogLevel, Reporter } from '../events.js';
import type { SeekDevice } from '../protocol/client.js';
import { u16Payload } from '../protocol/client.js';
import { commitStatusMeaning } from '../protocol/commit-status.js';
import { OP, EP0_BUF, USB_COMMIT_TIMEOUT_MS } from '../protocol/ops.js';
import { FLASH_BASE, FLASH_SIZE } from '../profiles/modern-4x.js';
import type { PreserveBankChoice, PreserveBootFacts } from './banks.js';
import {
  PRESERVE_BACKUP_FILE,
  PRESERVE_DUMP_ORIGINAL_FILE,
  PRESERVE_DUMP_PATCHED_FILE,
  backupResultFromImage,
  createPreserveRun,
  preserveCaptureFile,
  preservePlainFile,
  runPreserveStep,
  type PreserveArtifactLoader,
  type PreserveRunState,
  type PreserveStepId,
} from './steps.js';
import { sum16 } from './patch.js';
import {
  BACKUP_WINDOW_COUNT,
  BANKS,
  DEVICE_BLOCK_ADDRESS,
  bankWindow,
  cfgWindow,
  deviceBlockWindow,
  isBlankWindow,
  isDeviceBlockHead,
  isPageShiftedHead,
  isStaleDescriptorWord,
  preservationWindows,
  spentReaderRefusal,
  widenedWindow,
  BOOT_CONFIG_BYTES,
  WINDOW_BYTES,
  type BankKey,
} from './windows.js';

/** Wire-79 drain unit: ONE EP0 packet, the ask where serve == ask — measured
 *  exact on both sides of the bridge (TESTING.md sec. 28.3: silicon never
 *  completed a 512 ask, 0/4,194,304 B over four attempts; 64 asks drained the
 *  whole 4 MiB with no short serve). */
export const READ_CHUNK = 64;
/** Wire-80 staging unit: the device's EP0 buffer truncates longer chunks. */
export const STAGE_CHUNK = EP0_BUF;
/** Per-read retries before a drain fails (the bench contract: fail loudly). */
export const DRAIN_RETRIES = 5;

/** ResetDevice (0x59). Payload u16 0 = plain reset; a NON-zero value arms the
 *  TIMER1-driven arm route, which this pipeline must never send. */
export const RESET_OP = 0x59;

/** How far past the stock 16-bit cursor wrap the patch-live probe reads. */
export const PROBE_OFFSET = 0x21000;

/** The reset payload this pipeline sends: u16 0, never the TIMER1 arm. */
export function resetOpPayload(): Uint8Array {
  return u16Payload(0);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The caller's stop request, checked at every loop boundary alongside the
 *  device's own — a device constructed without a signal still stops. */
function assertLive(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new CancelledError();
}

/** True when the error, or something it wraps, is the wire's stall answer:
 *  both transports map a stalled endpoint to `usb/stalled`, and `drainExact`
 *  rethrows the transport's error as `cause` — the exhausted reader's
 *  measured signature (TESTING.md sec. 28.4: `control IN 0x4f -> stall`,
 *  four reads in a row). */
export function isWireStall(error: unknown): boolean {
  for (let cause: unknown = error; cause instanceof Error; cause = cause.cause) {
    if (cause instanceof SeekError && cause.code === 'usb/stalled') return true;
  }
  return false;
}

/**
 * Thrown when a commit LANDED but the post-reset read window died (the doc 33
 * sec. 11.6 same-server wedge). The commit is never replayed; the caller
 * retries the READ side against a fresh session — on the emulator, a fresh
 * server booted from the committed state.
 */
export class PostResetWedgeError extends Error {
  readonly detail: Record<string, unknown>;
  constructor(message: string, detail: Record<string, unknown>) {
    super(message);
    this.name = 'PostResetWedgeError';
    this.detail = detail;
  }
}

/* ==================================================================== *
 * P1 — the 31-window backup (read-only)
 * ==================================================================== */

export interface WindowBytes {
  readonly mode: number;
  readonly address: number;
  readonly bytes: Uint8Array;
}

export interface BackupResult {
  readonly windows: readonly WindowBytes[];
  /** Window bytes keyed by flash address. */
  readonly byAddress: ReadonlyMap<number, Uint8Array>;
  readonly bytes: number;
  /** How each window's session came up (the sweep's own; absent on a backup rebuilt from an
   *  image). The step's notes in the run file keep the words; people see one line. */
  readonly admissions?: readonly ProbedAdmission[];
}

/** How one probed session came up: its boots, and the opener's words when the boot-config
 *  record was not a healthy one (null for a healthy record). For the run file, not the log. */
export interface ProbedAdmission {
  readonly address: number;
  readonly boots: number;
  readonly admission: string | null;
  /** The opener's retry lines before the block came up (held, not logged). */
  readonly retries?: readonly string[];
}

/** The run file's sentence for a sweep's admissions: the distinct reasons, each with its count. */
export function admissionNotesOf(admissions: readonly ProbedAdmission[]): string {
  const counts = new Map<string, number>();
  for (const entry of admissions) {
    const why = entry.admission ?? 'the boot-config record read healthy';
    counts.set(why, (counts.get(why) ?? 0) + 1);
  }
  const restarted = admissions.filter((entry) => entry.boots > 1);
  const retries = [
    ...new Set(
      admissions
        .flatMap((entry) => entry.retries ?? [])
        .map((line) => line.replace(/^(?:backup|check) block 0x[0-9A-F]{8}: /, '')),
    ),
  ];
  return (
    [...counts].map(([why, n]) => `${String(n)} window(s): ${why}`).join('; ') +
    (restarted.length === 0
      ? '; every window on its first boot'
      : `; rebooted: ${restarted.map((e) => `${hexUp(e.address, 8)} (${String(e.boots)} boots)`).join(', ')}`) +
    (retries.length === 0 ? '' : `; the restarts said: ${retries.join(' | ')}`)
  );
}

/* ==================================================================== *
 * P1 — the 31-window backup (read-only), one boot per window
 * ==================================================================== */

/**
 * THE SILICON READER MODEL (measured 2026-10-03 against the J-Link dump of the
 * reference Compact, sha 40447c7e…; TESTING.md sec. 34). Two quirks govern
 * every window read on a stock camera, and neither is a budget:
 *
 *  1. COMPLETION POISON. A drain that serves a window's LAST byte kills the
 *     reader for the rest of the boot — every later arm serves a misaligned
 *     page-walk, then blank. Measured: mode 3 full 64 KiB OK, then modes
 *     7/3/5/7 all blank on the same boot. Every phase-① failure before
 *     2026-10-03 was this: the sweep's own first completed window poisoned
 *     the reader, and the "backup" it assembled was the poison's page-walk,
 *     not flash content. A fresh boot gives ONE full window, no more.
 *     CORRECTION (TESTING.md sec. 35.4): these measurements ran while bank A
 *     held the PATCHED image, left there by a run that stopped after its
 *     commit. The patch widens the reader's position (descriptor +12) to a
 *     word but the arm still zeroes it with `strh` (0x1008412E), so a read
 *     that carries past 0xFFFF leaves the upper half stuck and every later
 *     window serves one page further per full read. Stock firmware wraps the
 *     halfword and is clean: five full windows on one session, and an
 *     over-read, all read correctly. The probe-and-reboot design below
 *     stays, because a run can find a camera that is still patched.
 *  2. PER-BOOT PAGE BIAS. A healthy boot serves window m at plan(m) plus one
 *     64 KiB page for some boots (window m answers with the plan's block m+1).
 *     The bias is chosen per boot, stable within it, and cleared by any
 *     reboot; the mode-3 probe identifies it (the page-shift anchor).
 *
 * What survives on silicon: a fresh arm re-serves from byte 0; small reads and
 * re-arms are healthy indefinitely; the completion poison is CLEARED by the
 * wire-89 firmware reboot (measured — no physical power cycle needed). Hence
 * the shape of everything below: ONE window per boot — arm, read it FULL
 * (completing is fine; nothing else is read on that boot), reboot by command,
 * next. 31 windows ≈ 13 s each. Every session is admitted by the mode-3
 * probe: a written record is a healthy boot, the page-shift anchor is a
 * page-shifted boot (reboot and retry), a blank record is admitted when the
 * same boot serves the device-identity block where the plan puts it (else it
 * retries once, as a genuinely blank record is legitimate, before it
 * proceeds), anything else reboots and retries.
 */

/** How the mode-3 probe read classifies this boot's reader. */
export type ReaderBoot = 'healthy' | 'page-shifted' | 'blank';

/** True when a probe head is a written boot-config record (cfg0 0/1/2 with
 *  the bank addresses). */
function isWrittenCfgRecord(head: Uint8Array): boolean {
  return cfgRecordShape(head) === 'written';
}

export function classifyReaderBoot(head: Uint8Array): ReaderBoot {
  /* The anchor first: its cfg0 names no slot, so the record shape alone would
   * misread it as written. */
  if (isPageShiftedHead(head)) return 'page-shifted';
  if (isWrittenCfgRecord(head)) return 'healthy';
  return 'blank';
}

/** How many fresh boots one segment may demand before the reader is refused.
 *  Two of them may legitimately be blank (a genuinely blank-record camera
 *  reads blank on every boot and must proceed); the third blank is a wedged
 *  reader and the refusal names the physical power cycle. */
export const SEGMENT_BOOT_ATTEMPTS = 4;

/**
 * THE BLANK RECORD, SETTLED ON THE BOOT THAT READ IT.
 *
 * A probe that reads the record as 0xFF is ambiguous. On the reference
 * Compact (cfg[0]=0, written) it meant a spent or page-walked reader: the
 * completion poison served blank (sec. 34.1), and the reboot is what cleared
 * it. On a camera whose boot-config block is ERASED it is just the record:
 * every native 2016 dump in the corpus (1.0.3.0 and both 1.0.3.0-FF) has no
 * record at all. The probe used to settle that by spending a reboot: blank
 * once, reboot, blank again, admit. The count lived in one call, so every
 * segment paid it again: one reboot per window, 33 per step 02 on the bench
 * Compact PRO, and in Chrome a "Connect device" pick for each (this camera
 * has no USB serial).
 *
 * The same boot can settle it instead. The plan's mode-4 window is the
 * device-identity block, whose header word (`isDeviceBlockHead`) sits at
 * 0x14020000 and at no other block. A reader that serves it there, on the
 * boot whose record read blank, is serving real bytes at the plan's own
 * addresses: not spent (a spent reader serves fill or stalls) and not page
 * walked (one page up, mode 3 itself serves this block and the probe already
 * reboots; further up, mode 4 serves an erased or foreign block). So the
 * blank is the record, and the session is admitted with no reboot. When the
 * check does not pass, the old two-boot rule decides, unchanged: what the
 * probe protects on the written-record cameras is exactly what it was.
 */
async function servesDeviceBlock(
  device: SeekDevice,
  label: string,
  signal: AbortSignal | undefined,
): Promise<boolean> {
  try {
    await device.armWindow(deviceBlockWindow());
    const head = await drainExact(device, BOOT_CONFIG_BYTES, `${label} device-block check`, {
      retries: 0,
      timeoutMs: 5000,
      ...(signal === undefined ? {} : { signal }),
    });
    return isDeviceBlockHead(head);
  } catch (error) {
    if (error instanceof CancelledError) throw error;
    /* a refused arm or a stalled read is not the evidence; the old rule decides */
    return false;
  }
}

/**
 * Open ONE admitted session: ride the opener's ladder through any reset
 * silence, then probe the reader with the mode-3 head read. A boot that is
 * page-shifted or unreadable is rebooted by command and retried. A blank
 * probe is admitted at once when the same boot serves the device-identity
 * block where the plan puts it (`servesDeviceBlock`), and otherwise after two
 * blank boots (a genuinely blank-record camera). Returns the device and its
 * probe head — the head IS the boot-config record on a healthy boot, so
 * callers get the slot detection for free.
 */
export async function openProbedSession(
  opener: SessionOpener,
  reporter: Reporter,
  signal: AbortSignal | undefined,
  label: string,
  prepare?: (device: SeekDevice) => void,
  /** A sweep's own block reads: the retry lines are held here instead of logged, and logged
   *  only when the session fails. The sweep says how many restarts each block took in one line
   *  (`blockSweepWords`), and the run file keeps these words (TESTING.md 42.101). */
  held?: { message: string; level: LogLevel }[],
): Promise<{
  device: SeekDevice;
  cfgHead: Uint8Array;
  boots: number;
  /** Why an unprogrammed record was admitted (for the run file); null on a healthy record. */
  admission: string | null;
}> {
  /* A single session holds its restart lines too (TESTING.md 42.105): on a camera whose reader
   * is spent after each read (the 2014 chain) the restart before a read is routine, so a session
   * that came up after one restart says so once, in one detail line; a session that needed more
   * restarts, or failed, shows every line it held. */
  const lines = held ?? [];
  const say = (message: string, level: LogLevel): void => {
    lines.push({ message, level });
  };
  /* A failed session shows every line it held: the person needs the why. */
  const flush = (): void => {
    for (const line of lines) reporter.log(line.message, line.level);
    lines.splice(0);
  };
  /* A session that came up on boot `boots`: a sweep's lines stay held (it says them in one
   * line); a single session's one routine restart is one line; more show every line. */
  const settle = (boots: number): void => {
    if (held !== undefined || lines.length === 0) return;
    if (boots === 2 && hostRefused.size === 0) {
      lines.splice(0);
      reporter.log(
        `${label}: the camera was restarted once first, because its reader was not ready.`,
        'detail',
      );
      return;
    }
    flush();
  };
  let blankBoots = 0;
  /* What the HOST refused along the way (a SecurityError: the probe's own
   * request, or a reboot command). Then the failed boots say nothing about the
   * reader, and the power-cycle remedy would send the user the wrong way. */
  const hostRefused = new Set<string>();
  for (let attempt = 1; attempt <= SEGMENT_BOOT_ATTEMPTS; attempt++) {
    assertLive(signal);
    const device = await opener.open();
    prepare?.(device);
    let head: Uint8Array;
    try {
      await device.armWindow(cfgWindow());
      /* THE START-UP WINDOW, the version read's shape: after a reboot the
       * firmware refuses (or stalls) every request while it initializes —
       * ~10 ms of real time on the real camera, but on the EMULATOR the
       * camera's clock only advances while requests are outstanding, so the
       * probe must keep asking, a pause between each, until the dispatcher
       * comes up. 26 reads, 20 ms apart, exactly the version read's window. */
      head = await (async (): Promise<Uint8Array> => {
        let lastError: Error | null = null;
        for (let probeRead = 0; probeRead < 26; probeRead++) {
          assertLive(signal);
          try {
            if (probeRead > 0) await sleep(20);
            return await drainExact(device, BOOT_CONFIG_BYTES, `${label} reader probe`, {
              retries: 0,
              timeoutMs: 5000,
              ...(signal === undefined ? {} : { signal }),
            });
          } catch (error) {
            /* a refusal or a stall (both Errors) asks again; anything else is not the camera */
            if (!(error instanceof Error)) throw error;
            lastError = error;
          }
        }
        throw lastError ?? new Error('the reader probe never answered');
      })();
    } catch (error) {
      await opener.close(device);
      const refused = refusedByHost(error);
      if (refused) hostRefused.add('the reader probe');
      /* A stall is the dead reader's wire answer; reboot by command on the
       * next open and try again — the wire-89 clears the completion poison
       * (measured on stock). It did NOT revive the reader a 4 MiB drain
       * exhausted (TESTING.md secs. 28.4, 35), so the log names the probe's
       * own failure and the reboot's outcome: every attempt must say what the
       * wire answered, not only that it failed. */
      say(
        `${label}: the camera's first read ${refused ? 'was REFUSED by the host' : 'got no answer'} ` +
          `(${errorMessage(error)}) — restarting the camera and trying again`,
        'warn',
      );
      try {
        const reboot = await opener.open();
        const outcome = await resetDevice(reboot);
        /* 'dropped' is the usual answer, not a failure: the camera reboots
         * before it acknowledges, so the transfer dies with the wire (measured
         * over real WebUSB, 2026-10-05). The next open tells whether it took. */
        if (outcome === 'refused') {
          hostRefused.add('the reboot command');
          say(resetRefusedLine(label), 'warn');
        } else {
          say(
            `${label}: restart command ${
              outcome === 'sent'
                ? 'acknowledged'
                : 'sent — no reply, as when the camera restarts before answering'
            }`,
            'detail',
          );
        }
        await opener.close(reboot);
      } catch (rebootError) {
        /* the camera may already be down; the next open's ladder rides it */
        say(`${label}: restart command not sent (${errorMessage(rebootError)})`, 'detail');
      }
      continue;
    }
    const boot = classifyReaderBoot(head);
    if (boot === 'healthy') {
      settle(attempt);
      return { device, cfgHead: head, boots: attempt, admission: null };
    }
    if (
      boot === 'blank' &&
      head.every((b) => b === 0xff) /* stale garbage never proceeds — only a
       * genuinely unprogrammed record does */
    ) {
      if (await servesDeviceBlock(device, label, signal)) {
        /* Not logged: a sweep says it once for every window (`blockSweepWords`), and the
         * words go to the step's notes in the run file (TESTING.md 42.101). */
        settle(attempt);
        return {
          device,
          cfgHead: head,
          boots: attempt,
          admission:
            'the boot-config record is unprogrammed, and the boot serves the device-identity ' +
            `block at ${hexUp(DEVICE_BLOCK_ADDRESS, 8)} — admitted, no reboot`,
        };
      }
      blankBoots += 1;
      if (blankBoots >= 2) {
        /* Two independent boots read an unprogrammed record: a genuinely
         * blank-record camera. Proceed — the sweep's canary still refuses an
         * all-blank reader, and the window reads themselves are validated
         * downstream. */
        settle(attempt);
        return {
          device,
          cfgHead: head,
          boots: attempt,
          admission:
            'the boot-config record reads as unprogrammed on two boots — treated as a ' +
            'genuinely blank record',
        };
      }
    }
    say(
      `${label}: the camera's reader came up ` +
        (boot === 'page-shifted'
          ? 'shifted (every block answers one page up)'
          : 'not ready (its first bytes came back blank or wrong)') +
        ' — restarting the camera and trying again',
      'warn',
    );
    if ((await resetDevice(device)) === 'refused') {
      hostRefused.add('the reboot command');
      say(resetRefusedLine(label), 'warn');
    }
    await opener.close(device);
  }
  flush();
  if (hostRefused.size > 0) {
    throw new SeekError(
      'pipeline/refused',
      `${label}: the reader probe failed on ${String(SEGMENT_BOOT_ATTEMPTS)} consecutive boots, ` +
        `and the host REFUSED ${[...hostRefused].join(' and ')} before it left (a ` +
        'SecurityError: a browser policy or a test guard) — so this is not a spent reader, and ' +
        'a power cycle will not fix it. Find what refused the request, then run the step again.',
    );
  }
  throw new SeekError(
    'pipeline/refused',
    spentReaderRefusal(
      `${label}: the reader probe failed on ${String(SEGMENT_BOOT_ATTEMPTS)} consecutive ` +
        'boots (blank, page-shifted or stalled each time) — the wire reboot did not revive ' +
        'it; power-cycle the camera (unplug and replug it, or use its power switch), then re-run',
    ),
  );
}

/**
 * Read all 31 stock windows, each one complete — one boot per window.
 * Read-only.
 *
 * THE READER CANARY rides along: the two rows whose BOTH being unprogrammed no
 * honest reader can serve — the boot-config block (0x14010000) and bank A
 * (0x14050000). A blank record is what makes the bootloader's fixed validate
 * order boot bank A, so bank A must then hold the running image; a record
 * naming bank B or recovery is written, not blank. One re-arm separates the
 * honest exception (the measured single-arm swallow) from a wedged reader.
 */
export async function backupWindows(
  opener: SessionOpener,
  reporter: Reporter,
  chunk: number = READ_CHUNK,
  signal?: AbortSignal,
  prepare?: (device: SeekDevice) => void,
): Promise<BackupResult> {
  const windows = preservationWindows();
  const out: WindowBytes[] = [];
  const byAddress = new Map<number, Uint8Array>();
  let index = 0;
  /* The canary state: whether the boot-config row (the sweep's first window)
   * came back entirely unprogrammed. Bank A is the sweep's fifth window; the
   * check fires there. */
  let cfgRowBlank = false;
  const bankAAddress = BANKS[0].address;
  const admissions: ProbedAdmission[] = [];
  const held: { message: string; level: LogLevel }[] = [];
  for (const entry of windows) {
    assertLive(signal);
    const status = PROGRESS_WORDS.backupBlock(entry.address);
    reporter.progress(index, windows.length, status.text, 'items', status);
    const { device, boots, admission } = await openProbedSession(
      opener,
      reporter,
      signal,
      `backup block ${hexUp(entry.address, 8)}`,
      prepare,
      held,
    );
    admissions.push({
      address: entry.address,
      boots,
      admission,
      ...(held.length === 0 ? {} : { retries: held.splice(0).map((line) => line.message) }),
    });
    let read: Awaited<ReturnType<SeekDevice['readArmed']>>;
    try {
      await device.armWindow(entry);
      read = await device.readArmed(chunk, WINDOW_BYTES);
    } catch (error) {
      await opener.close(device);
      throw error;
    }
    if (read.data.length !== WINDOW_BYTES) {
      await opener.close(device);
      const why = read.stopReason === null ? '' : ` (${read.stopReason})`;
      throw new Error(
        `backup block ${hexUp(entry.address, 8)} came back ` +
          `${String(read.data.length)}/${String(WINDOW_BYTES)} B` +
          why +
          ' — the backup must be complete before anything is written',
      );
    }
    if (entry.address === 0x14010000) cfgRowBlank = isBlankWindow(read.data);
    if (entry.address === bankAAddress && cfgRowBlank && isBlankWindow(read.data)) {
      /* Both canary rows blank. One re-arm separates a wedged reader from the
       * measured single-arm swallow (this segment's boot is otherwise done —
       * the re-arm costs nothing the segment wasn't already spending). */
      await device.armWindow(entry);
      const again = await device.readArmed(chunk, WINDOW_BYTES);
      if (again.data.length !== WINDOW_BYTES || isBlankWindow(again.data)) {
        await opener.close(device);
        throw new SeekError(
          'pipeline/refused',
          spentReaderRefusal(
            `the backup's boot-config block (${hexUp(0x14010000, 8)}) and slot A ` +
              `(${hexUp(bankAAddress, 8)}) both served entirely unprogrammed 0xFF fill, and ` +
              'slot A’s re-armed read agreed — a running camera cannot hold both (a blank ' +
              'record is what makes the bootloader boot slot A, so slot A must then hold the ' +
              'running image), so the reader is serving blank and every window so far is ' +
              'fill, not flash content',
          ),
        );
      }
      reporter.log(
        `Backup: block ${hexUp(bankAAddress, 8)} (slot A) came back blank on its first read ` +
          'and was read again; the second read is kept (a known first-read loss, not a stuck ' +
          'reader).',
        'detail',
      );
      out.push({ mode: entry.subcmd, address: entry.address, bytes: again.data });
      byAddress.set(entry.address, again.data);
    } else {
      out.push({ mode: entry.subcmd, address: entry.address, bytes: read.data });
      byAddress.set(entry.address, read.data);
    }
    /* The window's last byte was just served — the poison is armed on a real
     * camera. NO eager reset here: the NEXT segment's mode-3 probe is what
     * detects the poisoned boot (it serves blank) and reboots by command
     * itself, so a reader that does not poison (the emulator's) is never
     * reset at all. */
    await opener.close(device);
    index++;
  }
  const backupDone = PROGRESS_WORDS.backupDone();
  reporter.progress(windows.length, windows.length, backupDone.text, 'items', backupDone);
  for (const line of blockSweepWords('Backup', admissions)) reporter.log(line, 'info');
  return { windows: out, byAddress, bytes: out.length * WINDOW_BYTES, admissions };
}

/* ==================================================================== *
 * P2 — detect, verify, conjugate, commit
 * ==================================================================== */

/** Which of the three known shapes a 28-byte boot-config read carries:
 *  'written' (a record as served), 'unprogrammed'
 *  (0xFF-fill — suspect, verified by re-arm), 'stale' (an SRAM-shaped
 *  selector word — suspect, verified by re-arm). */
function cfgRecordShape(block: Uint8Array): 'written' | 'unprogrammed' | 'stale' {
  let allBlank = true;
  for (const byte of block) {
    if (byte !== 0xff) {
      allBlank = false;
      break;
    }
  }
  if (allBlank) return 'unprogrammed';
  if (
    isStaleDescriptorWord(
      new DataView(block.buffer, block.byteOffset, block.byteLength).getUint32(0, true),
    )
  ) {
    return 'stale';
  }
  return 'written';
}

/**
 * The commit: arm the bank's window, stage `payload` in 64-byte chunks with
 * the status polled every chunk (both staging failures are sticky), then
 * CompleteMemoryUpgrade with the u16 transfer checksum. The erase/program/
 * verify chain runs INSIDE the commit transfer.
 */
export async function commitToBank(
  device: SeekDevice,
  bank: BankKey,
  payload: Uint8Array,
  options: {
    label: string;
    /** `label` as a message (PROGRESS_WORDS.writingBank, restoringBank), for the page's status line. */
    labelMessage?: CoreMessage;
    reporter: Reporter;
    commitTimeoutMs?: number;
    signal?: AbortSignal;
  },
): Promise<{ chunks: number; sum16: number; status: number; ms: number }> {
  const { label, labelMessage, reporter } = options;
  await device.armWindow(bankWindow(bank));

  const startedAt = Date.now();
  let done = 0;
  let chunks = 0;
  while (done < payload.length) {
    assertLive(options.signal);
    device.assertNotCancelled();
    const end = Math.min(done + STAGE_CHUNK, payload.length);
    await device.setFeaturedFirmwareData(payload.subarray(done, end));
    const status = await device.getErrorCode();
    if (status !== 0) {
      throw new Error(
        `${label}: the camera reported ` +
          `${status === null ? 'no status' : hexUp(status)} while staging at offset ` +
          `${hexUp(done)} — aborted before the commit`,
      );
    }
    done = end;
    chunks++;
    if ((chunks & 0xff) === 0) {
      const staged =
        labelMessage === undefined
          ? null
          : PROGRESS_WORDS.staged(labelMessage, done, payload.length);
      reporter.progress(
        done,
        payload.length,
        staged?.text ?? `${label}: staged ${String(done)}/${String(payload.length)} B`,
        undefined,
        staged ?? undefined,
      );
    }
  }
  const streamStatus = await device.getErrorCode();
  if (streamStatus !== 0) {
    const shown = streamStatus === null ? 'no status' : hexUp(streamStatus);
    throw new Error(`${label}: the staging stream ended with ${shown}`);
  }

  const checksum = sum16(payload);
  reporter.log(`${label}: committing (check sum ${hexUp(checksum, 4)})`, 'detail');
  try {
    await device.completeMemoryUpgrade(checksum, options.commitTimeoutMs ?? USB_COMMIT_TIMEOUT_MS);
  } catch (error) {
    /* The flash work runs inside this transfer; a dropped transfer says
     * nothing about whether flash changed. The status read below decides. */
    reporter.log(`${label}: commit transfer did not complete (${errorMessage(error)})`, 'warn');
  }
  const status = await device.getErrorCode();
  const ms = Date.now() - startedAt;
  const shown = status === null ? 'unreadable' : hexUp(status);
  reporter.log(
    `${label}: ${String(chunks)} chunks staged, ${String(ms)} ms, commit status ${shown}`,
    status === 0 ? 'ok' : 'error',
  );
  if (status !== 0) {
    /* Decoded as the slot writer decodes it (protocol/commit-status.ts): a 0x0004000N is the erase stage,
     * nothing programmed, and only the program and verify stages (or no status) may leave a partial image. */
    throw new Error(
      `${label}: CompleteMemoryUpgrade returned ` +
        `${status === null ? 'no status' : hexUp(status)} (${commitStatusMeaning(status, bankWordsOf(bank))})`,
    );
  }
  return { chunks, sum16: checksum, status, ms };
}

/** ResetDevice (0x59), payload u16 0. The transfer usually drops as the part
 *  resets; both outcomes are fine, and a non-zero payload is never sent.
 *
 *  'refused' is neither: the HOST refused the transfer before it left (a
 *  WebUSB SecurityError: a browser policy, or the e2e write guard), so the
 *  camera was not reset. It used to read as 'dropped', the usual answer to a
 *  reset that worked, and a run then carried on as if the camera had
 *  rebooted. A caller says so instead.
 *
 *  A reset that left marks the session (`restartSent`), so the opener does not
 *  hand the device the camera just left back out to the next session. */
export async function resetDevice(device: SeekDevice): Promise<'sent' | 'dropped' | 'refused'> {
  try {
    await device.rpcOut(RESET_OP, u16Payload(0), 3000);
    device.restartSent = true;
    return 'sent';
  } catch (error) {
    if (refusedByHost(error)) return 'refused';
    device.restartSent = true;
    return 'dropped';
  }
}

/** A SecurityError anywhere in the cause chain: the transfer never left the host. */
function refusedByHost(error: unknown): boolean {
  for (let at: unknown = error, depth = 0; at instanceof Error && depth < 8; depth++) {
    if (at.name === 'SecurityError') return true;
    at = at.cause;
  }
  return false;
}

/** The log line for a reset the host refused: the camera did NOT reboot. */
function resetRefusedLine(label: string): string {
  return (
    `${label}: the reboot command was REFUSED by the host before it left (a SecurityError: a ` +
    'browser policy or a test guard) — the camera was not rebooted, so the retry reads the same ' +
    'boot'
  );
}

/** The version a running build reports (wire 0x4E), as `1.3.0.0`. */
export async function readVersion(device: SeekDevice): Promise<string> {
  const raw = await device.rpcIn(OP.GET_FIRMWARE_INFO, 64);
  return `${String(raw[0])}.${String(raw[1])}.${String(raw[2])}.${String(raw[3])}`;
}

/* ==================================================================== *
 * P3 — the full 4 MiB drain
 * ==================================================================== */

/**
 * Strict drain of exactly `bytes` through the armed window: every read is
 * retried, a short read fails loudly, and nothing is gap-filled.
 */
export async function drainExact(
  device: SeekDevice,
  bytes: number,
  label: string,
  options: {
    chunk?: number;
    retries?: number;
    timeoutMs?: number;
    onChunk?: (got: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<Uint8Array> {
  const chunk = options.chunk ?? READ_CHUNK;
  const retries = options.retries ?? DRAIN_RETRIES;
  const timeoutMs = options.timeoutMs ?? 20000;
  const parts: Uint8Array[] = [];
  let got = 0;
  while (got < bytes) {
    assertLive(options.signal);
    device.assertNotCancelled();
    const want = Math.min(chunk, bytes - got);
    let blk: Uint8Array | null = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        blk = await device.rpcIn(device.windowReadOp, want, timeoutMs);
        break;
      } catch (error) {
        blk = null;
        if (attempt === retries) {
          throw new Error(
            `${label}: the read failed at ${String(got)}/${String(bytes)} B after ` +
              `${String(retries + 1)} tries: ${errorMessage(error)}`,
            { cause: error },
          );
        }
        await sleep(500);
      }
    }
    if (blk === null || blk.length === 0) {
      throw new Error(`${label}: the read returned no data at ${String(got)}/${String(bytes)} B`);
    }
    parts.push(blk);
    got += blk.length;
    options.onChunk?.(got);
  }
  const out = new Uint8Array(bytes);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/**
 * P3's drain: arm the PATCHED image's widened mode-2 window and read the
 * whole 4 MiB part at READ_CHUNK (64, one EP0 packet) per call — the ask
 * measured exact on silicon (TESTING.md sec. 28.3).
 */
export async function drainWholePart(
  device: SeekDevice,
  reporter: Reporter,
  options: { chunk?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<Uint8Array> {
  await device.armWindow(widenedWindow());
  const startedAt = Date.now();
  let last = 0;
  const data = await drainExact(device, FLASH_SIZE, 'the whole-flash read', {
    chunk: options.chunk ?? READ_CHUNK,
    timeoutMs: options.timeoutMs ?? 20000,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    onChunk: (got) => {
      if (got - last >= 0x40000) {
        last = got;
        const status = PROGRESS_WORDS.wholeFlash(got, FLASH_SIZE);
        reporter.progress(got, FLASH_SIZE, status.text, undefined, status);
      }
    },
  });
  reporter.log(
    `Whole-flash read: ${String(data.length)} B in ${((Date.now() - startedAt) / 1000).toFixed(1)} s, ` +
      `sha256 ${await sha256hex(data)}`,
    'ok',
  );
  return data;
}

/**
 * The patch-live probe: read through window offset 0x21000 and compare with
 * `expected` (READ_CHUNK B from the P1 backup at flash offset 0x21000). The
 * STOCK 16-bit reader cursor wraps at 0x10000 and serves bootloader-block bytes
 * there; only the widened window returns the true bytes past it.
 */
export async function probeWidenedWindow(
  device: SeekDevice,
  expected: Uint8Array,
): Promise<{ live: boolean; detail: string }> {
  if (expected.length !== READ_CHUNK) {
    throw new Error(
      `probe reference must be ${String(READ_CHUNK)} B, got ${String(expected.length)}`,
    );
  }
  await device.armWindow(widenedWindow());
  await drainExact(device, PROBE_OFFSET - READ_CHUNK, 'patch probe', {
    retries: 2,
    timeoutMs: 10000,
  });
  const blk = await device.rpcIn(device.windowReadOp, READ_CHUNK, 10000);
  if (blk.length !== READ_CHUNK) {
    return {
      live: false,
      detail:
        `a first read past the first 64 KiB (at ${hexUp(PROBE_OFFSET - READ_CHUNK)}) returned ` +
        `${String(blk.length)} B, as the stock firmware's read does`,
    };
  }
  for (let i = 0; i < READ_CHUNK; i++) {
    if (blk[i] !== expected[i]) {
      return {
        live: false,
        detail:
          'a first read past the first 64 KiB does not match the backup (the read still wraps ' +
          'back to the start)',
      };
    }
  }
  return {
    live: true,
    detail:
      'a first read past the first 64 KiB matches the backup, so the patched read reaches the ' +
      'whole flash',
  };
}

/**
 * The probe's expectation (READ_CHUNK B), cut from the P1 backup at flash
 * offset `start`. The backup is window-addressed, so a slice that crosses a
 * window boundary is assembled from its parts.
 */
export function backupSlice(backup: BackupResult, start: number, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let at = 0;
  while (at < length) {
    const flashOffset = start + at;
    const windowBase = Math.floor(flashOffset / WINDOW_BYTES) * WINDOW_BYTES;
    const bytes = backup.byAddress.get(0x14000000 + windowBase);
    if (bytes === undefined) {
      throw new Error(
        `the backup does not cover flash offset ${hexUp(flashOffset)} ` +
          '(the probe reference must lie inside the backed-up region)',
      );
    }
    const within = flashOffset - windowBase;
    const n = Math.min(length - at, WINDOW_BYTES - within);
    out.set(bytes.subarray(within, within + n), at);
    at += n;
  }
  return out;
}

/**
 * The delivered image: the raw post-write dump with every written bank's
 * 64 KiB replaced from the P1 backup — the camera's original flash content.
 */
export function postProcessDump(
  dump: Uint8Array,
  banks: readonly { readonly address: number; readonly bytes: Uint8Array }[],
): Uint8Array {
  if (dump.length !== FLASH_SIZE) {
    throw new Error(
      `post-process: the dump is ${String(dump.length)} B, want ${String(FLASH_SIZE)}`,
    );
  }
  const out = new Uint8Array(dump);
  for (const bank of banks) {
    if (bank.bytes.length !== WINDOW_BYTES) {
      throw new Error(
        `post-process: the backup of the bank at ${hexUp(bank.address, 8)} is ` +
          `${String(bank.bytes.length)} B`,
      );
    }
    out.set(bank.bytes, bank.address - 0x14000000);
  }
  return out;
}

/* ---- the 0.7.0.7 rotation ---------------------------------------------------
 *
 * On 0.7.0.7 the widened mode-2 row shares mode 0's body — the boot-config
 * walk that arms the A/B slot the ACTIVE-slot word does not name (the upgrade
 * target; FW-V1 doc 36 secs. 36.4.2 and 36.10.3) — so a whole-part drain
 * serves part[base:] and then wraps through the NOR's own alias decode
 * (machine.py `_alias_flash` on the emulator). Measured on the donor: slot B
 * 0x14060000 with the blank record. A whole-part in-order drain would need a
 * mode-2 body rewrite (a third patch shape) and was not pursued; the drain
 * instead UNROTATES what the window served.
 */

/** The flash address the 0.7.0.7 widened window's offset 0 serves, from the
 *  bank the start entered: the A/B bank it does NOT name — bank A serves from
 *  slot B, bank B from slot A. The measured donor case is the blank record
 *  (bank A) serving from 0x14060000. A start that entered RECOVERY was never
 *  measured on this walk and refuses rather than guess the base. */
export function rotatedDrainBase(entered: BankKey): number {
  if (entered === 'a') return 0x14060000;
  if (entered === 'b') return 0x14050000;
  throw new SeekError(
    'pipeline/refused',
    `the start enters recovery R (${hexUp(0x14070000, 8)}), and on 0.7.0.7 the whole-flash ` +
      'read was never measured from a recovery start — where the rotated read begins is not ' +
      'known, so the read refuses rather than deliver the flash out of order',
  );
}

/**
 * Undo the 0.7.0.7 rotation: window offset i served flash
 * `(base - 0x14000000 + i) mod 4 MiB`, so layout byte j is the served byte
 * `(j + SIZE - at) mod SIZE`. The result is the part in layout order — the
 * state the commits produced — which is what every downstream consumer
 * (the delivered-dump swap-back, the == post-commit proofs) expects.
 */
export function unrotateDump(dump: Uint8Array, base: number): Uint8Array {
  if (dump.length !== FLASH_SIZE) {
    throw new Error(`unrotate: the dump is ${String(dump.length)} B, want ${String(FLASH_SIZE)}`);
  }
  const at = base - FLASH_BASE;
  if (!Number.isInteger(at) || at < 0 || at >= FLASH_SIZE || at % WINDOW_BYTES !== 0) {
    throw new Error(`unrotate: ${hexUp(base, 8)} is not a slot-aligned flash base`);
  }
  const out = new Uint8Array(dump.length);
  for (let j = 0; j < dump.length; j++) {
    out[j] = dump[(j + dump.length - at) % dump.length] ?? 0;
  }
  return out;
}

/* ==================================================================== *
 * P4 — restore + verify
 * ==================================================================== */

/**
 * P4's verify: re-read the 31 stock windows and compare every one against the
 * P1 backup — one admitted boot per window, the backup's own discipline (the
 * completing read poisons the reader, and the segment ends with the wire
 * reboot that clears it). The full-length windows it read come back too, keyed
 * by address, so the run can keep the re-read beside the backup.
 */
export async function verifyAgainstBackup(
  opener: SessionOpener,
  backup: BackupResult,
  reporter: Reporter,
  chunk: number = READ_CHUNK,
  signal?: AbortSignal,
  prepare?: (device: SeekDevice) => void,
): Promise<{
  diffBytes: number;
  windowsRead: number;
  badWindows: readonly number[];
  readBack: ReadonlyMap<number, Uint8Array>;
  admissions: readonly ProbedAdmission[];
}> {
  const windows = preservationWindows();
  const admissions: ProbedAdmission[] = [];
  const held: { message: string; level: LogLevel }[] = [];
  let diffBytes = 0;
  let windowsRead = 0;
  const badWindows: number[] = [];
  const readBack = new Map<number, Uint8Array>();
  let index = 0;
  for (const entry of windows) {
    index++;
    assertLive(signal);
    const status = PROGRESS_WORDS.checkBlock(entry.address);
    reporter.progress(index, windows.length, status.text, 'items', status);
    const { device, boots, admission } = await openProbedSession(
      opener,
      reporter,
      signal,
      `check block ${hexUp(entry.address, 8)}`,
      prepare,
      held,
    );
    admissions.push({
      address: entry.address,
      boots,
      admission,
      ...(held.length === 0 ? {} : { retries: held.splice(0).map((line) => line.message) }),
    });
    let read: Awaited<ReturnType<SeekDevice['readArmed']>>;
    try {
      await device.armWindow(entry);
      read = await device.readArmed(chunk, WINDOW_BYTES);
    } finally {
      /* No eager reset: the next segment's probe detects a poisoned boot and
       * reboots by command itself. */
      await opener.close(device);
    }
    if (read.data.length !== WINDOW_BYTES) {
      badWindows.push(entry.subcmd);
      continue;
    }
    windowsRead++;
    readBack.set(entry.address, read.data);
    const want = backup.byAddress.get(entry.address);
    if (want === undefined) {
      badWindows.push(entry.subcmd);
      continue;
    }
    for (let j = 0; j < WINDOW_BYTES; j++) {
      if (read.data[j] !== want[j]) diffBytes++;
    }
  }
  const checkDone = PROGRESS_WORDS.checkDone();
  reporter.progress(windows.length, windows.length, checkDone.text, 'items', checkDone);
  for (const line of blockSweepWords('Check', admissions)) reporter.log(line, 'info');
  return { diffBytes, windowsRead, badWindows, readBack, admissions };
}

/* ==================================================================== *
 * The whole pipeline, one process
 * ==================================================================== */

/** A fresh camera session. The pipeline opens one per phase boundary (after
 *  every reset) and closes it before opening the next. */
export interface SessionOpener {
  open(): Promise<SeekDevice>;
  close(device: SeekDevice): Promise<void>;
}

export interface PipelineRecord {
  readonly phase: 'P1' | 'P2' | 'P3' | 'P4';
  readonly title: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface PipelineArtifacts {
  /** P1's windows, keyed by address (the restore source). */
  readonly backupByAddress: ReadonlyMap<number, Uint8Array>;
  /** The boot facts the backup read: the word, each bank's check, the next start. */
  readonly boot: PreserveBootFacts;
  /** The banks the run wrote and put back. */
  readonly targets: readonly BankKey[];
  /** Each written bank's capture from P1 (as served) — its original content. */
  readonly captures: ReadonlyMap<BankKey, Uint8Array>;
  /** Each written bank's factory plaintext, DERIVED by the backup step from its
   *  capture — the image its patch was built from. There is no other input. */
  readonly plains: ReadonlyMap<BankKey, Uint8Array>;
  /** P3's raw dump == the post-write part. */
  readonly rawDump: Uint8Array;
  /** P3's dump with every written bank replaced from the backup — the delivered image. */
  readonly processedDump: Uint8Array;
  /** P4's verify pass. */
  readonly verify: { diffBytes: number; windowsRead: number; badWindows: readonly number[] };
  readonly records: readonly PipelineRecord[];
}

export interface PipelineOptions {
  readonly opener: SessionOpener;
  /** Which banks the run writes. Default: the bank the next start enters. */
  readonly banks?: PreserveBankChoice;
  /** The bank's expected as-booted image prefix (plain XOR keystream) when the
   *  slot key is known — the emulator's donor case. When absent, the run
   *  relies on the double-read agreement and the derived-image gates. */
  readonly expectedSlotPrefix?: Uint8Array;
  readonly reporter: Reporter;
  /** P3/P4 post-reset probe attempts per phase before the wedge is declared. */
  readonly postResetAttempts?: number;
  /** Threaded through every step's loops: the CLI's interrupt path and the
   *  web runner both stop a run this way. */
  readonly signal?: AbortSignal;
  /** The wire-79 read size the drain asks for. Default READ_CHUNK (64, one
   *  EP0 packet — the ask measured exact on silicon and in the emulator,
   *  TESTING.md sec. 28.3). */
  readonly drainChunk?: number;
}

/**
 * Run the pipeline end to end, phases in order, each on its own session.
 * Throws on the first phase whose proof fails.
 *
 * COMPOSED FROM THE SIX STEPS (`steps.ts`) — the same gates, the same proofs,
 * the same session shape — with the step artifacts held in memory instead of
 * on disk. The one deliberate change from the pre-step shape: the wire-89
 * reset that boots the patched image now happens on the DRAIN step's own
 * first session, not in the commit session. The commit session therefore
 * stays reset-free and can stop politely — its post-commit flash state is
 * the ground truth every offline proof reads (TESTING.md sec. 23.8) — and
 * the reset's orphaned URB lands on the session that owns the reset.
 */
export async function runPreservationPipeline(
  options: PipelineOptions,
): Promise<PipelineArtifacts> {
  const { opener, reporter, signal } = options;
  const { state: initialState } = await createPreserveRun({
    ...(options.banks === undefined ? {} : { banks: options.banks }),
    ...(options.expectedSlotPrefix === undefined
      ? {}
      : { expectedSlotPrefix: options.expectedSlotPrefix }),
    ...(options.postResetAttempts === undefined
      ? {}
      : { postResetAttempts: options.postResetAttempts }),
    ...(options.drainChunk === undefined ? {} : { drainChunk: options.drainChunk }),
    runId: `pipeline-${isoStamp()}`,
  });

  /* The steps' artifacts, held where `loadArtifact` serves them from — the
   * one-process stand-in for the run directory a checkpointing caller keeps. */
  const store = new Map<string, Uint8Array>();
  const loadArtifact: PreserveArtifactLoader = (name) => Promise.resolve(store.get(name) ?? null);

  const records: PipelineRecord[] = [];
  const record = (
    phase: PipelineRecord['phase'],
    title: string,
    ok: boolean,
    detail: string,
  ): void => {
    records.push({ phase, title, ok, detail });
    reporter.log(`${phase} ${ok ? 'PASS' : 'FAIL'}: ${title} — ${detail}`, ok ? 'ok' : 'error');
  };

  /* The state threads forward: each step runs on the state the previous one
   * produced (the gates read the checkpoint record). */
  let current = initialState;
  const runStep = async (step: PreserveStepId): Promise<PreserveRunState> => {
    const outcome = await runPreserveStep(step, opener, current, loadArtifact, reporter, signal);
    for (const artifact of outcome.artifacts) store.set(artifact.name, artifact.data);
    current = outcome.state;
    return current;
  };

  const afterBackup = await runStep('backup');
  const boot = afterBackup.boot;
  if (boot === undefined) throw new Error('the backup step recorded no boot facts');
  const targets = afterBackup.targets;
  if (targets === undefined) {
    throw new Error(
      `the backup step resolved no banks to write: ${afterBackup.steps.backup?.notes ?? ''}`,
    );
  }
  const backupImage = store.get(PRESERVE_BACKUP_FILE);
  if (backupImage === undefined) throw new Error('the backup step produced no backup image');
  const backup = backupResultFromImage(backupImage);
  const captures = new Map<BankKey, Uint8Array>();
  const plains = new Map<BankKey, Uint8Array>();
  for (const key of targets) {
    const capture = store.get(preserveCaptureFile(key));
    const plain = store.get(preservePlainFile(key));
    if (capture === undefined || plain === undefined) {
      throw new Error(`the backup step produced no capture or plaintext for ${bankWordsOf(key)}`);
    }
    captures.set(key, capture);
    plains.set(key, plain);
  }
  record(
    'P1',
    '31-window backup complete',
    true,
    `${String(backup.windows.length)} windows, ${String(backup.bytes)} B; next start ` +
      `${boot.nextStart ?? 'not known'}; banks to write ${targets.join(', ')}`,
  );

  await runStep('patch');
  const afterCommit = await runStep('commit');
  record(
    'P2',
    'in-place patch committed into the chosen banks',
    true,
    afterCommit.steps.commit?.notes ?? `banks ${targets.join(', ')}; no boot-config write`,
  );

  /* P3: the drain step sends the wire-89 reset on its own first session and
   * then drains, DRAIN FIRST on its own single arm (the per-arm budget is
   * consumed in asks — TESTING.md sec. 23.3), the patch-live probe afterwards
   * as an advisory on what budget remains. */
  const afterDrain = await runStep('drain');
  const rawDump = store.get(PRESERVE_DUMP_PATCHED_FILE);
  const processedDump = store.get(PRESERVE_DUMP_ORIGINAL_FILE);
  if (rawDump === undefined || processedDump === undefined) {
    throw new Error('the drain step produced no dumps');
  }
  record(
    'P3',
    'full 4 MiB drained through the widened window',
    true,
    `raw sha256 ${afterDrain.rawDumpSha256 ?? 'unknown'}; delivered (banks swapped back) ` +
      `sha256 ${afterDrain.deliveredSha256 ?? 'unknown'}`,
  );

  const afterRestore = await runStep('restore');
  record('P4', 'original bank content restored', true, afterRestore.steps.restore?.notes ?? '');

  const afterVerify = await runStep('verify');
  const verify = afterVerify.verify ?? {
    diffBytes: -1,
    windowsRead: 0,
    badWindows: [] as number[],
  };
  record(
    'P4',
    '31-window verify against the P1 backup',
    verify.diffBytes === 0 && verify.badWindows.length === 0,
    `${String(verify.diffBytes)} differing byte(s), ` +
      `${String(verify.windowsRead)}/${String(BACKUP_WINDOW_COUNT)} windows re-read` +
      (verify.badWindows.length > 0 ? `, short windows: ${verify.badWindows.join(',')}` : ''),
  );

  return {
    backupByAddress: backup.byAddress,
    boot,
    targets,
    captures,
    plains,
    rawDump,
    processedDump,
    verify,
    records,
  };
}
