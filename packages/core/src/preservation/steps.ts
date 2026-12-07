/**
 * The preservation pipeline as SIX RESUMABLE STEPS.
 *
 * `pipeline.ts` runs the whole operation in one call with cross-phase state in
 * locals — right for a process that stays alive, wrong for everything else: a
 * run that dies after the commit takes the restore source with it if the
 * backup only reaches disk at the end. This module splits the same operation
 * at the joints a crash actually leaves behind, so each step ends with
 * everything it produced in the caller's hands:
 *
 *   backup  — the 31 stock windows; the active-slot word (the bank the camera
 *             reports it entered); then EVERY bank read twice under the serve
 *             budget (the sweep's own row at the bank address, then ONE fresh
 *             arm on its own admitted boot). The bank the camera runs (the
 *             entered one, or the boot word's first) is the run's anchor: its
 *             reads go through the verified-arm ladder (a swallowed arm is
 *             re-armed once; garbage twice refuses with the power-cycle remedy;
 *             two plausible reads that differ stay a refusal), its factory
 *             plaintext is DERIVED (`solve.ts`: identity on the plain chain,
 *             the family's keystream solver on a cipher family) and gated, and
 *             its build is the run's. Every other bank is read the same two
 *             ways and derived as well; one that cannot be is recorded with the
 *             reason, never refused over. From those reads it records the boot
 *             facts (`banks.ts`: the word, each bank's check, the bank the next
 *             start enters) and the banks the person's choice writes. The
 *             standard dump archive is built offline from the assembled backup.
 *             Read-only. THIS is the pre-flash dump of every region the stock
 *             plan can read, handed over before anything write-shaped can run.
 *             A failed backup re-runs only past a power-cycle acknowledgement
 *             (`powerCycled`), because a retry against the same boot reads a
 *             spent reader.
 *   patch   — offline, no device: buildV1Patch from each writable bank's
 *             factory plaintext, refusing on every before-byte gate.
 *   commit  — the conjugated in-place patch into every chosen bank, staged
 *             image-length-only, committed on a session that NEVER resets
 *             (its post-commit flash state is the ground truth). Reads every
 *             chosen bank's head back BEFORE writing any: a bank that already
 *             holds the patch is not written again, a bank that changed any
 *             other way refuses the step before anything is written. Not
 *             replayed blind.
 *   drain   — the wire-89 reset on its own first session; then, on the first
 *             session after it, the active-slot word: a start that entered a
 *             bank this run did not patch stops the step before anything is
 *             armed. Then the whole 4 MiB through the widened window, DRAIN
 *             FIRST on its own single arm (the per-arm budget is consumed in
 *             asks; anything read before the drain shortens its reach —
 *             TESTING.md sec. 23.3).
 *   restore — every written bank's original content staged back, then one
 *             reset. A bank that already holds its original (a previous
 *             restore landed) is not written again.
 *   verify  — a fresh boot, the 31 windows re-read (every bank among them), 0
 *             differing bytes against the backup, and the run's final numbers.
 *
 * ---- the contract ---------------------------------------------------------
 *
 * Core never touches the filesystem. Each step RETURNS its bytes as
 * `Artifact[]`; the caller (CLI, web runner) persists them and rewrites the
 * run state after every step. Resume hands the state back in together with a
 * `loadArtifact(name)` callback that serves the checkpoint files — the backup
 * windows, each bank's capture, each bank's derived factory plaintext — from
 * wherever the caller keeps them. A step that cannot load what an earlier step
 * produced refuses with the reason, so `--from-step` cannot silently run
 * against a torn run directory.
 *
 * The state document is the whole cross-step world: everything a later step
 * needs (the boot facts, the banks, the chosen banks, the patch summaries, the
 * sha256 of every artifact a step produced) lives in it, so a resumed process
 * rebuilds nothing from guesses. It is JSON-shaped by construction:
 * `JSON.parse(JSON.stringify(state))` round-trips it — exactly how the CLI
 * persists it.
 * ==================================================================== */

import {
  buildOfflineDecryptManifest,
  makeOfflineDecryptReadme,
  manifestToJson,
} from '../archive/index.js';
import {
  bytesToHex,
  equalBytes,
  hexToBytes,
  hexUp,
  isoStamp,
  sha256hex,
  utf8,
  viewOf,
} from '../bytes.js';
import { CancelledError, SeekError } from '../errors.js';
import { bankParam, coreMessage, listParam, paramText, recordedParam } from '../message.js';
import { PROGRESS_WORDS } from '../progress-words.js';
import type { Artifact, Reporter } from '../events.js';
import { HEADER_OFFSET, HEADER_SIZE, IMAGE_MAGIC, parseImageHeader } from '../image/header.js';
import { FLASH_BASE, FLASH_SIZE } from '../profiles/modern-4x.js';
import { legacyReaderOp } from '../profiles/legacy-auth.js';
import { bankOfActiveSlotWord, bankWordsOf, lockedBootOrder } from '../profiles/locked-boot.js';
import { getProfile } from '../profiles/registry.js';
import type { WindowEntry } from '../profiles/types.js';
import type { SeekDevice } from '../protocol/client.js';
import { decryptDump } from '../workflows/decrypt.js';
import { profileInfoOf } from '../workflows/types.js';
import {
  BANK_KEYS,
  bankHoldsOf,
  commitOrderOf,
  preserveBootFactsOf,
  preserveChoiceOf,
  restoreOrderOf,
  frameRateImageRefusalMessage,
  frameRateImageWordsMessage,
  ownReadPatchRefusalMessage,
  ownReadPatchWordsMessage,
  unknownImageRefusalMessage,
  unknownImageWordsMessage,
  warmBootMarkOf,
  type BankHolds,
  type FrameRateBuild,
  type PreserveBankChoice,
  type PreserveBankRead,
  type PreserveBankRecord,
  type PreserveBootFacts,
} from './banks.js';
import {
  admissionNotesOf,
  PostResetWedgeError,
  PROBE_OFFSET,
  READ_CHUNK,
  STAGE_CHUNK,
  backupSlice,
  backupWindows,
  commitToBank,
  drainExact,
  drainWholePart,
  isWireStall,
  openProbedSession,
  postProcessDump,
  probeWidenedWindow,
  readVersion,
  resetDevice,
  rotatedDrainBase,
  unrotateDump,
  verifyAgainstBackup,
  type BackupResult,
  type SessionOpener,
  type WindowBytes,
} from './pipeline.js';
import {
  buildV1Patch,
  clearsArmCursor,
  conjugateCapture,
  locateOwnReadPatch,
  outsideLineRefusalMessage,
  preWideningRefusalMessage,
  stagedAcceptanceSum,
  stagedFormOf,
  type CommitRouteId,
  type DrainCapability,
  type PreserveFamilyId,
  type RestoreFormId,
  type StagedFormId,
  type V1Patch,
  routeNoteMessage,
} from './patch.js';
import { FPS_MEASURED_HZ, identifyFpsImage } from './fps-patch.js';
import { solvePlainFromCapture } from './solve.js';
import { bankDerivedWords, sentence, stagedFormWords } from './words.js';
import {
  BACKUP_WINDOW_COUNT,
  BANKS,
  BOOT_CONFIG_ADDRESS,
  BOOT_CONFIG_BYTES,
  WINDOW_BYTES,
  bankWindow,
  doubleReadWindows,
  isStaleDescriptorWord,
  preservationWindows,
  spentReaderDeriveMessage,
  spentReaderRefusalMessage,
  type BankKey,
} from './windows.js';

/* ==================================================================== *
 * the run state — the checkpoint document
 * ==================================================================== */

/** The six steps, in run order. */
import { errorCoreMessage, errorMessage } from '../errors.js';
import type { CoreMessage, CoreParam } from '../message.js';

/** A failed record without its error code: a later failure records its own, or none. */
function withoutErrorCode(record: PreserveStepRecord): PreserveStepRecord {
  const kept: { -readonly [K in keyof PreserveStepRecord]?: PreserveStepRecord[K] } = { ...record };
  delete kept.errorCode;
  return kept as PreserveStepRecord;
}

export type PreserveStepId = 'backup' | 'patch' | 'commit' | 'drain' | 'restore' | 'verify';

export const PRESERVE_STEP_IDS: readonly PreserveStepId[] = [
  'backup',
  'patch',
  'commit',
  'drain',
  'restore',
  'verify',
];

export function isPreserveStepId(value: string): value is PreserveStepId {
  return (PRESERVE_STEP_IDS as readonly string[]).includes(value);
}

/** The step that follows `step`; the run is `done` after verify. */
export function nextStepAfter(step: PreserveStepId): PreserveStepId | 'done' {
  const next = PRESERVE_STEP_IDS[PRESERVE_STEP_IDS.indexOf(step) + 1];
  return next ?? 'done';
}

/** One step's checkpoint record. `failed` keeps the error text, and the step
 *  can be re-run — unlike a `done` one, which refuses. */
export interface PreserveStepRecord {
  readonly status: 'done' | 'failed';
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly error?: string;
  /**
   * `error` as a code + params (`SeekError.coreMessage`), for the page. Absent in run files written before
   * it existed and for errors without a code: the page then shows `error`, the stored English.
   */
  readonly errorCode?: CoreMessage;
  readonly notes?: string;
  /** sha256 of every artifact the step emitted, by artifact name — what a
   *  later step (and `--print-state`) checks the run directory against. */
  readonly artifactShas?: Record<string, string>;
  /** Set on a FAILED backup record: the camera must be power-cycled before
   *  this step re-runs (a retry against the same boot can serve stale or
   *  blank window bytes — the 2026-10-02 incident). `describeStepGate`
   *  refuses a backup re-run until the caller asserts the power cycle
   *  (`powerCycled`), which core itself cannot observe. */
  readonly powerCycleRequired?: boolean;
  /** Set on a DONE restore record whose commit landed but whose reboot the
   *  host refused: the banks hold the original, and the camera runs the
   *  patched image from RAM until it is power-cycled. The verify then reads
   *  that boot, and says so. */
  readonly rebootRefused?: boolean;
}

/** One bank's patch, as the run state carries it after the patch step. */
export interface PreservePatchSummary {
  readonly sites: {
    readonly name: string;
    readonly offset: number;
    readonly before: number[];
    readonly after: number[];
  }[];
  readonly rebalanceWord: number;
  readonly stagedLength: number;
  readonly chunkCount: number;
  readonly patchedSha256: string;
  /** How many bytes the patched image differs from the factory one in — the
   *  bank's whole enumerated change, rebalance word included. */
  readonly diffCount: number;
  /** The patched image's arm tail zeroes the reader's whole cursor word — by
   *  a site (the 2014 trio builds' fifth) or by the build's own tail (the
   *  2016 line): the drain leaves the reader readable on its own boot. */
  readonly armResetsCursor: boolean;
}

/**
 * Whether the drain leaves the camera's reader readable on its own boot, so
 * the restore can read without a power cycle: every chosen bank's patch
 * zeroes the whole cursor word in its arm tail (TESTING.md secs. 35.4, 36).
 */
export function drainLeavesReaderReadable(
  state: Pick<PreserveRunState, 'targets' | 'banks'>,
): boolean {
  const targets = state.targets;
  if (targets === undefined || targets.length === 0 || state.banks === undefined) return false;
  return targets.every((key) => {
    const patch = state.banks?.[key].patch;
    return patch !== undefined && (patch.armResetsCursor || clearsArmCursor(patch.sites));
  });
}

export interface PreserveRunState {
  /** 3 — the current schema: the backup reads every bank and records which
   *  bank the next start enters, and the commit writes the banks the person
   *  chose (`targets`). No older schema loads. */
  version: 3;
  /** Timestamped (`preserve-2026-10-01T09-30-00Z`); names nothing on disk. */
  runId: string;
  createdAt: string;
  nextStep: PreserveStepId | 'done';
  steps: Partial<Record<PreserveStepId, PreserveStepRecord>>;
  /** What the person chose: the bank the next start enters (the default), one bank, or every bank. */
  choice: PreserveBankChoice;
  /** The banks the commit writes and the restore puts back, resolved from
   *  `choice` once the backup has read the banks. Undefined while the choice
   *  cannot be resolved (the plan says why). Fixed once the commit has run. */
  targets?: readonly BankKey[];
  /** The bank whose image the camera runs at the backup — the one it reports
   *  it entered, else the first the boot word names (the 1.3.0.8 FF build:
   *  recovery R). Its build is the run's build. */
  anchor?: BankKey;
  /** The boot facts the backup read: the word, each bank's check, the bank
   *  the next start enters, and why. */
  boot?: PreserveBootFacts;
  /** Every bank as the backup read it, and its patch after the patch step. */
  banks?: Readonly<Record<BankKey, PreserveBankRecord>>;
  /** How the run's build stores its banks (its cipher and acceptance family), shown as
   *  `build.storage`; it is only displayed, never used to decide anything. */
  buildStorage?: PreserveFamilyId;
  /** The version the camera reported at the backup, which the anchor's
   *  derived image agreed with. Every later step requires the camera to
   *  still report it. */
  expectedVersion?: string;
  /** The run's build id in the patch table (`compact-1.3.0.8-8hz`, ...). */
  buildId?: string;
  /** The run's build, as the plan print names it. */
  buildLabel?: string;
  /** How the wire-80 staged bytes relate to the patched plaintext. */
  stagedForm?: StagedFormId;
  /** How (and whether) the restore step can put a bank back through the
   *  running app's own commit path ('none' on the FF build). */
  restoreForm?: RestoreFormId;
  /** Which bank the build's patch may be committed into (`recovery-only` for
   *  the 1.3.0.8-FF build). */
  route?: CommitRouteId;
  /** Why, as text a person can act on (the recovery-slot bootloader fact). */
  routeNote?: string | null;
  /** What the drain step may promise on this build, as measured. */
  capability?: DrainCapability;
  /** The wire-79 read size the drain asks for, in bytes. Default READ_CHUNK
   *  (64 — one EP0 packet, the ask measured exact on silicon, TESTING.md
   *  sec. 28.3); the emulator suites pass 64 explicitly. */
  drainChunk?: number;
  /** The anchor bank's expected as-booted image prefix (plain XOR keystream),
   *  hex, when the slot key is known — the strongest pre-write capture gate. */
  expectedSlotPrefix?: string;
  /** The bank the camera reported it entered after the drain's reset, or
   *  null when it could not be read. Set by a completed drain. */
  drainEntered?: BankKey | null;
  /** The dump shas, after drain. */
  rawDumpSha256?: string;
  deliveredSha256?: string;
  /** The verify step's outcome, after verify. */
  verify?: { diffBytes: number; windowsRead: number; badWindows: number[] };
  /** Post-reset retry attempts for the drain and verify ladders. */
  postResetAttempts?: number;
}

/* ==================================================================== *
 * the artifact names
 * ==================================================================== */

export const PRESERVE_BACKUP_FILE = 'preserve_backup_windows.bin';
export const PRESERVE_DUMP_PATCHED_FILE = 'preserve_dump_patched.bin';
export const PRESERVE_DUMP_ORIGINAL_FILE = 'preserve_dump_original.bin';
/** The verify step's re-read of the 31 windows after the restore, assembled
 *  at its flash addresses like the backup (erased 0xFF between) — the second
 *  stock read of the run, kept so it can be compared with the backup offline. */
export const PRESERVE_VERIFY_FILE = 'preserve_verify_windows.bin';

/** The run state document a checkpointing caller rewrites after every step. */
export const PRESERVE_RUN_STATE_FILE = 'preserve_run.json';

/** The manifest and README of the dump archive the backup step emits. */
export const PRESERVE_DUMP_MANIFEST_FILE = 'manifest.json';
export const PRESERVE_DUMP_README_FILE = 'README.md';

/** One bank's agreed capture (its 64 KiB as stored), emitted by the backup
 *  step for every bank the run can write. The restore source. */
export function preserveCaptureFile(bank: BankKey): string {
  return `preserve_bank_${bank}_capture.bin`;
}

/** One bank's factory plaintext, DERIVED from its capture by the backup step:
 *  what its patch is built from, and what a cipher family's restore stages. */
export function preservePlainFile(bank: BankKey): string {
  return `preserve_bank_${bank}_plain.bin`;
}

/** One bank's patched image, built by the patch step. */
export function preservePatchedFile(bank: BankKey): string {
  return `preserve_bank_${bank}_patched.bin`;
}

/** Every per-bank artifact name, in A, B, R order — capture, plain, patched. */
export const PRESERVE_BANK_FILES: readonly string[] = BANK_KEYS.flatMap((key) => [
  preserveCaptureFile(key),
  preservePlainFile(key),
  preservePatchedFile(key),
]);

/** Serves one checkpoint artifact by name, or null when the caller does not
 *  have it — which a step that needs it turns into a refusal, never a gap. */
export type PreserveArtifactLoader = (name: string) => Promise<Uint8Array | null>;

/* ==================================================================== *
 * creating a run (offline)
 * ==================================================================== */

export interface CreatePreserveRunOptions {
  /** Default: `preserve-<isoStamp>`. */
  readonly runId?: string;
  /** Injectable clock for the timestamps, so tests are reproducible. */
  readonly now?: () => Date;
  /** Which banks the run writes. Default: the bank the next start enters. */
  readonly banks?: PreserveBankChoice;
  readonly drainChunk?: number;
  readonly expectedSlotPrefix?: Uint8Array;
  readonly postResetAttempts?: number;
}

export interface CreatedPreserveRun {
  readonly state: PreserveRunState;
}

/**
 * Create a run state. Offline: no device, no filesystem — the caller chooses
 * where the run lives and writes `state` out as `preserve_run.json` BEFORE
 * the first step, so even a crash during the backup leaves a resumable run.
 *
 * There is NO image argument and nothing to detect yet: the factory
 * plaintext always derives from the camera itself, and the banks the choice
 * names are resolved once the backup has read them (`runBackupStep`).
 */
export function createPreserveRun(
  options: CreatePreserveRunOptions = {},
): Promise<CreatedPreserveRun> {
  /* The Promise shape is kept on purpose: every caller (CLI, web runner,
   * tests) awaits this entry point. */
  const now = options.now ?? ((): Date => new Date());
  const state: PreserveRunState = {
    version: 3,
    runId: options.runId ?? `preserve-${isoStamp(now())}`,
    createdAt: now().toISOString(),
    nextStep: 'backup',
    steps: {},
    choice: options.banks ?? 'next-start',
    ...(options.drainChunk === undefined ? {} : { drainChunk: options.drainChunk }),
    ...(options.expectedSlotPrefix === undefined
      ? {}
      : { expectedSlotPrefix: bytesToHex(options.expectedSlotPrefix) }),
    ...(options.postResetAttempts === undefined
      ? {}
      : { postResetAttempts: options.postResetAttempts }),
  };
  return Promise.resolve({ state });
}

/**
 * Choose the banks a run writes, before its commit. Offline. Refuses before
 * the backup has read the banks, once the commit has been run or tried (what
 * it wrote is what the restore must put back), and when the run cannot write
 * what the choice names (the reason is the choice's own).
 */
export function choosePreserveBanks(
  state: PreserveRunState,
  choice: PreserveBankChoice,
): PreserveRunState {
  if (state.steps.backup?.status !== 'done') {
    const message = coreMessage(
      'preserve.banks.beforeBackup',
      {},
      'the banks are chosen after the backup, which reads them — run the backup first',
    );
    throw new SeekError('pipeline/refused', message.text, { coreMessage: message });
  }
  if (state.steps.commit !== undefined) {
    const targets = state.targets ?? [];
    const banks =
      targets.length === 0
        ? coreMessage('preserve.banks.none', {}, 'no bank')
        : listParam(
            targets.map((key) => bankParam(key)),
            'comma',
          );
    const message = coreMessage(
      'preserve.banks.afterCommit',
      { banks },
      `the banks cannot change once the commit has run or been tried: this run writes ` +
        `${paramText(banks)}, and the restore puts ` +
        'back exactly those',
    );
    throw new SeekError('pipeline/refused', message.text, { coreMessage: message });
  }
  const verdict = preserveChoiceOf(state, choice);
  if (verdict.banks === null) {
    throw new SeekError(
      'pipeline/refused',
      verdict.what,
      verdict.whatMessage === undefined ? {} : { coreMessage: verdict.whatMessage },
    );
  }
  return { ...state, choice, targets: verdict.banks };
}

/* ==================================================================== *
 * the gates — what each step requires, as text a person can act on
 * ==================================================================== */

async function loadCheckpoint(
  state: PreserveRunState,
  loadArtifact: PreserveArtifactLoader,
  name: string,
  producer: PreserveStepId,
): Promise<Uint8Array> {
  const bytes = await loadArtifact(name);
  if (bytes === null) {
    throw new SeekError(
      'pipeline/refused',
      `this step needs ${name}, which the ${producer} step writes, and the run directory does ` +
        'not hold it — put the file back from your copy of the run zip (or the run ' +
        'directory) before this step can run',
    );
  }
  const recorded =
    state.steps.backup?.artifactShas?.[name] ?? state.steps.patch?.artifactShas?.[name];
  if (recorded !== undefined) {
    const actual = await sha256hex(bytes);
    if (actual !== recorded) {
      throw new SeekError(
        'pipeline/refused',
        `${name} changed since the step that wrote it recorded it (recorded sha256 ${recorded}, ` +
          `the file is ${actual}) — a checkpoint file must not be edited underneath a run`,
      );
    }
  }
  return bytes;
}

/** One bank's factory plaintext, as the backup step derived it (a run
 *  artifact, sha-checked against the backup's record). */
function loadPlain(
  state: PreserveRunState,
  loadArtifact: PreserveArtifactLoader,
  bank: BankKey,
): Promise<Uint8Array> {
  return loadCheckpoint(state, loadArtifact, preservePlainFile(bank), 'backup');
}

const isDone = (state: PreserveRunState, id: PreserveStepId): boolean =>
  state.steps[id]?.status === 'done';

/**
 * A step named at the start of a gate sentence. Its English is the step's id, as the CLI takes it
 * (`--from-step patch`); the page names the step as its chip does (core:preserve.stepId.*).
 */
function stepId(step: PreserveStepId): CoreMessage {
  return coreMessage(`preserve.stepId.${step}`, {}, step);
}

/**
 * Why a step cannot run now, as messages (`describeStepGate` says their English). `{step}` and `{next}`
 * are the run's step ids (backup, patch, commit, drain, restore, verify), as the CLI names them.
 */
export const PRESERVE_GATE = {
  /** The run's build when the run has no label and no version for it yet. */
  detectedBuild: coreMessage('preserve.gate.detectedBuild', {}, 'the detected build'),
  /** A failed backup's recorded error, when it recorded none. */
  noErrorText: coreMessage('preserve.gate.noErrorText', {}, '(no error text)'),
  runDone: (run: string): CoreMessage =>
    coreMessage(
      'preserve.gate.runDone',
      { run },
      `this run is done — every step completed (run ${run})`,
    ),
  stepDone: (step: string, finished: string | undefined, next: string): CoreMessage =>
    finished === undefined
      ? coreMessage(
          'preserve.gate.stepDoneUnknownTime',
          { step, next },
          `${step} is already done in this run (finished at an unknown time)` +
            ` — resume continues at ${next}`,
        )
      : coreMessage(
          'preserve.gate.stepDone',
          { step, finished, next },
          `${step} is already done in this run (finished ${finished})` +
            ` — resume continues at ${next}`,
        ),
  backupRerun: (done: readonly string[], next: string): CoreMessage =>
    coreMessage(
      'preserve.gate.backupRerun',
      { steps: done.join(', '), next },
      'the backup cannot re-run: this run has already completed ' +
        `${done.join(', ')} and its next step is ${next} — use --resume`,
    ),
  /** `error`: the failed backup's recorded error, or NO_ERROR_TEXT. */
  powerCycle: (error: CoreParam): CoreMessage =>
    coreMessage(
      'preserve.gate.powerCycle',
      { error },
      'the previous backup attempt failed, and the camera must be POWER-CYCLED before ' +
        'this step runs again — a retry on the same start can read stale or blank bytes ' +
        '(measured: a retried backup read the bootloader’s start-up word in place of the ' +
        'boot-config record). Power-cycle the camera (unplug and replug it, or use its power ' +
        'switch), then run the backup again and confirm the power cycle when asked: the run ' +
        'cannot see it happen. The recorded failure: ' +
        paramText(error),
    ),
  patchAfterBackup: coreMessage(
    'preserve.gate.patchAfterBackup',
    { step: stepId('patch') },
    'patch runs after the backup: the run takes the dump of every region the stock plan ' +
      'can read and persists it BEFORE anything else happens — that backup is the only ' +
      'copy of this camera. Run the backup step first.',
  ),
  commitAfterBackup: coreMessage(
    'preserve.gate.commitAfterBackup',
    { step: stepId('commit') },
    'commit runs after the backup (see the patch step)',
  ),
  commitAfterPatch: coreMessage(
    'preserve.gate.commitAfterPatch',
    { step: stepId('commit') },
    'commit runs after the patch step, which records what it stages',
  ),
  commitNeedsPatch: (keys: readonly BankKey[]): CoreMessage =>
    coreMessage(
      'preserve.gate.commitNeedsPatch',
      {
        step: stepId('commit'),
        banks: listParam(
          keys.map((key) => bankParam(key)),
          'comma',
        ),
      },
      `commit needs the patch of ${keys.map(bankWordsOf).join(', ')}, and the patch ` +
        'step recorded none — run the patch step again',
    ),
  commitFiles: (missing: readonly string[]): CoreMessage =>
    coreMessage(
      'preserve.gate.commitFiles',
      { step: stepId('commit'), files: listParam(missing, 'comma') },
      'commit requires the backup files in the run directory and they are missing: ' +
        `${missing.join(', ')} — without them a commit has no restore source, so it refuses`,
    ),
  drainNoCommit: coreMessage(
    'preserve.gate.drainNoCommit',
    { step: stepId('drain') },
    'drain reads the PATCHED part through the widened window, and this run has no ' +
      'completed commit — the drain would stall on a stock camera. Run (or resume at) ' +
      'the commit first, or jump explicitly (allowJump) if the commit landed without ' +
      'its checkpoint.',
  ),
  /** `note`: the capability table's note for the build (English, as the table says it). */
  drainRefused: (build: CoreParam, note: string): CoreMessage =>
    coreMessage(
      'preserve.gate.drainRefused',
      { build, note },
      `the drain step refuses on ${paramText(build)}: ${note}`,
    ),
  drainHazard: (build: CoreParam, sites: readonly number[], key: BankKey): CoreMessage => {
    const at = sites.map((offset) => hexUp(offset)).join(', ');
    return coreMessage(
      'preserve.gate.drainHazard',
      {
        build,
        sites: listParam(
          sites.map((offset) => hexUp(offset)),
          'comma',
        ),
        bank: bankParam(key),
      },
      `the drain step refuses on ${paramText(build)}: ` +
        'starting the whole-flash read on this build’s unpatched firmware crashes the ' +
        'camera (it reads from a value that is not a flash address; measured on the ' +
        'emulator: 32 KiB served, then the camera faulted). The change that makes the read ' +
        'safe is at ' +
        at +
        `, and it is not among the changes this run recorded for ${bankWordsOf(key)} — ` +
        'run the patch step (and land the write) before the whole-flash read.',
    );
  },
  drainFiles: (missing: readonly string[]): CoreMessage =>
    coreMessage(
      'preserve.gate.drainFiles',
      { step: stepId('drain'), files: listParam(missing, 'comma') },
      `drain needs ${missing.join(', ')} (the delivered dump is post-processed with each ` +
        'written bank’s capture) and it is not in the run directory',
    ),
  restoreNoCommit: coreMessage(
    'preserve.gate.restoreNoCommit',
    { step: stepId('restore') },
    'restore puts the original banks back over the patch, and this run has no completed ' +
      'commit — there is nothing it can be reverting. Run (or resume at) the commit ' +
      'first, or jump explicitly (allowJump) to restore an already-patched camera.',
  ),
  restoreNeedsPatch: coreMessage(
    'preserve.gate.restoreNeedsPatch',
    { step: stepId('restore') },
    'restore needs each written bank’s patch summary (for the staged length) — run the patch step first',
  ),
  restoreNoForm: (build: CoreParam): CoreMessage =>
    coreMessage(
      'preserve.gate.restoreNoForm',
      { build },
      `the restore step refuses on ${paramText(build)}: no form of the original ` +
        'firmware passes the camera’s own check and also stores back as the original ' +
        'bytes — the original firmware’s check sum is 0xB7AB9D17 (measured), not the ' +
        '0xFFFF the camera demands. This run ends with the complete image in hand and the ' +
        'patch in place; the original content can only go back with a full-flash programmer.',
    ),
  restoreFiles: (missing: readonly string[]): CoreMessage =>
    coreMessage(
      'preserve.gate.restoreFiles',
      { step: stepId('restore'), files: listParam(missing, 'comma') },
      `restore needs ${missing.join(', ')} (the original of each written bank, from the ` +
        'backup step) and it is not in the run directory',
    ),
  verifyNoRestore: coreMessage(
    'preserve.gate.verifyNoRestore',
    { step: stepId('verify') },
    'verify compares a fresh boot against the backup, and this run has no completed ' +
      'restore — a patched bank would show as diffs. Run (or resume at) the restore ' +
      'first, or jump explicitly (allowJump) if the restore landed without its checkpoint.',
  ),
  verifyNeedsBackup: (file: string): CoreMessage =>
    coreMessage(
      'preserve.gate.verifyNeedsBackup',
      { step: stepId('verify'), file },
      `verify needs ${file} (the comparison's reference) and it is not in ` + 'the run directory',
    ),
  needsBanks: (step: string): CoreMessage =>
    coreMessage(
      'preserve.gate.needsBanks',
      { step },
      `${step} needs the banks the backup step read, and the state has none`,
    ),
  /** `what`: why the run's choice offers no bank (preserveChoiceOf's `what`). */
  noBanks: (what: CoreParam): CoreMessage =>
    coreMessage(
      'preserve.gate.noBanks',
      { what },
      `no banks are chosen for this run: ${paramText(what)}`,
    ),
  /** `why`: the bank's recorded refusal. */
  bankRefused: (key: BankKey, why: CoreParam): CoreMessage =>
    coreMessage(
      'preserve.gate.bankRefused',
      { bank: bankParam(key), why },
      `${bankWordsOf(key)} cannot be written: ${paramText(why)}`,
    ),
  /** `note`: the build's route note. */
  recoveryOnly: (note: string, key: BankKey): CoreMessage =>
    coreMessage(
      'preserve.gate.recoveryOnly',
      { note: routeNoteMessage(note), bank: bankParam(key) },
      `this build's patch boots from recovery R only: ${note} — the run ` +
        `would write ${bankWordsOf(key)}, where the bootloader never runs it`,
    ),
} as const;

/** The run's build in a gate's words: its label, its firmware, or "the detected build". */
function gateBuildParam(state: PreserveRunState): CoreMessage | string {
  if (state.buildLabel !== undefined) return state.buildLabel;
  return state.expectedVersion === undefined
    ? PRESERVE_GATE.detectedBuild
    : coreMessage(
        'preserve.build.firmware',
        { version: state.expectedVersion },
        `firmware ${state.expectedVersion}`,
      );
}

/** Why the chosen banks cannot be written, or null. Shared by the steps that
 *  touch them. */
function targetsRefusal(state: PreserveRunState, step: PreserveStepId): CoreMessage | null {
  const targets = state.targets;
  if (state.banks === undefined || state.boot === undefined) {
    return PRESERVE_GATE.needsBanks(step);
  }
  if (targets === undefined || targets.length === 0) {
    const choice = preserveChoiceOf(state, state.choice);
    return PRESERVE_GATE.noBanks(recordedParam(choice.whatMessage, choice.what));
  }
  for (const key of targets) {
    const bank = state.banks[key];
    if (bank.refused !== null) {
      return PRESERVE_GATE.bankRefused(key, recordedParam(bank.refusedMessage, bank.refused));
    }
    if (state.route === 'recovery-only' && key !== 'r') {
      return PRESERVE_GATE.recoveryOnly(state.routeNote ?? '', key);
    }
  }
  return null;
}

async function missingFiles(
  loadArtifact: PreserveArtifactLoader,
  names: readonly string[],
): Promise<string[]> {
  const missing: string[] = [];
  for (const name of names) {
    if ((await loadArtifact(name)) === null) missing.push(name);
  }
  return missing;
}

/**
 * Why `step` cannot run against `state` right now, or null when it can.
 *
 * The run's rule, in gate order: the available regions are dumped and
 * persisted (backup) before the patch is built; the banks are chosen and
 * their patches exist before anything write-shaped; the commit exists before
 * anything that reads the patched part; and the restore exists before the
 * verify that proves it. A step that is already `done` always refuses —
 * re-running a completed step is never what a resume wants.
 *
 * `options.allowJump` relaxes exactly the three ORDERING gates past the
 * commit (drain/restore without a completed commit, verify without a
 * completed restore) — nothing else. The operator who jumps explicitly is
 * asserting the writes landed without their checkpoints; the artifact and
 * file gates stay absolute (a jump cannot fabricate a restore source), the
 * commit step's own gates never relax, and the wire stays protected by the
 * step-level checks that remain (the commit pre-check, the restore
 * already-original detection, verify's 0-diff proof).
 *
 * `options.powerCycled` is the same shape of honesty on the backup's retry:
 * a FAILED backup record re-runs only past an explicit assertion that the
 * camera was power-cycled since the failure. Core cannot observe a power
 * cycle — the flag is an assertion by the front end.
 */
export async function describeStepGate(
  step: PreserveStepId,
  state: PreserveRunState,
  loadArtifact: PreserveArtifactLoader,
  options: { readonly allowJump?: boolean; readonly powerCycled?: boolean } = {},
): Promise<string | null> {
  return (await stepGateMessage(step, state, loadArtifact, options))?.text ?? null;
}

/** `describeStepGate` as a message, for the page. */
export async function stepGateMessage(
  step: PreserveStepId,
  state: PreserveRunState,
  loadArtifact: PreserveArtifactLoader,
  options: { readonly allowJump?: boolean; readonly powerCycled?: boolean } = {},
): Promise<CoreMessage | null> {
  if (state.nextStep === 'done') {
    return PRESERVE_GATE.runDone(state.runId);
  }
  const mine = state.steps[step];
  if (mine?.status === 'done') {
    return PRESERVE_GATE.stepDone(step, mine.finishedAt, state.nextStep);
  }

  const jump = options.allowJump === true;
  const doneSteps = PRESERVE_STEP_IDS.filter((id) => isDone(state, id));
  switch (step) {
    case 'backup': {
      if (doneSteps.length > 0) {
        return PRESERVE_GATE.backupRerun(doneSteps, state.nextStep);
      }
      /* THE RETRY GATE: a failed backup re-runs only past the power-cycle
       * acknowledgement. The camera's window reader is budgeted per boot, and
       * the incident this gate exists for is a backup attempt + retry
       * back-to-back with no reset — the second pass served stale and blank
       * descriptor bytes. */
      if (
        state.steps.backup?.status === 'failed' &&
        state.steps.backup.powerCycleRequired === true &&
        options.powerCycled !== true
      ) {
        const recorded = state.steps.backup.error;
        return PRESERVE_GATE.powerCycle(
          recorded === undefined
            ? PRESERVE_GATE.noErrorText
            : recordedParam(state.steps.backup.errorCode, recorded),
        );
      }
      return null;
    }
    case 'patch': {
      if (!isDone(state, 'backup')) return PRESERVE_GATE.patchAfterBackup;
      return null;
    }
    case 'commit': {
      if (!isDone(state, 'backup')) return PRESERVE_GATE.commitAfterBackup;
      if (!isDone(state, 'patch')) return PRESERVE_GATE.commitAfterPatch;
      const targets = targetsRefusal(state, 'commit');
      if (targets !== null) return targets;
      const unpatched = (state.targets ?? []).filter(
        (key) => state.banks?.[key].patch === undefined,
      );
      if (unpatched.length > 0) return PRESERVE_GATE.commitNeedsPatch(unpatched);
      const missing = await missingFiles(loadArtifact, [
        PRESERVE_BACKUP_FILE,
        ...(state.targets ?? []).flatMap((key) => [
          preserveCaptureFile(key),
          preservePlainFile(key),
        ]),
      ]);
      if (missing.length > 0) return PRESERVE_GATE.commitFiles(missing);
      return null;
    }
    case 'drain': {
      if (!isDone(state, 'commit') && !jump) return PRESERVE_GATE.drainNoCommit;
      const targets = targetsRefusal(state, 'drain');
      if (targets !== null) return targets;
      /* The capability table, consulted where it bites: a build with no
       * whole-part drain gets the documented reason, not a stall on the wire
       * (the 1.0.3.2 builds' EP0 sessions die at ~64-81 KB). */
      if (state.capability !== undefined && !state.capability.wholePart) {
        return PRESERVE_GATE.drainRefused(gateBuildParam(state), state.capability.note);
      }
      /* THE MODE-2 HAZARD ORDERING: on the builds whose factory mode-2 row
       * arms *(0x14000000), the nop that makes the arm safe is part of the
       * patch — every chosen bank's recorded patch must carry the hazard
       * site, or the arm is refused before it can fault the camera. */
      const hazardSites = state.capability?.modeTwoHazardSites;
      if (hazardSites !== undefined && hazardSites.length > 0) {
        for (const key of state.targets ?? []) {
          const recorded = new Set(
            (state.banks?.[key].patch?.sites ?? []).map((site) => site.offset),
          );
          const missing = hazardSites.filter((offset) => !recorded.has(offset));
          if (missing.length > 0) {
            return PRESERVE_GATE.drainHazard(gateBuildParam(state), missing, key);
          }
        }
      }
      const missing = await missingFiles(
        loadArtifact,
        (state.targets ?? []).map(preserveCaptureFile),
      );
      if (missing.length > 0) return PRESERVE_GATE.drainFiles(missing);
      return null;
    }
    case 'restore': {
      if (!isDone(state, 'commit') && !jump) return PRESERVE_GATE.restoreNoCommit;
      const targets = targetsRefusal(state, 'restore');
      if (targets !== null) return targets;
      if ((state.targets ?? []).some((key) => state.banks?.[key].patch === undefined)) {
        return PRESERVE_GATE.restoreNeedsPatch;
      }
      if (state.restoreForm === 'none') {
        return PRESERVE_GATE.restoreNoForm(gateBuildParam(state));
      }
      /* A cipher family's restore stages the FACTORY image in the build's
       * staged form (the commit's own transform turns it back into the
       * original slot bytes) — so it needs the derived plaintext, which the
       * 'plain' families never do (they stage the capture verbatim). */
      const needsPlain = state.stagedForm !== undefined && state.stagedForm !== 'plain';
      const missing = await missingFiles(
        loadArtifact,
        (state.targets ?? []).flatMap((key) =>
          needsPlain
            ? [preserveCaptureFile(key), preservePlainFile(key)]
            : [preserveCaptureFile(key)],
        ),
      );
      if (missing.length > 0) return PRESERVE_GATE.restoreFiles(missing);
      return null;
    }
    case 'verify': {
      if (!isDone(state, 'restore') && !jump) return PRESERVE_GATE.verifyNoRestore;
      if ((await loadArtifact(PRESERVE_BACKUP_FILE)) === null) {
        return PRESERVE_GATE.verifyNeedsBackup(PRESERVE_BACKUP_FILE);
      }
      return null;
    }
  }
}

/* ==================================================================== *
 * running one step
 * ==================================================================== */

export interface PreserveStepOutcome {
  /** The updated state — a new object; the input is never mutated. Persist it
   *  after writing the artifacts. */
  readonly state: PreserveRunState;
  /** Everything the step produced, in the order it produced it. The caller
   *  writes these (atomically) and then the state. */
  readonly artifacts: readonly Artifact[];
}

/**
 * Run one step of a preservation run.
 *
 * Every failure is a thrown error — `SeekError` with code `pipeline/refused`
 * for the gates and the proofs. A checkpointing caller persists the failed
 * step with `recordStepFailure` before exiting; a `CancelledError` is never
 * recorded: an interrupted run's previous checkpoint stands, and a resume
 * re-runs the step from the top.
 */
export async function runPreserveStep(
  step: PreserveStepId,
  opener: SessionOpener,
  state: PreserveRunState,
  loadArtifact: PreserveArtifactLoader,
  reporter: Reporter,
  signal?: AbortSignal,
  options: { readonly allowJump?: boolean; readonly powerCycled?: boolean } = {},
): Promise<PreserveStepOutcome> {
  const refusal = await stepGateMessage(step, state, loadArtifact, options);
  if (refusal !== null) {
    throw new SeekError('pipeline/refused', refusal.text, { coreMessage: refusal });
  }

  const startedAt = new Date().toISOString();
  const fresh: PreserveRunState = { ...state, steps: { ...state.steps } };
  switch (step) {
    case 'backup':
      return runBackupStep(fresh, opener, reporter, signal, startedAt);
    case 'patch':
      return runPatchStep(fresh, loadArtifact, reporter, signal, startedAt);
    case 'commit':
      return runCommitStep(fresh, opener, loadArtifact, reporter, signal, startedAt);
    case 'drain':
      return runDrainStep(fresh, opener, loadArtifact, reporter, signal, startedAt);
    case 'restore':
      return runRestoreStep(fresh, opener, loadArtifact, reporter, signal, startedAt);
    case 'verify':
      return runVerifyStep(fresh, opener, loadArtifact, reporter, signal, startedAt);
  }
}

/**
 * The failed-step record a checkpointing caller persists when a step threw.
 * (A cancellation is NOT recorded — an interrupted run's previous checkpoint
 * stands.) A failed BACKUP record carries `powerCycleRequired`: the retry
 * gate refuses its re-run until the front end asserts the camera was
 * power-cycled, because a retry against the same boot is exactly how the
 * 2026-10-02 incident turned a refused backup into a stale-byte second pass.
 */
export function recordStepFailure(
  state: PreserveRunState,
  step: PreserveStepId,
  error: unknown,
): PreserveRunState {
  const previous = state.steps[step];
  /* A drain that stopped because the start entered a bank the run did not patch: another drain
   * would enter the same bank, so the run goes on to the restore (TESTING.md 42.98). */
  const entered = step === 'drain' ? unpatchedStartOf(error) : null;
  const code = errorCoreMessage(error);
  return {
    ...state,
    ...(entered === null ? {} : { nextStep: 'restore' as const, drainEntered: entered }),
    steps: {
      ...state.steps,
      [step]: {
        ...(previous?.status === 'failed' ? withoutErrorCode(previous) : {}),
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
        ...(code === undefined ? {} : { errorCode: code }),
        finishedAt: new Date().toISOString(),
        ...(step === 'backup' ? { powerCycleRequired: true } : {}),
      },
    },
  };
}

/**
 * The bank a drain's error says the start entered, when the drain stopped before it armed anything
 * because the run did not patch that bank (`enteredUnpatchedRefusal`); null for any other error.
 */
export function unpatchedStartOf(error: unknown): BankKey | null {
  if (!(error instanceof SeekError)) return null;
  const entered = error.detail?.entered;
  return entered === 'a' || entered === 'b' || entered === 'r' ? entered : null;
}

/** What a front end says of that stop, in place of a failure: the run planned for it. */
export const PRESERVE_UNPATCHED_START_STOP_MESSAGE: CoreMessage = coreMessage(
  'preserve.unpatchedStart.stop',
  {},
  'Stopped before the whole-flash read: the camera started a bank this run did not patch, so ' +
    'nothing was read.',
);
export const PRESERVE_UNPATCHED_START_STOP = PRESERVE_UNPATCHED_START_STOP_MESSAGE.text;

/**
 * Whether the run's whole-flash read stopped as planned (the start entered a bank the run did
 * not patch): the next step is the restore, and running the read again would enter the same
 * bank. A front end offers the restore here, not another try (TESTING.md 42.101).
 */
export function preserveStoppedForRestore(state: PreserveRunState): boolean {
  return state.steps.drain?.status === 'failed' && state.nextStep === 'restore';
}

/**
 * Whether the camera still runs Preserve's temporary patch, by the run's record: the write is on
 * record (or the backup found a bank holding Preserve's own read patch, TESTING.md 42.113) and the
 * restore has not completed. A build whose restore cannot run (`restoreForm` 'none', the 1.3.0.8 FF
 * build) is not counted: no step of this run puts its patch back. A front end warns, and asks
 * before the page is left, until the restore is done (TESTING.md 42.114).
 */
export function preservePatchOnCamera(state: PreserveRunState): boolean {
  if (state.restoreForm === 'none') return false;
  if (state.steps.restore?.status === 'done') return false;
  return (
    state.steps.commit?.status === 'done' ||
    BANK_KEYS.some((key) => state.banks?.[key].heldReadPatch !== undefined)
  );
}

/** The action after that stop, in words: the restore, not the read again. */
export const PRESERVE_UNPATCHED_START_NEXT_MESSAGE: CoreMessage = coreMessage(
  'preserve.unpatchedStart.next',
  {},
  'Next: the restore puts every written bank back. The whole-flash read is not tried again: ' +
    'the camera would start the same bank.',
);
export const PRESERVE_UNPATCHED_START_NEXT = PRESERVE_UNPATCHED_START_NEXT_MESSAGE.text;

/**
 * The run's ending, for the last screen and the last lines: a run whose whole-flash read ran
 * delivered the complete image; one whose drain stopped (the start entered a bank it did not
 * patch) put the banks back and has no complete image, and says so.
 */
export function preserveDoneWords(state: PreserveRunState): {
  readonly title: string;
  readonly detail: string;
} {
  const done = preserveDoneMessages(state);
  return { title: done.title.text, detail: done.detail.text };
}

/** `preserveDoneWords` as messages, for the page. */
export function preserveDoneMessages(state: PreserveRunState): {
  readonly title: CoreMessage;
  readonly detail: CoreMessage;
} {
  if (state.deliveredSha256 !== undefined) {
    return {
      title: coreMessage('preserve.done.title', {}, 'Done — your firmware is preserved'),
      detail: coreMessage(
        'preserve.done.detail',
        {},
        "The complete image is the camera's whole original flash, and the camera itself is back " +
          'exactly as it was.',
      ),
    };
  }
  const blocks = state.verify === undefined ? '' : ` ${String(state.verify.windowsRead)}`;
  const detail =
    'The whole-flash read did not run, so this run has no complete image of the flash. Every ' +
    `written bank was put back, and a fresh read of the${blocks} blocks a normal dump reaches ` +
    'matches the backup. For the complete image, start a new run with a choice that includes ' +
    'the bank the next start enters.';
  return {
    title: coreMessage(
      'preserve.done.titleNoImage',
      {},
      'Done — the camera is back as it was; there is no complete image',
    ),
    detail:
      state.verify === undefined
        ? coreMessage('preserve.done.detailNoImage', {}, detail)
        : coreMessage(
            'preserve.done.detailNoImageCount',
            { blocks: String(state.verify.windowsRead) },
            detail,
          ),
  };
}

/* ---- shared step plumbing ---------------------------------------------- */

function assertLive(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new CancelledError();
}

async function gateVersion(device: SeekDevice, state: PreserveRunState): Promise<string> {
  const version = await readVersion(device);
  if (state.expectedVersion === undefined) {
    fail('the run state carries no expected version — the backup step has not derived the image');
  }
  if (version !== state.expectedVersion) {
    const message = preserveOtherVersionMessage(version, state.expectedVersion);
    throw new SeekError('pipeline/refused', message.text, { coreMessage: message });
  }
  applyReaderOp(device, version);
  return version;
}

/**
 * Point the session's window reads at the build's reader wire. The version
 * read itself (0x4E) is version-agnostic and always runs first; everything
 * that reads a WINDOW on this generation reads through `device.windowReadOp`,
 * and the 0.7.x builds answer on wire 88, not 79 (their method table puts the
 * read handler in 0x4F's setter column and 0x4F stalls for every request
 * length — measured, FW-V1 doc 36 sec. 36.5.0). Applied at EVERY session
 * open, before the first window read: the backup step from the version it
 * just read, every later step from the version the state pins.
 */
function applyReaderOp(device: SeekDevice, version: string | null | undefined): void {
  device.windowReadOp = legacyReaderOp(version ?? null);
}

/**
 * The active-slot word: GetFirmwareInfo selector 10 returns the firmware's
 * roots record, and its +8 is the bank the bootloader entered at this start
 * (0 A, 1 B, 2 R; TESTING.md 42.53, 42.56). Not a window read. Null when the
 * camera does not answer the selector.
 */
async function readActiveSlotWord(device: SeekDevice): Promise<number | null> {
  const roots = await device.tryFwInfo(10, 64, 'the active-slot word (firmware info roots)');
  return roots !== null && roots.length >= 12 ? viewOf(roots).getUint32(8, true) : null;
}

function expectedPrefixOf(state: PreserveRunState): Uint8Array | undefined {
  return state.expectedSlotPrefix === undefined ? undefined : hexToBytes(state.expectedSlotPrefix);
}

function fail(message: string | CoreMessage): never {
  if (typeof message === 'string') throw new SeekError('pipeline/refused', message);
  throw new SeekError('pipeline/refused', message.text, { coreMessage: message });
}

/**
 * Why a step stopped, as messages for the page (the run file keeps the English as `error` and the message
 * as `errorCode`). The refusals that only a broken run file can reach stay English.
 */
export const PRESERVE_FAIL = {
  notInBackup: (bank: BankKey, address: number): CoreMessage =>
    coreMessage(
      'preserve.fail.notInBackup',
      { bank: bankParam(bank), address: hexUp(address, 8) },
      `the backup does not hold ${bankWordsOf(bank)} (${hexUp(address, 8)}) — the stock windows cannot serve it`,
    ),
  readsDisagree: (bank: BankKey, sha256: string, other: string): CoreMessage =>
    coreMessage(
      'preserve.fail.readsDisagree',
      { bank: bankParam(bank), sha256, other },
      `the two reads of ${bankWordsOf(bank)} disagree (sha256 ${sha256} vs ${other}) — a camera that cannot ` +
        'serve the bank it runs twice in a row is not a camera to write to; the capture is the ' +
        'restore source and the patch’s derivation input',
    ),
  notFactory: (bank: BankKey): CoreMessage =>
    coreMessage(
      'preserve.fail.notFactory',
      { bank: bankParam(bank) },
      `${bankWordsOf(bank)} does not hold the factory image as this build’s cipher stores it ` +
        '(the expected image prefix does not match the capture) — refusing before anything ' +
        'is recorded, let alone written',
    ),
  ffSum: coreMessage(
    'preserve.fail.ffSum',
    { sum: '0xFFFF' },
    'the patched firmware, in the form the camera stores it, does not pass this build’s own ' +
      'check (its sum must be 0xFFFF) — refusing to send a bank the camera would reject ' +
      'after the erase',
  ),
  headChanged: (bank: BankKey, live: string, capture: string): CoreMessage =>
    coreMessage(
      'preserve.fail.headChanged',
      { bank: bankParam(bank), live, capture },
      `${bankWordsOf(bank)}'s head changed since the backup (it holds neither the original capture ` +
        'nor the patched bytes) — refusing to write over an unknown bank state; nothing ' +
        `was written. Head hex: live ${live} vs capture ${capture}`,
    ),
  landed: (banks: readonly BankKey[]): CoreMessage =>
    coreMessage(
      banks.length === 1 ? 'preserve.fail.landedOne' : 'preserve.fail.landed',
      {
        banks: listParam(
          banks.map((key) => bankParam(key)),
          'commaAnd',
        ),
      },
      `${bankList(banks)} already ${banks.length === 1 ? 'holds' : 'hold'} the patched ` +
        'bytes — the commit landed in a previous attempt and must not be replayed. Resume ' +
        'at the drain step (--resume), which boots the patched image and continues from ' +
        'there.',
    ),
  drainRebootRefused: coreMessage(
    'preserve.fail.drainRebootRefused',
    {},
    'the drain’s reboot command was REFUSED by the host before it left (a SecurityError: ' +
      'a browser policy or a test guard), so the camera still runs the image it booted ' +
      'with, not the committed patch. The drain reads only through the patched image’s ' +
      'widened window, so it stops before arming anything; nothing was read. Run the drain ' +
      'again where the host lets the restart command through.',
  ),
  shiftedRebootRefused: coreMessage(
    'preserve.fail.shiftedRebootRefused',
    {},
    'the drain came back one page high, and the reboot that takes another boot was ' +
      'REFUSED by the host before it left (a SecurityError: a browser policy or a test ' +
      'guard) — another attempt would drain the same shifted boot. Nothing was kept; run ' +
      'the drain again where the reset can go out.',
  ),
  /** `places`: the blocks that differ (`verifyPlace`); `short`: the short windows' numbers. */
  verify: (facts: {
    readonly count: number;
    readonly read: number;
    readonly total: number;
    readonly places: readonly CoreMessage[];
    readonly short: readonly number[];
  }): CoreMessage => {
    const where = facts.places.length > 0;
    const short = facts.short.length > 0;
    const code = `preserve.fail.verify${where ? 'In' : ''}${short ? 'Short' : ''}`;
    return coreMessage(
      code,
      {
        count: facts.count,
        read: facts.read,
        total: facts.total,
        ...(where ? { places: listParam(facts.places, 'comma') } : {}),
        ...(short ? { short: facts.short.join(',') } : {}),
      },
      `the verify read ${String(facts.count)} differing ${facts.count === 1 ? 'byte' : 'bytes'} over ` +
        `${String(facts.read)}/${String(facts.total)} windows` +
        (where ? ` (in ${facts.places.map((place) => place.text).join(', ')})` : '') +
        (short ? ` (short windows: ${facts.short.join(',')})` : '') +
        ' — the part does not re-read byte-identical to the backup',
    );
  },
  verifyPlace: (address: number): CoreMessage => {
    const bank = BANKS.find((entry) => entry.address === address);
    const what: CoreParam =
      bank !== undefined
        ? bankParam(bank.key)
        : address === BOOT_CONFIG_ADDRESS
          ? coreMessage('preserve.fail.bootConfigBlock', {}, 'the boot-config block')
          : coreMessage('preserve.fail.dataBlock', {}, 'a data block');
    return coreMessage(
      'preserve.fail.verifyPlace',
      { what, address: hexUp(address, 8) },
      `${paramText(what)} ${hexUp(address, 8)}`,
    );
  },
} as const;

function stepRecord(
  startedAt: string,
  notes: string,
  shas: ReadonlyMap<string, string>,
): PreserveStepRecord {
  const artifactShas: Record<string, string> = {};
  for (const [name, sha] of shas) artifactShas[name] = sha;
  return {
    status: 'done',
    startedAt,
    finishedAt: new Date().toISOString(),
    notes,
    artifactShas,
  };
}

async function shasOf(artifacts: readonly Artifact[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const artifact of artifacts) out.set(artifact.name, await sha256hex(artifact.data));
  return out;
}

function named(name: string, data: Uint8Array): Artifact {
  return { name, data };
}

/** Opens a session, runs the body, and always closes — the shape every
 *  device-touching step shares. */
async function withSession<T>(
  opener: SessionOpener,
  body: (device: SeekDevice) => Promise<T>,
): Promise<T> {
  const device = await opener.open();
  try {
    return await body(device);
  } finally {
    await opener.close(device);
  }
}

function bankOf(key: BankKey): (typeof BANKS)[number] {
  const bank = BANKS.find((entry) => entry.key === key);
  if (bank === undefined) fail(`no bank ${key}`);
  return bank;
}

/** The banks a list names, as a sentence fragment ("slot A and recovery R"). */
function bankList(keys: readonly BankKey[]): string {
  const words = keys.map(bankWordsOf);
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1) ?? ''}`;
}

/* ==================================================================== *
 * backup — the 31 windows, every bank, and the pre-flash dump archive
 * ==================================================================== */

/** The backup, assembled at its flash addresses into a whole-part image (the
 *  unreachable windows stay 0xFF — the archive's manifest says the real
 *  coverage). */
export function assembleBackupImage(byAddress: ReadonlyMap<number, Uint8Array>): Uint8Array {
  const image = new Uint8Array(FLASH_SIZE).fill(0xff);
  for (const [address, bytes] of byAddress) image.set(bytes, address - FLASH_BASE);
  return image;
}

/** A `BackupResult` rebuilt from an assembled backup image — what the verify
 *  step compares against when the windows themselves were never in memory. */
export function backupResultFromImage(image: Uint8Array): BackupResult {
  if (image.length !== FLASH_SIZE) {
    fail(`the backup image is ${String(image.length)} B, want ${String(FLASH_SIZE)}`);
  }
  const windows: WindowBytes[] = [];
  const byAddress = new Map<number, Uint8Array>();
  for (const entry of preservationWindows()) {
    const at = entry.address - FLASH_BASE;
    const bytes = image.slice(at, at + WINDOW_BYTES);
    windows.push({ mode: entry.subcmd, address: entry.address, bytes });
    byAddress.set(entry.address, bytes);
  }
  return { windows, byAddress, bytes: windows.length * WINDOW_BYTES };
}

/** One arm of the double read: arm `entry` and serve the whole 64 KiB through
 *  the drain path. A stall here is the dead-reader wire answer; the caller's
 *  segment machinery reboots and retries, so a stall surfacing from here has
 *  already exhausted its boots. */
async function armAndDrainSlot(
  device: SeekDevice,
  entry: WindowEntry,
  label: string,
  signal: AbortSignal | undefined,
): Promise<Uint8Array> {
  await device.armWindow(entry);
  try {
    return await drainExact(device, WINDOW_BYTES, label, {
      chunk: READ_CHUNK,
      retries: 3,
      timeoutMs: 20000,
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (error) {
    if (isWireStall(error)) {
      const message = spentReaderRefusalMessage(
        `${label} stalled at ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new SeekError('pipeline/refused', message.text, { cause: error, coreMessage: message });
    }
    throw error;
  }
}

/**
 * The expectation a slot read is sanity-checked against (the verified-arm
 * ladder): every family on this line stores the image header VERBATIM at
 * 0x200 — the cipher's cleartext window, the solver's own first step — so a
 * real read parses with the image magic. A read that fails this is garbage
 * (a swallowed arm serves blank or stale descriptor bytes — the 2026-10-02
 * probe: a mode-3 read served blank while the immediately-following mode-7
 * read served correctly), and the ladder re-arms ONCE, never loops.
 */
function slotReadIsPlausible(read: Uint8Array): boolean {
  const header = parseImageHeader(read);
  return header !== null && header.magic === IMAGE_MAGIC;
}

/** The spent-reader signature of a garbage slot read, for the refusal text;
 *  a read carrying no known signature is described by its header failure. */
function slotGarbageNoun(read: Uint8Array): string {
  return spentReaderSignature(read) ?? 'no image header parses at 0x200';
}

/**
 * The spent-reader signatures a capture can carry, checked before any
 * candidate is derived. On the real Compact the window reader is budgeted per
 * boot (emulator: the cursor resets per re-arm — the gap that hid this), so a
 * camera whose reads arrive after the budget is spent serves BLANK bytes or
 * STALE DESCRIPTOR bytes, and no solver can read an image out of either. The
 * shapes, from the 2026-10-02 incident: an all-0xFF capture; a header window
 * that is 0xFF-fill so no magic can be read; and the bootloader vector's own
 * first words (initial SP 0x10018000, reset address in the bootloader block
 * 0x1400xxxx — the REAL bootloader block starts exactly so, and a real bank
 * image never does: its SP word is its own, e.g. 0x10008000) served through a
 * descriptor still pointing at the boot block. Returns the signature text, or
 * null when the capture does not carry one of these shapes.
 */
export function spentReaderSignature(capture: Uint8Array): string | null {
  let allBlank = true;
  for (const byte of capture) {
    if (byte !== 0xff) {
      allBlank = false;
      break;
    }
  }
  if (allBlank) return 'every byte of the capture is 0xFF (an all-blank read)';
  if (capture.length >= 8) {
    const dv = new DataView(capture.buffer, capture.byteOffset, capture.byteLength);
    const word0 = dv.getUint32(0, true);
    const word1 = dv.getUint32(4, true);
    if (word0 === 0x10018000 && word1 >>> 16 === 0x1400) {
      return (
        `the capture’s first words are ${hexUp(word0)} / ${hexUp(word1 & ~1)} — the ` +
        'bootloader vector’s own initial SP and reset address served through a stale reader ' +
        'descriptor, not the bank’s image'
      );
    }
  }
  let headerFill = true;
  for (let i = HEADER_OFFSET; i < HEADER_OFFSET + HEADER_SIZE; i++) {
    if (capture[i] !== 0xff) {
      headerFill = false;
      break;
    }
  }
  if (headerFill) {
    return (
      'the capture’s header window (0x200..0x240) is 0xFF-fill — no image magic can be read ' +
      'from it'
    );
  }
  return null;
}

interface Derived {
  readonly plain: Uint8Array;
  readonly patch: V1Patch;
  readonly method: string;
  /** Set when the bank holds Preserve's own temporary read patch on `plain` (a run stopped before
   *  its restore left it): `patched` is the image the bank holds, `stockCapture` the bank as the
   *  reader would serve it with `plain` back in it (the capture the run records, restores and
   *  swaps into the delivered dump). */
  readonly heldReadPatch?: { readonly patched: Uint8Array; readonly stockCapture: Uint8Array };
}

/**
 * The bank with Preserve's own read patch taken back out, when that is certain: `capture` with the
 * stock image's bytes back where `patched` (the image derived from it) differs from `stock`. Every
 * family's at-rest form is the image XOR a fixed stream (none on the 2014 chain), so the bytes move
 * by the same mask in the bank as in the image (the commit's own pre-check, `conjugateCapture`).
 * Null unless the family's own solve of the result gives `stock` back byte for byte and the patch's
 * conjugation of it is `capture` again.
 */
function stockCaptureOf(
  capture: Uint8Array,
  family: PreserveFamilyId,
  patched: Uint8Array,
  stock: Uint8Array,
  patch: V1Patch,
): Uint8Array | null {
  if (patched.length !== stock.length || capture.length < stock.length) return null;
  const out = new Uint8Array(capture);
  for (let i = 0; i < stock.length; i++) {
    out[i] = ((out[i] ?? 0) ^ (patched[i] ?? 0) ^ (stock[i] ?? 0)) & 0xff;
  }
  const solved = solvePlainFromCapture(family, out);
  if (!solved.ok || !equalBytes(solved.plain, stock)) return null;
  if (!equalBytes(conjugateCapture(out, patch), capture.subarray(0, stock.length))) return null;
  return out;
}

/**
 * The factory plaintext, derived from an agreed capture — the ruling's whole
 * mechanism, in one function. The candidate order is fixed: the identity
 * solve first (the 2014 chain's banks hold the image as-is), then each cipher
 * family's solver in table order. EVERY candidate is pushed through the full
 * gate set on the DERIVED image before it is trusted — the version
 * cross-check against the camera's own report, then `buildV1Patch` (the build
 * table's detect hooks, the before-byte site gates — which refuse an
 * already-patched bank — and the family word-sum/acceptance rule). The first
 * candidate that passes all of them IS the factory plaintext; a capture for
 * which none passes refuses, and nothing is recorded, let alone written.
 */
/** Each way the run tries to get a bank's firmware out of what the camera stores, in words
 *  (the family ids stay in the error's `detail.codeReasons`). */
const DERIVATION_WAY: Readonly<Record<'v1-2014' | 'v1-2014-ff' | 'compact-2016', string>> = {
  'v1-2014': 'read as stored, unencrypted (as the 2014 Compact keeps its firmware)',
  'v1-2014-ff': 'decrypted as the 16 Hz 1.3.0.8 FF build stores its firmware',
  'compact-2016': 'decrypted as the 2016 Compact Pro stores its firmware',
};

/** The known frame-rate build `plain` is (the frame-rate patch's output, or an image an earlier
 *  frame-rate patch wrote), or null (the frame-rate table, `fps-patch.ts`). */
function frameRateBuildOf(plain: Uint8Array): FrameRateBuild | null {
  const identity = identifyFpsImage(plain);
  const patched = identity.patchedEntries[0];
  if (patched !== undefined) {
    return { hz: FPS_MEASURED_HZ.get(patched.id) ?? patched.targetHz, earlierPatch: false };
  }
  return identity.known?.earlierPatch === true
    ? { hz: identity.known.hz, earlierPatch: true }
    : null;
}

/** A bank's derivation failure in words the page translates (`derivationRefusalOf`'s English). */
export const PRESERVE_DERIVE_WORDS = {
  otherFirmware: (image: string, camera: string): CoreMessage =>
    coreMessage(
      'preserve.image.otherFirmware',
      { image, camera },
      `it holds firmware ${image}, not the ${camera} the camera runs`,
    ),
  /** The run's refusal when the bank its build is taken from holds another build's firmware. */
  otherFirmwareRefusal: (bank: BankKey, image: string, camera: string): CoreMessage => {
    const words = bankWordsOf(bank);
    return coreMessage(
      'preserve.image.otherFirmwareRefusal',
      { name: bankParam(bank, 'name'), image, camera },
      `${words.charAt(0).toUpperCase()}${words.slice(1)} holds firmware ${image}, not ` +
        `the ${camera} the camera runs, so this run has no image it can patch there and ` +
        'refuses rather than write over it.',
    );
  },
  /** `error`: the derivation's own refusal (English: the build gates have no code). */
  noImage: (error: unknown): CoreMessage => {
    const why = error instanceof Error ? error.message : String(error);
    return coreMessage(
      'preserve.image.noImage',
      { error: recordedParam(errorCoreMessage(error), why) },
      `no image the run can patch derives from it (${why})`,
    );
  },
} as const;

function deriveFactoryImage(capture: Uint8Array, cameraVersion: string, bank: BankKey): Derived {
  const words = bankWordsOf(bank);
  const attempts: {
    plain: Uint8Array;
    method: string;
    family: keyof typeof DERIVATION_WAY;
  }[] = [];
  /* Why each way failed, in words for the log, and in the code's own words for JSON. */
  const reasons: string[] = [];
  const codeReasons: string[] = [];
  /* What each failure was, for a short reason on a bank that is not the
   * anchor: the version the image says, and the first build-gate refusal. */
  let imageVersion: string | null = null;
  let buildGate: string | null = null;
  /* A known frame-rate build: the image is named, and its remedy given, instead of "unknown". */
  let frameRate: FrameRateBuild | null = null;
  /* Preserve's own temporary read patch whose stock image does not come back with certainty. */
  let ownPatch = false;
  /* The spent-reader check comes FIRST: a capture carrying one of those
   * shapes is a reader state, not an image, and the refusal must say the one
   * thing that un-blocks the camera before any cipher talk. */
  const spent = spentReaderSignature(capture);
  for (const family of ['v1-2014', 'v1-2014-ff', 'compact-2016'] as const) {
    const solved = solvePlainFromCapture(family, capture);
    if (solved.ok) attempts.push({ plain: solved.plain, method: solved.method, family });
    else {
      reasons.push(`${DERIVATION_WAY[family]}: it does not come out as firmware this way`);
      codeReasons.push(solved.reason);
    }
  }
  /* Whether any candidate's header names the camera's own version: then the
   * bank holds that firmware, changed (an unknown image), not another build. */
  let versionMatched = false;
  for (const attempt of attempts) {
    const way = DERIVATION_WAY[attempt.family];
    /* The version cross-check, FIRST of the gates: the camera's own report is
     * the one external fact here, and the derived image must agree with it. */
    const says = parseImageHeader(attempt.plain)?.versionStr;
    if (says === cameraVersion) versionMatched = true;
    if (says !== undefined && says !== cameraVersion) {
      reasons.push(`${way}: it says firmware ${says}, not the ${cameraVersion} the camera runs`);
      codeReasons.push(
        `the camera reports ${cameraVersion} but the image in ${words} says ${says}`,
      );
      imageVersion ??= says;
      continue;
    }
    try {
      return { plain: attempt.plain, patch: buildV1Patch(attempt.plain), method: attempt.method };
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      const known = frameRateBuildOf(attempt.plain);
      frameRate ??= known;
      /* PRESERVE'S OWN READ PATCH, left by a run stopped before its restore: the stock image
       * under it is the bank's firmware when it comes back with certainty — every factory gate
       * on it, the patch built on it IS the bank's image byte for byte (`locateOwnReadPatch`),
       * the camera's version, and the family's own solve of the bank with it back in. */
      const own = known === null ? locateOwnReadPatch(attempt.plain) : null;
      if (own !== null) {
        const stockSays = parseImageHeader(own.stock)?.versionStr;
        const stockCapture =
          own.kind === 'exact' && stockSays === cameraVersion
            ? stockCaptureOf(capture, attempt.family, attempt.plain, own.stock, own.patch)
            : null;
        if (stockCapture !== null) {
          return {
            plain: own.stock,
            patch: own.patch,
            method: attempt.method,
            heldReadPatch: { patched: attempt.plain, stockCapture },
          };
        }
        ownPatch = true;
        reasons.push(
          `${way}: it says firmware ${says ?? cameraVersion}, and it is that firmware with ` +
            'Preserve’s temporary read patch, but the stock image under it does not come back ' +
            'with certainty',
        );
        const fault =
          own.kind !== 'exact'
            ? 'the patch this release builds on the stock image under it is not the bank’s image'
            : stockSays !== cameraVersion
              ? `the stock image under it says ${stockSays ?? 'no version'}`
              : 'the bank with the stock image back in it does not solve to that image';
        codeReasons.push(
          `the ${attempt.method} candidate holds Preserve's read patch, but ${fault}`,
        );
        continue;
      }
      reasons.push(
        `${way}: it says firmware ${says ?? cameraVersion}, but ` +
          (known === null
            ? 'it is not the stock image this run can patch'
            : `it is that firmware with ${known.earlierPatch ? 'an earlier' : 'the'} ` +
              `${String(known.hz)} Hz frame-rate patch`),
      );
      codeReasons.push(`the ${attempt.method} candidate failed its build gates: ${why}`);
      buildGate ??= why;
    }
  }
  /* Another build's firmware when no candidate names the camera's version and
   * one names another; otherwise an image Preserve cannot name. */
  const otherFirmware = imageVersion !== null && !versionMatched;
  const detail = {
    reasons,
    codeReasons,
    imageVersion,
    buildGate,
    unknownImage: !otherFirmware && frameRate === null && !ownPatch,
    ...(frameRate === null ? {} : { frameRate }),
    ...(ownPatch && !otherFirmware && frameRate === null ? { ownReadPatch: true } : {}),
  };
  if (spent !== null) {
    const message = spentReaderDeriveMessage(spent, reasons);
    throw new SeekError('pipeline/refused', message.text, { detail, coreMessage: message });
  }
  /* The reads are not the problem here — they agreed, and a spent reader was
   * ruled out above. What failed is every derivation's gate set: the refusal
   * says what the bank holds in plain words, and `detail.reasons` (logged by
   * the caller) says why each way failed. */
  const refusal = otherFirmware
    ? PRESERVE_DERIVE_WORDS.otherFirmwareRefusal(bank, imageVersion ?? '', cameraVersion)
    : frameRate !== null
      ? frameRateImageRefusalMessage(bank, cameraVersion, frameRate)
      : ownPatch
        ? ownReadPatchRefusalMessage(bank, cameraVersion)
        : unknownImageRefusalMessage(bank, cameraVersion);
  throw new SeekError('pipeline/refused', refusal.text, { detail, coreMessage: refusal });
}

/** The ways a refused derivation tried, each with why it failed, in words for the log; none when
 *  the image is a known frame-rate build (its refusal names it, so the list adds nothing). */
function derivationReasonsOf(error: unknown): readonly string[] {
  const detail = error instanceof SeekError ? error.detail : undefined;
  if (frameRateOfDetail(detail?.frameRate) !== null) return [];
  const reasons = detail?.reasons;
  return Array.isArray(reasons) ? reasons.filter((r): r is string => typeof r === 'string') : [];
}

/** The frame-rate build a refused derivation's detail names, or null. */
function frameRateOfDetail(value: unknown): FrameRateBuild | null {
  if (typeof value !== 'object' || value === null) return null;
  const { hz, earlierPatch } = value as { hz?: unknown; earlierPatch?: unknown };
  return typeof hz === 'number' && typeof earlierPatch === 'boolean' ? { hz, earlierPatch } : null;
}

/**
 * Why the run cannot write a bank whose capture is `capture`, in the one clause the bank table shows
 * (`unknownImageWords` for an image Preserve cannot name), or null when the bank's image derives.
 * The same rule the backup records for every bank but the one the run's build is taken from.
 */
export function bankImageRefusal(
  capture: Uint8Array,
  cameraVersion: string,
  bank: BankKey,
): string | null {
  try {
    deriveFactoryImage(capture, cameraVersion, bank);
    return null;
  } catch (error) {
    return derivationRefusalOf(error, cameraVersion);
  }
}

/** A bank's derivation failure in one clause, for the plan: an unknown image,
 *  or the firmware it holds when that is another build's. */
function derivationRefusalOf(error: unknown, cameraVersion: string): string {
  return derivationRefusalMessageOf(error, cameraVersion).text;
}

/** `derivationRefusalOf` as a message, for the page. */
function derivationRefusalMessageOf(error: unknown, cameraVersion: string): CoreMessage {
  const detail = error instanceof SeekError ? error.detail : undefined;
  const frameRate = frameRateOfDetail(detail?.frameRate);
  if (frameRate !== null) return frameRateImageWordsMessage(cameraVersion, frameRate);
  if (detail?.ownReadPatch === true) return ownReadPatchWordsMessage(cameraVersion);
  if (detail?.unknownImage === true) return unknownImageWordsMessage(cameraVersion);
  const imageVersion = detail?.imageVersion;
  if (typeof imageVersion === 'string') {
    return PRESERVE_DERIVE_WORDS.otherFirmware(imageVersion, cameraVersion);
  }
  return PRESERVE_DERIVE_WORDS.noImage(error);
}

/** One bank's read on its own admitted boot: a full 64 KiB drain completes
 *  the window (which poisons the reader for the rest of that boot —
 *  TESTING.md sec. 34), so the segment ends with the wire reboot the next
 *  probe sends. */
async function readBankOnFreshBoot(
  opener: SessionOpener,
  bank: BankKey,
  version: string,
  reporter: Reporter,
  signal: AbortSignal | undefined,
  label: string,
): Promise<Uint8Array> {
  const [bankEntry] = doubleReadWindows(bank);
  const { device } = await openProbedSession(opener, reporter, signal, label, (d) => {
    applyReaderOp(d, version);
  });
  try {
    return await armAndDrainSlot(device, bankEntry, label, signal);
  } finally {
    /* No eager reset: the next segment's probe detects the poisoned boot and
     * reboots by command itself. */
    await opener.close(device);
  }
}

interface AnchorCapture {
  readonly capture: Uint8Array;
  readonly slotReadShas: readonly [string, string];
  readonly readModes: readonly [number, number];
  readonly byAddress: ReadonlyMap<number, Uint8Array>;
  readonly serveNote: string;
  readonly derived: Derived;
}

/** The anchor bank's capture-and-derive pass: the double read under the
 *  serve budget (the sweep's row + ONE fresh arm), the verified-arm ladder on
 *  those reads, the expected-prefix gate (when the slot key is known), and the
 *  derivation with its gate set. Any failure here refuses the backup. */
async function captureAnchor(
  opener: SessionOpener,
  byAddress: ReadonlyMap<number, Uint8Array>,
  bank: BankKey,
  version: string,
  expectedPrefix: Uint8Array | undefined,
  reporter: Reporter,
  signal: AbortSignal | undefined,
): Promise<AnchorCapture> {
  const words = bankWordsOf(bank);
  const address = bankOf(bank).address;
  const sweepRow = byAddress.get(address);
  if (sweepRow === undefined) {
    fail(PRESERVE_FAIL.notInBackup(bank, address));
  }
  const [bankEntry, planEntry] = doubleReadWindows(bank);
  const fresh = await readBankOnFreshBoot(
    opener,
    bank,
    version,
    reporter,
    signal,
    `${words}’s second read, after a fresh start`,
  );

  /* THE VERIFIED-ARM LADDER on the slot reads. `sweepRow` is the first read
   * (the sweep's own boot); `fresh` is the second (its own admitted boot).
   * Both are sanity-checked against the header expectation; a garbage read is
   * re-read ONCE ON A FRESH BOOT (a re-arm on the same boot would serve the
   * completion poison's blank); two plausible reads that differ stay a
   * refusal — the byte-agreement rule is the trust anchor. */
  let capture = sweepRow;
  let verifiedSecond: Uint8Array = fresh;
  let serveNote = 'both reads agree';
  const disagree = (sha1: string, sha2: string): never =>
    fail(PRESERVE_FAIL.readsDisagree(bank, sha1, sha2));
  if (!slotReadIsPlausible(sweepRow)) {
    if (!slotReadIsPlausible(fresh)) {
      /* Both boots served garbage. One more admitted boot for the sweep row's
       * side: the sweep's own boot may have been the swallowed one. */
      const rescued = await readBankOnFreshBoot(
        opener,
        bank,
        version,
        reporter,
        signal,
        `${words}’s third read, after a fresh start`,
      );
      if (!slotReadIsPlausible(rescued)) {
        fail(
          spentReaderRefusalMessage(
            `the reads of ${words}, the bank the camera runs, served garbage on three boots ` +
              `(${slotGarbageNoun(sweepRow)}; ${slotGarbageNoun(fresh)}; then ` +
              `${slotGarbageNoun(rescued)})`,
          ),
        );
      }
      capture = rescued;
      verifiedSecond = rescued;
      serveNote =
        'the backup’s first read and the fresh-boot read both served garbage — a third boot’s read ' +
        'is the capture, and the archive’s row is repaired to it';
    } else {
      /* The flip: the sweep's boot was swallowed and the fresh boot reads a
       * real image — the re-read is the capture, and the archive's row is
       * repaired to it so the run directory stays self-consistent. */
      capture = fresh;
      serveNote =
        'the backup’s first read served garbage and was re-verified — the fresh boot’s read is the ' +
        'capture';
    }
  } else if (!equalBytes(sweepRow, fresh)) {
    const sha1 = await sha256hex(sweepRow);
    const sha2 = await sha256hex(fresh);
    if (!slotReadIsPlausible(fresh)) {
      /* The fresh boot was swallowed: one more admitted boot. */
      const again = await readBankOnFreshBoot(
        opener,
        bank,
        version,
        reporter,
        signal,
        `${words}’s read again, after a fresh start`,
      );
      if (equalBytes(again, sweepRow)) {
        verifiedSecond = again;
        serveNote =
          'the fresh boot served garbage and was re-read on another boot — the re-read ' +
          'agrees with the backup’s first read';
      } else if (!slotReadIsPlausible(again)) {
        fail(
          spentReaderRefusalMessage(
            `the fresh-boot reads of ${words} served garbage twice (${slotGarbageNoun(fresh)}; ` +
              `then ${slotGarbageNoun(again)})`,
          ),
        );
      } else {
        disagree(sha1, sha2);
      }
    } else {
      disagree(sha1, sha2);
    }
  }

  const slotReadShas: readonly [string, string] = [
    await sha256hex(sweepRow),
    await sha256hex(verifiedSecond),
  ];
  reporter.log(
    `${sentence(words)} read again after a fresh start: ` +
      (serveNote === 'both reads agree'
        ? 'both reads agree'
        : 'one read came back unusable and was read once more; the reads the run uses agree') +
      ` (sha256 ${slotReadShas[1]}).`,
    'info',
  );
  /* The archive's row at the bank address is the verified capture when the
   * sweep's own row was the swallowed one — the assembled backup must agree
   * with the capture the run derives from and verify compares against. */
  const archiveRows: ReadonlyMap<number, Uint8Array> =
    capture === sweepRow ? byAddress : new Map(byAddress).set(address, capture);

  let derived: Derived | null = null;
  let refusal: unknown = null;
  try {
    derived = deriveFactoryImage(capture, version, bank);
  } catch (error) {
    refusal = error;
  }
  /* The bank with the stock image back in it, when it holds Preserve's own read patch: that is
   * the capture the run records, restores and swaps back, and the backup's row says the same. */
  const stockCapture = derived?.heldReadPatch?.stockCapture ?? capture;

  /* The strongest keyless gate that survives, when the slot key is known
   * (the emulator's donor): the capture must be the factory image as the
   * cipher stores it. */
  if (
    expectedPrefix !== undefined &&
    !equalBytes(stockCapture.subarray(0, expectedPrefix.length), expectedPrefix)
  ) {
    fail(PRESERVE_FAIL.notFactory(bank));
  }

  if (derived === null) {
    const reasons = derivationReasonsOf(refusal);
    if (reasons.length > 0) {
      reporter.log(
        `${sentence(words)}: every way to read it was tried:\n  - ${reasons.join('\n  - ')}`,
        'detail',
      );
    }
    throw refusal;
  }
  logDerived(reporter, bank, derived);
  return {
    capture: stockCapture,
    slotReadShas,
    readModes: [planEntry.subcmd, bankEntry.subcmd] as const,
    byAddress:
      stockCapture === capture ? archiveRows : new Map(archiveRows).set(address, stockCapture),
    serveNote,
    derived,
  };
}

/** The step-02 line for a bank whose firmware the run recovered: plain words (`words.ts`); the
 *  method id, the build and family ids and the edit's id stay in the run file. */
function logDerived(reporter: Reporter, bank: BankKey, derived: Derived): void {
  reporter.log(bankDerivedWords(bank, derived.method, derived.patch.label), 'info');
  if (derived.heldReadPatch !== undefined) {
    reporter.log(
      `${sentence(bankWordsOf(bank))} holds Preserve’s temporary read patch, left by a run that ` +
        'stopped before its restore step. The stock image under it came back exactly (the patch ' +
        'built on it is the bank’s image, byte for byte): the run takes that stock image as the ' +
        'bank’s firmware, the commit finds the patch already there, and the restore writes the ' +
        'stock image back.',
      'info',
    );
  }
  const edit = derived.patch.derivation;
  if (edit !== null) {
    reporter.log(
      `${sentence(bankWordsOf(bank))} holds ${derived.patch.label} with ` +
        `${edit.derivation.label} (${String(edit.derivation.site.after.length)} bytes at ` +
        `${hexUp(edit.derivation.site.offset)}): the run patches on top of it, and the restore ` +
        'puts it back with that change.',
      'info',
    );
  }
}

/** Another bank's two reads and derivation: never refuses the backup. */
/** The reasons the backup records for a bank the run cannot write, as messages (`refused` is the text). */
export const PRESERVE_BANK_REFUSAL = {
  /** The build's patch boots from recovery R only (`note` is its route note). */
  recoveryOnly: (note: string): CoreMessage =>
    coreMessage(
      'preserve.refused.recoveryOnly',
      { note: routeNoteMessage(note) },
      `this build runs only from recovery R: ${note}`,
    ),
  secondRead: (error: unknown): CoreMessage => {
    const why = error instanceof Error ? error.message : String(error);
    return coreMessage(
      'preserve.refused.secondRead',
      { error: recordedParam(errorCoreMessage(error), why) },
      `its second read failed (${why})`,
    );
  },
  readsDisagree: (first: string, second: string): CoreMessage =>
    coreMessage(
      'preserve.refused.readsDisagree',
      { sha256: first, other: second },
      `its two reads disagree (sha256 ${first} vs ${second})`,
    ),
  erased: (): CoreMessage => coreMessage('preserve.refused.erased', {}, 'it is erased'),
  watchdogMark: (mark: number): CoreMessage =>
    coreMessage(
      'preserve.refused.watchdogMark',
      { word: hexUp(mark) },
      `its header word at +0x200 holds ${hexUp(mark)}, the mark the bootloader writes ` +
        'over a bank after a watchdog reset early in a start; the bootloader no longer ' +
        'takes this bank, and the run has no image to patch there',
    ),
  noHeader: (): CoreMessage =>
    coreMessage('preserve.refused.noHeader', {}, 'it holds no image header at +0x200'),
  otherBuild: (image: string, id: string, camera: string): CoreMessage =>
    coreMessage(
      'preserve.refused.otherBuild',
      { image, id, camera },
      `it holds ${image} (${id}), not the build the camera runs (${camera})`,
    ),
  otherKey: (): CoreMessage =>
    coreMessage(
      'preserve.refused.otherKey',
      {},
      'the bootloader’s check refuses it: it is stored under another key than the one this ' +
        'camera’s bootloader checks banks under, and a write through the camera would store ' +
        'it under that key, so the restore could not put its exact bytes back',
    ),
} as const;

/** The refusal when the camera runs another build than the run's: the patch is that build's alone. */
export function preserveOtherVersionMessage(camera: string, want: string): CoreMessage {
  return coreMessage(
    'preserve.error.otherVersion',
    { camera, version: want },
    `the camera reports firmware ${camera}, want ${want} — the patch is ` +
      "derived from one build's bytes and must not be sent to another",
  );
}

interface OtherCapture {
  readonly holds: BankHolds;
  readonly bytes: Uint8Array;
  readonly slotReadShas: readonly [string, string] | null;
  readonly derived: Derived | null;
  /** Why the run cannot write this bank, before the build and key rules. */
  readonly refused: string | null;
  /** `refused` as a message, for the page. */
  readonly refusedMessage?: CoreMessage;
}

async function captureOther(
  opener: SessionOpener,
  byAddress: ReadonlyMap<number, Uint8Array>,
  bank: BankKey,
  version: string,
  reporter: Reporter,
  signal: AbortSignal | undefined,
): Promise<OtherCapture> {
  const words = bankWordsOf(bank);
  const row = byAddress.get(bankOf(bank).address) ?? new Uint8Array(WINDOW_BYTES).fill(0xff);
  let fresh: Uint8Array;
  try {
    fresh = await readBankOnFreshBoot(
      opener,
      bank,
      version,
      reporter,
      signal,
      `${words}’s second read, after a fresh start`,
    );
  } catch (error) {
    if (error instanceof CancelledError) throw error;
    const why = error instanceof Error ? error.message : String(error);
    reporter.log(`${words}: the second read failed (${why})`, 'warn');
    return {
      holds: 'unsettled',
      bytes: row,
      slotReadShas: null,
      derived: null,
      refused: `its second read failed (${why})`,
      refusedMessage: PRESERVE_BANK_REFUSAL.secondRead(error),
    };
  }
  const shas: readonly [string, string] = [await sha256hex(row), await sha256hex(fresh)];
  if (!equalBytes(row, fresh)) {
    reporter.log(
      `${words}: the two reads disagree (sha256 ${shas[0]} vs ${shas[1]}) — it is not written`,
      'warn',
    );
    return {
      holds: 'unsettled',
      bytes: row,
      slotReadShas: shas,
      derived: null,
      refused: `its two reads disagree (sha256 ${shas[0]} vs ${shas[1]})`,
      refusedMessage: PRESERVE_BANK_REFUSAL.readsDisagree(shas[0], shas[1]),
    };
  }
  reporter.log(
    `${sentence(words)} read again after a fresh start: both reads agree (sha256 ${shas[1]}).`,
    'info',
  );
  const holds = bankHoldsOf(row);
  if (holds !== 'image') {
    const mark = warmBootMarkOf(row);
    const refusedMessage =
      holds === 'erased'
        ? PRESERVE_BANK_REFUSAL.erased()
        : mark !== null
          ? PRESERVE_BANK_REFUSAL.watchdogMark(mark)
          : PRESERVE_BANK_REFUSAL.noHeader();
    const refused = refusedMessage.text;
    reporter.log(`${words}: ${refused}`, 'detail');
    return { holds, bytes: row, slotReadShas: shas, derived: null, refused, refusedMessage };
  }
  try {
    const derived = deriveFactoryImage(row, version, bank);
    logDerived(reporter, bank, derived);
    /* A bank that holds Preserve's own read patch is recorded with the stock image back in it. */
    const bytes = derived.heldReadPatch?.stockCapture ?? row;
    return { holds, bytes, slotReadShas: shas, derived, refused: null };
  } catch (error) {
    if (error instanceof CancelledError) throw error;
    const reasons = derivationReasonsOf(error);
    reporter.log(
      `${sentence(words)}: no image the run can patch (${error instanceof Error ? error.message : String(error)})` +
        (reasons.length > 0
          ? `; every way to read it was tried:\n  - ${reasons.join('\n  - ')}`
          : ''),
      'detail',
    );
    const refusedMessage = derivationRefusalMessageOf(error, version);
    return {
      holds,
      bytes: row,
      slotReadShas: shas,
      derived: null,
      refused: refusedMessage.text,
      refusedMessage,
    };
  }
}

/** The boot word from the backup's boot-config row: an SRAM-shaped word is a
 *  spent reader serving the bootloader vector, never a record. */
function bootHeadOf(cfgRow: Uint8Array): Uint8Array {
  const head = cfgRow.subarray(0, BOOT_CONFIG_BYTES);
  if (head.length < BOOT_CONFIG_BYTES) {
    fail(`boot-config read is ${String(head.length)} B, want ${String(BOOT_CONFIG_BYTES)}`);
  }
  const word = viewOf(head).getUint32(0, true);
  if (isStaleDescriptorWord(word)) {
    fail(
      spentReaderRefusalMessage(
        `cfg[0]=${hexUp(word)} is an SRAM-shaped word — the bootloader vector’s initial SP ` +
          'served through a stale reader descriptor, not a record the bootloader wrote — and ' +
          'no bank can be named from it; nothing is written',
      ),
    );
  }
  return head;
}

async function runBackupStep(
  state: PreserveRunState,
  opener: SessionOpener,
  reporter: Reporter,
  signal: AbortSignal | undefined,
  startedAt: string,
): Promise<PreserveStepOutcome> {
  const expectedPrefix = expectedPrefixOf(state);

  /* THE VERSION GATE, its own small-read session: GetFirmwareInfo is not the
   * window reader and answers on any boot. No gate yet — the camera's own
   * report is the version the run expects from here on. The derived image's
   * header must agree with it (below). The active-slot word rides along: the
   * bank the camera entered is the bank whose image runs now. */
  const { version, activeSlotWord } = await withSession(opener, async (device) => {
    assertLive(signal);
    const v = await readVersion(device);
    /* THE LINE GATE, before a single window is armed or read: a 4.x or Nano build is
     * the 4.x/Nano flow's, and this run refuses it with the tab to use. */
    const outside = outsideLineRefusalMessage(v);
    if (outside !== null) fail(outside);
    /* THE GENERATION GATE, before a single window read: the 2014 builds older
     * than 0.7.0.7 are outside the widening route (doc 36.7, measured) and
     * this run refuses with that evidence instead of reading anything. */
    const tooOld = preWideningRefusalMessage(v);
    if (tooOld !== null) fail(tooOld);
    return { version: v, activeSlotWord: await readActiveSlotWord(device) };
  });
  reporter.log(`camera reports firmware ${version}`, 'detail');
  const entered = bankOfActiveSlotWord(activeSlotWord);
  reporter.log(
    activeSlotWord === null
      ? 'the active-slot word could not be read, so the bank the camera entered is not known'
      : entered === null
        ? `the active-slot word is ${String(activeSlotWord)}, which names no bank`
        : `the camera reports it entered ${bankWordsOf(entered)} at this start (active-slot word ` +
          `${String(activeSlotWord)})`,
    'detail',
  );

  /* THE SWEEP: one admitted boot per window, each segment's probe read IS the
   * boot-config record, and each completing read ends with the wire reboot
   * that clears the reader poison (TESTING.md sec. 34). */
  const backup = await backupWindows(opener, reporter, READ_CHUNK, signal, (device) => {
    applyReaderOp(device, version);
  });
  const cfgRow = backup.byAddress.get(BOOT_CONFIG_ADDRESS);
  if (cfgRow === undefined) fail('the backup does not hold the boot-config block');
  const cfgHead = bootHeadOf(cfgRow);
  const word = viewOf(cfgHead).getUint32(0, true) >>> 0;

  /* THE ANCHOR: the bank the camera runs — the one it reports it entered,
   * else the first the boot word names. Its image is captured and derived in
   * full, with every refusal the run had before 42.92. */
  let anchor: BankKey = entered ?? lockedBootOrder(word)[0];
  let anchorRead = await captureAnchor(
    opener,
    backup.byAddress,
    anchor,
    version,
    expectedPrefix,
    reporter,
    signal,
  );
  /* THE RECOVERY RE-POINT. A build whose route is recovery-only (the FF
   * build) cannot run from slot A or B: the 2014 bootloader rejects its
   * 0xFFFF-sum image there and boots recovery R UNCHECKED (doc 35.3). The
   * route is only KNOWN once a capture has been derived, so the first pass
   * may derive from A or B; then R is the bank that truly runs, and it is
   * captured and derived in full. */
  let repointed = false;
  if (anchorRead.derived.patch.route === 'recovery-only' && anchor !== 'r') {
    reporter.log(
      `${sentence(bankWordsOf(anchor))} holds ${anchorRead.derived.patch.label}, which runs only ` +
        'from recovery R — the run takes R as the bank the camera runs.',
      'info',
    );
    anchor = 'r';
    anchorRead = await captureAnchor(
      opener,
      anchorRead.byAddress,
      anchor,
      version,
      expectedPrefix,
      reporter,
      signal,
    );
    repointed = true;
  }
  const anchorPatch = anchorRead.derived.patch;

  /* EVERY OTHER BANK, read twice and derived where it holds an image. None of
   * these refuses the backup: a bank the run cannot write is recorded with
   * the reason. */
  const others = new Map<BankKey, OtherCapture>();
  for (const key of BANK_KEYS) {
    if (key === anchor) continue;
    assertLive(signal);
    others.set(
      key,
      await captureOther(opener, anchorRead.byAddress, key, version, reporter, signal),
    );
  }

  /* THE BOOT FACTS: each bank's check, and the bank the next start enters. */
  const reads = {} as Record<BankKey, PreserveBankRead>;
  for (const key of BANK_KEYS) {
    const other = others.get(key);
    reads[key] =
      other === undefined
        ? { key, bytes: anchorRead.capture, holds: 'image' }
        : { key, bytes: other.bytes, holds: other.holds };
  }
  const boot = preserveBootFactsOf({
    cfgHead,
    activeSlotWord,
    line: anchorPatch.family === 'compact-2016' ? '2016' : '2014',
    banks: reads,
  });
  reporter.log(
    `boot-config word ${hexUp(boot.word)} — ${boot.rule}; next start: ` +
      (boot.nextStart === null ? 'not known' : bankWordsOf(boot.nextStart)) +
      ` (${boot.why})`,
    'detail',
  );

  /* WHICH BANKS THE RUN CAN WRITE. The anchor always (its build is the
   * run's); another bank when its image derived as the same build, the
   * build's route allows it, and on the 2016 line the bootloader's check does
   * not refuse it (a bank under another key than the camera stores under
   * cannot be put back byte for byte through the camera). */
  const records = {} as Record<BankKey, PreserveBankRecord>;
  const artifacts: Artifact[] = [];
  const derivedPlains = new Map<BankKey, Uint8Array>();
  for (const key of BANK_KEYS) {
    const entry = bankOf(key);
    const base = { key, address: entry.address, mode: entry.mode };
    const other = others.get(key);
    const derived = other === undefined ? anchorRead.derived : other.derived;
    let refused: string | null = other === undefined ? null : other.refused;
    let refusedMessage: CoreMessage | undefined = other?.refusedMessage;
    if (refused === null && derived !== null && derived.patch.buildId !== anchorPatch.buildId) {
      refusedMessage = PRESERVE_BANK_REFUSAL.otherBuild(
        derived.patch.label,
        derived.patch.buildId,
        anchorPatch.label,
      );
      refused = refusedMessage.text;
    }
    if (refused === null && anchorPatch.route === 'recovery-only' && key !== 'r') {
      refusedMessage = PRESERVE_BANK_REFUSAL.recoveryOnly(anchorPatch.routeNote ?? '');
      refused = refusedMessage.text;
    }
    if (
      refused === null &&
      other !== undefined &&
      anchorPatch.family === 'compact-2016' &&
      boot.verdicts[key] === false
    ) {
      refusedMessage = PRESERVE_BANK_REFUSAL.otherKey();
      refused = refusedMessage.text;
    }
    const capture = other === undefined ? anchorRead.capture : other.bytes;
    const shas = other === undefined ? anchorRead.slotReadShas : other.slotReadShas;
    const holds: BankHolds = other === undefined ? 'image' : other.holds;
    records[key] = {
      ...base,
      holds,
      refused,
      ...(refusedMessage?.text === refused ? { refusedMessage } : {}),
      ...(shas === null ? {} : { slotReadShas: shas }),
      ...(derived === null
        ? {}
        : {
            imageSha256: await sha256hex(derived.plain),
            buildId: derived.patch.buildId,
            buildLabel: derived.patch.label,
            ...(derived.heldReadPatch === undefined
              ? {}
              : {
                  heldReadPatch: { patchedSha256: await sha256hex(derived.heldReadPatch.patched) },
                }),
            ...(derived.patch.derivation === null
              ? {}
              : {
                  imageDerivation: {
                    id: derived.patch.derivation.derivation.id,
                    label: derived.patch.derivation.derivation.label,
                    balanceWord: derived.patch.derivation.balanceWord,
                  },
                }),
          }),
    };
    if (refused === null && derived !== null) {
      artifacts.push(named(preserveCaptureFile(key), capture));
      artifacts.push(named(preservePlainFile(key), derived.plain));
      derivedPlains.set(key, derived.plain);
    }
  }

  /* A BANK THAT HOLDS PRESERVE'S OWN READ PATCH (a run stopped before its restore left it) is
   * written by this run, always: its restore is what puts the stock image back (the choice keeps
   * it among the targets). A bank this run cannot write is the unfinished run's to put back, so
   * the backup stops here, before anything is written, and says so. */
  const held = BANK_KEYS.filter((key) => records[key].heldReadPatch !== undefined);
  for (const key of held) {
    const refused = records[key].refused;
    if (refused !== null) {
      reporter.log(
        `${sentence(bankWordsOf(key))} holds Preserve’s temporary read patch, and this run cannot ` +
          `write it (${refused}).`,
        'warn',
      );
      fail(ownReadPatchRefusalMessage(key, version));
    }
  }

  /* The backup's rows hold each such bank with the stock image back in it: the verify compares
   * the restored part against them, and the archive decrypts the stock image. */
  const rows = new Map(anchorRead.byAddress);
  for (const key of held) {
    const other = others.get(key);
    if (other !== undefined) rows.set(bankOf(key).address, other.bytes);
  }
  const assembled = assembleBackupImage(rows);

  /* THE PRE-FLASH DUMP ARCHIVE, offline from the assembled backup: the same
   * decrypt/report path the `decrypt` command runs on a dump file — the
   * camera is not read twice for it. */
  const archive = await decryptDump(
    assembled,
    'preserve_backup',
    {
      dumpPath: `${state.runId}/${PRESERVE_BACKUP_FILE}`,
      ...(signal === undefined ? {} : { signal }),
    },
    /* The decrypt's own lines name profiles, scores and key words: they stay in the archive's
     * decryption report (02-read-build/decrypted/), and people get one line (TESTING.md 42.101). */
    {
      /* A front end's reporter may be a class: its methods are called, not spread. */
      log: () => undefined,
      progress: (done, total, text, unit, message) => {
        reporter.progress(done, total, text, unit, message);
      },
      artifact: (artifact) => {
        reporter.artifact(artifact);
      },
    },
  );
  reporter.log(
    `Dump archive: ${String(archive.slots.length)} bank(s) from the backup, as plain firmware, in ` +
      'the run’s decrypted folder; its decryption report keeps every detail.',
    'info',
  );
  const profile = archive.detection?.best.profile ?? getProfile('generic');
  const manifest = buildOfflineDecryptManifest({
    producer:
      'seek-thermal-firmware-toolkit (preserve backup step: the offline decrypt of the assembled ' +
      'stock windows — the pre-flash dump of every region the stock plan can read)',
    startedAt,
    finishedAt: new Date().toISOString(),
    source: {
      fileName: PRESERVE_BACKUP_FILE,
      size: assembled.length,
      sha256: await sha256hex(assembled),
    },
    flashBase: profile.memory.flashBase,
    decryption: archive.summary,
    family: profileInfoOf(profile, archive.detection),
  });

  const allArtifacts: Artifact[] = [
    named(PRESERVE_BACKUP_FILE, assembled),
    ...artifacts,
    ...archive.artifacts.map((a) => named(a.name, a.data)),
    named(PRESERVE_DUMP_MANIFEST_FILE, utf8(manifestToJson(manifest))),
    named(PRESERVE_DUMP_README_FILE, utf8(makeOfflineDecryptReadme(manifest))),
  ];
  const shas = await shasOf(allArtifacts);

  const facts: Pick<PreserveRunState, 'boot' | 'banks' | 'expectedVersion'> = {
    boot,
    banks: records,
    expectedVersion: version,
  };
  const resolved = preserveChoiceOf(facts, state.choice);
  const bankNotes = BANK_KEYS.map((key) => {
    const refused = records[key].refused;
    return `${bankWordsOf(key)}: ${
      refused === null
        ? `${records[key].buildLabel ?? 'an image'} — the run can write it`
        : `not written — ${refused}`
    }`;
  }).join('; ');
  const nextState: PreserveRunState = {
    ...state,
    anchor,
    boot,
    banks: records,
    ...(resolved.banks === null ? {} : { targets: resolved.banks }),
    buildStorage: anchorPatch.family,
    expectedVersion: version,
    buildId: anchorPatch.buildId,
    buildLabel: anchorPatch.label,
    stagedForm: anchorPatch.stagedForm,
    restoreForm: anchorPatch.restoreForm,
    route: anchorPatch.route,
    routeNote: anchorPatch.routeNote,
    capability: anchorPatch.capability,
    nextStep: nextStepAfter('backup'),
    steps: {
      ...state.steps,
      backup: stepRecord(
        startedAt,
        `${String(BACKUP_WINDOW_COUNT)} windows (${String(
          BACKUP_WINDOW_COUNT * WINDOW_BYTES,
        )} B) backed up; boot-config word ${hexUp(boot.word)} (${boot.rule}); ` +
          (boot.entered === null
            ? 'the bank the camera entered is not known'
            : `the camera reports it entered ${bankWordsOf(boot.entered)}`) +
          `; next start: ${boot.nextStart === null ? 'not known' : bankWordsOf(boot.nextStart)} ` +
          `(${boot.why}); ${bankWordsOf(anchor)}, the bank the camera runs, served twice ` +
          `(the backup’s first read, mode ${String(anchorRead.readModes[0])}, + one fresh arm of the ` +
          `bank window, mode ${String(anchorRead.readModes[1])}), ${anchorRead.serveNote} ` +
          `(sha256 ${anchorRead.slotReadShas[1]}); the factory plaintext derived from the ` +
          `capture (${anchorRead.derived.method}, ${String(anchorRead.derived.plain.length)} B) ` +
          `and gated; build ${anchorPatch.buildId}` +
          (repointed
            ? '; the run took recovery R as the bank the camera runs (the build boots it unchecked)'
            : '') +
          `; ${bankNotes}; ` +
          (resolved.banks === null
            ? `no banks chosen: ${resolved.what}`
            : `banks to write: ${bankList(resolved.banks)} (${resolved.what})`) +
          (held.length === 0
            ? ''
            : `; ${bankList(held)} held Preserve's temporary read patch (a run stopped before its ` +
              'restore left it): the stock image under it is recorded as the bank’s firmware, ' +
              'and this run writes the stock image back') +
          `; dump archive: ${String(archive.slots.length)} slot(s) decrypted` +
          (backup.admissions === undefined
            ? ''
            : `; window boots: ${admissionNotesOf(backup.admissions)}`),
        shas,
      ),
    },
  };
  return { state: nextState, artifacts: allArtifacts };
}

/* ==================================================================== *
 * patch — offline, no device
 * ==================================================================== */

async function runPatchStep(
  state: PreserveRunState,
  loadArtifact: PreserveArtifactLoader,
  reporter: Reporter,
  signal: AbortSignal | undefined,
  startedAt: string,
): Promise<PreserveStepOutcome> {
  assertLive(signal);
  const banks = state.banks;
  if (banks === undefined) fail('the run state carries no banks — the backup step has not run');
  const writable = BANK_KEYS.filter((key) => banks[key].refused === null);
  if (writable.length === 0) fail('the backup found no bank the run can write');

  const artifacts: Artifact[] = [];
  const records: Record<BankKey, PreserveBankRecord> = { ...banks };
  const notes: string[] = [];
  for (const key of writable) {
    const plain = await loadPlain(state, loadArtifact, key);
    const patch = buildV1Patch(plain); /* the before-byte gates refuse here */
    const summary: PreservePatchSummary = {
      sites: patch.sites.map((site) => ({
        name: site.what.split(' (')[0] ?? site.what,
        offset: site.offset,
        before: [...site.before],
        after: [...site.after],
      })),
      rebalanceWord: patch.rebalanceWord,
      stagedLength: plain.length,
      chunkCount: Math.ceil(plain.length / STAGE_CHUNK),
      patchedSha256: await sha256hex(patch.patched),
      diffCount: patch.diffOffsets.length,
      armResetsCursor: patch.armResetsCursor,
    };
    artifacts.push(named(preservePatchedFile(key), patch.patched));
    records[key] = { ...banks[key], patch: summary };
    reporter.log(
      `${sentence(bankWordsOf(key))}: patch built — ${String(summary.sites.length)} ` +
        `instruction(s) change, ${String(patch.diffOffsets.length)} bytes differ from the original.`,
      'info',
    );
    notes.push(
      `${bankWordsOf(key)}: ${String(patch.diffOffsets.length)} byte(s) differ (rebalance word ` +
        `${patch.rebalanceWord.toString(16)}), staged length ${String(summary.stagedLength)} B in ` +
        `${String(summary.chunkCount)} chunk(s)`,
    );
  }
  const shas = await shasOf(artifacts);
  const nextState: PreserveRunState = {
    ...state,
    banks: records,
    nextStep: nextStepAfter('patch'),
    steps: {
      ...state.steps,
      patch: stepRecord(
        startedAt,
        `patches built offline from each writable bank's factory plaintext: ${notes.join('; ')}`,
        shas,
      ),
    },
  };
  return { state: nextState, artifacts };
}

/* ==================================================================== *
 * commit — the in-place patch; never reset, never replayed blind
 * ==================================================================== */

/**
 * How much of a bank's head the pre-checks read, and at what ask size —
 * both measured constraints, not choices.
 *
 * THE ASK SIZE: 64 B, the shape where serve == ask on this reader (TESTING.md
 * sec. 23.3). At a 512-ask the RE-ARMED bank window serves short (~192-256 B)
 * while its cursor advances by the full ask, so the delivered stream is
 * SPARSE — measured on the emulator. At a 64-ask serve == ask always, and
 * sixteen asks deliver a contiguous, byte-accurate 1 KiB.
 *
 * THE LENGTH: 1 KiB is ENOUGH — the rebalance word at 0x238 (568) is among
 * the patch bytes: 0 on a factory image (or a known derivation's balance) and
 * a different value on the patched one, which buildV1Patch guarantees — so
 * the head alone distinguishes original from patched, which is the only
 * question the pre-checks exist to answer.
 */
const BANK_HEAD_BYTES = 0x400;
const BANK_HEAD_ASK = 64;

async function readBankHead(device: SeekDevice, bank: BankKey, label: string): Promise<Uint8Array> {
  await device.armWindow(bankWindow(bank));
  return drainExact(device, BANK_HEAD_BYTES, label, {
    chunk: BANK_HEAD_ASK,
    retries: 3,
    timeoutMs: 20000,
  });
}

/** One chosen bank's write: what the wire stages, what the bank holds before
 *  and after. */
interface BankWrite {
  readonly key: BankKey;
  readonly capture: Uint8Array;
  readonly patch: V1Patch;
  readonly payload: Uint8Array;
  readonly patchedSlot: Uint8Array;
}

async function bankWriteOf(
  state: PreserveRunState,
  loadArtifact: PreserveArtifactLoader,
  key: BankKey,
): Promise<BankWrite> {
  const plain = await loadPlain(state, loadArtifact, key);
  const patch = buildV1Patch(plain);
  const capture = await loadCheckpoint(state, loadArtifact, preserveCaptureFile(key), 'backup');
  /* THE STAGED PAYLOAD, per family. On the plaintext 2014 banks it is the
   * conjugated capture (the keystream is zero, so the conjugation is its own
   * identity). On the cipher families the wire-80 bytes are the STAGED form
   * of the PATCHED PLAINTEXT — the commit's own two-stream transform, not the
   * host, produces the slot bytes — and the conjugated capture is what the
   * bank is expected to hold AFTER the write (the pre-check). */
  const payload =
    patch.stagedForm === 'plain'
      ? conjugateCapture(capture, patch)
      : stagedFormOf(patch, patch.patched);
  if (patch.family === 'v1-2014-ff' && stagedAcceptanceSum(patch, payload) !== 0xffff) {
    fail(PRESERVE_FAIL.ffSum);
  }
  return { key, capture, patch, payload, patchedSlot: conjugateCapture(capture, patch) };
}

async function runCommitStep(
  state: PreserveRunState,
  opener: SessionOpener,
  loadArtifact: PreserveArtifactLoader,
  reporter: Reporter,
  signal: AbortSignal | undefined,
  startedAt: string,
): Promise<PreserveStepOutcome> {
  const targets = state.targets ?? [];
  const boot = state.boot;
  if (boot === undefined) fail('the run state carries no boot facts');
  /* The gate checked the windows file's presence; loading verifies its sha. */
  await loadCheckpoint(state, loadArtifact, PRESERVE_BACKUP_FILE, 'backup');
  const order = commitOrderOf(targets, boot.word);
  const writes: BankWrite[] = [];
  for (const key of order) writes.push(await bankWriteOf(state, loadArtifact, key));

  /* The commit session is ADMITTED like every read session (the mode-3 probe
   * first — a boot that comes up page-shifted or unreadable is rebooted by
   * command before anything is staged), and NO reset is sent after: the
   * session's post-commit flash state is the ground truth, and the wire-89
   * belongs to the drain step's own first session. The probe is a window
   * read, so it runs on the run's reader wire: it comes BEFORE the version
   * gate that would otherwise set it, and on a 0.7.x build wire 79 stalls. */
  const outcomes = await (async () => {
    const { device } = await openProbedSession(
      opener,
      reporter,
      signal,
      'the write session',
      (d) => {
        applyReaderOp(d, state.expectedVersion);
      },
    );
    try {
      assertLive(signal);
      const version = await gateVersion(device, state);
      reporter.log(`camera reports firmware ${version}`, 'detail');

      /* THE PRE-COMMIT READ-BACK, every chosen bank BEFORE any is written:
       * what is in each bank RIGHT NOW decides what may be written. A crash
       * between a commit transfer and its checkpoint leaves this run at
       * nextStep `commit`; re-running it must never stage a commit blind. The
       * head carries the rebalance word (0x238), which differs between the
       * original and the patched bytes (BANK_HEAD_BYTES). The comparison is
       * against SLOT bytes (what the reader serves). */
      const landed = new Set<BankKey>();
      for (const write of writes) {
        const words = bankWordsOf(write.key);
        const live = await readBankHead(device, write.key, `commit pre-check (${words}'s head)`);
        if (equalBytes(live, write.patchedSlot.subarray(0, BANK_HEAD_BYTES))) {
          landed.add(write.key);
          continue;
        }
        if (!equalBytes(live, write.capture.subarray(0, BANK_HEAD_BYTES))) {
          fail(
            PRESERVE_FAIL.headChanged(
              write.key,
              bytesToHex(live, 24),
              bytesToHex(write.capture.subarray(0, 24)),
            ),
          );
        }
      }
      /* A bank the backup found holding Preserve's own read patch holds it now as it did then: the
       * commit has nothing to write there, and that is not a landed attempt of this run. */
      const heldAtBackup = (key: BankKey): boolean =>
        state.banks?.[key].heldReadPatch !== undefined;
      if (landed.size === writes.length && writes.some((write) => !heldAtBackup(write.key))) {
        fail(PRESERVE_FAIL.landed(order));
      }

      const done: string[] = [];
      for (const write of writes) {
        const words = bankWordsOf(write.key);
        if (landed.has(write.key) && heldAtBackup(write.key)) {
          reporter.log(
            `${sentence(words)} already holds the patch: Preserve’s temporary read patch, which the ` +
              'backup found there — not written.',
            'info',
          );
          done.push(
            `${words}: already held the patch (Preserve's temporary read patch, found by the ` +
              'backup); not written',
          );
          continue;
        }
        if (landed.has(write.key)) {
          reporter.log(
            `${sentence(words)} already holds the patch (a previous attempt landed) — not written again.`,
            'info',
          );
          done.push(`${words}: already held the patch (a previous attempt landed); not written`);
          continue;
        }
        assertLive(signal);
        const commit = await commitToBank(device, write.key, write.payload, {
          label: `Writing ${words}`,
          labelMessage: PROGRESS_WORDS.writingBank(write.key),
          reporter,
          ...(signal === undefined ? {} : { signal }),
        });
        done.push(
          `${words}: ${String(commit.chunks)} chunks staged (${String(write.payload.length)} B, ` +
            `image length only), commit status ${commit.status.toString(16)}, sum16 ` +
            commit.sum16.toString(16),
        );
      }
      return done;
    } finally {
      await opener.close(device);
    }
  })();

  const nextState: PreserveRunState = {
    ...state,
    nextStep: nextStepAfter('commit'),
    steps: {
      ...state.steps,
      commit: {
        status: 'done',
        startedAt,
        finishedAt: new Date().toISOString(),
        notes:
          `written in this order: ${outcomes.join('; ')}; every bank was read back and checked ` +
          'against the backup before any was written; no reset sent in this session',
      },
    },
  };
  return { state: nextState, artifacts: [] };
}

/* ==================================================================== *
 * drain — reset, the bank the start entered, then the whole part on one arm
 * ==================================================================== */

/** The refusal a drain gives when the start after its reset entered a bank
 *  this run did not patch. */
function enteredUnpatchedRefusal(
  entered: BankKey,
  word: number,
  targets: readonly BankKey[],
  boot: PreserveBootFacts | undefined,
): string {
  return (
    `after the restart the camera reports it entered ${bankWordsOf(entered)} (active-slot word ` +
    `${String(word)}), which this run did not patch (it patched ${bankList(targets)}). ` +
    'The whole-flash read runs only through the patched image, so nothing was read. ' +
    (boot === undefined
      ? ''
      : boot.nextStart === entered
        ? /* The planned stop: the plan said this start enters a bank the choice left out. */
          `As the plan said, the next start enters ${bankWordsOf(entered)} (the boot-config ` +
          `word is ${hexUp(boot.word)}: ${boot.rule}), and this run's choice left that bank ` +
          'out, so this stop was expected. '
        : `The backup read the boot-config word as ${hexUp(boot.word)} (${boot.rule}); a start ` +
          'that enters another bank means the word or a bank changed since, or the bootloader ' +
          'refused the patched bank. ') +
    /* What comes next is the front end's line (`PRESERVE_UNPATCHED_START_NEXT`), said once. */
    'The patched banks still hold the patch.'
  );
}

/**
 * After the drain's restart, how many sessions may ask whether the camera is back before a drain
 * attempt is spent, and how far apart they are. Two things answer nothing for a while, and neither
 * is a failed drain:
 *  - a host that can still open the camera it just restarted. On Windows the old device stays
 *    open-able for a moment after the camera leaves the bus, so the first sessions after the
 *    restart reach a camera that is no longer there, and every request fails at once. Both of the
 *    drain's attempts used to be spent there within milliseconds of each other, before the camera
 *    had even gone (the drain then ended in the post-reset wedge error);
 *  - a camera that is back and refuses every request while it starts (TESTING.md sec. 18).
 * An ask is a session that opened: the opener's own wait for the camera to come back, and for the
 * person's "Connect device" pick on the page, is not counted.
 */
export const RESTART_ASKS = 30;
export const RESTART_ASK_SPACING_MS = 1000;

/** A pause of `ms` that a cancel ends early. */
function pauseFor(ms: number, signal: AbortSignal | undefined): Promise<void> {
  assertLive(signal);
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new CancelledError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * A session on the camera that came back from the drain's restart, once it answers, with the
 * active-slot word it gave (null when it gave none). The ask is the active-slot word on a camera
 * that answered it at the backup, and the version read (GetFirmwareInfo, which every build
 * answers) on one that did not. Neither is a window read, so nothing of the reader's budget is
 * spent. A session that gets no answer is closed, and the next one opens `RESTART_ASK_SPACING_MS`
 * later. Null when none of `RESTART_ASKS` sessions got an answer.
 */
async function awaitRestartedCamera(
  opener: SessionOpener,
  state: PreserveRunState,
  slotWordAnswered: boolean,
  reporter: Reporter,
  signal: AbortSignal | undefined,
): Promise<{ device: SeekDevice; slotWord: number | null } | null> {
  for (let ask = 1; ask <= RESTART_ASKS; ask++) {
    if (ask > 1) await pauseFor(RESTART_ASK_SPACING_MS, signal);
    assertLive(signal);
    const device = await opener.open();
    /* No version GATE on these sessions (the reset session gated it); the
     * reader op comes from the state's pinned version. */
    applyReaderOp(device, state.expectedVersion);
    let slotWord: number | null = null;
    let answered = false;
    try {
      if (slotWordAnswered) {
        slotWord = await readActiveSlotWord(device);
        answered = bankOfActiveSlotWord(slotWord) !== null;
      } else {
        try {
          await readVersion(device);
          answered = true;
        } catch (error) {
          if (error instanceof CancelledError) throw error;
          reporter.log(
            `  the version read after the restart: no answer (${errorMessage(error)})`,
            'detail',
          );
        }
        if (answered) slotWord = await readActiveSlotWord(device);
      }
    } catch (error) {
      await opener.close(device);
      throw error;
    }
    if (answered) {
      if (ask > 1) {
        reporter.log(
          `The camera answered after the restart (session ${String(ask)} of up to ` +
            `${String(RESTART_ASKS)}).`,
          'detail',
        );
      }
      return { device, slotWord };
    }
    await opener.close(device);
    if (ask === 1) {
      reporter.log(
        'The camera has not answered since the restart yet — it is still restarting. Asking ' +
          `again every second, up to ${String(RESTART_ASKS)} times.`,
        'info',
      );
    }
  }
  return null;
}

async function runDrainStep(
  state: PreserveRunState,
  opener: SessionOpener,
  loadArtifact: PreserveArtifactLoader,
  reporter: Reporter,
  signal: AbortSignal | undefined,
  startedAt: string,
): Promise<PreserveStepOutcome> {
  const targets = state.targets ?? [];
  const captures = new Map<BankKey, Uint8Array>();
  for (const key of targets) {
    captures.set(
      key,
      await loadCheckpoint(state, loadArtifact, preserveCaptureFile(key), 'backup'),
    );
  }
  /* The bank the start after the reset is expected to enter: the next start
   * the backup read, else the bank the camera ran then. */
  const expected: BankKey | undefined = state.boot?.nextStart ?? state.anchor;

  /* THE ROTATION, resolved BEFORE anything touches the camera: on the 0.7.0.7
   * the widened mode-2 window serves the part from the A/B slot the
   * active-slot word does NOT name (measured slot B 0x14060000 on the donor's
   * blank record; doc 36.10 item 3), so the served bytes fold back through the
   * NOR's own alias decode. A start expected in recovery, whose base this walk
   * cannot name, refuses before the reset, not after it. */
  let rotationBase: number | null = null;
  if (state.capability?.rotation !== undefined) {
    if (expected === undefined) fail('the run state names no bank the start is expected to enter');
    rotationBase = rotatedDrainBase(expected);
    reporter.log(
      `Whole-flash read: on this build the read starts at ${hexUp(rotationBase, 8)} and wraps ` +
        'around the flash; the run puts the bytes back in order before it saves them.',
      'detail',
    );
  }

  /* The reset, ONCE, on its own first session: after it the camera boots the
   * bank the bootloader picks, and the session that sent it holds the reset's
   * own orphaned URB. Nothing reads a window before the drain — the reader's
   * per-arm budget is consumed in asks (TESTING.md sec. 23.3).
   *
   * A reset the HOST refused never left (a WebUSB SecurityError: a browser
   * policy, or the e2e write guard), so the camera still runs the image it
   * booted with — the committed patch is in flash and not running. The drain
   * must not go on. Nothing has been read, so the step stops here and can
   * simply run again. */
  await withSession(opener, async (device) => {
    assertLive(signal);
    const version = await gateVersion(device, state);
    reporter.log(
      `Restarting the camera so it starts the patched firmware (it reports firmware ${version}).`,
      'info',
    );
    if ((await resetDevice(device)) === 'refused') {
      fail(PRESERVE_FAIL.drainRebootRefused);
    }
  });

  const attempts = state.postResetAttempts ?? 2;
  /* Whether this camera answers the active-slot word at all: the backup asked. */
  const slotWordAnswered = bankOfActiveSlotWord(state.boot?.activeSlotWord ?? null) !== null;
  let rawDump: Uint8Array | null = null;
  let drainEntered: BankKey | null = null;
  let lastError = 'not attempted';
  for (let n = 1; n <= attempts && rawDump === null; n++) {
    /* THE CAMERA THAT CAME BACK, before an attempt is spent: sessions ask, a
     * second apart, until the restarted camera answers (`awaitRestartedCamera`).
     * An opener that cannot open the camera at all still ends the step with
     * its own error, as before. */
    const back = await awaitRestartedCamera(opener, state, slotWordAnswered, reporter, signal);
    if (back === null) {
      lastError =
        `attempt ${String(n)}: ` +
        (slotWordAnswered
          ? 'the camera did not answer the active-slot word after the restart (it did at the ' +
            `backup) on any of ${String(RESTART_ASKS)} sessions a second apart, so it is not ` +
            'ready yet'
          : 'the camera did not answer the version read after the restart on any of ' +
            `${String(RESTART_ASKS)} sessions a second apart, so it is not ready yet`);
      reporter.log(`drain attempt failed: ${lastError}`, 'warn');
      continue;
    }
    const { device, slotWord } = back;
    try {
      /* THE BANK THE START ENTERED, before a single window is armed: the
       * active-slot word is the bootloader's own record (TESTING.md 42.56). A
       * start that entered a bank this run did not patch runs a stock image,
       * whose mode 2 serves one 64 KiB window and stalls (the 2014 chain),
       * refuses the arm (the 2016 guard), or faults the camera (0.8.0.0 and
       * 0.7.0.8, TESTING.md 42.92 §1) — so the step stops here. On a camera
       * that did not answer the word at the backup either, it says nothing
       * either way, and the drain goes on as it always has. (A camera that
       * answered it at the backup has answered it now: the wait asked.) */
      const entered = bankOfActiveSlotWord(slotWord);
      if (entered === null) {
        reporter.log(
          'the bank the camera entered after the restart could not be read (the active-slot ' +
            'word did not answer or names no bank) — the drain goes on',
          'warn',
        );
      } else if (!targets.includes(entered)) {
        throw new SeekError(
          'pipeline/refused',
          enteredUnpatchedRefusal(entered, slotWord ?? 0, targets, state.boot),
          { detail: { entered, targets: [...targets] } },
        );
      } else {
        reporter.log(
          `After the restart the camera reports it entered ${bankWordsOf(entered)}, which holds ` +
            'the patch.',
          'info',
        );
        if (state.capability?.rotation !== undefined && entered !== expected) {
          rotationBase = rotatedDrainBase(entered);
        }
      }
      drainEntered = entered;
      rawDump = await drainWholePart(device, reporter, {
        chunk: state.drainChunk ?? READ_CHUNK,
        ...(signal === undefined ? {} : { signal }),
      });
      /* THE PAGE-SHIFT CHECK (TESTING.md sec. 34): a page-shifted boot serves
       * the widened window one 64 KiB page up, so the dump would start with
       * the boot-config block's `00 00 00 00` instead of a vector's segment
       * SP. No legitimate part image starts with four zero bytes. The bias
       * re-rolls per boot, so the camera is rebooted by command and the
       * attempt loop takes another boot. */
      if (rawDump[0] === 0 && rawDump[1] === 0 && rawDump[2] === 0 && rawDump[3] === 0) {
        reporter.log(
          'the drain came back one page high (a page-shifted boot — the dump starts with the ' +
            'boot-config block, not a vector) — rebooting by command and taking another boot',
          'warn',
        );
        if ((await resetDevice(device)) === 'refused') {
          fail(PRESERVE_FAIL.shiftedRebootRefused);
        }
        rawDump = null;
        lastError = 'page-shifted boot (rebooting for another)';
        continue;
      }
      /* Advisory, AFTER the drain and on what budget remains: the full
       * 4 MiB completion is the liveness proof; the probe only comments on
       * the budget and can stall without meaning anything is wrong. */
      try {
        const backupImage = await loadArtifact(PRESERVE_BACKUP_FILE);
        if (backupImage !== null) {
          const probeFlash = (rotationBase ?? FLASH_BASE) + PROBE_OFFSET - READ_CHUNK - FLASH_BASE;
          const probeBytes = backupSlice(
            backupResultFromImage(backupImage),
            probeFlash,
            READ_CHUNK,
          );
          const probe = await probeWidenedWindow(device, probeBytes);
          reporter.log(`Whole-flash read: ${probe.detail}.`, probe.live ? 'detail' : 'warn');
        }
      } catch {
        reporter.log(
          'Whole-flash read: the first read past the first 64 KiB was skipped; the read itself ' +
            'shows whether it reaches the whole flash.',
          'detail',
        );
      }
    } catch (error) {
      if (error instanceof CancelledError) throw error;
      /* the refusals above: another attempt would read the same boot */
      if (error instanceof SeekError && error.code === 'pipeline/refused') throw error;
      lastError = `attempt ${String(n)}: ${error instanceof Error ? error.message : String(error)}`;
      reporter.log(`drain attempt failed: ${lastError}`, 'warn');
    } finally {
      await opener.close(device);
    }
  }
  if (rawDump === null) {
    throw new PostResetWedgeError(
      'the commit landed but the post-reset read window never came up — the doc 33 sec. 11.6 ' +
        'same-server wedge. The commit is NOT replayed; re-run the drain step against a ' +
        `fresh session/server booted from the committed state. Last attempt: ${lastError}`,
      { step: 'drain', lastError },
    );
  }

  /* The served bytes become the part in LAYOUT order here: the post-write
   * artifact is the state the commits produced, and the delivered dump swaps
   * every written bank back from its capture on top of it. */
  const layout = rotationBase === null ? rawDump : unrotateDump(rawDump, rotationBase);
  const delivered = postProcessDump(
    layout,
    targets.map((key) => ({
      address: bankOf(key).address,
      bytes: captures.get(key) ?? new Uint8Array(),
    })),
  );
  const artifacts: Artifact[] = [
    named(PRESERVE_DUMP_PATCHED_FILE, layout),
    named(PRESERVE_DUMP_ORIGINAL_FILE, delivered),
  ];
  const shas = await shasOf(artifacts);
  const rawSha = shas.get(PRESERVE_DUMP_PATCHED_FILE) ?? '';
  const deliveredSha = shas.get(PRESERVE_DUMP_ORIGINAL_FILE) ?? '';
  const servedNote =
    rotationBase === null
      ? `raw dump ${String(rawDump.length)} B (sha256 ${rawSha})`
      : `served dump ${String(rawDump.length)} B rotated from ${hexUp(rotationBase, 8)} ` +
        `(sha256 ${await sha256hex(rawDump)}), unrotated to layout order (sha256 ${rawSha})`;
  const nextState: PreserveRunState = {
    ...state,
    drainEntered,
    rawDumpSha256: rawSha,
    deliveredSha256: deliveredSha,
    nextStep: nextStepAfter('drain'),
    steps: {
      ...state.steps,
      drain: stepRecord(
        startedAt,
        (drainEntered === null
          ? 'the bank the start entered was not read; '
          : `the start after the reset entered ${bankWordsOf(drainEntered)}, which holds the patch; `) +
          `${servedNote}; delivered dump (${bankList(targets)} swapped back from the backup) ` +
          `sha256 ${deliveredSha}`,
        shas,
      ),
    },
  };
  return { state: nextState, artifacts };
}

/* ==================================================================== *
 * restore — the original banks back, then a reset
 * ==================================================================== */

async function runRestoreStep(
  state: PreserveRunState,
  opener: SessionOpener,
  loadArtifact: PreserveArtifactLoader,
  reporter: Reporter,
  signal: AbortSignal | undefined,
  startedAt: string,
): Promise<PreserveStepOutcome> {
  const targets = state.targets ?? [];
  const boot = state.boot;
  if (boot === undefined) fail('the run state carries no boot facts');
  const order = restoreOrderOf(targets, boot.word);

  /* Each bank's ORIGINAL content, as the reader serves it (slot bytes) — the
   * pre-check compares against it, and the 'plain' families stage it back
   * verbatim. A cipher family stages the FACTORY image in the build's staged
   * form: the commit's own two-stream transform turns it back into the
   * original slot bytes. */
  const restores: { key: BankKey; original: Uint8Array; payload: Uint8Array }[] = [];
  for (const key of order) {
    const capture = await loadCheckpoint(state, loadArtifact, preserveCaptureFile(key), 'backup');
    const stagedLength = state.banks?.[key].patch?.stagedLength;
    if (stagedLength === undefined)
      fail(`the run state carries no patch summary for ${bankWordsOf(key)}`);
    if (capture.length < stagedLength) {
      fail(`${bankWordsOf(key)}'s capture is shorter than its staged length`);
    }
    const original = capture.subarray(0, stagedLength);
    let payload = original;
    if (state.stagedForm !== undefined && state.stagedForm !== 'plain') {
      const plain = await loadPlain(state, loadArtifact, key);
      payload = stagedFormOf(buildV1Patch(plain), plain);
    }
    restores.push({ key, original, payload });
  }

  /* The restore session is ADMITTED like every read session. After a drain
   * the patched reader's position sits at its 4 MiB limit, which the arm's
   * halfword reset cannot clear, so every read stalls (TESTING.md sec.
   * 35.4) — unless the patch carries the arm tail's cursor reset (sec. 36),
   * when the probe reads on the drain's own boot. The web wizard asks for a
   * replug after a drain on a patch without the reset (TESTING.md secs.
   * 28.4, 35, 36). The probe's reboot-and-retry loop stays (it is free when
   * it works, and a resumed run may not have replugged); its refusal names
   * the power cycle. */
  const result = await (async () => {
    const { device, cfgHead } = await openProbedSession(
      opener,
      reporter,
      signal,
      'the restore session',
      (d) => {
        /* The probe is a window read: the run's reader wire, as at commit. */
        applyReaderOp(d, state.expectedVersion);
      },
    );
    try {
      assertLive(signal);
      const version = await gateVersion(device, state);
      reporter.log(`camera reports firmware ${version}`, 'detail');
      const wordNow = viewOf(cfgHead).getUint32(0, true) >>> 0;
      const wordNote =
        wordNow === boot.word
          ? null
          : `the boot-config word now reads ${hexUp(wordNow)}, and the backup read ` +
            `${hexUp(boot.word)} — the restore puts the written banks back, and nothing here ` +
            'writes the word, so the verify will show the difference';
      if (wordNote !== null) reporter.log(`restore: ${wordNote}`, 'warn');

      /* Head reads, every bank before any is written (see BANK_HEAD_BYTES):
       * the rebalance word at 0x238 differs between the original and the
       * patched bytes. */
      const already = new Set<BankKey>();
      for (const item of restores) {
        const live = await readBankHead(
          device,
          item.key,
          `restore pre-check (${bankWordsOf(item.key)}'s head)`,
        );
        if (equalBytes(live, item.original.subarray(0, BANK_HEAD_BYTES))) already.add(item.key);
      }
      const notes: string[] = [];
      let wrote = false;
      for (const item of restores) {
        const words = bankWordsOf(item.key);
        if (already.has(item.key)) {
          /* A previous restore landed and its checkpoint did not: the
           * recovery is to say so, not to erase and reprogram the same bytes. */
          reporter.log(
            `Restore: ${words} already holds its original firmware — nothing to write.`,
            'info',
          );
          notes.push(
            `${words}: already held its original content (a previous restore landed); not written`,
          );
          continue;
        }
        reporter.log(
          `Restore: ${words} is not as the backup read it — writing its original back ` +
            `${state.stagedForm === undefined ? 'as the backup holds it' : stagedFormWords(state.stagedForm)}.`,
          'info',
        );
        assertLive(signal);
        await commitToBank(device, item.key, item.payload, {
          label: `Restoring ${words}`,
          labelMessage: PROGRESS_WORDS.restoringBank(item.key),
          reporter,
          ...(signal === undefined ? {} : { signal }),
        });
        wrote = true;
        notes.push(
          `${words}: original content staged back (${String(item.payload.length)} B${
            item.payload === item.original
              ? ', the capture verbatim'
              : `, the ${state.stagedForm ?? ''} staged form`
          }) and committed`,
        );
      }
      if (!wrote) return { notes, outcome: 'already original' as const, wordNote };
      /* The commits LANDED (status 0): the banks hold the original. The reset
       * only boots them. One the host refused (a SecurityError: a browser
       * policy or a test guard) left the camera running the patched image
       * from RAM, which is harmless to the flash and ends at its next
       * power-up — so the restore is done, and the record says the reboot is
       * owed instead of "reset sent". */
      if ((await resetDevice(device)) === 'refused') {
        reporter.log(
          'restore: the banks hold their original content, but the reboot command was REFUSED ' +
            'by the host before it left (a SecurityError: a browser policy or a test guard) — ' +
            'the camera still runs the patched image from RAM; unplug it and plug it back in to ' +
            'boot the restored bank',
          'warn',
        );
        return { notes, outcome: 'restored, reboot refused' as const, wordNote };
      }
      return { notes, outcome: 'restored' as const, wordNote };
    } finally {
      await opener.close(device);
    }
  })();

  const tail =
    result.outcome === 'restored'
      ? 'reset sent'
      : result.outcome === 'restored, reboot refused'
        ? 'the reset was REFUSED by the host, so the camera still runs the patched image until ' +
          'it is unplugged and plugged back in (the banks hold their original content)'
        : 'nothing staged, no reset sent';
  const nextState: PreserveRunState = {
    ...state,
    nextStep: nextStepAfter('restore'),
    steps: {
      ...state.steps,
      restore: {
        status: 'done',
        startedAt,
        finishedAt: new Date().toISOString(),
        notes:
          `${result.notes.join('; ')}; ${tail}` +
          (result.wordNote === null ? '' : `; ${result.wordNote}`),
        ...(result.outcome === 'restored, reboot refused' ? { rebootRefused: true } : {}),
      },
    },
  };
  return { state: nextState, artifacts: [] };
}

/* ==================================================================== *
 * verify — a fresh boot, 31 windows, 0 diffs
 * ==================================================================== */

async function runVerifyStep(
  state: PreserveRunState,
  opener: SessionOpener,
  loadArtifact: PreserveArtifactLoader,
  reporter: Reporter,
  signal: AbortSignal | undefined,
  startedAt: string,
): Promise<PreserveStepOutcome> {
  const backupImage = await loadCheckpoint(state, loadArtifact, PRESERVE_BACKUP_FILE, 'backup');
  const backup = backupResultFromImage(backupImage);

  const attempts = state.postResetAttempts ?? 2;
  let last: Awaited<ReturnType<typeof verifyAgainstBackup>> | null = null;
  for (let n = 1; n <= attempts; n++) {
    /* One admitted boot per window — the sweep's own discipline; the reader
     * op comes from the state's pinned version, as in every step after the
     * backup. */
    const read = await verifyAgainstBackup(opener, backup, reporter, READ_CHUNK, signal, (d) => {
      applyReaderOp(d, state.expectedVersion);
    });
    last = read;
    if (read.badWindows.length === 0) break;
  }
  const result = last ?? {
    diffBytes: -1,
    windowsRead: 0,
    badWindows: [] as number[],
    readBack: new Map<number, Uint8Array>(),
  };
  /* The windows that came back different, by address — every bank is one of
   * them, and the boot-config block too. */
  const differing: number[] = [];
  for (const [address, bytes] of result.readBack) {
    const want = backup.byAddress.get(address);
    if (want !== undefined && !equalBytes(bytes, want)) differing.push(address);
  }
  if (result.diffBytes !== 0 || result.badWindows.length > 0) {
    fail(
      PRESERVE_FAIL.verify({
        count: result.diffBytes,
        read: result.windowsRead,
        total: BACKUP_WINDOW_COUNT,
        places: differing.map((address) => PRESERVE_FAIL.verifyPlace(address)),
        short: result.badWindows,
      }),
    );
  }

  const artifacts: Artifact[] =
    last === null ? [] : [named(PRESERVE_VERIFY_FILE, assembleBackupImage(last.readBack))];
  const shas = await shasOf(artifacts);
  const nextState: PreserveRunState = {
    ...state,
    verify: {
      diffBytes: result.diffBytes,
      windowsRead: result.windowsRead,
      badWindows: [...result.badWindows],
    },
    nextStep: nextStepAfter('verify'),
    steps: {
      ...state.steps,
      verify: stepRecord(
        startedAt,
        (state.steps.restore?.rebootRefused === true
          ? 'the boot the restore ran on (its reboot was refused by the host — the camera still ' +
            'runs the patched image until it is unplugged and plugged back in) re-read '
          : 'a fresh boot re-read ') +
          `${String(result.windowsRead)}/` +
          `${String(BACKUP_WINDOW_COUNT)} windows at ${String(result.diffBytes)} differing ` +
          "byte(s), slot A, slot B and recovery R among them — the camera's flash is " +
          'byte-identical to the backup',
        shas,
      ),
    },
  };
  return { state: nextState, artifacts };
}
