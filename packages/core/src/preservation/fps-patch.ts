/* ==================================================================== *
 * Making a stock firmware publish at a higher frame rate, on its bytes.
 *
 * A port of FW-V1 emu/fps_patch.py, which is the source of truth. The table
 * (fps-patch-table.ts) is generated from that file, and the differential test
 * (test/preservation/fps-patch.differential.test.ts) checks this module's output
 * against the Python's byte for byte on every corpus image the Python patches.
 *
 * WHAT A PATCH IS. A fixed set of byte edits to the DECRYPTED image, each at a known
 * offset with the bytes it expects there, plus the acceptance sum kept by moving the
 * reserved adjust word at 0x238 by the same amount. The embedded key pair and every
 * other byte are left as they are. The map holds plain bytes only: no encrypted bytes
 * and no key identity, so it says nothing about how the bank is stored. Whether the
 * bytes can be written is the slot layer's business (slots/fps-patch.ts).
 *
 * WHICH BUILD. An image is identified by the SHA-256 of its decrypted bytes (its
 * header.length of them), never by the camera's version string: the 1.3.0.8 8 Hz build
 * and its 16 Hz FF build share one version string, and only the image tells them apart.
 * The camera's version is checked against the entry as a second, refusing, check.
 *
 * THE STAGES. Each offered entry has been staged on its own line, and only then is it
 * offered (see `gateOf`):
 *   - stage one: the 2014 plain chain, whose banks are stored as plain bytes (the Compact 0.8.0.0
 *     to 1.3.0.8, 8 Hz). The write is byte-exact on the read-back. Entries of 0.8.0.0 and later that the
 *     slots code writes plain are offered on the same terms as the measured ones (the owner's decision).
 *   - stage two: the 4.x line (the Compact 4.8.1.7, 4.8.1.9, 4.8.1.20, 4.8.2.1 and the Compact PRO 4.9.1.15,
 *     4.9.2.0), whose banks are staged under the camera's Key A and stored under the bank's own key. The write is
 *     checked on the read-back DECRYPTED, against the patched image (slots/fps-patch.ts). 4.8.1.20 is measured on
 *     the emulator (its dump, TESTING.md 42.117) and on a camera (bank A, TESTING.md 42.118). The Nano 300
 *     44.27.3.10 (stage 1 + the late arm, below) is staged the same way under its own Key A (application-pairs.ts).
 *   - stage three: the Compact PRO 2016 keystream line (1.0.3.0 and 1.0.3.2, 9 Hz), whose banks are
 *     staged under the image's own stage key (key block 0, not Key A) and stored under block 1. The
 *     write is checked on the read-back DECRYPTED, the same way (slots/fps-patch.ts).
 * Every other entry stays in the table with its gate recorded as "stage two: ...", so it can
 * be switched on after its own staging check.
 *
 * THE NO-SKIP BRANCH (TESTING.md 42.97). Every 32 Hz Compact entry also makes the field-start USB check
 * unconditional (FW-V1 docs/NOSKIP_PATCH_ALL_FIRMWARES.md), so one press writes the 32 Hz image with the USB fix.
 * No patch takes a patched image as input (the owner). The images those entries wrote before the branch joined
 * them are known 32 Hz builds marked `earlierPatch` (FPS_KNOWN_BUILDS, with the 1.3.0.0 bench image d91284c6 and
 * the op-5 forms), so a bank that holds one still reads as 32 Hz, and its plan says to restore the stock image
 * first (fpsEarlierPatchReason). The 4.8.1.20 entry was written with the branch, so it has no earlier image.
 * The Compact PRO entries carry no branch.
 *
 * THE NANO 300 44.27.3.10 (TESTING.md 42.125, 42.133, 42.126). Not a capture-program edit: the stock image captures
 * every sensor frame (27 Hz) but arms one only when the app's request is there within about 1.3 ms of the previous
 * frame's end, so a later app gets every other frame (about 13.5 fps; Seek's own app about 24), an early request
 * tears the stream down, and a dropped piece leaks a capture slot until the camera freezes. The entry
 * (nano_300-44.27.3.10-to27-latearm) is FW-V1's stage 1 (every request counts, no teardown, a dropped piece releases
 * its slot, the credit never below 0), the two-block late arm (the window grows to about 4 ms) and E6, the stream-start
 * clear (SetOperationMode disarms the frame and zeroes the credit, so a new session never starts mid-frame). Measured in a
 * camera's RAM and from its flash: about 26 to 26.5 fps on a phone (the camera never publishes about 3.3 % of sensor
 * periods, its shutter's), 26.93 for a Mac host that asks 2 ms late (TESTING.md 42.136). The page names about 24 fps
 * (what Seek's own app gets on stock) to 27 (the sensor's rate) (FPS_NAMED_FROM_HZ). It asks more of the app
 * (fpsHostNote). FW-V1's stage-1-only entry is not in this table
 * (scripts/gen-fps-table.py NOT_OFFERED_KEYS). The image is final: b978e3ed (TESTING.md 42.135).
 *
 * REFUSES, FAIL CLOSED: an image that is not a stock image of a table entry; an edit
 * site whose old bytes are not there; a patched image whose changed bytes are not the
 * documented ones; a sum that moved; an output that does not hash to the table.
 * ==================================================================== */

import { SeekError } from '../errors.js';
import { hexToBytes, equalBytes } from '../bytes.js';
import { ADJUST_OFFSET, HEADER_OFFSET, IMAGE_MAGIC, LENGTH_OFFSET } from '../image/header.js';
import { wordSum32 } from '../image/bank.js';
import { sha256Sync } from '../slots/write-sha.js';
import { FPS_KNOWN_RATE, FPS_PATCH_TABLE, type FpsPatchSource } from './fps-patch-table.js';
import { fpsRowName } from './fps-row-words.js';
import { coreMessage, type CoreMessage } from '../message.js';
import type { SlotKey } from '../profiles/types.js';

export { FPS_NOT_PATCHED_NOTES } from './fps-patch-table.js';

/** The reserved adjust word that keeps the acceptance sum (0x238, cleartext). */
export const FPS_ADJUST_OFFSET = ADJUST_OFFSET;

/**
 * The frame rates the table makes: 18 (Compact PRO), 27 (the Nano 300's stream patch) and 32 (Compact 32K). There is no 16 Hz patch (TESTING.md 42.26).
 */
export const FPS_TARGET_RATES: readonly number[] = [18, 27, 32];

export interface FpsEdit {
  /** Offset into the decrypted image. */
  readonly offset: number;
  /** The bytes the image must hold there. */
  readonly before: Uint8Array;
  /** The bytes that replace them. */
  readonly after: Uint8Array;
}

export interface FpsSibling {
  readonly sha256: string;
  readonly offset: number;
  readonly length: number;
}

/** The steady-state record the edit lives in. */
export interface FpsRow {
  /** The row in words, for people: "the steady frame row (row 14)" (fps-row-words.ts). */
  readonly name: string;
  /**
   * The table's own label, in the reconstruction's record and link names: "row 14, the steady self-loop (row
   * link ee: next = alt = 14), 68-byte r2016 record". For developers and the JSON, not for people.
   */
  readonly detail: string;
  readonly offset: number;
  readonly length: number;
}

export interface FpsGate {
  /** True on stage one: the entry may be offered. */
  readonly enabled: boolean;
  /** Null when enabled; otherwise the recorded reason, starting "stage two:". */
  readonly reason: string | null;
  /** `reason` as a message, for the page. */
  readonly reasonMessage?: CoreMessage;
}

export interface FpsPatch {
  readonly id: string;
  readonly family: string;
  /** The version the Python names it: "1.3.0.8" (8 Hz) or "1.3.0.8-FF" (16 Hz FF). */
  readonly version: string;
  readonly fromHz: number;
  readonly targetHz: number;
  readonly stockSha256: string;
  readonly patchedSha256: string;
  readonly length: number;
  readonly edits: readonly FpsEdit[];
  readonly row: FpsRow;
  readonly sibling: FpsSibling | null;
  readonly gate: FpsGate;
}

/**
 * Whether the stage-one offer is withheld. It was withheld after the first bench run (TESTING.md 42.14), whose
 * 8.29 fps reading was taken before the written image ran. 42.15 corrects it: the 1.3.0.0 patch gives 16.00 fps in
 * IP mode 6 after a power cycle; the per-frame shutter is stock mode-6 behaviour (the patch doubles the blade's
 * motion, inferred). The owner re-enabled the offer, with no warning, on 2026-10-18. The switch stays so a later
 * finding can turn the offer off again.
 */
export const FPS_OFFER_WITHHELD = false as boolean;

const WITHHELD_REASON =
  'withheld after a run on a camera: there the patch did not raise the publish rate, and the ' +
  'shutter fired on every frame after the write';

/**
 * Why the table makes no patch for an image, as messages for the page (`reason` is their English): the
 * patch table's own reasons, said where a bank's frame-rate patch is not offered and in fpsBoot.cannotPatch.
 */
export const FPS_TABLE_REASON = {
  withheld: coreMessage('fps.table.withheld', {}, WITHHELD_REASON),
  predates: (version: string): CoreMessage =>
    coreMessage(
      'fps.table.predates',
      { version },
      `firmware ${version} is older than 0.8.0.0: its RPC table has no read handler for ` +
        'GetFeaturedFirmwareData, the command a slot read sends, so the slots read and write no ' +
        'bank of the build, and the patch is not offered',
    ),
  stageTwoFf: coreMessage(
    'fps.table.stageTwoFf',
    {},
    'stage two: the 16 Hz FF build is staged as the vendor app stages it (the image XOR Key A, ' +
      'stored under Key B), not as plain bytes, so its staging check is not done and the patch is not ' +
      'offered yet',
  ),
  stageTwo: coreMessage(
    'fps.table.stageTwo',
    {},
    'stage two: this entry is not in the stage-two set, so its staging check is not done and the ' +
      'patch is not offered yet',
  ),
  notOffered: coreMessage('fps.table.notOffered', {}, 'not offered'),
  notImage: coreMessage(
    'fps.table.notImage',
    {},
    'this is not a firmware image, so no frame-rate patch applies to it',
  ),
  otherBuild: (image: string, camera: string | null): CoreMessage =>
    camera === null
      ? coreMessage(
          'fps.table.otherBuildNoVersion',
          { image },
          `the image is the ${image} build, but the camera reports ` +
            'no version; the patch is refused rather than applied to a build it does not match',
        )
      : coreMessage(
          'fps.table.otherBuild',
          { image, camera },
          `the image is the ${image} build, but the camera reports ` +
            `${camera}; the patch is refused rather than applied to a build it does not match`,
        ),
  patched: (hz: number): CoreMessage =>
    coreMessage(
      'fps.table.patched',
      { hz },
      `the frame-rate patch is already applied: this image runs at ${String(hz)} Hz`,
    ),
  earlierPatch: (hz: number): CoreMessage =>
    coreMessage('fps.table.earlierPatch', { hz }, fpsEarlierPatchReason(hz)),
  atRate: (hz: number): CoreMessage =>
    coreMessage(
      'fps.table.atRate',
      { hz },
      `this build already runs at ${String(hz)} Hz without a patch`,
    ),
  not4821: (): CoreMessage => coreMessage('fps.table.not4821', {}, FPS_NO_PATCH_4821_REASON),
  notInTable: coreMessage(
    'fps.table.notInTable',
    {},
    'this image is not in the frame-rate patch table, so no frame-rate patch is made for this build. ' +
      'The table names the Compact 0.7.0.8 to 1.3.0.8 (8 Hz; 0.7.0.8 is refused by the slots code), 1.3.0.8 (16 Hz FF), ' +
      '4.8.1.7, 4.8.1.9, 4.8.1.20, 4.8.2.1 and 4.16.1.7 FF builds and the Compact PRO 1.0.3.x and 4.9.x builds, ' +
      'and the Nano 300 44.27.3.10; no other build has an entry',
  ),
} as const;

function refusedGate(reason: CoreMessage): FpsGate {
  return { enabled: false, reason: reason.text, reasonMessage: reason };
}

/**
 * The stage-one entries: the plain 2014 chain, the builds slots/capability-family.ts stages plain (PLAIN_CHAIN_VERSIONS,
 * 0.8.0.0 to 1.3.0.8). 0.7.0.8 has an entry too, but the slots code refuses it (older than 0.8.0.0), so it is not here.
 * Pinned by a test, so a change is deliberate.
 */
export const FPS_STAGE_ONE_IDS: ReadonlySet<string> = new Set([
  'compact_32k-0.8.0.0-to32',
  'compact_32k-0.9.0.2-to32',
  'compact_32k-0.9.0.6-to32',
  'compact_32k-0.9.0.7-to32',
  'compact_32k-0.9.1.0-to32',
  'compact_32k-0.10.0.0-to32',
  'compact_32k-1.0.0.0-to32',
  'compact_32k-1.2.0.0-to32',
  'compact_32k-1.3.0.0-to32',
  'compact_32k-1.3.0.8-to32',
]);

/**
 * The stage-two entries: the 4.x line (the Compact 4.8.x, and the Compact PRO 4.9.x at 18 Hz, TESTING.md 42.28, and the
 * Nano 300 44.27.3.10 stream patch, TESTING.md 42.126),
 * staged under the camera's Key A and stored under the bank's own key (the device re-keys the upload in
 * fw_validate_decrypt_program). Pinned by a test. Their write is checked on the read-back decrypted
 * (slots/fps-patch.ts, TESTING.md 42.22).
 */
export const FPS_STAGE_TWO_IDS: ReadonlySet<string> = new Set([
  'compact_32k-4.8.1.7-to32',
  'compact_32k-4.8.1.9-to32',
  'compact_32k-4.8.1.20-to32',
  'compact_32k-4.8.2.1-to32',
  'compact_pro-4.9.1.15',
  'compact_pro-4.9.2.0',
  'nano_300-44.27.3.10-to27-latearm',
]);

/**
 * The stage-three entries: the Compact PRO 2016 keystream line, the 9 Hz builds 1.0.3.0 and 1.0.3.2. Their banks
 * store the image under a key block of the image's own pair (the stage key is key block 0, found in the image by
 * value), not under the camera's Key A, so they are a third staging form and a separate set: the stage-two
 * entries' write and read-back are about Key A. Written as slots/write-image.ts `buildSlotKeystreamPayload`
 * stages it, checked on the read-back decrypted (slots/fps-patch.ts). Pinned by a test.
 */
export const FPS_STAGE_THREE_IDS: ReadonlySet<string> = new Set([
  'compact_pro-1.0.3.0',
  'compact_pro-1.0.3.2',
]);

/** True when a dotted build version is older than `than` (an FF suffix is ignored). */
function versionBefore(version: string, than: string): boolean {
  const a = version.replace(/-FF$/, '').split('.').map(Number);
  const b = than.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x < y;
  }
  return false;
}

/** Why an entry outside the three stage sets is not offered yet. Null for an offered entry. */
function gateOf(source: FpsPatchSource): FpsGate {
  if (
    FPS_STAGE_ONE_IDS.has(source.id) ||
    FPS_STAGE_TWO_IDS.has(source.id) ||
    FPS_STAGE_THREE_IDS.has(source.id)
  ) {
    return FPS_OFFER_WITHHELD
      ? refusedGate(FPS_TABLE_REASON.withheld)
      : { enabled: true, reason: null };
  }
  if (versionBefore(source.version, '0.8.0.0')) {
    return refusedGate(FPS_TABLE_REASON.predates(source.version));
  }
  return refusedGate(
    source.version.endsWith('-FF') ? FPS_TABLE_REASON.stageTwoFf : FPS_TABLE_REASON.stageTwo,
  );
}

/**
 * The stock rate the offer names, where it differs from the table's fromHz (the byte edits and the generated table are
 * not changed): the page's note, its confirmation and the CLI's plan read the patch's fromHz.
 *
 * The Nano 300 (nano_300-44.27.3.10-to27-latearm): FW-V1's from_hz is 13, what stock gives an app that asks for a frame
 * later than about 1.3 ms after the previous one. The page names about 24, what Seek's own Seek Nano app gets on stock
 * (TESTING.md 42.126; the owner, 2026-12-19): 24 to 27.
 */
export const FPS_NAMED_FROM_HZ: ReadonlyMap<string, number> = new Map<string, number>([
  ['nano_300-44.27.3.10-to27-latearm', 24],
]);

/** The table as bytes, with each entry's gate. Built once. */
export const FPS_PATCHES: readonly FpsPatch[] = FPS_PATCH_TABLE.map((source) => ({
  id: source.id,
  family: source.family,
  version: source.version,
  fromHz: FPS_NAMED_FROM_HZ.get(source.id) ?? source.fromHz,
  targetHz: source.targetHz,
  stockSha256: source.stockSha256,
  patchedSha256: source.patchedSha256,
  length: source.length,
  edits: source.edits.map((edit) => ({
    offset: edit.offset,
    before: hexToBytes(edit.before),
    after: hexToBytes(edit.after),
  })),
  row: {
    name: fpsRowName(source.id),
    detail: source.row.label,
    offset: source.row.offset,
    length: source.row.length,
  },
  sibling: source.sibling === null ? null : { ...source.sibling },
  gate: gateOf(source),
}));

/**
 * The rate an entry was MEASURED to publish at on the bench, where that differs from the table's target
 * (the byte edits are the table's and are not changed). The offer names this rate: the page's button, its note
 * and its confirmation, and the CLI's plan, all read the plan's toHz. Entries not listed run at their target.
 *
 * No entry is listed now. The Nano 300 (nano_300-44.27.3.10-to27-latearm) names its target, the sensor's 27 Hz (the
 * owner, 2026-12-19), though the camera never publishes about 3.3 % of sensor periods (its shutter/FFC programme): with
 * the entry a phone got 26.00 to 26.5 fps, and a Mac host 26.93 fps by the median frame interval (TESTING.md 42.126,
 * 42.136). It named the measured 26 before.
 *
 * compact_pro-4.9.1.15 is offered at its 18 Hz target like the other Compact PRO entries
 * (owner, 2026-10-26); its camera measurement is in TESTING.md 42.32.
 *
 * The 1.3.0.8 32 Hz entry is not listed. 42.20 measured its earlier op-5 form (image ee8c7f0e) at 26 fps, but
 * that is a whole-run average over 20 s, which counts the captures the stream never publishes; the steady
 * median of that image is 32.2 fps, and 42.20's tool reads it at 26.3 to 26.9 fps over the whole run
 * (TESTING.md 42.37 sec.3a). The table's entry is the plain-copy form (image 5313f107): 42.27 measured it on the
 * camera at 32.16 to 32.20 fps by per-second medians, and its whole-run rate has not been measured, so it names
 * its target (32 Hz). Since 42.97 the entry also carries the no-skip branch (image 18972f32); the branch does not
 * change the capture program, and 5313f107 is now a known earlier patch (FPS_KNOWN_BUILDS).
 */
export const FPS_MEASURED_HZ: ReadonlyMap<string, number> = new Map<string, number>([]);

/** The Nano 300 entry's host requirements, in the words the page and the CLI show before the write. */
const NANO300_HOST_NOTE =
  'The Nano 300 patch changes how the camera answers the app that shows its picture. That app must ask for each frame ' +
  "once, and after a timeout restart the stream instead of asking again; queue the reads of all of a frame's pieces at " +
  "once, as soon as it asks for the frame; and find each frame's start by its header. Seek's Seek Nano app 1.5.0 does. " +
  'An app that does not can lose its place in the stream and stop showing pictures until it restarts the stream.';

/**
 * What an entry asks of the app that reads the camera, as a message for the page and the CLI, or null. The Nano 300's
 * stream patch makes every request count (no teardown, which used to realign an app that lost count) and arms a frame
 * up to about 4 ms late (when 3 of its 6 capture buffers are already used), so the app must not resend a request
 * after a timeout, must have its reads queued before it sends a request, and must resync on the frame header (the
 * first piece: words 0, 3 and 6 are 1401, 0 and 15000, and word 1 equals word 4). An app that slipped its 26-piece
 * count stayed misaligned for good (the apk-patches build 570e110, after about 30 s; TESTING.md 42.126).
 */
export function fpsHostNote(id: string): CoreMessage | null {
  return id.startsWith('nano_300-')
    ? coreMessage('fps.hostNote.nano300', {}, NANO300_HOST_NOTE)
    : null;
}

/**
 * A corpus build that already runs at a target rate. `earlierPatch` marks an image an earlier patch wrote (FW-V1
 * fps_patch.EARLIER_PATCHES: the 32 Hz images from before the no-skip branch, the 1.3.0.0 bench image d91284c6, the
 * op-5 forms), as against a build made at that rate. No patch takes a patched image as input (TESTING.md 42.97).
 */
export interface FpsKnownBuild {
  readonly name: string;
  readonly hz: number;
  readonly earlierPatch: boolean;
}

/** The corpus builds that already run at a target rate, by the SHA-256 of the decrypted image. */
export const FPS_KNOWN_BUILDS: ReadonlyMap<string, FpsKnownBuild> = new Map(
  Object.entries(FPS_KNOWN_RATE).map(([sha, value]) => [sha, value] as const),
);

/* ==================================================================== *
 * The image
 * ==================================================================== */

/** The image's own length (header.length, magic at 0x200 checked), or null when it is no image. */
export function fpsImageLength(image: Uint8Array): number | null {
  if (image.length < ADJUST_OFFSET + 4) return null;
  const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
  if (view.getUint32(HEADER_OFFSET, true) !== IMAGE_MAGIC) return null;
  const n = view.getUint32(LENGTH_OFFSET, true);
  return n > 0 && n <= image.length && n % 4 === 0 ? n : null;
}

function shaOf(image: Uint8Array, n: number): string {
  return sha256Sync(image.subarray(0, n));
}

/** What an image is, from its own bytes: the table entries it is the stock or patched image of. */
export interface FpsIdentity {
  /** The image's header.length, or null when the bytes are no image. */
  readonly length: number | null;
  /** The SHA-256 of the image's header.length bytes, or null. */
  readonly sha256: string | null;
  /** Table entries whose STOCK image this is (all targets; a 1.3.0.8 image lists both). */
  readonly stockEntries: readonly FpsPatch[];
  /** Table entries whose PATCHED image this is. */
  readonly patchedEntries: readonly FpsPatch[];
  /** A corpus build that already runs at a target rate, or null. */
  readonly known: FpsKnownBuild | null;
}

export function identifyFpsImage(image: Uint8Array): FpsIdentity {
  const n = fpsImageLength(image);
  if (n === null) {
    return { length: null, sha256: null, stockEntries: [], patchedEntries: [], known: null };
  }
  const sha256 = shaOf(image, n);
  return {
    length: n,
    sha256,
    stockEntries: FPS_PATCHES.filter((patch) => patch.stockSha256 === sha256),
    patchedEntries: FPS_PATCHES.filter((patch) => patch.patchedSha256 === sha256),
    known: FPS_KNOWN_BUILDS.get(sha256) ?? null,
  };
}

/**
 * The acceptance sum the image must keep: the 32-bit word sum over header.length bytes. The
 * adjust word is part of it, so a patch that keeps the sum keeps the bootloader's check.
 */
function sumOf(image: Uint8Array, n: number): number {
  return wordSum32(image, n);
}

/* ==================================================================== *
 * Applying a patch, and checking the result before anything is sent
 * ==================================================================== */

/** The offsets (into the image) that a patch is allowed to change: the edit bytes that differ, and the adjust word where it moved. */
export function fpsExpectedChanges(
  patch: FpsPatch,
  original: Uint8Array,
  patched: Uint8Array,
): number[] {
  const want = new Set<number>();
  for (const edit of patch.edits) {
    for (let k = 0; k < edit.before.length; k++) {
      if (edit.before[k] !== edit.after[k]) want.add(edit.offset + k);
    }
  }
  for (let o = FPS_ADJUST_OFFSET; o < FPS_ADJUST_OFFSET + 4; o++) {
    if (original[o] !== patched[o]) want.add(o);
  }
  return [...want].sort((a, b) => a - b);
}

/**
 * The patched image: the edits applied and the adjust word moved by the sum's change, so the
 * acceptance sum is the same as the stock image's. Refuses with the reason when the stock image
 * is not this entry's, a site does not hold its old bytes, or the output is not the table's.
 */
export function applyFpsPatch(image: Uint8Array, patch: FpsPatch): Uint8Array {
  const n = fpsImageLength(image);
  if (n === null || shaOf(image, n) !== patch.stockSha256) {
    throw refused(`${patch.id}: not the stock image this patch was written for`);
  }
  const out = image.slice();
  for (const edit of patch.edits) {
    const at = image.subarray(edit.offset, edit.offset + edit.before.length);
    if (!equalBytes(at, edit.before)) {
      throw refused(
        `${patch.id}: the bytes at image +0x${edit.offset.toString(16)} are not the ` +
          'expected original, so this image is not the stock build the patch was written for',
      );
    }
    out.set(edit.after, edit.offset);
  }
  const before = sumOf(image, n);
  const delta = (sumOf(out, n) - before) >>> 0;
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const adjust = view.getUint32(FPS_ADJUST_OFFSET, true);
  view.setUint32(FPS_ADJUST_OFFSET, (adjust - delta) >>> 0, true);
  if (sumOf(out, n) !== before) {
    throw refused(`${patch.id}: could not keep the acceptance sum`);
  }
  if (shaOf(out, n) !== patch.patchedSha256) {
    throw refused(`${patch.id}: the patched image does not match the table`);
  }
  return out;
}

/**
 * The pre-send check: the patched image differs from the original in exactly the documented bytes
 * (the edit sites that change, and the adjust word where it moved), keeps the acceptance sum, and
 * hashes to the table. Returns the changed offsets. Throws otherwise.
 */
export function verifyFpsPatchedImage(
  original: Uint8Array,
  patched: Uint8Array,
  patch: FpsPatch,
): number[] {
  const n = fpsImageLength(original);
  if (n === null) throw refused(`${patch.id}: the original is not an image`);
  if (patched.length !== original.length) {
    throw refused(
      `${patch.id}: the patched image is ${String(patched.length)} B, the original ${String(original.length)} B`,
    );
  }
  const changed: number[] = [];
  for (let o = 0; o < n; o++) if (original[o] !== patched[o]) changed.push(o);
  const expected = fpsExpectedChanges(patch, original, patched);
  if (changed.length !== expected.length || changed.some((o, i) => o !== expected[i])) {
    throw refused(
      `${patch.id}: the patched image changes ${String(changed.length)} byte(s), not the documented ones ` +
        `(${String(expected.length)})`,
    );
  }
  if (sumOf(patched, n) !== sumOf(original, n)) {
    throw refused(`${patch.id}: the acceptance sum moved`);
  }
  if (shaOf(patched, n) !== patch.patchedSha256) {
    throw refused(`${patch.id}: the patched image does not hash to the table`);
  }
  return changed;
}

/* ==================================================================== *
 * The plan for one image: offer, or the reason there is none
 * ==================================================================== */

/** One byte site a patch changes, with what the image holds now and what it will hold. */
export interface FpsSite {
  readonly offset: number;
  readonly before: number;
  readonly after: number;
}

export type FpsPlan =
  | {
      readonly status: 'offer';
      readonly patch: FpsPatch;
      readonly fromHz: number;
      /** The rate the page names: the bench-measured rate (FPS_MEASURED_HZ) where one is recorded, else the target. */
      readonly toHz: number;
      /** The bytes the patch changes (the edit bytes that differ). */
      readonly sites: readonly FpsSite[];
      /** The adjust word, which moves to keep the acceptance sum. */
      readonly sumWord: { readonly offset: number; readonly before: number };
    }
  | {
      readonly status: 'patched';
      readonly reason: string;
      readonly reasonMessage?: CoreMessage;
      readonly hz: number;
    }
  | {
      readonly status: 'at-rate';
      readonly reason: string;
      /** `reason` as a message, for the page. */
      readonly reasonMessage?: CoreMessage;
      readonly hz: number;
      /** Set (true) only when the image is an earlier patch, not a build made at this rate; the reason says so. */
      readonly earlierPatch?: true;
    }
  | {
      readonly status: 'refused';
      readonly reason: string;
      /** `reason` as a message, for the page, where core gives it a code. */
      readonly reasonMessage?: CoreMessage;
      /** Set when the bank holds Preserve's temporary read patch (slots/fps-patch.ts `fpsPlanOfBank`). */
      readonly readPatch?: FpsReadPatchHeld;
    };

/**
 * A bank that holds Preserve's temporary read patch, left by a run that stopped before its step 04
 * (`locateOwnReadPatch` finds the stock image under it; TESTING.md 42.115). The bank is not patched for the
 * frame rate; the ways out are that run's step 04, or a copy of the stock image from another bank.
 */
export interface FpsReadPatchHeld {
  /** The firmware version the stock image under the patch names in its header, or null when it names none. */
  readonly stockVersion: string | null;
  /**
   * Another bank of the camera that holds that stock image byte for byte and can be copied, the one to copy
   * into this bank; null when no bank does, or when the stock image under the patch is not certain (a patch
   * this release does not build byte for byte).
   */
  readonly copyFrom: SlotKey | null;
}

/**
 * What can be done to one decrypted image: the table entry for its rate, or why none. The
 * entry is the image's own stock entry at the HIGHEST target the table makes for it; a build
 * the table does not make is refused; an image whose entry is gated is refused with the gate's
 * reason. `cameraVersion` is the build the camera runs; it must be the entry's build.
 */
export function planFpsPatch(image: Uint8Array, cameraVersion: string | null): FpsPlan {
  const identity = identifyFpsImage(image);
  if (identity.length === null || identity.sha256 === null) {
    return refusedPlan(FPS_TABLE_REASON.notImage);
  }
  if (identity.stockEntries.length > 0) {
    const entry = [...identity.stockEntries].sort((a, b) => b.targetHz - a.targetHz)[0];
    if (entry === undefined) throw new Error('unreachable: stock entries are not empty');
    if (!entry.gate.enabled) {
      return refusedPlan(
        entry.gate.reason === null
          ? FPS_TABLE_REASON.notOffered
          : (entry.gate.reasonMessage ?? entry.gate.reason),
      );
    }
    const build = entry.version.replace(/-FF$/, '');
    if (cameraVersion !== build) {
      return refusedPlan(FPS_TABLE_REASON.otherBuild(entry.version, cameraVersion));
    }
    const sites: FpsSite[] = [];
    for (const edit of entry.edits) {
      for (let k = 0; k < edit.before.length; k++) {
        if (edit.before[k] !== edit.after[k]) {
          sites.push({
            offset: edit.offset + k,
            before: edit.before[k] ?? 0,
            after: edit.after[k] ?? 0,
          });
        }
      }
    }
    const adjust = new DataView(image.buffer, image.byteOffset, image.byteLength).getUint32(
      FPS_ADJUST_OFFSET,
      true,
    );
    return {
      status: 'offer',
      patch: entry,
      fromHz: entry.fromHz,
      toHz: FPS_MEASURED_HZ.get(entry.id) ?? entry.targetHz,
      sites,
      sumWord: { offset: FPS_ADJUST_OFFSET, before: adjust },
    };
  }
  if (identity.patchedEntries.length > 0) {
    const entry = identity.patchedEntries[0];
    if (entry === undefined) throw new Error('unreachable: patched entries are not empty');
    const hz = FPS_MEASURED_HZ.get(entry.id) ?? entry.targetHz;
    /* Said as the state it is, with no table id: the page words its own row from `hz`, and the CLI
     * refuses a second patch with this reason (TESTING.md 42.86). */
    const reason = FPS_TABLE_REASON.patched(hz);
    return { status: 'patched', reason: reason.text, reasonMessage: reason, hz };
  }
  if (identity.known !== null) {
    const reason = identity.known.earlierPatch
      ? FPS_TABLE_REASON.earlierPatch(identity.known.hz)
      : FPS_TABLE_REASON.atRate(identity.known.hz);
    return {
      status: 'at-rate',
      reason: reason.text,
      reasonMessage: reason,
      // only on an earlier patch, so a build made at its rate plans exactly as before
      ...(identity.known.earlierPatch ? { earlierPatch: true } : {}),
      hz: identity.known.hz,
    };
  }
  if (cameraVersion === FPS_NO_PATCH_4821_VERSION) {
    return refusedPlan(FPS_TABLE_REASON.not4821());
  }
  return refusedPlan(FPS_TABLE_REASON.notInTable);
}

/** A refusal; a reason with no message (a gate a caller built) stays its English. */
function refusedPlan(reason: CoreMessage | string): FpsPlan {
  return typeof reason === 'string'
    ? { status: 'refused', reason }
    : { status: 'refused', reason: reason.text, reasonMessage: reason };
}

/**
 * The build of the Compact 4.8.2.1 and of the Compact XR 4.8.2.1. Checked 2026-10-19 (TESTING.md 42.34): in each
 * unit's full dump the first 42,680 bytes of the 0x14030000 bank are the same ciphertext, and core's decryptDump
 * decrypts them to one image, f96ac57eda75 (byte for byte the XR corpus file). The other two banks of both dumps
 * decrypt to that image too.
 */
export const FPS_NO_PATCH_4821_VERSION = '4.8.2.1';

/**
 * Why an image that claims the 4.8.2.1 build but is not the stock image the table names is refused: the table patches
 * the stock image's steady command page (68-byte pages, include/fw_types.h cmd_page_t) and no other 4.8.2.1 image.
 */
export const FPS_NO_PATCH_4821_REASON =
  'this image reports the Compact 4.8.2.1 build (or the Compact XR 4.8.2.1, the same build) but is not the stock ' +
  'image the frame-rate patch was written for (f96ac57eda75: its 68-byte command pages, steady page 13), so no ' +
  'frame-rate patch is made for it';

/**
 * Why an image an earlier patch wrote gets no frame-rate patch (TESTING.md 42.97): it runs at `hz` but has no USB
 * no-skip branch, and no patch takes a patched image as input. The way to the fix is the stock image first.
 */
export function fpsEarlierPatchReason(hz: number): string {
  return (
    `this image holds an earlier ${String(hz)} Hz frame-rate patch without the USB fix, and a patch is never ` +
    'applied to a patched image: restore the stock image, then patch it'
  );
}

function refused(message: string): SeekError {
  return new SeekError('slots/refused', message);
}
