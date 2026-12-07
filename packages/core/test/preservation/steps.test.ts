/* ==================================================================== *
 * The six resumable preservation steps, unit-tested against the fake
 * camera — the gates, the checkpoint state, and the recovery behaviours a
 * resume depends on, all without a device or the emulator.
 *
 * THE FAKE V1 CAMERA. A 4 MiB flash carrying: a blank boot-config record at
 * 0x14010000 (cfg[0]=0 -> slot A, the bootloader's fixed validate order), the
 * factory plaintext AS STORED in slot A (the 2014 banks hold the image, no
 * cipher), and the selector map the pipeline arms — modes 3..9 on the token
 * form, 0x0A..0x21 plain, and mode 2 widened to the whole part (what the
 * PATCHED image serves; the fake serves it always, because the drain tests
 * run against a post-commit part). `readVersion` reports the version the
 * synthetic image's header declares, as every corpus build does.
 *
 * THE RUN SELF-SOURCES. No test hands over a plaintext image: the backup step
 * reads the active slot twice, requires the two reads to agree, derives the
 * factory plaintext from the agreed capture (identity on this plain chain),
 * and records the build it finds. What these tests pin, and why each one
 * earns its place:
 *  - the state document round-trips through JSON (it IS the checkpoint);
 *  - the derivation gates refuse, with their reason: two reads that
 *    disagree, a scrambled slot whose verbatim header window no family can
 *    read, a camera whose version contradicts the slot image's header, and
 *    an already-patched bank the run cannot take back out (the before-byte
 *    gate on the DERIVED image; Preserve's own read patch is taken back out,
 *    TESTING.md 42.113);
 *  - every step-ordering gate refuses, with its reason (a --from-step must
 *    never run against a torn run directory);
 *  - a completed commit moves nextStep to drain, and a re-run of commit
 *    refuses — the commit is not replayed, on the state level either;
 *  - a commit whose bank already holds the patch refuses with "resume at
 *    drain" (the crash-between-transfer-and-checkpoint case);
 *  - an abort mid-step throws CancelledError and leaves the caller's state
 *    untouched — the previous checkpoint stands;
 *  - a restore whose bank already holds the original marks itself done
 *    instead of erasing and reprogramming the same bytes;
 *  - and the whole six-step run lands: delivered == the as-booted part, the
 *    restored flash == the original, verify 0 diffs, nextStep done.
 * ==================================================================== */

import { describe, expect, it, vi } from 'vitest';

import { hexToBytes, sha256hex } from '../../src/bytes.js';
import { collectingReporter, silentReporter, type Reporter } from '../../src/events.js';
import { CancelledError, SeekError } from '../../src/errors.js';
import { FLASH_SIZE } from '../../src/profiles/modern-4x.js';
import { SeekDevice } from '../../src/protocol/client.js';
import { OP } from '../../src/protocol/ops.js';
import {
  BOOT_CONFIG_BYTES,
  PRESERVE_BACKUP_FILE,
  PRESERVE_DUMP_ORIGINAL_FILE,
  PRESERVE_DUMP_PATCHED_FILE,
  PRESERVE_STEP_IDS,
  PRESERVE_VERIFY_FILE,
  backupResultFromImage,
  bankRecordWords,
  choosePreserveBanks,
  classifyReaderBoot,
  createPreserveRun,
  describeStepGate,
  doubleReadWindows,
  drainLeavesReaderReadable,
  openProbedSession,
  preserveCaptureFile,
  preservePatchedFile,
  preserveChoiceOf,
  preservePlainFile,
  resetDevice,
  RESET_OP,
  planWindowAt,
  recordStepFailure,
  rotatedDrainBase,
  runPreserveStep,
  spentReaderSignature,
  unrotateDump,
  unknownImageRefusal,
  frameRateImageRefusal,
  frameRateImageWords,
  unknownImageWords,
  heldReadPatchMessage,
  ownReadPatchRefusalMessage,
  ownReadPatchWordsMessage,
  type PreserveArtifactLoader,
  type PreserveRunState,
  type PreserveStepId,
  type SessionOpener,
} from '../../src/preservation/index.js';
import { PAGE_SHIFT_ANCHOR, isPageShiftedHead } from '../../src/preservation/windows.js';
import {
  ARM_CURSOR_RESET_BEFORE,
  REBALANCE_WORD_OFFSET,
  V1_2014_PATCH_SITES,
  buildV1Patch,
  keyWordsOf,
  keystream,
  wordSum,
  xorWindowVerbatim,
} from '../../src/preservation/patch.js';
import { FakeCamera, type FakeWindowSpec } from '../fake-transport.js';
import {
  BOARD_PATCH,
  CP1030_VERSION,
  DEVICE_BLOCK_HEAD,
  KEY_CP103,
  boardPatched,
  cp1030Bank,
  cp1030Camera,
  cp1030Flash,
  cp1030FwInfo,
  cp1030Plain,
  rootsReply,
} from './fixtures-2016.js';
import { bankRecordOf, handRunState, patchSummaryOf, withoutPatch } from './run-state-fixtures.js';
import {
  bankImageRefusal,
  PRESERVE_UNPATCHED_START_NEXT,
  preserveStoppedForRestore,
  preservePatchOnCamera,
  RESTART_ASKS,
  RESTART_ASK_SPACING_MS,
} from '../../src/preservation/steps.js';
import {
  blockSweepWords,
  derivationWords,
  patchSiteWords,
  PRESERVE_CODE_NAMES,
  preserveStepResultWords,
  restoreFormWords,
  stagedFormWords,
} from '../../src/preservation/words.js';

/* ---- the synthetic factory plaintext (the patch sites included) --------- */

const IMAGE_LENGTH = 0x4000;
const VERSION_WORD = 0x0000_0301; /* little-endian bytes 01 03 00 00 -> "1.3.0.0" */
const EXPECTED_VERSION = '1.3.0.0';
const FLASH_BASE = 0x14000000;
const BANK_A_OFFSET = 0x50000;
const RECOVERY_OFFSET = 0x70000;
const BOOT_CFG_OFFSET = 0x10000;

/**
 * A synthetic 1.3.0.8-FF image: the shapes (window ladder, widen tail, mode-2
 * guard), the FF key blocks, the 0xFFFF word-sum sentinel — everything the
 * build table's detect hooks read, and nothing else for them to find. The
 * same recipe the families suite builds its synthetic builds with.
 */
function ffBankImage(): Uint8Array {
  const bytes = new Uint8Array(IMAGE_LENGTH);
  let s = 0x2468ace1;
  for (let i = 0; i < bytes.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    bytes[i] = s & 0xff;
  }
  const put = (at: number, hex: string): void => {
    bytes.set(hexToBytes(hex), at);
  };
  const LADDER_AT = 0x3000;
  put(LADDER_AT, '00000614000005140000021400000014');
  put(LADDER_AT - 0x4a, '4ff480336360e360'); /* the widen tail */
  put(LADDER_AT - 0x154, '022b06d10420'); /* the mode-2 guard */
  put(0x2800, '5d7984797c47eb9354fa35898ab11701'); /* the FF key block 0 */
  put(0x2810, 'b5541579754be4b33b6f1ba975a8badc'); /* the FF key block 1 */
  const dv = new DataView(bytes.buffer);
  dv.setUint32(0x200, 0xa1b2c3d4, true);
  dv.setUint32(0x204, bytes.length, true);
  dv.setUint32(0x20c, 0x0800_0301, true); /* bytes 01 03 00 08 -> "1.3.0.8" */
  dv.setUint32(REBALANCE_WORD_OFFSET, 0, true);
  const scratch = 0x3ff0;
  dv.setUint32(scratch, 0, true);
  dv.setUint32(scratch, ((0xffff - wordSum(bytes)) | 0) >>> 0, true);
  return bytes;
}

function syntheticPlain(): Uint8Array {
  const bytes = new Uint8Array(IMAGE_LENGTH);
  let state = 0x12345678;
  for (let i = 0; i < bytes.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    bytes[i] = state & 0xff;
  }
  for (const site of V1_2014_PATCH_SITES) bytes.set(site.before, site.offset);
  bytes[REBALANCE_WORD_OFFSET] = 0;
  bytes[REBALANCE_WORD_OFFSET + 1] = 0;
  bytes[REBALANCE_WORD_OFFSET + 2] = 0;
  bytes[REBALANCE_WORD_OFFSET + 3] = 0;
  const dv = new DataView(bytes.buffer);
  /* A header, so the derived image's version can be cross-checked against
   * what the camera reports. */
  dv.setUint32(0x200, 0xa1b2c3d4, true);
  dv.setUint32(0x204, IMAGE_LENGTH, true);
  dv.setUint32(0x20c, VERSION_WORD, true);
  /* Balanced LAST, through a word far from every site and the header. */
  const scratch = 0x3ff0;
  dv.setUint32(scratch, 0, true);
  dv.setUint32(scratch, (0 - wordSum(bytes)) >>> 0, true);
  if (wordSum(bytes) !== 0) throw new Error('fixture is not balanced');
  return bytes;
}

/* ---- the fake v1 camera -------------------------------------------------- */

function v1WindowMap(): FakeWindowSpec[] {
  const windows: FakeWindowSpec[] = [{ subcmd: 2, offset: 0, size: FLASH_SIZE }];
  for (let mode = 3; mode <= 9; mode++) {
    windows.push({ subcmd: mode, offset: (mode - 2) * 0x10000 });
  }
  for (let mode = 0x0a; mode <= 0x21; mode++) {
    windows.push({ subcmd: mode, offset: 0x80000 + (mode - 0x0a) * 0x10000 });
  }
  return windows;
}

interface V1CameraOptions {
  readonly flash?: Uint8Array;
  /** The version word wire 0x4E reports (default: the fixture's 1.3.0.0). */
  readonly version?: readonly number[];
  /** The selectors the camera answers beyond the version; a test can change
   *  them between steps, as a restart would (selector 10: `rootsReply`). */
  readonly fwInfo?: Map<number, Uint8Array>;
}

/** A stock-shaped v1 camera: blank cfg, factory plaintext in slot A. */
function v1Camera(plain: Uint8Array, options: V1CameraOptions = {}): FakeCamera {
  const flash =
    options.flash ??
    (() => {
      const bytes = new Uint8Array(FLASH_SIZE).fill(0xff);
      new DataView(bytes.buffer).setUint32(BOOT_CFG_OFFSET, 0xffffffff, true); /* blank -> A */
      bytes.set(plain, BANK_A_OFFSET);
      return bytes;
    })();
  return new FakeCamera({
    flash,
    windows: v1WindowMap(),
    authBanks: [3, 4, 5, 6, 7, 8, 9] /* the token form; any 18-byte payload matches */,
    fwInfo: (() => {
      const info = options.fwInfo ?? new Map<number, Uint8Array>();
      info.set(0, Uint8Array.from(options.version ?? [1, 3, 0, 0, 0, 0, 0, 0]));
      return info;
    })(),
  });
}

/** The pipeline's opener over one camera: a new SeekDevice per open, the same
 *  part behind it — exactly what a real re-enumeration hands back. */
function fakeOpener(camera: FakeCamera): SessionOpener {
  return {
    open: async () => {
      await camera.open();
      return new SeekDevice(camera, { reporter: silentReporter });
    },
    close: async () => {
      await camera.close();
    },
  };
}

/** `opener`, counting its opens. */
function countingOpener(opener: SessionOpener): { opener: SessionOpener; count: () => number } {
  let count = 0;
  return {
    opener: {
      open: () => {
        count += 1;
        return opener.open();
      },
      close: (device) => opener.close(device),
    },
    count: () => count,
  };
}

/**
 * `work` with `setTimeout` on vitest's fake clock, which is advanced a second at a time until the
 * work settles: the drain's asks after the restart are a second apart, and thirty of them on the
 * wall clock would hold a test for a minute. `setImmediate` stays real, so the hashing the step
 * does still completes.
 */
async function onFakeClock<T>(work: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const progress = { settled: false };
    const running = work().finally(() => {
      progress.settled = true;
    });
    running.catch(() => undefined);
    while (!progress.settled) {
      await vi.advanceTimersByTimeAsync(RESTART_ASK_SPACING_MS);
      await new Promise((resolve) => setImmediate(resolve));
    }
    return await running;
  } finally {
    vi.useRealTimers();
  }
}

/** A device whose wire-79 data reads stall — the exhausted reader's measured
 *  afterlife (TESTING.md sec. 28.4: `control IN 0x4f -> stall`, four reads in
 *  a row) — while every other request, the version read included, answers
 *  normally, exactly as the hardware ordered it after a spent drain. */
class StalledWire79Device extends SeekDevice {
  override rpcIn(op: number, length: number, timeoutMs?: number): Promise<Uint8Array> {
    if (op === OP.GET_FEATURED_FIRMWARE_DATA) {
      throw new SeekError('usb/stalled', 'control IN 0x4f -> stall');
    }
    return super.rpcIn(op, length, timeoutMs);
  }
}

/**
 * A device whose wire-79 reads go bad once a given window is armed a SECOND
 * time — the read glitch the double read exists to catch. The arms of the
 * watched window come in a fixed order across ALL of the opener's segment
 * devices (the shared counter): the backup sweep's read (clean), then the
 * capture's fresh-boot read, from which every serve carries one flipped byte
 * per chunk — at byte 4 of each packet, so the image magic at 0x200 stays
 * readable and the read stays PLAUSIBLE. The two reads then disagree while
 * both parsing, which is the byte-agreement refusal; a build that collapsed
 * the double read onto the sweep alone would serve both reads clean and this
 * test would not refuse.
 */
class GlitchySecondReadDevice extends SeekDevice {
  private readonly watchSubcmd: number;
  private readonly glitchFromArm: number;
  private readonly shared: { arms: number };
  constructor(
    camera: FakeCamera,
    watchSubcmd: number,
    shared: { arms: number },
    glitchFromArm = 2,
  ) {
    super(camera, { reporter: silentReporter });
    this.watchSubcmd = watchSubcmd;
    this.glitchFromArm = glitchFromArm;
    this.shared = shared;
  }
  override async armWindow(...args: Parameters<SeekDevice['armWindow']>): Promise<void> {
    if (args[0].subcmd === this.watchSubcmd) this.shared.arms += 1;
    return super.armWindow(...args);
  }
  override async rpcIn(op: number, length: number, timeoutMs?: number): Promise<Uint8Array> {
    const data = await super.rpcIn(op, length, timeoutMs);
    if (op === OP.GET_FEATURED_FIRMWARE_DATA && this.shared.arms >= this.glitchFromArm) {
      const out = new Uint8Array(data);
      out[4] = (out[4] ?? 0) ^ 0xff;
      return out;
    }
    return data;
  }
}

/**
 * A device whose SWEEP read of the bank's window serves 0xFF — the swallowed
 * arm the verified-arm ladder exists for (the 2026-10-02 probe: a mode-3 read
 * served blank while the immediately-following mode-7 read served correctly)
 * — while every later arm's serves pass through clean. The FIRST watched arm
 * across all of the opener's segment devices is the swallowed one; the sweep
 * row is then garbage, the capture's fresh-boot read is real, and the ladder
 * must use the re-read and repair the archive row.
 */
class SwallowBankRowDevice extends SeekDevice {
  private readonly watchSubcmd: number;
  private readonly shared: { arms: number };
  constructor(camera: FakeCamera, watchSubcmd: number, shared: { arms: number }) {
    super(camera, { reporter: silentReporter });
    this.watchSubcmd = watchSubcmd;
    this.shared = shared;
  }
  override async armWindow(...args: Parameters<SeekDevice['armWindow']>): Promise<void> {
    if (args[0].subcmd === this.watchSubcmd) this.shared.arms += 1;
    return super.armWindow(...args);
  }
  override async rpcIn(op: number, length: number, timeoutMs?: number): Promise<Uint8Array> {
    const data = await super.rpcIn(op, length, timeoutMs);
    if (op === OP.GET_FEATURED_FIRMWARE_DATA && this.shared.arms === 1) {
      /* The watched window's FIRST arm across all segment devices: this read
       * is that arm's serve, and it comes back all-0xFF. */
      return new Uint8Array(data.length).fill(0xff);
    }
    return data;
  }
}

/**
 * A device whose mode-3 (boot-config) serves are overridden per arm: serve
 * entry N is what the Nth mode-3 arm's reads return (null passes through).
 * Everything else passes through untouched — the stand-in for the arm-swallow
 * shapes the verified-arm ladder on the boot-config read exists for.
 */
class CfgServeDevice extends SeekDevice {
  private readonly serves: readonly (Uint8Array | null)[];
  private mode3Arms = 0;
  constructor(camera: FakeCamera, serves: readonly (Uint8Array | null)[]) {
    super(camera, { reporter: silentReporter });
    this.serves = serves;
  }
  /** How many mode-3 arms went out — the ladder's retry count lives here. */
  mode3ArmCount(): number {
    return this.mode3Arms;
  }
  override async armWindow(...args: Parameters<SeekDevice['armWindow']>): Promise<void> {
    if (args[0].subcmd === 3) this.mode3Arms += 1;
    return super.armWindow(...args);
  }
  override async rpcIn(op: number, length: number, timeoutMs?: number): Promise<Uint8Array> {
    const data = await super.rpcIn(op, length, timeoutMs);
    if (op === OP.GET_FEATURED_FIRMWARE_DATA) {
      const override = this.serves[this.mode3Arms - 1];
      if (override !== undefined && override !== null) return override.subarray(0, length);
    }
    return data;
  }
}

/** A loader that serves the in-memory artifacts a step emitted — the
 *  one-process stand-in for the run directory. The run self-sources: nothing
 *  is seeded; the backup step's own artifacts (the derived plaintext among
 *  them) are what the later steps load. */
function memoryStore(): {
  load: PreserveArtifactLoader;
  add: (outcome: {
    readonly artifacts: readonly { readonly name: string; readonly data: Uint8Array }[];
  }) => void;
} {
  const map = new Map<string, Uint8Array>();
  return {
    load: (name) => Promise.resolve(map.get(name) ?? null),
    add: (outcome) => {
      for (const artifact of outcome.artifacts) map.set(artifact.name, artifact.data);
    },
  };
}

const never: PreserveArtifactLoader = () => Promise.resolve(null);

/** Runs one step against `camera` and files its artifacts into `store`. */
async function step(
  id: PreserveStepId,
  camera: FakeCamera,
  state: PreserveRunState,
  store: ReturnType<typeof memoryStore>,
): Promise<PreserveRunState> {
  const outcome = await runPreserveStep(id, fakeOpener(camera), state, store.load, silentReporter);
  store.add(outcome);
  return outcome.state;
}

/* ==================================================================== *
 * createPreserveRun — the checkpoint document
 * ==================================================================== */

describe('createPreserveRun — the checkpoint document', () => {
  it(
    'builds the version-3 state — self-sourced, the default choice, nothing read yet',
    { timeout: 120_000 },
    async () => {
      const { state } = await createPreserveRun();
      expect(state.version).toBe(3);
      expect(state.runId).toMatch(/^preserve-\d{4}-\d{2}-\d{2}T/);
      expect(state.nextStep).toBe('backup');
      expect(state.steps).toEqual({});
      expect(state.choice).toBe('next-start');
      /* The build facts and the banks do not exist yet: the backup step reads
       * them from the camera. */
      expect(state.buildStorage).toBeUndefined();
      expect(state.expectedVersion).toBeUndefined();
      expect(state.boot).toBeUndefined();
      expect(state.banks).toBeUndefined();
      expect(state.targets).toBeUndefined();
      /* A choice given at creation is recorded as asked. */
      expect((await createPreserveRun({ banks: 'all' })).state.choice).toBe('all');
    },
  );

  it(
    'round-trips through JSON and still gates the round-tripped state',
    { timeout: 120_000 },
    async () => {
      const { state } = await createPreserveRun({ now: () => new Date(0) });
      const restored: PreserveRunState = JSON.parse(JSON.stringify(state)) as PreserveRunState;
      expect(restored).toEqual(state);
      /* The gate runs against the restored document — the shape a resume gets. */
      await expect(describeStepGate('backup', restored, never)).resolves.toBeNull();
    },
  );
});

/* ==================================================================== *
 * the derivation — the backup step's own gates
 * ==================================================================== */

describe('runPreserveStep(backup) — the double read and the derived-image gates', () => {
  const plain = syntheticPlain();

  it('refuses when the two reads of the active slot disagree', { timeout: 120_000 }, async () => {
    const camera = v1Camera(plain);
    const store = memoryStore();
    const created = await createPreserveRun({ runId: 'double-read' });
    /* Slot A's window is mode 7: the sweep's read is clean and every later
     * mode-7 serve (the capture's fresh boot) carries one flipped byte per
     * packet at offset 4, so the read stays plausible (the magic survives)
     * and the two reads disagree while both parsing. The counter is shared
     * across the opener's segment devices. */
    const shared = { arms: 0 };
    const corruptedOpener: SessionOpener = {
      open: async () => {
        await camera.open();
        return new GlitchySecondReadDevice(camera, 7, shared);
      },
      close: async () => {
        await camera.close();
      },
    };
    const error: unknown = await runPreserveStep(
      'backup',
      corruptedOpener,
      created.state,
      store.load,
      silentReporter,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SeekError);
    expect((error as Error).message).toMatch(/the two reads of slot A disagree/);
    /* Nothing was recorded: the refusal precedes every artifact. */
    const failed = recordStepFailure(created.state, 'backup', error);
    expect(failed.steps.backup?.status).toBe('failed');
    expect(failed.boot).toBeUndefined();
    expect(failed.banks).toBeUndefined();
  });

  it(
    'refuses a scrambled slot at the verified-arm ladder — garbage twice, the remedy first',
    { timeout: 120_000 },
    async () => {
      /* The bank holds the image XOR 0x5A over EVERY byte, the header window
       * included: no bootloader could read the length from it, so NEITHER the
       * sweep row nor the fresh arm parses as an image — the verified-arm
       * ladder sees garbage twice and refuses with the power-cycle remedy
       * before any solver runs (a real camera serving these bytes is a spent
       * reader, not a cipher puzzle). The run refuses; nothing is recorded,
       * nothing written. */
      const ciphered = new Uint8Array(plain);
      for (let i = 0; i < ciphered.length; i++) ciphered[i] = (ciphered[i] ?? 0) ^ 0x5a;
      const camera = v1Camera(ciphered);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'cipher' });
      const error: unknown = await step('backup', camera, created.state, store).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(SeekError);
      const message = (error as Error).message;
      expect(message.startsWith('the camera’s window reader is budgeted per boot')).toBe(true);
      expect(message).toMatch(/preserve --resume/);
      expect(message).toMatch(/served garbage on three boots/);
      expect(message).toMatch(/no image header parses at 0x200/);
      expect(message).not.toMatch(/holds an unknown image/);
    },
  );

  it(
    'refuses when the camera reports a version the slot image does not carry',
    { timeout: 120_000 },
    async () => {
      /* The slot image's header says 1.2.0.0; the camera reports 1.3.0.0 —
       * the cross-check refuses before the build table is even consulted. */
      const other = syntheticPlain();
      new DataView(other.buffer).setUint32(0x20c, 0x0000_0201, true); /* -> "1.2.0.0" */
      const scratch = 0x3ff0;
      const dv = new DataView(other.buffer);
      dv.setUint32(scratch, 0, true);
      dv.setUint32(scratch, (0 - wordSum(other)) >>> 0, true);
      const camera = v1Camera(other, { version: [1, 3, 0, 0, 0, 0, 0, 0] });
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'version' });
      const error: unknown = await step('backup', camera, created.state, store).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(SeekError);
      expect((error as Error).message).toBe(
        'Slot A holds firmware 1.2.0.0, not the 1.3.0.0 the camera runs, so this run has no ' +
          'image it can patch there and refuses rather than write over it.',
      );
      expect(((error as SeekError).detail?.codeReasons as string[]).join('\n')).toMatch(
        /the camera reports 1\.3\.0\.0 but the image in slot A says 1\.2\.0\.0/,
      );
      /* The log's list says each way in words; the code's own reasons stay in the detail. */
      const said = ((error as SeekError).detail?.reasons as string[]).join('\n');
      expect(said).toMatch(
        /read as stored, unencrypted \(as the 2014 Compact keeps its firmware\): it says firmware 1\.2\.0\.0, not the 1\.3\.0\.0 the camera runs/,
      );
      for (const name of PRESERVE_CODE_NAMES) expect(said).not.toMatch(name);
    },
  );

  it(
    'records the build, the slot-read shas, and the derived artifact when everything agrees',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'derive' });
      const state = await step('backup', camera, created.state, store);

      expect(state.version).toBe(3);
      expect(state.buildStorage).toBe('v1-2014');
      expect(state.buildId).toBe('v1-2014');
      expect(state.expectedVersion).toBe(EXPECTED_VERSION);
      /* The camera does not answer selector 10, so the bank it runs is the
       * first the blank word names: A. */
      expect(state.anchor).toBe('a');
      expect(state.boot?.entered).toBeNull();
      /* The two reads agreed: both shas recorded, and they are the same. */
      const bankA = state.banks?.a;
      expect(bankA?.slotReadShas).toHaveLength(2);
      expect(bankA?.slotReadShas?.[0]).toBe(bankA?.slotReadShas?.[1]);
      /* The derived plaintext is a first-class artifact, and its sha is the
       * bank's image sha. */
      const derived = await store.load(preservePlainFile('a'));
      expect(derived).not.toBeNull();
      expect(await sha256hex(derived!)).toBe(bankA?.imageSha256);
      expect([...derived!]).toEqual([...plain]);
      expect(state.steps.backup?.notes).toMatch(/both reads agree/);
      expect(state.steps.backup?.notes).toMatch(
        /slot A, the bank the camera runs, served twice \(the backup’s first read, mode 7, \+ one fresh arm of the bank window, mode 7\)/,
      );
      expect(state.steps.backup?.notes).toMatch(/identity/);
      /* THE BOOT FACTS: the blank word tries A first, A passes the 2014 check
       * (its stored words sum to 0), B and R are erased. */
      expect(state.boot?.word).toBe(0xffffffff);
      expect(state.boot?.verdicts).toEqual({ a: true, b: false, r: false });
      expect(state.boot?.nextStart).toBe('a');
      expect(state.banks?.b.refused).toBe('it is erased');
      expect(state.banks?.r.refused).toBe('it is erased');
      expect(state.targets).toEqual(['a']);
      expect(state.steps.backup?.notes).toMatch(/banks to write: slot A/);
      /* THE SERVE BUDGET, on the wire: each bank went out TWICE — the sweep's
       * arm (whose row is read #1) and one fresh arm (read #2) — each fresh
       * arm on its own admitted session, whose probe reads twice: the fake's
       * record is unprogrammed fill and its mode-4 window is fill too (no
       * device block), so the device-block check fails and the two-boot rule
       * admits the second boot (3, 4; 3, 4; bank). */
      expect(camera.arms.slice(-15)).toEqual([3, 4, 3, 4, 7, 3, 4, 3, 4, 8, 3, 4, 3, 4, 9]);
      expect(camera.arms.filter((mode) => mode === 7)).toHaveLength(2);
      /* The capture, as before, is the bank verbatim; erased banks get none. */
      const capture = await store.load(preserveCaptureFile('a'));
      expect(capture?.length).toBe(0x10000);
      expect([...(capture?.subarray(0, plain.length) ?? [])]).toEqual([...plain]);
      expect(await store.load(preserveCaptureFile('b'))).toBeNull();
    },
  );

  it(
    're-points the capture at recovery when the derived build commits only there',
    { timeout: 120_000 },
    async () => {
      /* The FF chimera's shape (doc 35.3): a blank cfg names slot A, but the
       * 0xFFFF-sum build in the slots can never BOOT from A — the bootloader
       * rejects it there and runs the recovery bank unchecked. The route is
       * only known once a capture has been derived, so the backup derives the
       * build from the cfg-named bank's capture first, then re-points and
       * captures the bank that actually runs. */
      const ff = ffBankImage();
      const flash = new Uint8Array(FLASH_SIZE).fill(0xff);
      const dv = new DataView(flash.buffer);
      dv.setUint32(BOOT_CFG_OFFSET, 0xffffffff, true); /* blank -> names A */
      flash.set(ff, BANK_A_OFFSET);
      flash.set(ff, RECOVERY_OFFSET); /* the bank that runs */
      const camera = v1Camera(ff, {
        flash,
        version: [1, 3, 0, 8, 0, 0, 0, 0] /* the FF build reports 1.3.0.8 */,
      });
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'repoint' });
      const state = await step('backup', camera, created.state, store);

      expect(state.buildId).toBe('compact-1.3.0.8-ff');
      expect(state.route).toBe('recovery-only');
      /* The run acts on RECOVERY, not on the A the blank record named: the
       * 2014 check refuses the 0xFFFF sum at A (B is erased), so the start
       * falls through to R, which it enters unchecked. */
      expect(state.anchor).toBe('r');
      expect(state.boot?.verdicts).toEqual({ a: false, b: false, r: false });
      expect(state.boot?.nextStart).toBe('r');
      expect(state.targets).toEqual(['r']);
      expect(state.banks?.a.refused).toMatch(/runs only from recovery R/);
      const capture = (await store.load(preserveCaptureFile('r')))!;
      expect([...capture.subarray(0, ff.length)]).toEqual([...ff]);
      expect(state.banks?.r.imageSha256).toBe(await sha256hex(ff));
      expect(await store.load(preserveCaptureFile('a'))).toBeNull();
      /* The double-read proof is the RECOVERY capture's, both reads. */
      const window = new Uint8Array(0x10000).fill(0xff);
      window.set(ff, 0);
      expect(state.banks?.r.slotReadShas?.[0]).toBe(await sha256hex(window));
      expect(state.banks?.r.slotReadShas?.[1]).toBe(state.banks?.r.slotReadShas?.[0]);
      expect(state.steps.backup?.notes).toMatch(/took recovery R as the bank the camera runs/);
    },
  );

  it(
    'a swallowed sweep row flips to the fresh arm’s read, and the archive row is repaired',
    { timeout: 120_000 },
    async () => {
      /* The 2026-10-02 probe's arm swallow, on the slot read: the sweep's
       * mode-7 arm serves 0xFF while the immediately-following fresh arm
       * serves correctly. The ladder uses the re-read as the capture, notes
       * the verification, and repairs the assembled backup's row so the run
       * directory stays self-consistent.
       *
       * The cfg record is WRITTEN (cfg[0]=0, the measured real-camera state)
       * so the sweep's canary stays silent — a non-blank boot-config row
       * cannot co-occur with a spent reader — and the swallow reaches the
       * capture ladder unchanged. */
      const flash = new Uint8Array(FLASH_SIZE).fill(0xff);
      new DataView(flash.buffer).setUint32(BOOT_CFG_OFFSET, 0, true); /* written -> A */
      flash.set(plain, BANK_A_OFFSET);
      const camera = v1Camera(plain, { flash });
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'swallow' });
      const shared = { arms: 0 };
      const swallowedOpener: SessionOpener = {
        open: async () => {
          await camera.open();
          return new SwallowBankRowDevice(camera, 7, shared);
        },
        close: async () => {
          await camera.close();
        },
      };
      const outcome = await runPreserveStep(
        'backup',
        swallowedOpener,
        created.state,
        store.load,
        silentReporter,
      );
      store.add(outcome);
      const state = outcome.state;

      /* The capture is the fresh arm's read: the real image. */
      const capture = (await store.load(preserveCaptureFile('a')))!;
      expect([...capture.subarray(0, plain.length)]).toEqual([...plain]);
      expect(state.banks?.a.imageSha256).toBe(await sha256hex(plain));
      /* slotReadShas record what actually happened: the garbage sweep row
       * first, the verified capture second. */
      const ffRow = new Uint8Array(0x10000).fill(0xff);
      const shas = state.banks?.a.slotReadShas;
      expect(shas?.[0]).toBe(await sha256hex(ffRow));
      expect(shas?.[1]).toBe(await sha256hex(capture));
      expect(shas?.[0]).not.toBe(shas?.[1]);
      /* The repaired row is what the boot facts read: A passes its check. */
      expect(state.boot?.nextStart).toBe('a');
      /* The note names the verification. */
      expect(state.steps.backup?.notes).toMatch(
        /the backup’s first read served garbage and was re-verified — the fresh boot’s read is the capture/,
      );
      /* The assembled backup's bank row is the verified capture, not the
       * garbage the sweep served. */
      const windows = (await store.load(PRESERVE_BACKUP_FILE))!;
      expect(windows[BANK_A_OFFSET + 5]).toBe(plain[5]);
    },
  );

  /* ---- the 0.x line: the wire-88 reader and the generation gate ------------ */

  /** A synthetic 0.x factory plaintext: the widen tail (unique), the reader
   *  trio at ONE build's widen-relative layout, the arm tail's halfword cursor
   *  reset at widen + 0x12, no indirect mode-2 body, the build's header
   *  version word, and a balance. The recipe the real images follow (doc
   *  36.3.2; TESTING.md sec. 36.2), at synthetic offsets. */
  function zeroXPlain(versionWord: number, layout: readonly number[]): Uint8Array {
    const bytes = new Uint8Array(IMAGE_LENGTH);
    let state = 0x12345678;
    for (let i = 0; i < bytes.length; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      bytes[i] = state & 0xff;
    }
    const put = (at: number, hex: string): void => {
      bytes.set(hexToBytes(hex), at);
    };
    const WIDEN_AT = 0x3d00; /* the mov.w inside the tail */
    put(WIDEN_AT - 2, '63614ff48033a3602361');
    const trioBefore = ['a989', 'a289', 'a381'];
    layout.forEach((delta, i) => {
      put(WIDEN_AT + delta, trioBefore[i] ?? '');
    });
    put(WIDEN_AT + 0x12, 'a581'); /* strh r5,[r4,#12] */
    const dv = new DataView(bytes.buffer);
    dv.setUint32(0x200, 0xa1b2c3d4, true);
    dv.setUint32(0x204, IMAGE_LENGTH, true);
    dv.setUint32(0x20c, versionWord, true);
    dv.setUint32(REBALANCE_WORD_OFFSET, 0, true);
    const scratch = 0x3ff0;
    dv.setUint32(scratch, 0, true);
    dv.setUint32(scratch, (0 - wordSum(bytes)) >>> 0, true);
    return bytes;
  }

  it(
    'a 0.7.0.7 camera reads its windows through wire 88, and the run names the 0.7 build',
    { timeout: 120_000 },
    async () => {
      /* 0.7.0.7: layout C. The camera reports 0.7.0.7; every window read of
       * the backup goes out on 0x58 (GetFeaturedData — the build's reader
       * row), and NO read on 0x4f, which would stall on this generation. */
      const plain = zeroXPlain(0x0700_0700, [-0x1a2, -0x156, -0x14e]);
      const camera = v1Camera(plain, { version: [0, 7, 0, 7, 0, 0, 0, 0] });
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'wire88' });
      const state = await step('backup', camera, created.state, store);

      expect(state.buildId).toBe('compact-0.7.0.7');
      expect(state.buildStorage).toBe('v1-2014');
      expect(state.expectedVersion).toBe('0.7.0.7');
      const ins = camera.calls.filter((c) => c.direction === 'in');
      expect(ins.some((c) => c.op === OP.GET_FEATURED_DATA)).toBe(true);
      expect(
        ins.some((c) => c.op === OP.GET_FEATURED_FIRMWARE_DATA),
        'no window read may go out on wire 79 against a 0.7.x build',
      ).toBe(false);
      /* The reads served: the derived plaintext is the synthetic image. */
      expect(await store.load(preservePlainFile('a'))).not.toBeNull();
      expect(state.banks?.a.imageSha256).toBe(await sha256hex(plain));

      /* THE COMMIT SESSION TOO: its admission probe is a window read that runs
       * BEFORE the version gate, so it must take the run's reader wire from
       * the state — on 0x4f it stalls four boots and refuses (the regression
       * the 0.7.0.7 emulator row caught, TESTING.md sec. 36.6). */
      const patched = await step('patch', camera, state, store);
      const committed = await step('commit', camera, patched, store);
      expect(committed.steps.commit?.status).toBe('done');
      expect(
        camera.calls.some((c) => c.direction === 'in' && c.op === OP.GET_FEATURED_FIRMWARE_DATA),
        'no window read may go out on wire 79 against a 0.7.x build, the commit session included',
      ).toBe(false);
    },
  );

  it(
    'a 0.9.x camera keeps the wire-79 reader and names its own build',
    { timeout: 120_000 },
    async () => {
      const plain = zeroXPlain(0x0200_0900, [-0x198, -0x14c, -0x144]);
      const camera = v1Camera(plain, { version: [0, 9, 0, 2, 0, 0, 0, 0] });
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'wire79' });
      const state = await step('backup', camera, created.state, store);

      expect(state.buildId).toBe('compact-0.9.0.2');
      const ins = camera.calls.filter((c) => c.direction === 'in');
      expect(ins.some((c) => c.op === OP.GET_FEATURED_FIRMWARE_DATA)).toBe(true);
      expect(ins.some((c) => c.op === OP.GET_FEATURED_DATA)).toBe(false);
    },
  );

  it(
    'a pre-0.7 camera refuses at the version read, before any window is armed',
    { timeout: 120_000 },
    async () => {
      /* 0.5.0.2 is the STOPPED generation (doc 36.7): the refusal is the
       * doc-cited verdict, and the wire ledger shows the version read and
       * NOTHING else — no Begin, no arm, no read of any window. */
      const camera = v1Camera(syntheticPlain(), { version: [0, 5, 0, 2, 0, 0, 0, 0] });
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'pre07' });
      const error: unknown = await step('backup', camera, created.state, store).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(SeekError);
      expect((error as Error).message).toMatch(/predates the widening route/);
      expect((error as Error).message).toMatch(/turns away every way of starting the read/);
      expect((error as Error).message).toMatch(/measured on 0\.3\.0\.1/);
      expect(
        camera.calls.some((c) => c.op === OP.BEGIN_FIRMWARE_UPGRADE),
        'no window arm may be sent against the stopped generation',
      ).toBe(false);
      expect(camera.calls.filter((c) => c.direction === 'out').length).toBe(0);
    },
  );
});

/* ==================================================================== *
 * the spent-reader refusals and the two-arm double read — the 2026-10-02
 * incident's fixes: the double read draws on two descriptor lifetimes, and a
 * capture that came back from a spent reader names the power-cycle remedy
 * before anything else
 * ==================================================================== */

describe('the spent-reader refusals and the two-arm double read', () => {
  const plain = syntheticPlain();

  it('selects the mode pair per bank: the bank window and the matching plan window', () => {
    /* The pair per bank — two arms covering the same 64 KiB block. The plan's
     * row at a bank address IS the bank's row (modes 7/8/9 are both), so the
     * two mode ids come out equal for every bank; what makes the reads
     * independent is that each is its own arm, each with its own reader
     * descriptor — the firmware re-stages the descriptor at every
     * BeginFirmwareUpgrade. */
    expect(doubleReadWindows('a').map((entry) => [entry.subcmd, entry.address])).toEqual([
      [7, 0x14050000],
      [7, 0x14050000],
    ]);
    expect(doubleReadWindows('b').map((entry) => [entry.subcmd, entry.address])).toEqual([
      [8, 0x14060000],
      [8, 0x14060000],
    ]);
    expect(doubleReadWindows('r').map((entry) => [entry.subcmd, entry.address])).toEqual([
      [9, 0x14070000],
      [9, 0x14070000],
    ]);
    /* Two distinct descriptors: the bank entry is the write-capable window,
     * the plan entry is the sweep's own row. */
    const [bankEntry, planEntry] = doubleReadWindows('a');
    expect(bankEntry.note).toMatch(/write-capable/);
    expect(planEntry.note).toMatch(/protected window/);
    /* A block the plan does not cover refuses rather than guesses. */
    expect(() => planWindowAt(0x14000000)).toThrow(/names no window at 0x14000000/);
  });

  it(
    'an all-blank reader refuses in the sweep — the canary fires at slot A',
    { timeout: 120_000 },
    async () => {
      /* The whole flash is 0xFF: a spent reader serves blank at FULL length,
       * so the sweep's length check passes for every window and the step
       * would burn all 31 before the slot ladder refused. The canary refuses
       * at the fifth window instead — the boot-config block and slot A cannot
       * both read unprogrammed on a camera that is running (a blank record is
       * what makes the bootloader boot slot A, so slot A must hold the
       * running image) — with the power-cycle remedy, long before any cipher
       * talk. Measured live as run preserve-2026-10-02T22-39-43Z. */
      const flash = new Uint8Array(FLASH_SIZE).fill(0xff);
      new DataView(flash.buffer).setUint32(BOOT_CFG_OFFSET, 0xffffffff, true);
      const camera = v1Camera(plain, { flash });
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'blank' });
      const error: unknown = await step('backup', camera, created.state, store).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(SeekError);
      const message = (error as Error).message;
      expect(message.startsWith('the camera’s window reader is budgeted per boot')).toBe(true);
      expect(message).toMatch(
        /power-cycle the camera \(unplug and replug it, or use its power switch\)/,
      );
      expect(message).toMatch(/preserve --resume/);
      expect(message).toMatch(/boot-config block \(0x14010000\) and slot A \(0x14050000\)/);
      expect(message).toMatch(/both served entirely unprogrammed 0xFF fill/);
      /* The generic puzzle text stays out of this shape. */
      expect(message).not.toMatch(/holds an unknown image/);
    },
  );

  it(
    'the canary re-arms a swallowed bank-A row once and repairs it — the run completes',
    { timeout: 120_000 },
    async () => {
      /* The canary's honest exception: a genuinely blank boot-config record
       * (the fixture default) plus the measured single-arm swallow on the
       * bank-A sweep arm. The two rows co-occur blank, the re-arm serves the
       * real image, and the repaired read becomes the row — the run completes
       * instead of refusing, and the capture ladder downstream sees two
       * agreeing reads. */
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'canary-repair' });
      const shared = { arms: 0 };
      const swallowedOpener: SessionOpener = {
        open: async () => {
          await camera.open();
          return new SwallowBankRowDevice(camera, 7, shared);
        },
        close: async () => {
          await camera.close();
        },
      };
      const outcome = await runPreserveStep(
        'backup',
        swallowedOpener,
        created.state,
        store.load,
        silentReporter,
      );
      store.add(outcome);
      const capture = (await store.load(preserveCaptureFile('a')))!;
      expect([...capture.subarray(0, plain.length)]).toEqual([...plain]);
      /* The repaired row is in the assembled backup too. */
      const windows = (await store.load(PRESERVE_BACKUP_FILE))!;
      expect(windows[BANK_A_OFFSET + 5]).toBe(plain[5]);
    },
  );

  it(
    'a stale-descriptor capture (the bootloader vector) refuses with the remedy, not a cipher puzzle',
    { timeout: 120_000 },
    async () => {
      /* The 2026-10-02 incident's capture shape: a spent reader serves the
       * BOOTLOADER block's first words into the bank read — initial SP
       * 0x10018000, reset 0x14000269 — where a real bank image's own first
       * word is a different SP (0x10008000 on the real 1.3.0.0). */
      const flash = new Uint8Array(FLASH_SIZE).fill(0xff);
      const dv = new DataView(flash.buffer);
      dv.setUint32(BOOT_CFG_OFFSET, 0xffffffff, true);
      dv.setUint32(BANK_A_OFFSET, 0x10018000, true);
      dv.setUint32(BANK_A_OFFSET + 4, 0x14000269, true);
      const camera = v1Camera(plain, { flash });
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'stale' });
      const error: unknown = await step('backup', camera, created.state, store).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(SeekError);
      const message = (error as Error).message;
      expect(message.startsWith('the camera’s window reader is budgeted per boot')).toBe(true);
      expect(message).toMatch(/preserve --resume/);
      expect(message).toMatch(/0x10018000/);
      expect(message).toMatch(/stale reader descriptor/);
      expect(message).toMatch(/initial SP/);
      expect(message).not.toMatch(/holds an unknown image/);
    },
  );

  it(
    'a boot-config row served as the bootloader’s SP refuses with the remedy, not the slot table',
    { timeout: 120_000 },
    async () => {
      /* The sweep's boot-config row carries the incident's stale word,
       * cfg[0]=0x10018000, while the probe's own read of the record is a
       * written word (the probe admits the boot). The backup refuses with the
       * remedy and never presents the word as a boot-config puzzle. */
      const flash = new Uint8Array(FLASH_SIZE).fill(0xff);
      new DataView(flash.buffer).setUint32(BOOT_CFG_OFFSET, 0, true);
      flash.set(plain, BANK_A_OFFSET);
      const camera = v1Camera(plain, { flash });
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'stale-word' });
      class StaleCfgRowDevice extends SeekDevice {
        private mode = -1;
        private served = 0;
        override async armWindow(...args: Parameters<SeekDevice['armWindow']>): Promise<void> {
          this.mode = args[0].subcmd;
          this.served = 0;
          return super.armWindow(...args);
        }
        override async readArmed(
          ...args: Parameters<SeekDevice['readArmed']>
        ): ReturnType<SeekDevice['readArmed']> {
          const read = await super.readArmed(...args);
          if (this.mode !== 3 || read.data.length < 0x10000) return read;
          const data = new Uint8Array(read.data);
          new DataView(data.buffer).setUint32(0, 0x10018000, true);
          this.served += data.length;
          return { ...read, data };
        }
      }
      const opener: SessionOpener = {
        open: async () => {
          await camera.open();
          return new StaleCfgRowDevice(camera, { reporter: silentReporter });
        },
        close: async () => {
          await camera.close();
        },
      };
      const error: unknown = await runPreserveStep(
        'backup',
        opener,
        created.state,
        store.load,
        silentReporter,
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SeekError);
      const message = (error as Error).message;
      expect(message.startsWith('the camera’s window reader is budgeted per boot')).toBe(true);
      expect(message).toMatch(/initial SP/);
      expect(message).toMatch(/preserve --resume/);
      expect(message).toMatch(/no bank can be named from it/);
    },
  );

  it('a real bank capture is not mistaken for a stale descriptor: the app image’s own SP word differs', () => {
    /* The guard against false refusals: a real 1.3.0.0 bank capture starts
     * with the app's own vector (SP 0x10008000, handlers in SRAM) — the
     * same SRAM-shaped neighbourhood as the bootloader's 0x10018000, and it
     * must NOT carry the spent-reader signature. The real words come off
     * the donor J-Link dump (slot A at 0x14050000). */
    const capture = new Uint8Array(0x10000).fill(0xff);
    const dv = new DataView(capture.buffer);
    dv.setUint32(0, 0x10008000, true);
    dv.setUint32(4, 0x1008066d, true);
    dv.setUint32(0x200, 0xa1b2c3d4, true);
    expect(spentReaderSignature(capture)).toBeNull();
  });
});

/* ==================================================================== *
 * the verified-arm ladder on the boot-config read — a written record is
 * accepted as served; an unprogrammed or stale read is re-armed ONCE; the
 * re-read is used when it names a record; two agreeing unprogrammed reads
 * accept the blank verdict; garbage twice refuses with the remedy
 * ==================================================================== */

describe('the segment probe — reader-boot classification and admission', () => {
  const plain = syntheticPlain();
  const blank = (): Uint8Array => new Uint8Array(BOOT_CONFIG_BYTES).fill(0xff);
  const record = (cfg0: number): Uint8Array => {
    const b = new Uint8Array(BOOT_CONFIG_BYTES).fill(0xff);
    new DataView(b.buffer).setUint32(0, cfg0, true);
    return b;
  };
  const stale = (): Uint8Array => {
    const b = new Uint8Array(BOOT_CONFIG_BYTES).fill(0xff);
    new DataView(b.buffer).setUint32(0, 0x10018000, true);
    return b;
  };

  /** An opener whose Nth open's mode-3 probe read serves `serves[n]`
   *  (null = pass the camera's own bytes through). */
  function scriptedOpener(
    camera: FakeCamera,
    serves: readonly (Uint8Array | null)[],
  ): SessionOpener & { count: number } {
    const self = {
      count: 0,
      open: async (): Promise<SeekDevice> => {
        const serve = serves[Math.min(self.count, serves.length - 1)] ?? null;
        self.count += 1;
        await camera.open();
        return new CfgServeDevice(camera, [serve]);
      },
      close: async (): Promise<void> => {
        await camera.close();
      },
    };
    return self;
  }

  it('classifyReaderBoot sorts the three heads', () => {
    expect(classifyReaderBoot(record(0))).toBe('healthy');
    expect(classifyReaderBoot(record(2))).toBe('healthy');
    expect(classifyReaderBoot(blank())).toBe('blank');
    expect(classifyReaderBoot(stale())).toBe('blank');
    expect(classifyReaderBoot(PAGE_SHIFT_ANCHOR)).toBe('page-shifted');
  });

  it('a written record is admitted on the first boot, head in hand', async () => {
    const camera = v1Camera(plain);
    const opener = scriptedOpener(camera, [record(0)]);
    const { device, cfgHead, boots } = await openProbedSession(
      opener,
      silentReporter,
      undefined,
      'test',
    );
    expect(boots).toBe(1);
    expect(new DataView(cfgHead.buffer, cfgHead.byteOffset).getUint32(0, true)).toBe(0);
    await opener.close(device);
  });

  it('a page-shifted boot is rebooted by command and the next boot admitted', async () => {
    const camera = v1Camera(plain);
    const opener = scriptedOpener(camera, [PAGE_SHIFT_ANCHOR, record(1)]);
    const { device, cfgHead, boots } = await openProbedSession(
      opener,
      silentReporter,
      undefined,
      'test',
    );
    expect(boots).toBe(2);
    expect(new DataView(cfgHead.buffer, cfgHead.byteOffset).getUint32(0, true)).toBe(1);
    await opener.close(device);
  });

  it('two blank boots proceed as a genuinely blank record; garbage forever refuses', async () => {
    /* Blank on the first two boots: the blank-record camera proceeds. */
    const camera = v1Camera(plain);
    const opener = scriptedOpener(camera, [blank(), blank()]);
    const { device, cfgHead } = await openProbedSession(opener, silentReporter, undefined, 'test');
    expect(cfgHead.every((b) => b === 0xff)).toBe(true);
    await opener.close(device);

    /* Stale garbage on every boot: refused with the power-cycle remedy. */
    const camera2 = v1Camera(plain);
    const opener2 = scriptedOpener(camera2, [stale()]);
    const error: unknown = await openProbedSession(
      opener2,
      silentReporter,
      undefined,
      'test',
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SeekError);
    expect((error as Error).message).toMatch(/reader probe failed on 4 consecutive boots/);
    expect((error as Error).message).toMatch(/power-cycle the camera/);
    expect(opener2.count).toBe(4);
  });
});

/* ==================================================================== *
 * A reboot the host refused is said, not taken for a reboot
 *
 * On the camera's e2e guard a reset outside an allowed window is refused
 * before it leaves the page (a WebUSB SecurityError). `resetDevice` used to
 * report that as 'dropped', the usual answer to a reset that WORKED, so the
 * step logged "sent — no reply" and carried on as if the camera had rebooted.
 * ==================================================================== */

describe('a reset the host refused', () => {
  const plain = syntheticPlain();
  const refusal = (): SeekError =>
    new SeekError('usb/transfer-failed', 'ResetDevice failed: refused', {
      cause: new DOMException(
        'e2e write guard: ResetDevice outside Preserve step 02',
        'SecurityError',
      ),
    });

  /** A device whose reset the host refuses; everything else is the camera's. */
  class RefusedResetDevice extends CfgServeDevice {
    override async rpcOut(op: number, payload: Uint8Array, timeoutMs?: number): Promise<void> {
      if (op === RESET_OP) throw refusal();
      return super.rpcOut(op, payload, timeoutMs);
    }
  }

  it("is 'refused', and a reset the wire dropped is still 'dropped'", async () => {
    const camera = v1Camera(plain);
    await camera.open();
    const refused = new RefusedResetDevice(camera, [null]);
    expect(await resetDevice(refused)).toBe('refused');
    /* The camera did not restart, so the opener has no departure to wait for. */
    expect(refused.restartSent).toBe(false);
    class DroppedResetDevice extends CfgServeDevice {
      override async rpcOut(op: number, payload: Uint8Array, timeoutMs?: number): Promise<void> {
        if (op === RESET_OP) throw new SeekError('usb/transfer-failed', 'the device went away');
        return super.rpcOut(op, payload, timeoutMs);
      }
    }
    const dropped = new DroppedResetDevice(camera, [null]);
    expect(await resetDevice(dropped)).toBe('dropped');
    /* The usual answer to a reset that worked: the session is marked. */
    expect(dropped.restartSent).toBe(true);
  });

  it('the reader probe says the camera was not rebooted', async () => {
    const camera = v1Camera(plain);
    const reporter = collectingReporter();
    const blank = new Uint8Array(BOOT_CONFIG_BYTES).fill(0xff);
    const opener: SessionOpener = {
      open: async (): Promise<SeekDevice> => {
        await camera.open();
        return new RefusedResetDevice(camera, [blank]);
      },
      close: async (): Promise<void> => {
        await camera.close();
      },
    };
    const { device } = await openProbedSession(opener, reporter, undefined, 'test');
    await opener.close(device);
    const warnings = reporter.events
      .filter((e) => e.type === 'log' && e.level === 'warn')
      .map((e) => (e.type === 'log' ? e.message : ''));
    expect(
      warnings.some((line) => /REFUSED by the host .* the camera was not rebooted/.test(line)),
    ).toBe(true);
  });

  /** An opener whose every boot serves `head` to the probe, on `Device`. */
  const openerOf = (
    camera: FakeCamera,
    Device: new (camera: FakeCamera, serves: readonly (Uint8Array | null)[]) => CfgServeDevice,
    head: Uint8Array | null,
  ): SessionOpener => ({
    open: async (): Promise<SeekDevice> => {
      await camera.open();
      return new Device(camera, [head]);
    },
    close: async (): Promise<void> => {
      await camera.close();
    },
  });

  it('a probe that fails on every boot while its reboots are refused is not a spent reader', async () => {
    /* Stale garbage (the bootloader's SRAM word), as in the segment probe's tests. */
    const stale = new Uint8Array(BOOT_CONFIG_BYTES).fill(0xff);
    new DataView(stale.buffer).setUint32(0, 0x10018000, true);
    const error: unknown = await openProbedSession(
      openerOf(v1Camera(plain), RefusedResetDevice, stale),
      silentReporter,
      undefined,
      'the commit session',
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SeekError);
    expect((error as SeekError).code).toBe('pipeline/refused');
    const message = (error as Error).message;
    expect(message).toMatch(/failed on 4 consecutive boots, and the host REFUSED the reboot/);
    expect(message).toMatch(/not a spent reader, and a power cycle will not fix it/);
    /* The web's power-cycle hint keys on this phrase; it must not fire. */
    expect(message).not.toMatch(/power-cycle the camera|budgeted per boot/);
  });

  it('a reader probe the host refuses is said as refused, not stalled', async () => {
    /* The e2e guard of a fresh window refusing BeginFirmwareUpgrade before it
     * has seen a version (TESTING.md sec. 40): the reboots themselves go out. */
    class RefusedProbeDevice extends CfgServeDevice {
      override async armWindow(...args: Parameters<SeekDevice['armWindow']>): Promise<void> {
        if (args[0].subcmd === 3) {
          throw new SeekError('device/window', 'BeginFirmwareUpgrade(0x3) failed: refused', {
            cause: new DOMException(
              'e2e write guard: BeginFirmwareUpgrade before the camera reported its version',
              'SecurityError',
            ),
          });
        }
        return super.armWindow(...args);
      }
    }
    const reporter = collectingReporter();
    const error: unknown = await openProbedSession(
      openerOf(v1Camera(plain), RefusedProbeDevice, null),
      reporter,
      undefined,
      'the commit session',
    ).catch((e: unknown) => e);
    const warnings = reporter.events
      .filter((e) => e.type === 'log' && e.level === 'warn')
      .map((e) => (e.type === 'log' ? e.message : ''));
    expect(warnings).toHaveLength(4);
    for (const line of warnings) expect(line).toMatch(/first read was REFUSED by the host/);
    expect((error as Error).message).toMatch(/the host REFUSED the reader probe before it left/);
    expect((error as Error).message).not.toMatch(/power-cycle the camera/);
  });
});

describe('describeStepGate — every prerequisite refusal', () => {
  const plain = syntheticPlain();

  /** A state advanced by actually RUNNING the named steps against a fresh
   *  camera, artifacts filed into the returned store. */
  async function stateThrough(
    steps: readonly PreserveStepId[],
  ): Promise<{ state: PreserveRunState; store: ReturnType<typeof memoryStore> }> {
    const camera = v1Camera(plain);
    const store = memoryStore();
    let state = await createPreserveRun({ runId: 'gates' }).then((r) => r.state);
    for (const id of steps) state = await step(id, camera, state, store);
    return { state, store };
  }

  it(
    'patch refuses before the backup — the run dumps the regions first',
    { timeout: 120_000 },
    async () => {
      const { state } = await createPreserveRun({ runId: 'gates' });
      const refusal = await describeStepGate('patch', state, never);
      expect(refusal).toMatch(/patch runs after the backup/);
      expect(refusal).toMatch(/the only.*copy of this camera/);
    },
  );

  it(
    'commit refuses without the patch record, and without the backup files',
    { timeout: 120_000 },
    async () => {
      const { state: afterBackup, store } = await stateThrough(['backup']);
      expect(await describeStepGate('commit', afterBackup, store.load)).toMatch(
        /commit runs after the patch step/,
      );

      const withPatch: PreserveRunState = {
        ...afterBackup,
        nextStep: 'commit',
        banks: {
          ...afterBackup.banks!,
          a: { ...afterBackup.banks!.a, patch: patchSummaryOf({ stagedLength: plain.length }) },
        },
        steps: { ...afterBackup.steps, patch: { status: 'done', notes: 'patch built' } },
      };
      expect(await describeStepGate('commit', withPatch, store.load)).toBeNull();
      /* A recorded patch step with no patch for a chosen bank refuses. */
      const unpatched: PreserveRunState = {
        ...withPatch,
        banks: { ...withPatch.banks!, a: withoutPatch(withPatch.banks!.a) },
      };
      expect(await describeStepGate('commit', unpatched, store.load)).toMatch(
        /needs the patch of slot A/,
      );
      /* No chosen banks: the commit says why the choice did not resolve. */
      const unchosen: PreserveRunState = { ...withPatch };
      delete unchosen.targets;
      expect(await describeStepGate('commit', unchosen, store.load)).toMatch(
        /no banks are chosen for this run/,
      );
      /* The same state against an EMPTY run directory: the commit's restore
       * source is gone, so it refuses with the file names. */
      expect(await describeStepGate('commit', withPatch, never)).toMatch(
        /commit requires the backup files .* missing: .*preserve_backup_windows\.bin/,
      );
    },
  );

  it('drain refuses before a completed commit', { timeout: 120_000 }, async () => {
    const { state } = await stateThrough(['backup', 'patch']);
    /* Rewind the commit, as a crash before its checkpoint would leave it. */
    const rewound: PreserveRunState = { ...state };
    delete rewound.steps.commit;
    expect(await describeStepGate('drain', rewound, never)).toMatch(/no completed commit/);
  });

  it(
    'restore refuses before a completed commit, and without the patch summary',
    { timeout: 120_000 },
    async () => {
      const { state: throughPatch } = await stateThrough(['backup', 'patch']);
      expect(await describeStepGate('restore', throughPatch, never)).toMatch(
        /nothing it can be reverting/,
      );

      const { state: throughCommit, store } = await stateThrough(['backup', 'patch', 'commit']);
      const noSummary: PreserveRunState = {
        ...throughCommit,
        banks: {
          ...throughCommit.banks!,
          a: withoutPatch(throughCommit.banks!.a),
        },
      };
      expect(await describeStepGate('restore', noSummary, store.load)).toMatch(/patch summary/);
      expect(await describeStepGate('restore', throughCommit, store.load)).toBeNull();
    },
  );

  it(
    'a cipher-family restore refuses without the derived plaintext artifact',
    { timeout: 120_000 },
    async () => {
      const { state: throughCommit, store } = await stateThrough(['backup', 'patch', 'commit']);
      const cipher: PreserveRunState = {
        ...throughCommit,
        stagedForm: 'xor-ks0',
        buildStorage: 'compact-2016',
      };
      const withoutPlain: PreserveRunState = { ...cipher };
      expect(await describeStepGate('restore', cipher, store.load)).toBeNull();
      /* The artifacts' names are in the refusal. */
      expect(await describeStepGate('restore', withoutPlain, never)).toMatch(
        /preserve_bank_a_capture\.bin, preserve_bank_a_plain\.bin/,
      );
    },
  );

  it(
    'verify refuses before a completed restore, and without the backup file',
    { timeout: 120_000 },
    async () => {
      const { state: throughCommit, store } = await stateThrough(['backup', 'patch', 'commit']);
      expect(await describeStepGate('verify', throughCommit, never)).toMatch(
        /no completed restore/,
      );

      const restored: PreserveRunState = {
        ...throughCommit,
        nextStep: 'verify',
        steps: { ...throughCommit.steps, restore: { status: 'done', notes: 'restored' } },
      };
      expect(await describeStepGate('verify', restored, never)).toMatch(
        /verify needs preserve_backup_windows\.bin/,
      );
      expect(await describeStepGate('verify', restored, store.load)).toBeNull();
    },
  );

  it(
    'a done step refuses; so does any step on a run that is done',
    { timeout: 120_000 },
    async () => {
      const { state: afterBackup, store } = await stateThrough(['backup']);
      expect(await describeStepGate('backup', afterBackup, store.load)).toMatch(
        /backup is already done/,
      );
      const jumped: PreserveRunState = { ...afterBackup, nextStep: 'drain' };
      expect(await describeStepGate('backup', jumped, store.load)).toMatch(
        /backup is already done/,
      );

      const done: PreserveRunState = { ...afterBackup, nextStep: 'done' };
      for (const step of PRESERVE_STEP_IDS) {
        expect(await describeStepGate(step, done, store.load)).toMatch(/this run is done/);
      }
    },
  );

  it(
    'allowJump relaxes only the ordering gates past the commit — never the file gates',
    { timeout: 120_000 },
    async () => {
      const { state: throughPatch, store } = await stateThrough(['backup', 'patch']);
      /* Without the override: drain/restore/verify refuse on the missing commit. */
      for (const step of ['drain', 'restore', 'verify'] as const) {
        expect(await describeStepGate(step, throughPatch, never)).toMatch(
          /no completed (commit|restore)/,
        );
      }
      /* With the explicit jump override: the ordering gates open... */
      for (const step of ['drain', 'restore', 'verify'] as const) {
        expect(
          await describeStepGate(step, throughPatch, store.load, { allowJump: true }),
        ).toBeNull();
      }
      /* ...but the FILE gates stay absolute — a jump cannot fabricate a
       * restore source. */
      for (const step of ['drain', 'restore'] as const) {
        const refusal = await describeStepGate(step, throughPatch, never, { allowJump: true });
        expect(refusal).toMatch(/preserve_bank_a_capture\.bin/);
      }
      expect(await describeStepGate('verify', throughPatch, never, { allowJump: true })).toMatch(
        /verify needs preserve_backup_windows\.bin/,
      );
      /* The commit step's own gates never relax: throughPatch HAS the patch
       * record, so the gate proceeds to the file check — and even under a jump
       * the missing backup files refuse the write. */
      expect(await describeStepGate('commit', throughPatch, never, { allowJump: true })).toMatch(
        /commit requires the backup files .* missing/,
      );
      /* And a completed step still refuses under a jump. */
      const { state: throughCommit, store: store2 } = await stateThrough([
        'backup',
        'patch',
        'commit',
      ]);
      expect(
        await describeStepGate('commit', throughCommit, store2.load, { allowJump: true }),
      ).toMatch(/commit is already done/);
    },
  );

  it(
    'a failed step does not block its own re-run — past the power-cycle ack for backup',
    { timeout: 120_000 },
    async () => {
      const { state } = await createPreserveRun({ runId: 'gates' });
      const failed = recordStepFailure(state, 'backup', new Error('the camera came unplugged'));
      expect(failed.steps.backup?.status).toBe('failed');
      expect(failed.steps.backup?.error).toBe('the camera came unplugged');
      /* The retry gate: a failed backup names the power cycle and the honest
       * limit of the acknowledgement — core cannot observe one. */
      const refusal = await describeStepGate('backup', failed, never);
      expect(refusal).toMatch(/must be POWER-CYCLED/);
      expect(refusal).toMatch(
        /Power-cycle the camera \(unplug and replug it, or use its power switch\)/,
      );
      expect(refusal).toMatch(/confirm the power cycle when asked: the run cannot see it happen/);
      /* Core's text names neither front end (TESTING.md 42.105). */
      expect(refusal).not.toMatch(/the CLI|--yes|preserve --resume/);
      expect(refusal).toMatch(/the camera came unplugged/);
      /* The acknowledgement opens it. */
      expect(await describeStepGate('backup', failed, never, { powerCycled: true })).toBeNull();
    },
  );

  it(
    'the power-cycle gate applies only to a failed backup — never to a fresh run or another step',
    { timeout: 120_000 },
    async () => {
      const { state } = await createPreserveRun({ runId: 'gates' });
      /* A fresh run: no backup record, no gate. */
      expect(await describeStepGate('backup', state, never)).toBeNull();
      /* A failure of another step carries no power-cycle record and does not
       * gate the backup shape. */
      const failedPatch = recordStepFailure(state, 'patch', new Error('no plaintext'));
      expect(failedPatch.steps.patch?.powerCycleRequired).toBeUndefined();
      const failedRestore = recordStepFailure(state, 'restore', new Error('stalled'));
      expect(failedRestore.steps.restore?.powerCycleRequired).toBeUndefined();
      /* A failed backup whose record predates the field (an old run directory)
       * does not gate either — the gate reads the recorded field, not the
       * status alone. */
      const legacy: PreserveRunState = {
        ...state,
        steps: { ...state.steps, backup: { status: 'failed', error: 'old failure' } },
      };
      expect(await describeStepGate('backup', legacy, never)).toBeNull();
    },
  );
});

/* ==================================================================== *
 * the steps themselves, against the fake camera
 * ==================================================================== */

describe('runPreserveStep — the recovery behaviours', () => {
  const plain = syntheticPlain();
  /* The thirteen bytes: the five instruction sites plus the rebalance word at
   * 0x238 (all four of its bytes move on this image). */
  const patchRanges: readonly [number, number][] = [
    ...V1_2014_PATCH_SITES.map((s) => [s.offset, s.offset + s.before.length] as [number, number]),
    [REBALANCE_WORD_OFFSET, REBALANCE_WORD_OFFSET + 4] as [number, number],
  ];
  const inPatch = (i: number): boolean => patchRanges.some(([start, end]) => i >= start && i < end);

  it(
    'backup produces the assembled windows, the capture, and the dump archive',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'steps' });
      const state = await step('backup', camera, created.state, store);

      expect(state.nextStep).toBe('patch');
      expect(state.anchor).toBe('a');
      expect(state.boot?.word).toBe(0xffffffff);
      expect(state.steps.backup?.status).toBe('done');
      expect(state.steps.backup?.notes).toMatch(/31 windows/);
      expect(state.steps.backup?.notes).toMatch(/dump archive/);

      /* The checkpoint files, loadable through the store the test keeps. */
      const windows = await store.load(PRESERVE_BACKUP_FILE);
      expect(windows?.length).toBe(FLASH_SIZE);
      const capture = await store.load(preserveCaptureFile('a'));
      expect(capture?.length).toBe(0x10000);
      /* The capture IS the factory plaintext (the 2014 banks hold the image). */
      expect([...(capture?.subarray(0, plain.length) ?? [])]).toEqual([...plain]);
      /* The archive came along: manifest, README, and a source sha that names
       * the assembled backup. */
      const manifestBytes = await store.load('manifest.json');
      expect(manifestBytes).not.toBeNull();
      expect(await store.load('README.md')).not.toBeNull();
      const manifest = JSON.parse(new TextDecoder().decode(manifestBytes!)) as {
        source: { sha256: string };
      };
      expect(manifest.source.sha256).toBe(await sha256hex(windows!));
      /* The assembled backup carries the reachable windows and 0xFF past them. */
      expect(windows![BANK_A_OFFSET + 5]).toBe(plain[5]);
      expect(windows![0x200000]).toBe(0xff);
    },
  );

  it(
    'patch records the summary; the staged chunk count comes from the derived image',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'steps' });
      const afterBackup = await step('backup', camera, created.state, store);
      const afterPatch = await step('patch', camera, afterBackup, store);

      expect(afterPatch.nextStep).toBe('commit');
      const summary = afterPatch.banks?.a.patch;
      expect(summary?.stagedLength).toBe(plain.length);
      expect(summary?.diffCount).toBe(13);
      expect(summary?.chunkCount).toBe(Math.ceil(plain.length / 64));
      /* An erased bank gets no patch. */
      expect(afterPatch.banks?.b.patch).toBeUndefined();
      const patched = await store.load(preservePatchedFile('a'));
      expect(patched?.length).toBe(plain.length);
      /* Exactly the thirteen enumerated bytes differ. */
      let diffs = 0;
      for (let i = 0; i < plain.length; i++) {
        if (plain[i] !== patched?.[i]) {
          expect(inPatch(i)).toBe(true);
          diffs++;
        }
      }
      expect(diffs).toBe(13);
    },
  );

  it(
    'patch refuses when the run directory lost the derived plaintext',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'lost-plain' });
      const afterBackup = await step('backup', camera, created.state, store);
      /* The derived artifact vanishes from the run directory. */
      const empty: PreserveArtifactLoader = (name) =>
        name === preservePlainFile('a') ? Promise.resolve(null) : store.load(name);
      const error: unknown = await runPreserveStep(
        'patch',
        fakeOpener(camera),
        afterBackup,
        empty,
        silentReporter,
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SeekError);
      expect((error as Error).message).toMatch(/preserve_bank_a_plain\.bin/);
      expect((error as Error).message).toMatch(/which the backup step writes/);
    },
  );

  it(
    'commit moves nextStep to drain and writes exactly the patch into the bank',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'steps' });
      let state = await step('backup', camera, created.state, store);
      state = await step('patch', camera, state, store);
      state = await step('commit', camera, state, store);

      expect(state.nextStep).toBe('drain');
      expect(state.steps.commit?.status).toBe('done');
      expect(state.steps.commit?.notes).toMatch(/no reset sent in this session/);
      /* The camera's bank now holds the patched plaintext (no cipher). */
      const bank = camera.flash.subarray(BANK_A_OFFSET, BANK_A_OFFSET + plain.length);
      let diffs = 0;
      for (let i = 0; i < plain.length; i++) {
        if (bank[i] !== plain[i]) {
          expect(inPatch(i)).toBe(true);
          diffs++;
        }
      }
      expect(diffs).toBe(13);
    },
  );

  it(
    'commit refuses — with "resume at drain" — when the bank already holds the patch',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'steps' });
      let state = await step('backup', camera, created.state, store);
      state = await step('patch', camera, state, store);
      state = await step('commit', camera, state, store);
      /* The crash case: the checkpoint says commit is pending, but the bank
       * says it landed. Rewind the state and re-offer the commit. */
      const rewound: PreserveRunState = { ...state, nextStep: 'commit' };
      delete rewound.steps.commit;
      await expect(
        runPreserveStep('commit', fakeOpener(camera), rewound, store.load, silentReporter),
      ).rejects.toThrow(/already holds the patched bytes .* Resume at the drain/);
    },
  );

  it(
    'a completed commit refuses a re-run, on the state level too',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'steps' });
      let state = await step('backup', camera, created.state, store);
      state = await step('patch', camera, state, store);
      state = await step('commit', camera, state, store);
      await expect(
        runPreserveStep('commit', fakeOpener(camera), state, store.load, silentReporter),
      ).rejects.toThrow(/commit is already done/);
    },
  );

  it(
    'an abort mid-step throws CancelledError and leaves the state untouched',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'abort' });
      const controller = new AbortController();
      /* Abort out of the reporter, deterministically: the fifth window's
       * progress event fires the signal, and the next loop check throws. */
      const aborting: Reporter = {
        log: () => undefined,
        artifact: () => undefined,
        progress: (done) => {
          if (done >= 5) controller.abort();
        },
      };
      await expect(
        runPreserveStep(
          'backup',
          fakeOpener(camera),
          created.state,
          store.load,
          aborting,
          controller.signal,
        ),
      ).rejects.toBeInstanceOf(CancelledError);
      /* The caller's state was never touched: the previous checkpoint stands. */
      expect(created.state.steps).toEqual({});
      expect(created.state.nextStep).toBe('backup');
      /* And the step re-runs clean on a fresh signal. */
      const state = await step('backup', camera, created.state, store);
      expect(state.steps.backup?.status).toBe('done');
    },
  );

  it(
    'restore marks itself done without writing when the bank already holds the original',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'steps' });
      let state = created.state;
      for (const id of ['backup', 'patch', 'commit', 'drain'] as const) {
        state = await step(id, camera, state, store);
      }
      expect(state.nextStep).toBe('restore');

      /* The crash-after-restore case: the bank already holds the original. */
      const capture = (await store.load(preserveCaptureFile('a')))!;
      camera.flash.set(capture.subarray(0, plain.length), BANK_A_OFFSET);
      const outcome = await step('restore', camera, state, store);
      expect(outcome.steps.restore?.status).toBe('done');
      expect(outcome.steps.restore?.notes).toMatch(/slot A: already held its original content/);
      expect(outcome.steps.restore?.notes).toMatch(/nothing staged, no reset sent/);
    },
  );

  it(
    'a restore whose first read stalls after the drain names the power-cycle remedy',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'stall' });
      let state = created.state;
      for (const id of ['backup', 'patch', 'commit', 'drain'] as const) {
        state = await step(id, camera, state, store);
      }
      /* The hardware shape (TESTING.md secs. 23.3, 28.4): the drain's asks
       * spent the reader's arm budget, the version read still answers, and the
       * boot-config read — the restore's first wire-79 — stalls on every
       * retry. The error must carry the remedy a person at the camera needs. */
      const stallingOpener: SessionOpener = {
        open: async () => {
          await camera.open();
          return new StalledWire79Device(camera, { reporter: silentReporter });
        },
        close: async () => {
          await camera.close();
        },
      };
      const error: unknown = await runPreserveStep(
        'restore',
        stallingOpener,
        state,
        store.load,
        silentReporter,
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SeekError);
      expect((error as Error).message).toMatch(/stalled/);
      expect((error as Error).message).toMatch(/power-cycle the camera/i);
      expect((error as Error).message).toMatch(/preserve --resume/);
      /* And the caller can checkpoint it: the step is recorded failed, and the
       * run stays at restore for the re-run after the power cycle. */
      const failed = recordStepFailure(state, 'restore', error);
      expect(failed.steps.restore?.status).toBe('failed');
      expect(failed.nextStep).toBe('restore');
      expect(failed.steps.restore?.error).toMatch(/preserve --resume/);
    },
  );

  it(
    'the whole run lands: delivered == the as-booted part, verify 0 diffs, nextStep done',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const asBooted = new Uint8Array(camera.flash);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'full' });
      let state = created.state;
      for (const id of PRESERVE_STEP_IDS) {
        state = await step(id, camera, state, store);
      }
      expect(state.nextStep).toBe('done');
      expect(state.verify).toEqual({ diffBytes: 0, windowsRead: 31, badWindows: [] });
      /* The verify's re-read is kept, laid out like the backup — and on a
       * restored part it IS the backup, byte for byte. */
      const reread = await store.load(PRESERVE_VERIFY_FILE);
      const backupImage = await store.load(PRESERVE_BACKUP_FILE);
      expect(reread?.length).toBe(FLASH_SIZE);
      expect(await sha256hex(reread!)).toBe(await sha256hex(backupImage!));
      expect(state.steps.verify?.artifactShas?.[PRESERVE_VERIFY_FILE]).toBe(
        await sha256hex(reread!),
      );

      /* The delivered dump is the camera's ORIGINAL flash content. */
      const delivered = await store.load(PRESERVE_DUMP_ORIGINAL_FILE);
      expect(await sha256hex(delivered!)).toBe(await sha256hex(asBooted));
      /* The raw post-write dump differs exactly at the bank's patch bytes. */
      const raw = await store.load(PRESERVE_DUMP_PATCHED_FILE);
      let rawDiffs = 0;
      for (let i = 0; i < FLASH_SIZE; i++) {
        if (raw![i] !== asBooted[i]) {
          expect(
            i >= BANK_A_OFFSET && i < BANK_A_OFFSET + plain.length && inPatch(i - BANK_A_OFFSET),
          ).toBe(true);
          rawDiffs++;
        }
      }
      expect(rawDiffs).toBe(13);
      /* And the part was restored: the camera's flash is the as-booted image. */
      expect(await sha256hex(camera.flash)).toBe(await sha256hex(asBooted));
    },
  );

  it(
    'verify refuses when the part re-reads different, and the failure records',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'verify-fail' });
      let state = created.state;
      for (const id of ['backup', 'patch', 'commit', 'drain', 'restore'] as const) {
        state = await step(id, camera, state, store);
      }
      /* Corrupt one byte under the backup, then verify. */
      const corruptAt = BANK_A_OFFSET + 123;
      camera.flash[corruptAt] = (camera.flash[corruptAt] ?? 0) ^ 0xff;
      const error = await runPreserveStep(
        'verify',
        fakeOpener(camera),
        state,
        store.load,
        silentReporter,
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toMatch(/1 differing byte over/);
      expect((error as Error).message).toMatch(/in slot A 0x14050000/);
      /* The caller checkpoints the failure; the state it keeps is unchanged. */
      const failed = recordStepFailure(state, 'verify', error);
      expect(failed.steps.verify?.status).toBe('failed');
      expect(failed.nextStep).toBe('verify');
      /* The backup file itself still matches its recorded sha. */
      const windows = await store.load(PRESERVE_BACKUP_FILE);
      expect(await sha256hex(windows!)).toBe(
        state.steps.backup?.artifactShas?.[PRESERVE_BACKUP_FILE],
      );
    },
  );

  it(
    'the verify reference rebuilt from the assembled backup matches, window for window',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'assemble' });
      const state = await step('backup', camera, created.state, store);
      const windows = (await store.load(PRESERVE_BACKUP_FILE))!;
      const rebuilt = backupResultFromImage(windows);
      expect(rebuilt.windows.length).toBe(31);
      for (const entry of rebuilt.windows) {
        const at = entry.address - FLASH_BASE;
        expect(windows.subarray(at, at + 0x10000)).toEqual(entry.bytes);
      }
      expect(state.steps.backup?.artifactShas?.[PRESERVE_BACKUP_FILE]).toBe(
        await sha256hex(windows),
      );
    },
  );
});

/* ==================================================================== *
 * the 0.x line's drain plumbing: the mode-2 hazard ordering, the 0.7.0.7
 * rotation base, and the unrotation algebra
 * ==================================================================== */

describe('the mode-2 hazard ordering, in the drain gate', () => {
  /** A state advanced to the post-commit shape the drain gate reads, with a
   *  recorded patch summary that carries or lacks the hazard site. */
  const hazardState = (sites: readonly number[]): PreserveRunState =>
    handRunState({
      runId: 'hazard',
      expectedVersion: '0.8.0.0',
      buildId: 'compact-0.8.0.0',
      capability: {
        wholePart: true,
        losslessReadUnit: 64,
        modeTwoHazardSites: [0x3ce4],
        note: 'the factory mode 2 arms *(0x14000000) — the nop site must be committed first',
      },
      banks: {
        a: bankRecordOf('a', {
          buildId: 'compact-0.8.0.0',
          patch: patchSummaryOf({
            sites: sites.map((offset) => ({
              name: 'site',
              offset,
              before: [0x1b, 0x68],
              after: [0x00, 0xbf],
            })),
            rebalanceWord: 0x30000b5b,
            diffCount: 12,
          }),
        }),
        b: handRunState().banks!.b,
        r: handRunState().banks!.r,
      },
    });

  it('refuses a run whose recorded patch lacks the nop site, before any mode-2 arm', async () => {
    const refusal = await describeStepGate('drain', hazardState([0x3d64]), never);
    expect(refusal).toMatch(/the drain step refuses on [^:]+: starting the whole-flash read/);
    expect(refusal).toMatch(/crashes the camera/);
    expect(refusal).toMatch(/0x00003CE4/);
    expect(refusal).toMatch(/run the patch step/);
    /* The other write steps are not mode-2 arms; they keep their ordinary
     * refusals, not this one. */
    for (const step of ['commit', 'restore'] as const) {
      const other = await describeStepGate(step, hazardState([0x3d64]), never);
      expect(other ?? '').not.toMatch(/crashes the camera/);
    }
  });

  it('lets the drain through once the patch summary carries the nop site', async () => {
    const refusal = await describeStepGate('drain', hazardState([0x3d64, 0x3ce4]), never);
    expect(refusal ?? '').not.toMatch(/crashes the camera/);
  });
});

describe('the 0.7.0.7 rotation — the base from the bank the start entered, and the algebra', () => {
  it('the walk serves the A/B slot the entered bank is not; recovery refuses', () => {
    expect(rotatedDrainBase('a')).toBe(0x14060000);
    expect(rotatedDrainBase('b')).toBe(0x14050000);
    expect(() => rotatedDrainBase('r')).toThrow(/never measured from a recovery start/);
    expect(() => rotatedDrainBase('r')).toThrow(/where the rotated read begins is not known/);
  });

  it('unrotateDump folds the served bytes back to part layout order', { timeout: 120_000 }, () => {
    /* A deterministic 4 MiB part, served from base 0x14060000: served[i] ==
     * part[(0x60000 + i) % SIZE] — the NOR alias decode the doc measured.
     * The whole-part compares run as loops: 4M-element spreads are heavy
     * enough to starve under the full suite's parallel load. */
    const part = new Uint8Array(FLASH_SIZE);
    let s = 0x2b3c4d5e;
    for (let i = 0; i < part.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      part[i] = s & 0xff;
    }
    const base = 0x14060000;
    const served = new Uint8Array(FLASH_SIZE);
    for (let i = 0; i < served.length; i++) {
      served[i] = part[(i + (base - FLASH_BASE)) % FLASH_SIZE] ?? 0;
    }
    const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
      }
      return true;
    };
    const layout = unrotateDump(served, base);
    expect(sameBytes(layout, part), 'unrotated == the part in layout order').toBe(true);
    /* The measured donor case, at the seam: layout byte 0 is served byte
     * 0x60000, and the wrap hands the part's head back at the end. */
    expect(layout[0]).toBe(served[0x60000]);
    expect(layout[FLASH_SIZE - 1]).toBe(served[0x5ffff]);
    /* Identity when the base is the part base. */
    expect(sameBytes(unrotateDump(part, FLASH_BASE), part)).toBe(true);
    /* A non-slot-aligned base refuses. */
    expect(() => unrotateDump(served, FLASH_BASE + 0x123)).toThrow(/slot-aligned/);
  });
});

/* ==================================================================== *
 * Compact PRO 1.0.3.0 with the board patch: the fake bench camera
 * (TESTING.md sec. 38)
 *
 * The bench part's shape: the boot-config block ERASED (every native 2016
 * dump has no record), the device-identity block at 0x14020000, and banks
 * A/B/R holding the factory 1.0.3.0 image with the Compact board patch, under
 * the at-rest device stream. The fake's commit is the 2016 app's: decrypt
 * the stage with key block 0, accept a word sum of 0, store under block 1.
 * ==================================================================== */

/** Counts the ResetDevice transfers a run sent. */
function resetsSent(camera: FakeCamera): number {
  return camera.calls.filter((call) => call.direction === 'out' && call.op === RESET_OP).length;
}

/** A device whose ResetDevice the HOST refuses before it leaves (the e2e
 *  write guard's SecurityError); everything else is the camera's. */
class HostRefusesResetDevice extends SeekDevice {
  override async rpcOut(op: number, payload: Uint8Array, timeoutMs?: number): Promise<void> {
    if (op === RESET_OP) {
      throw new SeekError('usb/transfer-failed', 'ResetDevice failed: refused', {
        cause: new DOMException('e2e write guard: ResetDevice refused', 'SecurityError'),
      });
    }
    return super.rpcOut(op, payload, timeoutMs);
  }
}

function refusingOpener(camera: FakeCamera): SessionOpener {
  return {
    open: async () => {
      await camera.open();
      return new HostRefusesResetDevice(camera, { reporter: silentReporter });
    },
    close: async () => {
      await camera.close();
    },
  };
}

/** The 2016 slot decrypted: the at-rest device stream off the header window. */
function decryptBank(bank: Uint8Array, length: number): Uint8Array {
  return xorWindowVerbatim(
    bank.subarray(0, length),
    keystream(keyWordsOf(KEY_CP103.block1), length >> 2),
  );
}

describe('Compact PRO 1.0.3.0 with the board patch — the fake bench camera', () => {
  it('the probe: an erased record is admitted on the boot that serves the device block, with no reboot', async () => {
    const camera = cp1030Camera();
    const reporter = collectingReporter();
    const { cfgHead, boots, admission } = await openProbedSession(
      fakeOpener(camera),
      reporter,
      undefined,
      'test',
    );
    expect(boots).toBe(1);
    expect(cfgHead.every((b) => b === 0xff)).toBe(true);
    expect(resetsSent(camera)).toBe(0);
    /* the check armed the plan's mode-4 window, the device-identity block */
    expect(camera.arms).toEqual([3, 4]);
    /* The admission's words go to the run file's notes, not the log: a sweep says it once
     * (TESTING.md 42.101). */
    expect(admission).toMatch(/device-identity block .* admitted, no reboot/);
    const lines = reporter.events.map((e) => (e.type === 'log' ? e.message : ''));
    expect(lines.some((line) => line.includes('admitted, no reboot'))).toBe(false);
    await camera.close();
  });

  it('the probe: an erased record with NO device block keeps the two-boot rule', async () => {
    const flash = cp1030Flash();
    flash.fill(0xff, 0x20000, 0x30000);
    const camera = cp1030Camera(flash);
    const { boots } = await openProbedSession(
      fakeOpener(camera),
      silentReporter,
      undefined,
      'test',
    );
    expect(boots).toBe(2);
    expect(resetsSent(camera)).toBe(1);
    await camera.close();
  });

  it('the probe: the 2016 device block served where the record should be is a page-shifted boot', () => {
    /* This camera's block 0x14020000: the reference anchor's header word, its
     * own serial. The exact 28-byte anchor read it as a written record. */
    expect(isPageShiftedHead(DEVICE_BLOCK_HEAD)).toBe(true);
    expect(classifyReaderBoot(DEVICE_BLOCK_HEAD)).toBe('page-shifted');
    const zeroFlag = Uint8Array.from(DEVICE_BLOCK_HEAD);
    zeroFlag[0] = 0x00;
    expect(classifyReaderBoot(zeroFlag)).toBe('page-shifted');
    /* a record naming a slot is never mistaken for it */
    const record = new Uint8Array(BOOT_CONFIG_BYTES).fill(0xff);
    new DataView(record.buffer).setUint32(0, 1, true);
    expect(classifyReaderBoot(record)).toBe('healthy');
  });

  it('the probe: a boot whose mode-4 window serves the wrong block is rebooted, not admitted', async () => {
    /* The page-walked boot the reboot exists for: the record reads blank and
     * mode 4 serves a block that is not the device block. */
    const camera = cp1030Camera();
    class WalkedMode4Device extends SeekDevice {
      private mode = -1;
      override async armWindow(...args: Parameters<SeekDevice['armWindow']>): Promise<void> {
        this.mode = args[0].subcmd;
        return super.armWindow(...args);
      }
      override async rpcIn(op: number, length: number, timeoutMs?: number): Promise<Uint8Array> {
        const data = await super.rpcIn(op, length, timeoutMs);
        return op === OP.GET_FEATURED_FIRMWARE_DATA && this.mode === 4
          ? new Uint8Array(data.length).fill(0xff)
          : data;
      }
    }
    let opens = 0;
    const opener: SessionOpener = {
      open: async () => {
        opens += 1;
        await camera.open();
        return opens === 1
          ? new WalkedMode4Device(camera, { reporter: silentReporter })
          : new SeekDevice(camera, { reporter: silentReporter });
      },
      close: async () => {
        await camera.close();
      },
    };
    const { boots } = await openProbedSession(opener, silentReporter, undefined, 'test');
    expect(boots).toBe(2);
    expect(resetsSent(camera)).toBe(1);
    await camera.close();
  });

  it(
    'the backup reads the erased-record camera without a reboot and derives the board-patched image',
    { timeout: 120_000 },
    async () => {
      const camera = cp1030Camera();
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'cp1030' });
      const state = await step('backup', camera, created.state, store);
      expect(resetsSent(camera)).toBe(0);
      expect(state.boot?.word).toBe(0xffffffff);
      expect(state.boot?.entered).toBe('a');
      expect(state.anchor).toBe('a');
      expect(state.expectedVersion).toBe(CP1030_VERSION);
      expect(state.buildStorage).toBe('compact-2016');
      expect(state.buildId).toBe('compact-pro-1.0.3.0');
      /* The 2016 check: the key is named from A (entered first in the blank
       * word's order, so checked), and every bank is under it. */
      expect(state.boot?.checkKeyUnnamed).toBeNull();
      expect(state.boot?.verdicts).toEqual({ a: true, b: true, r: true });
      expect(state.boot?.nextStart).toBe('a');
      expect(state.targets).toEqual(['a']);
      for (const key of ['a', 'b', 'r'] as const) {
        expect(state.banks?.[key].refused).toBeNull();
        expect(state.banks?.[key].imageDerivation?.id).toBe('compact-pro-1.0.3.0-accept-pn297');
      }
      expect(state.banks?.a.imageDerivation?.balanceWord).toBe(
        new DataView(boardPatched().buffer).getUint32(REBALANCE_WORD_OFFSET, true),
      );
      /* the derived image is the slot's: the factory image WITH the board patch */
      const plain = await store.load(preservePlainFile('a'));
      expect(plain).toEqual(boardPatched());
    },
  );

  it(
    'the six steps land on the cipher chain: the patch balances on the edit, and the restore puts the edit back',
    { timeout: 180_000 },
    async () => {
      const camera = cp1030Camera();
      const asBooted = new Uint8Array(camera.flash);
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'cp1030-full' })).state;
      for (const id of ['backup', 'patch'] as const) state = await step(id, camera, state, store);

      const image = boardPatched();
      const patch = buildV1Patch(image);
      expect(state.banks?.a.patch?.armResetsCursor).toBe(true);
      expect(drainLeavesReaderReadable(state)).toBe(true);
      expect(state.banks?.a.patch?.rebalanceWord).toBe(patch.rebalanceWord);

      state = await step('commit', camera, state, store);
      /* Slot A now decrypts to the patched image: the guard, the widen and
       * the word moved, and the board patch is still in it. */
      const committed = decryptBank(camera.flash.subarray(0x50000), image.length);
      expect(committed).toEqual(patch.patched);
      expect([...committed.subarray(BOARD_PATCH.site.offset, BOARD_PATCH.site.offset + 8)]).toEqual(
        BOARD_PATCH.site.after,
      );
      /* Only slot A changed, and only at the patch's bytes. */
      for (let i = 0; i < asBooted.length; i++) {
        if (camera.flash[i] === asBooted[i]) continue;
        expect(i >= 0x50000 && i < 0x60000, `byte ${i.toString(16)} outside slot A`).toBe(true);
        expect(patch.diffOffsets).toContain(i - 0x50000);
      }
      const afterCommit = new Uint8Array(camera.flash);

      state = await step('drain', camera, state, store);
      expect(await store.load(PRESERVE_DUMP_PATCHED_FILE)).toEqual(afterCommit);
      expect(await store.load(PRESERVE_DUMP_ORIGINAL_FILE)).toEqual(asBooted);

      state = await step('restore', camera, state, store);
      expect(state.steps.restore?.notes).toMatch(/xor-ks0 staged form\) and committed; reset sent/);
      expect(state.steps.restore?.rebootRefused).toBeUndefined();
      /* the part is the as-booted part again, the board patch included */
      expect(camera.flash).toEqual(asBooted);

      state = await step('verify', camera, state, store);
      expect(state.nextStep).toBe('done');
      expect(state.verify).toEqual({ diffBytes: 0, windowsRead: 31, badWindows: [] });
      expect(state.steps.verify?.notes).toMatch(/^a fresh boot re-read 31\/31/);
      /* Two resets in the whole run, the drain's and the restore's: no probe
       * rebooted the camera on its erased record. */
      expect(resetsSent(camera)).toBe(2);
    },
  );

  it(
    'a reset the host refuses stops the drain before it arms the widened window',
    { timeout: 180_000 },
    async () => {
      const camera = cp1030Camera();
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'cp1030-drain-refused' })).state;
      for (const id of ['backup', 'patch', 'commit'] as const) {
        state = await step(id, camera, state, store);
      }
      const armsBefore = camera.arms.length;
      const error: unknown = await runPreserveStep(
        'drain',
        refusingOpener(camera),
        state,
        store.load,
        silentReporter,
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SeekError);
      expect((error as SeekError).code).toBe('pipeline/refused');
      expect((error as Error).message).toMatch(/reboot command was REFUSED by the host/);
      expect((error as Error).message).toMatch(/nothing was read/);
      expect(camera.arms.slice(armsBefore)).not.toContain(2);
      expect(
        camera.calls.filter((c) => c.op === OP.GET_FEATURED_FIRMWARE_DATA).length,
      ).toBeGreaterThan(0); /* the backup read; the drain read nothing after the refusal */
    },
  );

  it(
    'a reset the host refuses after the restore commit: done, the reboot owed, and the verify says so',
    { timeout: 180_000 },
    async () => {
      const camera = cp1030Camera();
      const asBooted = new Uint8Array(camera.flash);
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'cp1030-restore-refused' })).state;
      for (const id of ['backup', 'patch', 'commit', 'drain'] as const) {
        state = await step(id, camera, state, store);
      }
      const reporter = collectingReporter();
      const restored = await runPreserveStep(
        'restore',
        refusingOpener(camera),
        state,
        store.load,
        reporter,
      );
      state = restored.state;
      expect(state.steps.restore?.status).toBe('done');
      expect(state.steps.restore?.rebootRefused).toBe(true);
      expect(state.steps.restore?.notes).toMatch(/the reset was REFUSED by the host/);
      expect(state.steps.restore?.notes).not.toMatch(/reset sent/);
      expect(camera.flash).toEqual(asBooted); /* the commit landed */
      const warnings = reporter.events
        .filter((e) => e.type === 'log' && e.level === 'warn')
        .map((e) => (e.type === 'log' ? e.message : ''));
      expect(warnings.some((line) => line.includes('still runs the patched image'))).toBe(true);

      state = await step('verify', camera, state, store);
      expect(state.verify).toEqual({ diffBytes: 0, windowsRead: 31, badWindows: [] });
      expect(state.steps.verify?.notes).toMatch(/its reboot was refused by the host/);
      expect(state.steps.verify?.notes).not.toMatch(/^a fresh boot/);
    },
  );

  it(
    'a refused reboot after a page-shifted drain stops the step instead of draining the same boot',
    { timeout: 180_000 },
    async () => {
      const camera = cp1030Camera();
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'cp1030-shift-refused' })).state;
      for (const id of ['backup', 'patch', 'commit'] as const) {
        state = await step(id, camera, state, store);
      }
      /* The drain's reset goes out; the boot after it serves mode 2 one page
       * up (the dump starts with zeros), and its reboot is refused. */
      class ShiftedDrainDevice extends SeekDevice {
        private mode = -1;
        private served = 0;
        override async armWindow(...args: Parameters<SeekDevice['armWindow']>): Promise<void> {
          this.mode = args[0].subcmd;
          this.served = 0;
          return super.armWindow(...args);
        }
        override async rpcIn(op: number, length: number, timeoutMs?: number): Promise<Uint8Array> {
          const data = await super.rpcIn(op, length, timeoutMs);
          if (op !== OP.GET_FEATURED_FIRMWARE_DATA || this.mode !== 2) return data;
          const out = this.served === 0 ? new Uint8Array(data.length) : data;
          this.served += data.length;
          return out;
        }
        override async rpcOut(op: number, payload: Uint8Array, timeoutMs?: number): Promise<void> {
          if (op === RESET_OP && opens > 1) {
            throw new SeekError('usb/transfer-failed', 'ResetDevice failed: refused', {
              cause: new DOMException('refused', 'SecurityError'),
            });
          }
          return super.rpcOut(op, payload, timeoutMs);
        }
      }
      let opens = 0;
      const opener: SessionOpener = {
        open: async () => {
          opens += 1;
          await camera.open();
          return new ShiftedDrainDevice(camera, { reporter: silentReporter });
        },
        close: async () => {
          await camera.close();
        },
      };
      const error: unknown = await runPreserveStep(
        'drain',
        opener,
        state,
        store.load,
        silentReporter,
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SeekError);
      expect((error as Error).message).toMatch(/one page high, and the reboot .* was REFUSED/);
      expect(opens).toBe(2); /* the reset session, then ONE drain attempt — no second */
    },
  );
});

/* ==================================================================== *
 * the bank choice (TESTING.md 42.92): which bank the next start enters,
 * one bank by name, every bank, and a start that entered a bank the run
 * did not patch
 * ==================================================================== */

describe('the banks a run writes — the next start, one bank, every bank', () => {
  const plain = syntheticPlain();
  const R_OFFSET = RECOVERY_OFFSET;

  /** A 2014 part: the boot word, and what each bank holds (null: erased). */
  function v1Flash(
    word: number,
    banks: { a?: Uint8Array; b?: Uint8Array; r?: Uint8Array },
  ): Uint8Array {
    const flash = new Uint8Array(FLASH_SIZE).fill(0xff);
    new DataView(flash.buffer).setUint32(BOOT_CFG_OFFSET, word >>> 0, true);
    if (banks.a !== undefined) flash.set(banks.a, BANK_A_OFFSET);
    if (banks.b !== undefined) flash.set(banks.b, 0x60000);
    if (banks.r !== undefined) flash.set(banks.r, R_OFFSET);
    return flash;
  }

  /** The bytes of `flash` that differ from `before`, by 64 KiB bank. */
  function changedBanks(before: Uint8Array, after: Uint8Array): string[] {
    const out = new Set<string>();
    for (let i = 0; i < before.length; i++) {
      if (before[i] === after[i]) continue;
      out.add(
        i >= 0x50000 && i < 0x60000
          ? 'a'
          : i >= 0x60000 && i < 0x70000
            ? 'b'
            : i >= 0x70000 && i < 0x80000
              ? 'r'
              : `0x${i.toString(16)}`,
      );
    }
    return [...out].sort();
  }

  it(
    'word 2: the next start is recovery R, the default writes R only, and every bank can be chosen',
    { timeout: 180_000 },
    async () => {
      const fwInfo = new Map<number, Uint8Array>([[10, rootsReply(2)]]);
      const camera = v1Camera(plain, { flash: v1Flash(2, { a: plain, r: plain }), fwInfo });
      const asBooted = new Uint8Array(camera.flash);
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'word2' })).state;
      state = await step('backup', camera, state, store);

      expect(state.boot?.word).toBe(2);
      expect(state.boot?.rule).toBe('recovery R first, then A, then B');
      expect(state.boot?.entered).toBe('r');
      expect(state.anchor).toBe('r');
      expect(state.boot?.verdicts).toEqual({ a: true, b: false, r: true });
      expect(state.boot?.nextStart).toBe('r');
      expect(state.boot?.why).toMatch(
        /tries recovery R first, and it holds an image the bootloader accepts/,
      );
      expect(state.targets).toEqual(['r']);
      /* Both image banks can be written; every bank is A and R. */
      expect(state.banks?.a.refused).toBeNull();
      expect(await store.load(preserveCaptureFile('a'))).not.toBeNull();

      for (const id of ['patch', 'commit'] as const) state = await step(id, camera, state, store);
      /* The commit wrote recovery R and nothing else. */
      expect(changedBanks(asBooted, camera.flash)).toEqual(['r']);
      for (const id of ['drain', 'restore', 'verify'] as const) {
        state = await step(id, camera, state, store);
      }
      expect(state.drainEntered).toBe('r');
      expect(state.steps.drain?.notes).toMatch(/entered recovery R, which holds the patch/);
      expect(await sha256hex((await store.load(PRESERVE_DUMP_ORIGINAL_FILE))!)).toBe(
        await sha256hex(asBooted),
      );
      expect(state.verify).toEqual({ diffBytes: 0, windowsRead: 31, badWindows: [] });
      expect(camera.flash).toEqual(asBooted);
    },
  );

  it(
    'every bank: the commit writes the bank tried last first, the drain swaps every bank back, the restore puts all of them back',
    { timeout: 180_000 },
    async () => {
      const fwInfo = new Map<number, Uint8Array>([[10, rootsReply(2)]]);
      const camera = v1Camera(plain, { flash: v1Flash(2, { a: plain, r: plain }), fwInfo });
      const asBooted = new Uint8Array(camera.flash);
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'all', banks: 'all' })).state;
      state = await step('backup', camera, state, store);
      /* B is erased: every bank that holds an image is A and R. */
      expect(state.choice).toBe('all');
      expect(state.targets).toEqual(['a', 'r']);
      state = await step('patch', camera, state, store);
      expect(state.banks?.a.patch?.diffCount).toBe(13);
      expect(state.banks?.r.patch?.diffCount).toBe(13);

      state = await step('commit', camera, state, store);
      /* Word 2 tries R, then A, then B: the commit writes A (tried after R)
       * before R. */
      expect(state.steps.commit?.notes).toMatch(/written in this order: slot A: .*; recovery R: /);
      expect(changedBanks(asBooted, camera.flash)).toEqual(['a', 'r']);

      state = await step('drain', camera, state, store);
      const raw = (await store.load(PRESERVE_DUMP_PATCHED_FILE))!;
      expect(changedBanks(asBooted, raw)).toEqual(['a', 'r']);
      expect(await sha256hex((await store.load(PRESERVE_DUMP_ORIGINAL_FILE))!)).toBe(
        await sha256hex(asBooted),
      );
      expect(state.steps.drain?.notes).toMatch(/slot A and recovery R swapped back/);

      state = await step('restore', camera, state, store);
      /* The restore puts R (tried first) back before A. */
      expect(state.steps.restore?.notes).toMatch(
        /recovery R: original content staged back .*; slot A: original content staged back .*; reset sent/,
      );
      state = await step('verify', camera, state, store);
      expect(state.verify).toEqual({ diffBytes: 0, windowsRead: 31, badWindows: [] });
      expect(state.steps.verify?.notes).toMatch(/slot A, slot B and recovery R among them/);
      expect(camera.flash).toEqual(asBooted);
    },
  );

  it(
    'a start that enters a bank the run did not patch stops the drain before it arms anything; the restore still puts the bank back',
    { timeout: 180_000 },
    async () => {
      /* Word 0: slot A first, and A passes. The person chose recovery R. */
      const fwInfo = new Map<number, Uint8Array>([[10, rootsReply(0)]]);
      const camera = v1Camera(plain, { flash: v1Flash(0, { a: plain, r: plain }), fwInfo });
      const asBooted = new Uint8Array(camera.flash);
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'wrong-bank', banks: 'r' })).state;
      state = await step('backup', camera, state, store);
      expect(state.boot?.nextStart).toBe('a');
      expect(state.targets).toEqual(['r']);
      /* The choice is offered, with the warning a person reads before the
       * commit — never a gate. */
      const verdict = preserveChoiceOf(state, 'r');
      expect(verdict.banks).toEqual(['r']);
      expect(verdict.warnings).toHaveLength(1);
      expect(verdict.warnings[0]).toMatch(
        /The next start enters slot A .* and this choice does not patch it/,
      );
      for (const id of ['patch', 'commit'] as const) state = await step(id, camera, state, store);
      expect(changedBanks(asBooted, camera.flash)).toEqual(['r']);

      const armsBefore = camera.arms.length;
      const error: unknown = await runPreserveStep(
        'drain',
        fakeOpener(camera),
        state,
        store.load,
        silentReporter,
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SeekError);
      expect((error as SeekError).code).toBe('pipeline/refused');
      const message = (error as Error).message;
      expect(message).toMatch(
        /after the restart the camera reports it entered slot A \(active-slot word 0\), which this run did not patch \(it patched recovery R\)/,
      );
      expect(message).toMatch(/nothing was read/);
      /* The planned stop says so: the plan named slot A as the next start (TESTING.md 42.102). */
      expect(message).toMatch(
        /As the plan said, the next start enters slot A \(the boot-config word is 0x00000000: slot A first, then B, then recovery R\), and this run's choice left that bank out, so this stop was expected\./,
      );
      expect(message).not.toMatch(/changed since|refused the patched bank|armed/);
      /* The restore is the front end's next line (PRESERVE_UNPATCHED_START_NEXT), said once. */
      expect(message).toMatch(/The patched banks still hold the patch\.$/);
      expect(message).not.toMatch(/puts every written bank back/);
      expect(message).not.toMatch(/power-cycle the camera/);
      expect((error as SeekError).detail).toEqual({ entered: 'a', targets: ['r'] });
      /* No window was armed after the reset: not the widened one, not any. */
      expect(camera.arms.slice(armsBefore)).toEqual([]);

      /* The run goes on to the restore, which needs no jump: the commit is on
       * record. */
      const failed = recordStepFailure(state, 'drain', error);
      expect(await describeStepGate('restore', failed, store.load)).toBeNull();
      state = await step('restore', camera, failed, store);
      state = await step('verify', camera, state, store);
      expect(state.verify).toEqual({ diffBytes: 0, windowsRead: 31, badWindows: [] });
      expect(camera.flash).toEqual(asBooted);
    },
  );

  it(
    'a default the run cannot write is said, a bank it cannot write is refused, and the choice is fixed once the commit has run',
    { timeout: 180_000 },
    async () => {
      /* Word 1: slot B first. B holds a 1.2.0.0 image (it passes the 2014
       * check), while the camera runs 1.3.0.0 from A. */
      const other = syntheticPlain();
      const dv = new DataView(other.buffer);
      dv.setUint32(0x20c, 0x0000_0201, true); /* -> "1.2.0.0" */
      dv.setUint32(0x3ff0, 0, true);
      dv.setUint32(0x3ff0, (0 - wordSum(other)) >>> 0, true);
      const fwInfo = new Map<number, Uint8Array>([[10, rootsReply(0)]]);
      const camera = v1Camera(plain, { flash: v1Flash(1, { a: plain, b: other }), fwInfo });
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'unresolved' })).state;
      state = await step('backup', camera, state, store);

      expect(state.boot?.nextStart).toBe('b');
      expect(state.banks?.b.refused).toMatch(
        /it holds firmware 1\.2\.0\.0, not the 1\.3\.0\.0 the camera runs/,
      );
      expect(state.targets).toBeUndefined();
      expect(state.steps.backup?.notes).toMatch(
        /no banks chosen: the next start enters slot B .* and the run cannot write it/,
      );
      state = await step('patch', camera, state, store);
      expect(await describeStepGate('commit', state, store.load)).toMatch(
        /no banks are chosen for this run: the next start enters slot B/,
      );
      expect(() => choosePreserveBanks(state, 'b')).toThrow(/slot B cannot be written: /);
      expect(() => choosePreserveBanks(state, 'all')).toThrow(/slot B cannot/);
      const chosen = choosePreserveBanks(state, 'a');
      expect(chosen.choice).toBe('a');
      expect(chosen.targets).toEqual(['a']);
      expect(preserveChoiceOf(chosen, 'a').warnings[0]).toMatch(/The next start enters slot B/);
      expect(await describeStepGate('commit', chosen, store.load)).toBeNull();
      state = await step('commit', camera, chosen, store);
      expect(() => choosePreserveBanks(state, 'next-start')).toThrow(
        /cannot change once the commit has run/,
      );
    },
  );

  it(
    'a bank the bootloader marked after a warm boot reads as no image, and the start falls through to recovery R',
    { timeout: 180_000 },
    async () => {
      /* The 2014 bootloader's warm-boot path (image.c boot_select_image):
       * the entered bank's header word becomes the reboot request's mark, the
       * word becomes 2, and recovery R runs. */
      const marked = new Uint8Array(plain);
      new DataView(marked.buffer).setUint32(0x200, 0xaa55ff01, true);
      const fwInfo = new Map<number, Uint8Array>([[10, rootsReply(2)]]);
      const camera = v1Camera(plain, { flash: v1Flash(2, { a: marked, r: plain }), fwInfo });
      const store = memoryStore();
      const state = await step('backup', camera, (await createPreserveRun()).state, store);
      expect(state.banks?.a.holds).toBe('other');
      expect(state.banks?.a.refused).toMatch(
        /0xAA55FF01, the mark the bootloader writes over a bank after a watchdog reset/,
      );
      expect(state.boot?.verdicts).toEqual({ a: false, b: false, r: true });
      expect(state.boot?.nextStart).toBe('r');
      expect(state.targets).toEqual(['r']);
      expect(() => choosePreserveBanks(state, 'a')).toThrow(
        /slot A cannot be written: .*0xAA55FF01/,
      );
    },
  );

  it(
    'the 2016 line, every bank: three commits stored under the camera’s key, the drain, the restore, verify',
    { timeout: 240_000 },
    async () => {
      const camera = cp1030Camera();
      const asBooted = new Uint8Array(camera.flash);
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'cp1030-all', banks: 'all' })).state;
      for (const id of ['backup', 'patch', 'commit'] as const) {
        state = await step(id, camera, state, store);
      }
      expect(state.targets).toEqual(['a', 'b', 'r']);
      /* The blank word tries A, B, R: the commit writes R, then B, then A. */
      expect(state.steps.commit?.notes).toMatch(
        /written in this order: recovery R: .*; slot B: .*; slot A: /,
      );
      const patch = buildV1Patch(boardPatched());
      for (const offset of [0x50000, 0x60000, 0x70000]) {
        expect(decryptBank(camera.flash.subarray(offset), patch.patched.length)).toEqual(
          patch.patched,
        );
      }
      for (const id of ['drain', 'restore', 'verify'] as const) {
        state = await step(id, camera, state, store);
      }
      expect(await store.load(PRESERVE_DUMP_ORIGINAL_FILE)).toEqual(asBooted);
      expect(camera.flash).toEqual(asBooted);
      expect(state.verify).toEqual({ diffBytes: 0, windowsRead: 31, badWindows: [] });
    },
  );

  it(
    'the 2016 line: a camera whose active-slot word cannot be read names no key — the next start is not known, and the default is every bank',
    { timeout: 180_000 },
    async () => {
      const fwInfo = cp1030FwInfo(0);
      fwInfo.delete(10);
      const camera = cp1030Camera(cp1030Flash(), fwInfo);
      const store = memoryStore();
      const state = await step('backup', camera, (await createPreserveRun()).state, store);
      expect(state.boot?.entered).toBeNull();
      expect(state.boot?.checkKeyUnnamed).toMatch(/could not be read/);
      expect(state.boot?.verdicts).toEqual({ a: null, b: null, r: null });
      expect(state.boot?.nextStart).toBeNull();
      expect(state.boot?.why).toMatch(/the key its bootloader checks a bank under was not named/);
      expect(state.targets).toEqual(['a', 'b', 'r']);
      expect(preserveChoiceOf(state, 'next-start').what).toMatch(
        /every bank that holds an image \(slot A, slot B and recovery R\): which bank the next start enters is not known/,
      );
      /* One bank by name says the next start is not known, as a warning. */
      expect(preserveChoiceOf(state, 'a').warnings[0]).toMatch(
        /Which bank the next start enters is not known/,
      );
    },
  );

  it(
    'the 2016 line: a camera that entered the bank its word leaves to last names the key as inferred from it, and the why says so',
    { timeout: 180_000 },
    async () => {
      const camera = cp1030Camera(cp1030Flash(), cp1030FwInfo(2));
      const store = memoryStore();
      const state = await step('backup', camera, (await createPreserveRun()).state, store);
      expect(state.boot?.entered).toBe('r');
      expect(state.boot?.checkKeyUnnamed).toBeNull();
      expect(state.boot?.verdicts).toEqual({ a: true, b: true, r: true });
      expect(state.boot?.nextStart).toBe('a');
      expect(state.boot?.why).toMatch(
        /inferred from recovery R, which it entered without its check\) \[inferred\]$/,
      );
      expect(state.targets).toEqual(['a']);
    },
  );

  it(
    'a camera that answered the active-slot word at the backup and never does after the restart is not ready: every session asks, a second apart, and the drain arms nothing',
    { timeout: 180_000 },
    async () => {
      const fwInfo = cp1030FwInfo(0);
      const camera = cp1030Camera(cp1030Flash(), fwInfo);
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'not-ready' })).state;
      for (const id of ['backup', 'patch', 'commit'] as const) {
        state = await step(id, camera, state, store);
      }
      expect(state.boot?.activeSlotWord).toBe(0);
      /* After the restart the selector does not answer, on every session. */
      fwInfo.delete(10);
      const armsBefore = camera.arms.length;
      const opens = countingOpener(fakeOpener(camera));
      const error: unknown = await onFakeClock(() =>
        runPreserveStep('drain', opens.opener, state, store.load, silentReporter),
      ).catch((e: unknown) => e);
      expect((error as Error).name).toBe('PostResetWedgeError');
      expect((error as Error).message).toMatch(
        /did not answer the active-slot word after the restart \(it did at the backup\) on any of 30 sessions a second apart/,
      );
      expect(camera.arms.slice(armsBefore)).toEqual([]);
      /* The reset's own session, then every ask of both attempts. */
      expect(opens.count()).toBe(1 + 2 * RESTART_ASKS);
    },
  );

  it(
    'a camera that answers nothing for the first sessions after the restart (Windows still opens the camera that left) drains on the first attempt once it answers',
    { timeout: 180_000 },
    async () => {
      const fwInfo = cp1030FwInfo(0);
      const camera = cp1030Camera(cp1030Flash(), fwInfo);
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'windows-restart' })).state;
      for (const id of ['backup', 'patch', 'commit'] as const) {
        state = await step(id, camera, state, store);
      }
      const roots = fwInfo.get(10);
      if (roots === undefined) throw new Error('the fixture answers selector 10');
      /* Session 1 sends the reset; sessions 2..4 reach a camera that does not
       * answer; session 5 reaches the camera that came back. */
      const silent = 3;
      const base = fakeOpener(camera);
      let opened = 0;
      const armsAt: number[] = [];
      const opener: SessionOpener = {
        open: async () => {
          opened += 1;
          if (opened === 2) fwInfo.delete(10);
          if (opened === 2 + silent) fwInfo.set(10, roots);
          armsAt.push(camera.arms.length);
          return base.open();
        },
        close: (device) => base.close(device),
      };
      const reporter = collectingReporter();
      const outcome = await onFakeClock(() =>
        runPreserveStep('drain', opener, state, store.load, reporter),
      );
      expect(opened).toBe(2 + silent);
      expect(outcome.state.drainEntered).toBe('a');
      expect(outcome.state.steps.drain?.status).toBe('done');
      /* Nothing was armed before the camera answered. */
      expect(new Set(armsAt.slice(1))).toEqual(new Set([armsAt[0]]));
      const lines = reporter.events.flatMap((event) => (event.type === 'log' ? [event] : []));
      expect(lines.some((line) => line.message.startsWith('drain attempt failed'))).toBe(false);
      expect(lines.filter((line) => line.level === 'info').map((line) => line.message)).toContain(
        'The camera has not answered since the restart yet — it is still restarting. Asking ' +
          'again every second, up to 30 times.',
      );
    },
  );
});

/* ==================================================================== *
 * An unknown image: a bank Preserve cannot derive from a factory image
 * ==================================================================== */

describe('an unknown image — refused in plain words, per bank and as the run (TESTING.md 42.95)', () => {
  /** `image` with a balanced edit Preserve does not know: one word changed, the adjust word at 0x238
   *  retuned so the word sum does not move — the frame-rate patch's shape. */
  function withUnknownEdit(image: Uint8Array): Uint8Array {
    const out = image.slice();
    const dv = new DataView(out.buffer);
    const before = dv.getUint32(0x1000, true);
    const after = (before ^ 0x00ff00ff) >>> 0;
    dv.setUint32(0x1000, after, true);
    dv.setUint32(
      REBALANCE_WORD_OFFSET,
      (dv.getUint32(REBALANCE_WORD_OFFSET, true) + before - after) >>> 0,
      true,
    );
    return out;
  }

  /** A 2014-chain part: boot word blank (slot A first), the given images in A and R. */
  function chainFlash(a: Uint8Array, r: Uint8Array): Uint8Array {
    const flash = new Uint8Array(FLASH_SIZE).fill(0xff);
    new DataView(flash.buffer).setUint32(BOOT_CFG_OFFSET, 0xffffffff, true);
    flash.set(a, BANK_A_OFFSET);
    flash.set(r, RECOVERY_OFFSET);
    return flash;
  }

  const plain = syntheticPlain();
  const edited = withUnknownEdit(plain);

  it('the edit keeps the sum and spends the adjust word: the build table refuses it', () => {
    expect(wordSum(edited)).toBe(0);
    expect(() => buildV1Patch(edited)).toThrow(/the rebalance word at 0x00000238 is not free/);
  });

  it(
    'the 2014 chain: the bank the run is built on holds one — the run stops at the backup, nothing recorded',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(edited);
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'unknown-anchor' });
      const error: unknown = await step('backup', camera, created.state, store).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(SeekError);
      expect((error as Error).message).toBe(unknownImageRefusal('a', EXPECTED_VERSION));
      expect((error as Error).message).toMatch(
        /^Slot A holds an unknown image \(not the stock 1\.3\.0\.0 firmware, nor a change to it that Preserve knows\)/,
      );
      expect((error as Error).message).toMatch(/write the stock image back to slot A first/);
      const failed = recordStepFailure(created.state, 'backup', error);
      expect(failed.banks).toBeUndefined();
    },
  );

  it(
    'the 2014 chain: recovery R holds one — not written; the bank table, the choice and the gate say so',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain, { flash: chainFlash(plain, edited) });
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'unknown-r' })).state;
      state = await step('backup', camera, state, store);
      const words = unknownImageWords(EXPECTED_VERSION);
      expect(state.banks?.a.refused).toBeNull();
      expect(state.banks?.r.refused).toBe(words);
      expect(bankRecordWords(state.banks!.r)).toBe(`not written — ${words}`);
      expect(words).toMatch(
        /^it holds an unknown image .* To include this bank, write the stock image back/,
      );
      expect(preserveChoiceOf(state, 'r').banks).toBeNull();
      expect(preserveChoiceOf(state, 'r').what).toContain(words);
      expect(() => choosePreserveBanks(state, 'r')).toThrow(words);
      expect(preserveChoiceOf(state, 'all').what).toContain(words);
      expect(state.targets).toEqual(['a']);
    },
  );

  it(
    'the 2016 line: slot A holds the 1.0.3.0 image with an unknown edit — the same words',
    { timeout: 120_000 },
    async () => {
      const unknown = withUnknownEdit(cp1030Plain());
      expect(() => buildV1Patch(unknown)).toThrow(/is not free/);
      const camera = cp1030Camera(cp1030Flash(unknown));
      const store = memoryStore();
      const created = await createPreserveRun({ runId: 'unknown-2016' });
      const error: unknown = await step('backup', camera, created.state, store).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(SeekError);
      expect((error as Error).message).toBe(unknownImageRefusal('a', CP1030_VERSION));
    },
  );

  it('the 2016 line: a bank capture with an unknown edit gets the bank table words', () => {
    const unknown = withUnknownEdit(cp1030Plain());
    expect(bankImageRefusal(cp1030Bank(boardPatched()), CP1030_VERSION, 'r')).toBeNull();
    expect(bankImageRefusal(cp1030Bank(unknown), CP1030_VERSION, 'r')).toBe(
      unknownImageWords(CP1030_VERSION),
    );
  });
});

/* ==================================================================== *
 * People's words — TESTING.md 42.101: plain words in the log and the
 * results, code names only in the run file; one line for a block sweep
 * ==================================================================== */

/** Every line a person sees while `ids` run: the log lines and the progress texts. */
async function peopleLinesOf(
  camera: FakeCamera,
  ids: readonly PreserveStepId[],
  runId: string,
): Promise<{ lines: string[]; state: PreserveRunState }> {
  const store = memoryStore();
  const reporter = collectingReporter();
  let state = (await createPreserveRun({ runId })).state;
  for (const id of ids) {
    const outcome = await runPreserveStep(id, fakeOpener(camera), state, store.load, reporter);
    store.add(outcome);
    state = outcome.state;
  }
  const lines = reporter.events.flatMap((e) =>
    e.type === 'log' ? [e.message] : e.type === 'progress' && e.text !== undefined ? [e.text] : [],
  );
  return { lines, state };
}

function codeNamesIn(lines: readonly string[]): string[] {
  return lines.filter((line) => PRESERVE_CODE_NAMES.some((name) => name.test(line)));
}

const ALL_STEPS: readonly PreserveStepId[] = [
  'backup',
  'patch',
  'commit',
  'drain',
  'restore',
  'verify',
];

describe('people’s words — one line per sweep, no code names (TESTING.md 42.101)', () => {
  it('blockSweepWords: one line for the sweep, a block that took a restart named', () => {
    const blocks = Array.from({ length: 31 }, (_, i) => ({
      address: 0x14010000 + i * 0x10000,
      boots: 1,
    }));
    expect(blockSweepWords('Backup', blocks)).toEqual([
      'Backup: 31 blocks read, no restart needed.',
    ]);
    expect(blockSweepWords('Check', blocks)).toEqual([
      'Check: 31 blocks read again, no restart needed.',
    ]);
    /* the 2014 chain: a restart before every block is the usual case, said once */
    expect(
      blockSweepWords(
        'Backup',
        blocks.map((b) => ({ ...b, boots: 2 })),
      ),
    ).toEqual(['Backup: 31 blocks read, one restart before each.']);
    /* a block that differs from the rest keeps its own line */
    const one = blocks.map((b) => (b.address === 0x14050000 ? { ...b, boots: 3 } : b));
    expect(blockSweepWords('Backup', one)).toEqual([
      'Backup: 31 blocks read, no restart needed but 1:',
      'Backup: block 0x14050000 took 2 restarts before it.',
    ]);
  });

  it('the words for each id: no code name reaches them', () => {
    const lines = [
      derivationWords(
        'r16-state-from-crib+keyblock-verify (the at-rest device stream, key block 1)',
      ),
      derivationWords('r16-state-from-crib+keyblock-verify (the two-stream store, key blocks 0+1)'),
      derivationWords('identity — the 2014 chain stores the image in its slot as-is'),
      ...(['plain', 'xor-ks0', 'xor-ks0-ksD'] as const).map(stagedFormWords),
      ...(['capture-verbatim', 'factory-staged', 'none'] as const).map(restoreFormWords),
      ...V1_2014_PATCH_SITES.map((site) => patchSiteWords(site.what.split(' (')[0] ?? '')),
      patchSiteWords('mode-2 guard: bne.n -> b.n at the cmp r3,#2 — mode 2 falls through'),
      patchSiteWords(
        'widen: mov.w r3,#0x10000 -> #0x400000 — one constant feeds the d4 AND dc window-length ' +
          'stores, the wire-79 window becomes [0x14000000, 0x14400000)',
      ),
    ];
    expect(codeNamesIn(lines)).toEqual([]);
    expect(lines[0]).toBe(
      "the camera's key was worked out from the backup and checked against its key block",
    );
    expect(stagedFormWords('xor-ks0')).toMatch(/^in the form the camera stores it/);
    expect(lines.at(-1)).toBe(
      "lets the camera's read command reach the whole 4 MiB flash, not just the first 64 KiB",
    );
  });

  it(
    'the 2016 line (Compact PRO 1.0.3.0): the six steps say what happened in plain words',
    { timeout: 180_000 },
    async () => {
      const { lines, state } = await peopleLinesOf(cp1030Camera(), ALL_STEPS, 'words-2016');
      expect(state.nextStep).toBe('done');
      expect(codeNamesIn(lines)).toEqual([]);
      /* the sweep and the check: one line each, not one per block */
      expect(lines.filter((line) => /^Backup: \d+ blocks read/.test(line))).toEqual([
        'Backup: 31 blocks read, no restart needed.',
      ]);
      expect(lines.filter((line) => /^Check: \d+ blocks read again/.test(line))).toEqual([
        'Check: 31 blocks read again, no restart needed.',
      ]);
      expect(lines.some((line) => line.includes('admitted, no reboot'))).toBe(false);
      expect(lines).toContain(
        "Slot A decrypted: the camera's key was worked out from the backup and checked against " +
          `its key block. It holds ${state.buildLabel ?? ''}.`,
      );
      expect(
        lines.some((line) =>
          line.startsWith('Slot A read again after a fresh start: both reads agree'),
        ),
      ).toBe(true);
      /* the run file keeps every detail */
      expect(state.steps.backup?.notes).toMatch(/r16-state-from-crib\+keyblock-verify/);
      expect(state.steps.backup?.notes).toMatch(
        /window boots: 31 window\(s\): the boot-config record is unprogrammed/,
      );
      expect(state.steps.restore?.notes).toMatch(/xor-ks0 staged form/);
      /* each step's result, as the CLI's last lines and the page's rows say it */
      const results = ALL_STEPS.map((id) => preserveStepResultWords(state, id) ?? '');
      expect(codeNamesIn(results)).toEqual([]);
      expect(results[4]).toBe(
        'Restore: slot A written back in the form the camera stores it ' +
          "(encrypted under the camera's key).",
      );
      expect(results[5]).toBe(
        "Check: 31 blocks read again, 0 bytes differ — the camera's flash is byte-identical " +
          'to the backup.',
      );
    },
  );

  it(
    'the 2014 chain (1.3.0.0): the same plain words, nothing to decrypt',
    { timeout: 180_000 },
    async () => {
      const { lines, state } = await peopleLinesOf(
        v1Camera(syntheticPlain()),
        ALL_STEPS,
        'words-2014',
      );
      expect(state.nextStep).toBe('done');
      expect(codeNamesIn(lines)).toEqual([]);
      expect(lines.filter((line) => /^Backup: \d+ blocks read/.test(line))).toHaveLength(1);
      expect(
        lines.some((line) =>
          line.startsWith(
            'Slot A read: the camera stores its firmware as is, so there was nothing to decrypt.',
          ),
        ),
      ).toBe(true);
      const results = ALL_STEPS.map((id) => preserveStepResultWords(state, id) ?? '');
      expect(codeNamesIn(results)).toEqual([]);
      /* Seen on the bench Compact (TESTING.md 42.102): one bank is "it", the archive holds plain
       * firmware (nothing was decrypted), and the build has a name people read. */
      expect(state.targets).toEqual(['a']);
      expect(results[2]).toBe('Write: slot A written with the patch, and the camera accepted it.');
      expect(lines.filter((line) => line.startsWith('Dump archive:'))).toEqual([
        'Dump archive: 1 bank(s) from the backup, as plain firmware, in the run’s decrypted ' +
          'folder; its decryption report keeps every detail.',
      ]);
      expect(lines.some((line) => line.endsWith('It holds Compact 1.x firmware (2014).'))).toBe(
        true,
      );
    },
  );

  it('the patch is on the camera from the write on record until the restore is done (42.114)', () => {
    const base = handRunState();
    const done = { status: 'done' } as const;
    const at = (steps: PreserveRunState['steps'], extra: Partial<PreserveRunState> = {}) =>
      preservePatchOnCamera({ ...base, steps: { ...base.steps, ...steps }, ...extra });
    const noCommit = { ...base, steps: { backup: done, patch: done } };
    expect(preservePatchOnCamera(noCommit)).toBe(false);
    expect(at({ commit: done })).toBe(true);
    expect(at({ commit: done, drain: done })).toBe(true);
    expect(at({ commit: done, drain: { status: 'failed' } })).toBe(true);
    expect(at({ commit: done, drain: done, restore: { status: 'failed' } })).toBe(true);
    expect(at({ commit: done, drain: done, restore: done })).toBe(false);
    /* A failed write is not on record: the page's past-commit alarm speaks for it. */
    expect(
      preservePatchOnCamera({
        ...noCommit,
        steps: { ...noCommit.steps, commit: { status: 'failed' } },
      }),
    ).toBe(false);
    /* No restore can run on the 1.3.0.8 FF build, so no step of the run takes the patch out. */
    expect(at({ commit: done, drain: done }, { restoreForm: 'none' })).toBe(false);
    /* A bank the backup found holding Preserve's own read patch (42.113) counts before the write. */
    const banks = base.banks;
    if (banks === undefined) throw new Error('the hand state has banks');
    expect(
      preservePatchOnCamera({
        ...noCommit,
        banks: { ...banks, a: { ...banks.a, heldReadPatch: { patchedSha256: 'f'.repeat(64) } } },
      }),
    ).toBe(true);
  });

  it('the planned stop: the next step is the restore, in words a front end shows', () => {
    const base = handRunState();
    const stopped: PreserveRunState = {
      ...base,
      nextStep: 'restore',
      steps: { ...base.steps, drain: { status: 'failed', error: 'stopped' } },
    };
    expect(preserveStoppedForRestore(stopped)).toBe(true);
    expect(preserveStoppedForRestore({ ...stopped, nextStep: 'drain' })).toBe(false);
    expect(PRESERVE_UNPATCHED_START_NEXT).toMatch(
      /^Next: the restore puts every written bank back/,
    );
    /* The result line says the stop in one clause, not the stop's words a third time (42.105). */
    expect(
      preserveStepResultWords({ ...stopped, targets: ['r'], drainEntered: 'a' }, 'drain'),
    ).toBe(
      'Whole-flash read: stopped as planned — the camera started slot A, which this run did ' +
        'not patch, so nothing was read.',
    );
    /* Any other failed read keeps its recorded reason. */
    expect(preserveStepResultWords({ ...stopped, targets: ['a'] }, 'drain')).toBe(
      'Whole-flash read: stopped — stopped',
    );
  });

  it('a known frame-rate build: named, with the stock image first, never offered a patch (42.105)', () => {
    const now = frameRateImageRefusal('a', '1.3.0.0', { hz: 32, earlierPatch: false });
    expect(now).toBe(
      'Slot A holds a known frame-rate build: the stock 1.3.0.0 firmware with the 32 Hz ' +
        'frame-rate patch. Preserve patches only the stock firmware, never a patched image, so ' +
        'it does not patch this bank or put it back. The run takes the firmware it patches from ' +
        'this bank, so it stops here, before anything is written. To preserve this camera, write ' +
        'the stock image back to slot A first (for example from a full flash backup taken ' +
        'before the frame-rate patch), then start a new run; the frame-rate patch can be made ' +
        'again on the stock image afterwards.',
    );
    const earlier = frameRateImageWords('1.3.0.0', { hz: 32, earlierPatch: true });
    expect(earlier).toMatch(
      /^it holds a known frame-rate build: the stock 1\.3\.0\.0 firmware with an earlier 32 Hz frame-rate patch \(made before the USB fix joined it\)\. .* To include this bank, write the stock image back to it first/,
    );
    for (const text of [now, earlier]) {
      expect(codeNamesIn([text])).toEqual([]);
      expect(text).not.toMatch(/unknown image|Make \d+ FPS|seek-fw|the page|the CLI/);
    }
  });
});

describe('recordStepFailure and message codes', () => {
  it('records a SeekError message code next to its English, and drops a stale one', async () => {
    const { state } = await createPreserveRun({ runId: 'codes' });
    const message = { code: 'test.code', params: { n: 1 }, text: 'the English' };
    const failed = recordStepFailure(
      state,
      'backup',
      new SeekError('slots/refused', 'the English', { coreMessage: message }),
    );
    expect(failed.steps.backup).toMatchObject({
      status: 'failed',
      error: 'the English',
      errorCode: message,
    });
    const again = recordStepFailure(failed, 'backup', new Error('plain'));
    expect(again.steps.backup?.error).toBe('plain');
    expect(again.steps.backup?.errorCode).toBeUndefined();
  });
});

/* ==================================================================== *
 * Preserve's own read patch, left by a run stopped before its restore (TESTING.md 42.113)
 * ==================================================================== */

describe('a bank that holds Preserve’s own read patch — a new run takes it back out (TESTING.md 42.113)', () => {
  const plain = syntheticPlain();
  const patched = buildV1Patch(plain).patched;
  const BANK = 0x10000;

  /** A 2014-chain part: blank boot word (slot A first), the given images in A and R, B erased. */
  function chainFlash(a: Uint8Array, r: Uint8Array): Uint8Array {
    const flash = new Uint8Array(FLASH_SIZE).fill(0xff);
    new DataView(flash.buffer).setUint32(BOOT_CFG_OFFSET, 0xffffffff, true);
    flash.set(a, BANK_A_OFFSET);
    flash.set(r, RECOVERY_OFFSET);
    return flash;
  }

  /** `patched` as an earlier release built it: the arm tail's cursor reset not among the sites,
   *  the adjust word moved so the word sum stays 0 (the four-site set). */
  function fourSitePatched(): Uint8Array {
    const out = patched.slice();
    const reset = V1_2014_PATCH_SITES[4];
    if (reset === undefined) throw new Error('no arm-tail site');
    out.set(ARM_CURSOR_RESET_BEFORE, reset.offset);
    const dv = new DataView(out.buffer);
    dv.setUint32(REBALANCE_WORD_OFFSET, 0, true);
    dv.setUint32(REBALANCE_WORD_OFFSET, (0 - wordSum(out)) >>> 0, true);
    return out;
  }

  it(
    'the owner’s case: slot A holds the patch, R stock, B erased — the run writes nothing before the drain and ends with the stock image back',
    { timeout: 180_000 },
    async () => {
      const stockFlash = chainFlash(plain, plain);
      const camera = v1Camera(plain, { flash: chainFlash(patched, plain) });
      const asFound = new Uint8Array(camera.flash);
      const store = memoryStore();
      const collected = collectingReporter();
      let state = (await createPreserveRun({ runId: 'own-patch' })).state;
      const backup = await runPreserveStep(
        'backup',
        fakeOpener(camera),
        state,
        store.load,
        collected,
      );
      store.add(backup);
      state = backup.state;

      /* The bank is named, and the stock image under it is the run's factory image. */
      expect(state.anchor).toBe('a');
      expect(state.banks?.a.refused).toBeNull();
      expect(state.banks?.a.heldReadPatch).toEqual({ patchedSha256: await sha256hex(patched) });
      expect(state.banks?.a.imageSha256).toBe(await sha256hex(plain));
      expect(state.banks?.r.heldReadPatch).toBeUndefined();
      expect(state.banks?.b.refused).toBe('it is erased');
      expect(state.targets).toEqual(['a']);
      expect(await store.load(preservePlainFile('a'))).toEqual(plain);
      /* The capture the run restores and swaps back is the bank with the stock image in it; the
       * reads the camera served (the patched bank) stay in the record. */
      const stockBank = stockFlash.slice(BANK_A_OFFSET, BANK_A_OFFSET + BANK);
      expect(await store.load(preserveCaptureFile('a'))).toEqual(stockBank);
      expect(state.banks?.a.slotReadShas?.[0]).toBe(
        await sha256hex(asFound.subarray(BANK_A_OFFSET, BANK_A_OFFSET + BANK)),
      );
      const windows = (await store.load(PRESERVE_BACKUP_FILE))!;
      expect(windows.subarray(BANK_A_OFFSET, BANK_A_OFFSET + BANK)).toEqual(stockBank);
      expect(state.steps.backup?.notes).toMatch(
        /slot A held Preserve's temporary read patch \(a run stopped before its restore left it\)/,
      );
      const said = collected.events
        .flatMap((event) => (event.type === 'log' ? [event.message] : []))
        .join('\n');
      expect(said).toMatch(
        /Slot A holds Preserve’s temporary read patch, left by a run that stopped/,
      );
      /* The choice says so too, and the bank table names the build, not an unknown image. */
      expect(preserveChoiceOf(state, state.choice).warnings).toContain(
        heldReadPatchMessage('a', EXPECTED_VERSION).text,
      );
      expect(bankRecordWords(state.banks!.a)).toBe('Compact 1.x firmware (2014) — can be written');

      state = await step('patch', camera, state, store);
      expect(bankRecordWords(state.banks!.a)).toMatch(/can be written; the patch changes 13 bytes/);
      expect(state.banks?.a.patch?.patchedSha256).toBe(await sha256hex(patched));
      /* The commit finds the patch already there and writes nothing. */
      state = await step('commit', camera, state, store);
      expect(camera.flash).toEqual(asFound);
      expect(state.steps.commit?.notes).toMatch(
        /slot A: already held the patch \(Preserve's temporary read patch, found by the backup\); not written/,
      );
      state = await step('drain', camera, state, store);
      expect(await store.load(PRESERVE_DUMP_ORIGINAL_FILE)).toEqual(stockFlash);
      expect(await store.load(PRESERVE_DUMP_PATCHED_FILE)).toEqual(asFound);
      for (const id of ['restore', 'verify'] as const) state = await step(id, camera, state, store);
      expect(camera.flash).toEqual(stockFlash);
      expect(state.verify).toEqual({ diffBytes: 0, windowsRead: 31, badWindows: [] });
    },
  );

  it(
    'recovery R holds the patch and the next start is slot A: R joins the banks the run writes, and both end stock',
    { timeout: 180_000 },
    async () => {
      const stockFlash = chainFlash(plain, plain);
      const camera = v1Camera(plain, { flash: chainFlash(plain, patched) });
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'own-patch-r' })).state;
      state = await step('backup', camera, state, store);
      expect(state.anchor).toBe('a');
      expect(state.banks?.r.heldReadPatch).toBeDefined();
      expect(state.banks?.a.heldReadPatch).toBeUndefined();
      /* The next start enters A; R is written because its restore is what puts R's stock back. */
      expect(state.targets).toEqual(['a', 'r']);
      for (const id of ['patch', 'commit'] as const) state = await step(id, camera, state, store);
      expect(state.steps.commit?.notes).toMatch(/recovery R: already held the patch \(Preserve's/);
      expect(state.steps.commit?.notes).toMatch(/slot A: \d+ chunks staged/);
      for (const id of ['drain', 'restore', 'verify'] as const) {
        state = await step(id, camera, state, store);
      }
      expect(await store.load(PRESERVE_DUMP_ORIGINAL_FILE)).toEqual(stockFlash);
      expect(camera.flash).toEqual(stockFlash);
      expect(state.verify).toEqual({ diffBytes: 0, windowsRead: 31, badWindows: [] });
    },
  );

  it(
    'a patch this release does not build (the four-site set): the run names it and refuses, nothing written',
    { timeout: 120_000 },
    async () => {
      const camera = v1Camera(plain, { flash: chainFlash(fourSitePatched(), plain) });
      const asFound = new Uint8Array(camera.flash);
      const created = await createPreserveRun({ runId: 'own-patch-older' });
      const error: unknown = await step('backup', camera, created.state, memoryStore()).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(SeekError);
      expect((error as SeekError).message).toBe(
        ownReadPatchRefusalMessage('a', EXPECTED_VERSION).text,
      );
      expect((error as SeekError).message).toMatch(
        /^Slot A holds Preserve’s temporary read patch from an unfinished run, on the stock 1\.3\.0\.0 firmware, .* Load that run’s file on the Preserve page and run its step 04, which puts the original firmware back into slot A, then start a new run\.$/,
      );
      expect((error as SeekError).detail?.ownReadPatch).toBe(true);
      expect(camera.flash).toEqual(asFound);
      /* Another bank that holds it is recorded with the same words, and left alone. */
      expect(bankImageRefusal(fourSitePatched(), EXPECTED_VERSION, 'r')).toBe(
        ownReadPatchWordsMessage(EXPECTED_VERSION).text,
      );
      /* An image Preserve's patch does not explain stays an unknown image. */
      const other = patched.slice();
      other[0x1000] = (other[0x1000] ?? 0) ^ 0xff;
      other[0x1001] = (other[0x1001] ?? 0) ^ 0xff;
      expect(bankImageRefusal(other, EXPECTED_VERSION, 'r')).toBe(
        unknownImageWords(EXPECTED_VERSION),
      );
    },
  );

  it(
    'the 2016 line (Compact PRO 1.0.3.0 with the board patch): every bank holds the read patch on it — taken back out, the board patch kept',
    { timeout: 180_000 },
    async () => {
      const asBooted = cp1030Flash();
      const first = cp1030Camera(new Uint8Array(asBooted));
      const store1 = memoryStore();
      let run1 = (await createPreserveRun({ runId: 'cp-first', banks: 'all' })).state;
      for (const id of ['backup', 'patch', 'commit'] as const) {
        run1 = await step(id, first, run1, store1);
      }
      /* The first run stops here, every bank patched: a new run starts from step 1. */
      const camera = cp1030Camera(new Uint8Array(first.flash));
      const store = memoryStore();
      let state = (await createPreserveRun({ runId: 'cp-second' })).state;
      state = await step('backup', camera, state, store);
      for (const key of ['a', 'b', 'r'] as const) {
        expect(state.banks?.[key].heldReadPatch, key).toBeDefined();
        expect(state.banks?.[key].imageDerivation?.id).toBe(BOARD_PATCH.id);
        const at = { a: 0x50000, b: 0x60000, r: 0x70000 }[key];
        expect(await store.load(preserveCaptureFile(key))).toEqual(asBooted.slice(at, at + BANK));
      }
      expect(state.targets).toEqual(['a', 'b', 'r']);
      for (const id of ['patch', 'commit', 'drain', 'restore', 'verify'] as const) {
        state = await step(id, camera, state, store);
      }
      expect(await store.load(PRESERVE_DUMP_ORIGINAL_FILE)).toEqual(asBooted);
      expect(camera.flash).toEqual(asBooted);
      expect(state.verify).toEqual({ diffBytes: 0, windowsRead: 31, badWindows: [] });
    },
  );
});
