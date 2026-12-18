/* ==================================================================== *
 * Shared workflow vocabulary: the options a run takes, the context it runs
 * in, and the shapes it hands back.
 *
 * Two rules shape everything in this directory, and both come from mistakes
 * the original page made:
 *
 *   1. NO module-global state. The original kept `cancelRequested`, `running`
 *      and `deviceState` as page globals, which is why a second camera could
 *      inherit the first one's Key A. Here every run carries its own
 *      `WorkflowContext`, and the analysis a flash is built from is an
 *      argument, not an ambient.
 *   2. NO platform APIs. A workflow RETURNS `Artifact[]`; it never writes a
 *      file, never builds a Blob and never triggers a download. The CLI and
 *      the web app each decide what to do with the bytes.
 * ==================================================================== */

import type { ThreeXFamily } from '../profiles/aes.js';
import { SeekError } from '../errors.js';
import type { Artifact, Reporter } from '../events.js';
import type { DeviceDescription, TransportInfo } from '../protocol/transport.js';
import type { SeekDevice } from '../protocol/client.js';
import { DEFAULT_READ_CHUNK, WINDOW_SIZE } from '../protocol/ops.js';
import type {
  BootPrediction,
  DetectionResult,
  DeviceEvidence,
  FirmwareProfile,
  SlotKey,
  WindowEntry,
} from '../profiles/types.js';
import type {
  DecryptionSummary,
  DeviceInfo,
  DumpManifest,
  LegacyDumpManifest,
  ManifestProfileInfo,
  SweepManifest,
  TransportInfo as ManifestTransportInfo,
} from '../archive/manifest.js';
import type { RecoveredKey } from '../crypto/recover.js';
import type {
  EmbeddedKeyTable,
  PickedKeyTable,
  StoreKey,
  WhiteningResolution,
} from '../crypto/keys.js';
import type { ImageFooter, ImageHeader } from '../image/header.js';
import type { CoreMessage } from '../message.js';

/* ==================================================================== *
 * Options
 * ==================================================================== */

/**
 * The four read-loop knobs plus the decrypt toggle, ported from the original's
 * `readOptions()`.
 */
export interface DumpOptions {
  /** Bytes per GetFeaturedFirmwareData request. Adapts downward on its own. */
  readonly chunk: number;
  /** Byte written into unreachable blocks and into a short window's shortfall. */
  readonly gapFill: number;
  /** Extra whole-window attempts, each with a device reopen in between. */
  readonly retries: number;
  /** Pause between those attempts, in milliseconds. */
  readonly retryDelayMs: number;
  /** Run the decryption stage after the read. Never affects the flash image. */
  readonly decrypt: boolean;
}

/** The original page's own defaults, so an options-free call behaves as it did. */
export const DEFAULT_DUMP_OPTIONS: DumpOptions = {
  chunk: DEFAULT_READ_CHUNK,
  gapFill: 0xff,
  retries: 2,
  retryDelayMs: 500,
  decrypt: true,
};

/**
 * `detail.option` names the offending field, so a front end can point at the
 * right input instead of parsing the message text.
 */
function badOption(option: string, value: unknown, requirement: string): SeekError {
  return new SeekError('options/invalid', `${option} ${requirement}, got ${String(value)}`, {
    detail: { option, value },
  });
}

/**
 * Validates and fills in `DumpOptions`. Range checks are the original
 * `readOptions()`'s, value for value: chunk 1..65536, gapFill 0..255,
 * retries >= 0, retryDelayMs >= 0.
 */
export function resolveDumpOptions(options: Partial<DumpOptions> = {}): DumpOptions {
  const resolved: DumpOptions = { ...DEFAULT_DUMP_OPTIONS, ...options };

  const { chunk, gapFill, retries, retryDelayMs } = resolved;
  if (!Number.isInteger(chunk) || chunk <= 0 || chunk > WINDOW_SIZE) {
    throw badOption('chunk', chunk, `must be an integer between 1 and ${String(WINDOW_SIZE)}`);
  }
  if (!Number.isInteger(gapFill) || gapFill < 0 || gapFill > 0xff) {
    throw badOption('gapFill', gapFill, 'must be a single byte (0..255)');
  }
  if (!Number.isInteger(retries) || retries < 0) {
    throw badOption('retries', retries, 'must be an integer of zero or more');
  }
  if (!Number.isInteger(retryDelayMs) || retryDelayMs < 0) {
    throw badOption('retryDelayMs', retryDelayMs, 'must be an integer of zero or more');
  }
  return resolved;
}

/* ==================================================================== *
 * Context
 * ==================================================================== */

/**
 * Everything a run needs, passed explicitly.
 *
 * `profile` is the profile the run ACTS under — the selector map it reads, the
 * cipher it names keys with, the capabilities it is gated by. `detection` is
 * what the evidence suggested, which may disagree; keeping them separate is
 * what lets a UI offer a manual override without the workflow silently
 * substituting its own opinion.
 */
export interface WorkflowContext {
  readonly device: SeekDevice;
  readonly profile: FirmwareProfile;
  readonly detection: DetectionResult | null;
  readonly reporter: Reporter;
  readonly signal?: AbortSignal;
}

export function isCancelled(ctx: { readonly signal?: AbortSignal | undefined }): boolean {
  return ctx.signal?.aborted ?? false;
}

/* ==================================================================== *
 * Results
 * ==================================================================== */

export interface DumpResult {
  /** The 3.x / AES family the dump found (profiles/aes.ts): its slots were not decrypted. Null otherwise. */
  readonly threeX?: ThreeXFamily | null;
  /** Every file the run produced, in the order it produced them. */
  readonly artifacts: readonly Artifact[];
  readonly manifest: DumpManifest | LegacyDumpManifest;
  /** The assembled flash image, gap-filled. */
  readonly combined: Uint8Array;
  readonly windowsRead: number;
  readonly windowsExpected: number;
  /**
   * Mirrors `manifest.cancelled`. A cancelled run throws `CancelledError`
   * rather than returning, so this is `false` on every result a caller
   * receives; the field exists because the manifest records it and because a
   * consumer reading a manifest back needs the same shape.
   */
  readonly cancelled: boolean;
}

export interface SweepResult {
  readonly artifacts: readonly Artifact[];
  readonly manifest: SweepManifest;
  readonly combined: Uint8Array;
  readonly selectorsArmed: number;
  readonly selectorsWithData: number;
  readonly placedInImage: number;
  readonly cancelled: boolean;
}

/** One firmware slot recovered from a dump, as the decrypt stage saw it. */
export interface DecryptedSlot {
  /** Flash address, i.e. `flashBase + fileOffset`. */
  readonly flash: number;
  /** Offset within the scanned buffer. */
  readonly fileOffset: number;
  readonly length: number;
  readonly recovered: RecoveredKey;
  /** Which whitening constant this build actually uses, and what decided it. */
  readonly whitening: WhiteningResolution;
  readonly plain: Uint8Array;
  readonly cipherSha256: string;
  readonly plainSha256: string;
  readonly sp: number;
  readonly entry: number;
  /** Flash address of the first slot with this plaintext, when it is a copy. */
  readonly duplicateOf: number | null;
  /** Where this image keeps the dump's own Key A / Key B, when it does at all. */
  readonly embedded: EmbeddedKeyTable | null;
  /** Artifact name of the decrypted image, key suffix included when stamped. */
  readonly file: string;
}

export interface DecryptResult {
  readonly artifacts: readonly Artifact[];
  readonly summary: DecryptionSummary;
  readonly slots: readonly DecryptedSlot[];
  /** The bootloader key table identified in this dump, when one was. */
  readonly bootloaderKeys: PickedKeyTable | null;
  /**
   * Non-null only when the caller did NOT name a profile and it was detected
   * from the dump itself — so a front end can show what was decided and why,
   * and offer an override.
   */
  readonly detection: DetectionResult | null;
  /**
   * True only where a cancel actually cut work short. A run that finished every
   * slot it found is `false` even if the signal aborted while the artifacts
   * were being written, and so is one that found no slots at all.
   */
  readonly cancelled: boolean;
}

/* ---- device state -------------------------------------------------- */

/**
 * One firmware slot as read from the camera.
 *
 * `accepts` and `bootable` are deliberately separate, and that separation is
 * the whole point of `identifyKey`: a slot always decrypts under the key it was
 * written with and can pass the acceptance sum, while `image_try_keys()` only
 * ever tries the store key and Key A. A slot can therefore be perfect and still
 * be skipped at boot.
 */
/** The camera's per-bank answers (GetFirmwareInfo selectors 6, 7, 8): 1 accepts, 0 refuses, null not read. */
export interface BankVerdicts {
  readonly a: number | null;
  readonly b: number | null;
  readonly r: number | null;
}

export interface SlotState {
  readonly key: SlotKey;
  readonly name: string;
  /**
   * The selector this slot was armed with: the running firmware's own plan
   * entry for `address`. Null when that plan has no window there, in which
   * case nothing was armed for it, and no subcommand is guessed in its place.
   */
  readonly subcmd: number | null;
  readonly address: number;
  readonly present: boolean;
  /** Why the slot holds no usable image, when it does not. */
  readonly reason: string | null;
  /** `reason` as a message, for the page; shown only while its text is `reason` (`recordedParam`). */
  readonly reasonMessage?: CoreMessage;
  /**
   * The bank's image-header window read as all 0xFF: an erased bank, which holds
   * no image and is not an error (a stock camera carries one). Set only on a clean
   * read; a window every bank served blank is a spent reader and is `unread`, not
   * blank. Optional so a state built before the field existed reads as false.
   */
  readonly blank?: boolean;
  /**
   * The slot was NOT READ — the window would not arm, the transfer died, or
   * the running firmware's plan has no window for it so nothing was armed —
   * as opposed to a window that read back cleanly and simply holds no image.
   * The difference matters: an unread slot means the picture of the camera is
   * incomplete, so nothing may be written on the strength of it.
   */
  readonly unread: boolean;
  /** Header as read. It lives in the cleartext window, so it is readable as-is. */
  readonly header: ImageHeader | null;
  /** The whole bank as read: image + pad + footer. */
  readonly raw: Uint8Array | null;
  readonly footer: ImageFooter | null;
  readonly recovered: RecoveredKey | null;
  readonly plain: Uint8Array | null;
  readonly plainHeader: ImageHeader | null;
  /** The decrypted image hits the profile's acceptance sum. */
  readonly accepts: boolean;
  readonly footerOk: boolean;
  readonly sha256: string | null;
  /**
   * 'Key A' / 'Key B' / 'per-device key' / 'unknown key' (a placeholder: no key this read knows), or
   * null when unread, and when the bank is stored plain (the 2014 chain: there is no key to name).
   */
  readonly keyName: string | null;
  /** The bootloader can actually key AND take this slot. Not implied by `accepts`. */
  readonly bootable: boolean;
  /**
   * `bootable`, said without guessing. 'unknown' when the slot passes every
   * check this read can make — the acceptance sum, and the footer where the
   * bootloader checks one — but the keys the bootloader tries could not be
   * named, because its key table was not read or not confirmed (a 2016 part
   * refuses the bootloader block on every channel). `bootable` stays false
   * then: nothing acts on a slot the read cannot vouch for.
   *
   * 'recovery-only': the 1.3.0.8 FF (16 Hz) image in recovery R on the 2014 line. The bootloader
   * takes no bank whose stored word sum is not 0, so R runs it only when A and B hold nothing the
   * bootloader takes (TESTING.md 42.10). It is not a skipped slot, and `bootable` stays false.
   */
  readonly bootability: 'bootable' | 'not-bootable' | 'unknown' | 'recovery-only';
}

export interface DeviceState {
  readonly readAt: string;
  /**
   * The 3.x / AES family (profiles/aes.ts), or null (absent) for every other camera. When set, the read
   * stopped after the bootloader block: no slot, key table, active-slot word or acceptance sum is checked,
   * `slots` is empty, and the page and the CLI point to the Dump & decrypt & patch 3.x AES tab.
   */
  readonly threeX?: ThreeXFamily | null;
  /** The profile the read was performed under. */
  readonly profile: FirmwareProfile;
  /** What the evidence gathered during this read suggests the camera is. */
  readonly detection: DetectionResult;
  readonly evidence: DeviceEvidence;
  readonly description: DeviceDescription;

  readonly version: string | null;
  readonly buildString: string | null;
  readonly bootloaderVersion: string | null;
  readonly bootloaderString: string | null;
  readonly platform: string | null;
  readonly usbSpeed: string | null;
  /** `usbSpeed` as a message, for the page (absent on a state built before it existed). */
  readonly usbSpeedMessage?: CoreMessage | null;
  /** roots[2]: the word `fw_update_slot_address()` reads. 0 means slot B. */
  readonly activeSlotWord: number | null;
  /**
   * The camera's own answers for banks A, B and R (GetFirmwareInfo selectors 6, 7, 8), read on
   * 1.3.0.8 only: 1 when the application that answers takes the bank, 0 when it refuses it, null
   * when not read. `runningApplicationOf` (slots/running.ts) decides the 8 Hz or 16 Hz build from it.
   * Optional so a state built before the field existed reads as not read.
   */
  readonly bankVerdicts?: BankVerdicts | null;
  readonly serial: string | null;

  readonly cfg0: number | null;
  readonly cfgSlots: readonly number[] | null;

  /** 16 bytes at `memory.deviceKeySlotOffset`, or null when unread. */
  readonly deviceKeySlot: Uint8Array | null;
  readonly keyTableCandidates: number;
  readonly keyTable: PickedKeyTable | null;
  /**
   * The whitening constant under which this camera's key table actually
   * resolved. Usually the profile's own K; when it is not, K and the profile
   * disagree and a write would encrypt under the wrong constant, so every bank
   * write is refused (`bankWriteRefusals`).
   */
  readonly keyWhiteningK: number;
  readonly storeKey: StoreKey;

  readonly slots: readonly SlotState[];
  readonly byKey: ReadonlyMap<SlotKey, SlotState>;

  /**
   * The slot an upgrade would write and the one running, or null when neither
   * could be named. On the cipher chains this is the bootloader's own replayed
   * choice; on the 2014 plaintext chain there is no replay, and the camera's
   * own active-slot word — the word its mode-0 upgrade selector reads — names
   * both ends instead.
   */
  readonly boot: BootPrediction | null;
  /**
   * The upgrade-target selector, as the running firmware's own table carries
   * it: the profile's `boot.updateTargetSubcmd`, and only when that build's
   * plan has a plain row for it. Null when the profile names none or the table
   * lacks it; then nothing arms it, neither the read-back below nor a write.
   */
  readonly updateTargetSubcmd: number | null;
  /** The slot the upgrade selector's window was read back from, when it could be told. */
  readonly targetConfirmed: SlotKey | null;

  /** At least one slot decrypts to this profile's acceptance sum. */
  readonly familyOk: boolean;
  /**
   * The 2014 plaintext chain is this camera's at-rest form: a bank's GF(2)
   * keystream solve came back as the identity state and the stored words sum
   * to the bootloader's 0 — the slot bytes ARE the image, there is no footer,
   * and no key material is involved on any step of an upgrade. On this chain
   * a bank write needs no key table, no cipher target and no boot replay:
   * the camera's own active-slot word names the booted bank, and the staged
   * bytes go to the camera verbatim. False on every cipher chain.
   */
  readonly plainChain: boolean;
  /**
   * The reasons that refuse every bank write on this camera, whatever image is written: the slot
   * writer's camera-wide refusals (slots/write-keys.ts `cameraWriteRefusal`), empty when none does. A
   * bank the read could not read is refused by name, not here, and which bank the camera's own upgrade
   * writes refuses nothing (a slot write names its bank). On a build whose writes are sent under the
   * camera's keys (the Key A line) an unconfirmed key table is one of them; the builds that stage from
   * their own image (the 2014 chain, the 2016 line, the 1.3.0.8 FF image) do not need the table.
   */
  readonly bankWriteRefusals: readonly string[];
  /** `bankWriteRefusals` as messages, for the page. */
  readonly bankWriteRefusalMessages?: readonly CoreMessage[];
  /**
   * The 2016 Compact PRO line only: the key its bootloader checks a bank under, named from the bank the
   * camera reports it entered (device-info.ts `checkKeyOf`), or the reason it could not be named. Null on
   * every other line. Optional: states built elsewhere (fixtures) read as null.
   */
  readonly checkKey?: CheckKey | null;
}

/**
 * The key a 2016 bootloader checks a bank under: `image_sum_ok_device_seeded` decrypts the bank under the
 * device-seeded stream and wants a zero word sum. On a bootloader whose version word is above 1.1.0.0 (the
 * 1.0.3.0 9 Hz and FF bootloaders are 1.2.0.0) that stream is seeded from the bootloader's own key block 1 (FW-V1
 * targets/compact_pro_9hz_1_0_3_0_bootloader/src/crypto.c:233-249). The bootloader block is refused on every
 * channel on this line, so the key is read from the bank the bootloader checked and entered, not from a
 * table (device-info.ts `checkKeyOf`).
 */
export interface CheckKey {
  /** How the page names it ("key block 1"), or null when the read could not name it. */
  readonly name: string | null;
  /** The 16 key bytes, or null when not named. */
  readonly key: Uint8Array | null;
  /** The bank that named it: the one the camera reports it entered. Null when not named. */
  readonly from: SlotKey | null;
  /**
   * True when `from` is a bank the bootloader entered without its check (the last bank of the boot-config
   * word's order, recovery R under word 0 or 1): the bank runs decrypted under the same device-seeded
   * stream the bootloader checks the other banks under, so the key is named from it, but the check itself
   * did not pass on it, so the key is inferred, not shown by the check. False when the bank was checked, or
   * when nothing is named.
   */
  readonly inferred: boolean;
  /** The image pair whose block 1 it is, when it is a known one (preservation/patch.ts KEY_PAIRS). */
  readonly pair: string | null;
  /** Why the key could not be named, as a clause ("the camera's active-slot word … could not be read"); null when named. */
  readonly unnamedWhy: string | null;
  /** `unnamedWhy` as a message, for the page. */
  readonly unnamedWhyMessage?: CoreMessage;
  /** One sentence for the read's log: the key and how it was named, or why it was not. */
  readonly why: string;
}

export function slotByKey(state: DeviceState, key: SlotKey): SlotState | null {
  return state.byKey.get(key) ?? null;
}

/* ==================================================================== *
 * Manifest adapters
 *
 * The archive layer takes already-typed input and does all value formatting.
 * These three turn what a workflow has to hand into what it expects, so no
 * workflow duplicates hex policy.
 * ==================================================================== */

export function profileInfoOf(
  profile: FirmwareProfile,
  detection: DetectionResult | null,
): ManifestProfileInfo {
  const match = detection?.ranked.find((entry) => entry.profile.id === profile.id);
  return {
    id: profile.id,
    name: profile.name,
    detectionScore: match?.score ?? 0,
    reasons: match?.reasons ?? ['family named by the caller; no detection was run'],
  };
}

export function deviceInfoOf(description: DeviceDescription): DeviceInfo {
  return {
    product: description.productName,
    manufacturer: description.manufacturerName,
    serialNumber: description.serialNumber,
  };
}

/**
 * Original: the `transport` object literal every manifest carried. The
 * bmRequestType bytes are re-derived from the recipient exactly as the page
 * did, and `userAgent` now carries the transport's free-form host string —
 * a browser UA in the web app, a node/platform string in the CLI.
 */
export function transportInfoOf(info: TransportInfo): ManifestTransportInfo {
  return {
    api: info.api,
    requestType: 'vendor',
    recipient: info.recipient,
    bmRequestTypeOut: info.recipient === 'interface' ? '0x41' : '0x40',
    bmRequestTypeIn: info.recipient === 'interface' ? '0xc1' : '0xc0',
    interface: info.interfaceNumber,
    claimedInterface: info.claimedInterface,
    userAgent: info.host ?? 'unknown',
    recipientFallback: info.recipientFallback,
  };
}

/**
 * Says, as a warning in the run's own log, that the transport fell back to
 * device recipient. The transport also tells its `onWarning`, but a caller need
 * not pass one, and a fallback is never allowed to go unreported.
 */
export function warnIfRecipientFellBack(ctx: Pick<WorkflowContext, 'device' | 'reporter'>): void {
  const fallback = ctx.device.transport.info.recipientFallback;
  if (fallback !== null) ctx.reporter.log(`transport: ${fallback}`, 'warn');
}

/* ==================================================================== *
 * Window-map helpers
 *
 * A profile's selector map is the single source of truth for HOW a bank is
 * armed. These read facts off it rather than branching on `ProfileId`, which
 * is what keeps one dump function covering both the modern and the legacy
 * algorithms.
 * ==================================================================== */

/**
 * True when this map arms protected banks through the 18-byte authenticated
 * selector. That is the legacy locked firmware's signature, and it is what
 * decides which manifest and which README a run emits — read off the map
 * itself, never off the profile's id.
 */
export function usesAuthChannel(entries: readonly WindowEntry[]): boolean {
  return entries.some((entry) => entry.auth === true && entry.payload !== undefined);
}

/**
 * The 16-byte unlock token the map carries, taken from the first authenticated
 * entry's payload (bytes 2..17). Null when the map does not use the channel.
 */
export function unlockTokenOf(entries: readonly WindowEntry[]): Uint8Array | null {
  for (const entry of entries) {
    if (entry.auth === true && entry.payload !== undefined && entry.payload.length > 2) {
      return entry.payload.slice(2);
    }
  }
  return null;
}

/** The map entry that arms `address`, or null when no selector reaches it. */
export function entryForAddress(
  entries: readonly WindowEntry[],
  address: number,
): WindowEntry | null {
  return entries.find((entry) => entry.address === address) ?? null;
}
