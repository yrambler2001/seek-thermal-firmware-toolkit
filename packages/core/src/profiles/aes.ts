/* ====================================================================
 * The 3.x line and its AES-encrypted boot: one decision for every surface.
 *
 * Seek's 3.x cameras (the Seek Scan and the Mosaic 206x156 on 3.8.1.24, the HT-201 and the HT-A1 on
 * 3.10.1.25) are LPC43S30 parts whose bootloader and slots are AES ciphertext under the part's own OTP
 * key. They answer on the post-2018 selector map, so `modern-4x` reads their flash (a plain 4 MiB dump
 * works), but nothing about their slots is what that family checks: no image header in the clear, no
 * xorshift128 keystream, no 0x0000FFFF sum, no key table. Read as `modern-4x` they printed a page of
 * errors. The family is decided here, once, and the Info read, the dump, the slots page and the CLI
 * all ask this module.
 *
 * HOW IT IS DECIDED (the owner's rule, 2026-12-18). The Shannon entropy, in bits per byte, of the FIRST
 * 8 KiB of the bootloader block at 0x14000000. Above 7.90 the block is ciphertext and the family is AES,
 * whatever the version says. Measured over every distinct bootloader in the owner's dumps: the five AES
 * parts 7.976 to 7.980 (their ciphertext is exactly 8 KiB, then 0xFF up to a footer at 0x3FC0), the
 * twelve others (0.x/1.x Compacts, 2.x FF, 4.x Compact/PRO/XR, Nano 42.x) 6.18 to 6.78, an erased block
 * 0; random bytes give about 7.978 over 8 KiB. The window must be the first 0x2000 bytes: over 16 or
 * 64 KiB the AES blocks dilute to about 5.0 with the 0xFF fill.
 *
 * A 3.x version without that entropy is a modified camera (a plain LPC4330 running a plaintext loader):
 * its slots are skipped too, and it is named for what it is, "3.x, unencrypted bootloader". A 3.x version
 * whose bootloader block could not be read is skipped the same way, and says its family comes from the
 * version only.
 * ==================================================================== */

import { coreMessage, type CoreMessage } from '../message.js';
import type { DeviceEvidence } from './types.js';
import { primaryVersion } from './version.js';

/** The bytes of the bootloader block the entropy is taken over: its first 8 KiB. */
export const AES_ENTROPY_BYTES = 0x2000;

/** Above this many bits per byte, the bootloader block is ciphertext: the family is AES. */
export const AES_ENTROPY_THRESHOLD = 7.9;

/** The toolkit that dumps, decrypts and patches the AES 3.x firmware (the page's AES tab holds only these). */
export const AES_TOOLKIT_LINKS = {
  github: 'https://github.com/yrambler2001/s-advanced-firmware-toolkit',
  website: 'https://yrambler2001.github.io/s-advanced-firmware-toolkit/',
} as const;

/** The page's tab for these cameras, as the CLI names it. */
export const AES_TAB = 'Dump & decrypt & patch 3.x AES';

/** The build the Seek Scan tab (`seek-fw scan`) converts: the Scan and the Mosaic 206x156 run it. */
export const SCAN_TAB_VERSION = '3.8.1.24';

/** Shannon entropy of `bytes`, in bits per byte (0 for an empty or constant run, 8 at most). */
export function shannonEntropy(bytes: Uint8Array): number {
  if (bytes.length === 0) return 0;
  const counts = new Uint32Array(256);
  for (const byte of bytes) counts[byte] = (counts[byte] ?? 0) + 1;
  let bits = 0;
  for (const count of counts) {
    if (count === 0) continue;
    const p = count / bytes.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

/**
 * The entropy of the bootloader block's first 8 KiB, or null when fewer bytes were read: a short read
 * says nothing, and a longer window must not be measured whole (see the header).
 */
export function bootloaderEntropy(block: Uint8Array | null | undefined): number | null {
  if (block === null || block === undefined || block.length < AES_ENTROPY_BYTES) return null;
  return shannonEntropy(block.subarray(0, AES_ENTROPY_BYTES));
}

/** Which of the three: AES by the bootloader; 3.x with a plain one; 3.x with the bootloader unread. */
export type ThreeXKind = 'aes' | 'plain-3x' | 'unread-3x';

export interface ThreeXFamily {
  readonly kind: ThreeXKind;
  /** The family line's name: "AES", "3.x, unencrypted bootloader", "3.x, from the firmware version only". */
  readonly name: string;
  readonly nameMessage: CoreMessage;
  /** The measured entropy of the first 8 KiB, or null when the bootloader block was not read. */
  readonly entropy: number | null;
  /** Why, in one sentence. */
  readonly reason: string;
  readonly reasonMessage: CoreMessage;
}

const NAMES: Readonly<Record<ThreeXKind, CoreMessage>> = {
  aes: coreMessage('family3x.aes', {}, 'AES'),
  'plain-3x': coreMessage('family3x.plain', {}, '3.x, unencrypted bootloader'),
  'unread-3x': coreMessage('family3x.unread', {}, '3.x, from the firmware version only'),
};

/** Entropy as the reasons print it: three decimals. */
export function entropyText(entropy: number): string {
  return entropy.toFixed(3);
}

function why(kind: ThreeXKind, version: string | null, entropy: number | null): CoreMessage {
  const threshold = AES_ENTROPY_THRESHOLD.toFixed(2);
  if (kind === 'aes') {
    const bits = entropyText(entropy ?? 0);
    return coreMessage(
      'family3x.why.aes',
      { entropy: bits, threshold },
      `the first 8 KiB of the bootloader block measure ${bits} bits per byte, above ${threshold}: ` +
        'the bootloader is encrypted',
    );
  }
  const text = version ?? '3.x';
  if (kind === 'plain-3x') {
    const bits = entropyText(entropy ?? 0);
    return coreMessage(
      'family3x.why.plain',
      { version: text, entropy: bits, threshold },
      `firmware ${text} is a 3.x build, and the first 8 KiB of the bootloader block measure ${bits} ` +
        `bits per byte, not above ${threshold}: the bootloader is not encrypted`,
    );
  }
  return coreMessage(
    'family3x.why.unread',
    { version: text },
    `firmware ${text} is a 3.x build; the bootloader block could not be read, so the family comes ` +
      'from the version only',
  );
}

function family(kind: ThreeXKind, version: string | null, entropy: number | null): ThreeXFamily {
  const nameMessage = NAMES[kind];
  const reasonMessage = why(kind, version, entropy);
  return {
    kind,
    name: nameMessage.text,
    nameMessage,
    entropy,
    reason: reasonMessage.text,
    reasonMessage,
  };
}

/**
 * The 3.x / AES family of a camera or a dump, or null for every other camera (which keeps its profile's
 * checks). Entropy above the threshold is AES whatever the version; otherwise a 3.x version is the
 * unencrypted 3.x line when the block was measured, and "from the version only" when it was not.
 */
export function threeXFamilyOf(
  evidence: Pick<DeviceEvidence, 'firmwareVersion' | 'imageVersions' | 'bootloaderEntropy'>,
): ThreeXFamily | null {
  const version = primaryVersion(evidence);
  const entropy = evidence.bootloaderEntropy ?? null;
  if (entropy !== null && entropy > AES_ENTROPY_THRESHOLD) {
    return family('aes', version?.text ?? null, entropy);
  }
  if (version?.major !== 3) return null;
  return family(entropy === null ? 'unread-3x' : 'plain-3x', version.text, entropy);
}

/** Whether the Seek Scan tab also applies: the build it converts. */
export function scanTabApplies(version: string | null): boolean {
  return version?.trim() === SCAN_TAB_VERSION;
}

/**
 * The slots page's refusal for a 3.x build, decided from the version before anything is read.
 * `classifyBuild` (slots/capability-family.ts) returns it for `modern-4x` on a 3.x version.
 */
export function threeXSlotsRefusal(version: string): CoreMessage {
  return coreMessage(
    'support.threeX',
    { version },
    `firmware ${version} is a 3.x build: its bootloader and slots are not checked or written here; ` +
      `see the ${AES_TAB} tab`,
  );
}

/** The same refusal once a read has named the family (AES on a build whose version is not 3.x). */
export function threeXFamilyRefusal(found: ThreeXFamily): CoreMessage {
  return coreMessage(
    'support.threeXFamily',
    { family: found.nameMessage },
    `the firmware family is ${found.name}: its bootloader and slots are not checked or written ` +
      `here; see the ${AES_TAB} tab`,
  );
}

/** What the CLI prints wherever the page would point to the AES tab: the tab's two links. */
export function aesToolkitLines(): readonly string[] {
  return [
    `${AES_TAB}: there is no command for it; use the toolkit`,
    `  GitHub   ${AES_TOOLKIT_LINKS.github}`,
    `  website  ${AES_TOOLKIT_LINKS.website}`,
  ];
}
