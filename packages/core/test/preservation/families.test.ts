/* ==================================================================== *
 * The per-build patch table: the algebra of the two NEW staged forms, the
 * shape locators, the detection rules, and the capability/route gates.
 *
 * Two populations, the same split patch.test.ts uses:
 *  - SYNTHETIC images, which run everywhere: they carry the shapes (the
 *    window ladder, the widen tails, the guard, the arm-tail hook with a real
 *    callee), the REAL key-block values, and a balanced header, so every
 *    branch of the table is reachable without any vendored input.
 *  - THE CORPUS PLAINTEXTS of the five real builds, when the emulator
 *    directory (SEEK_EMU_DIR, or FW-V1 beside this repository) carries them:
 *    every derived value is pinned to the number its RE doc recorded —
 *    rebalance words, diff offsets, staged sums16 and sha256s — so a doc
 *    fact and a code fact cannot drift apart silently.
 * ==================================================================== */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { hexToBytes } from '../../src/bytes.js';
import { SeekError } from '../../src/errors.js';
import { legacyReaderOp } from '../../src/profiles/legacy-auth.js';
import {
  BUILD_PATCH_PROFILES,
  applyDerivation,
  buildV1Patch,
  conjugateCapture,
  locateDerivation,
  locateOwnReadPatch,
  keyWordsOf,
  keystream,
  stagedAcceptanceSum,
  stagedFormOf,
  sum16,
  wordSum,
  xorWindowVerbatim,
  REBALANCE_WORD_OFFSET,
  V1_PAYLOAD_VMA_BASE,
  type BuildPatchProfile,
  type CommitRouteId,
  type DrainCapability,
  type PreserveFamilyId,
  type RestoreFormId,
  type StagedFormId,
} from '../../src/preservation/patch.js';
import {
  bankImageRefusal,
  describeStepGate,
  type PreserveRunState,
} from '../../src/preservation/steps.js';
import { frameRateImageWords, unknownImageWords } from '../../src/preservation/banks.js';
import { wordSum32 } from '../../src/image/bank.js';
import { PRESERVE_CODE_NAMES } from '../../src/preservation/words.js';
import {
  FPS_KNOWN_BUILDS,
  FPS_PATCHES,
  type FpsPatch,
  applyFpsPatch,
  fpsImageLength,
  identifyFpsImage,
} from '../../src/preservation/fps-patch.js';
import { parseImageHeader } from '../../src/image/header.js';
import type { BankKey } from '../../src/preservation/windows.js';
import { bankRecordOf, handRunState } from './run-state-fixtures.js';
import { emulatorDir } from '../emulator/harness.js';
import { BOARD_PATCH, boardPatched, cp1030Plain } from './fixtures-2016.js';
import facts from '../firmware/facts.json' with { type: 'json' };

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

const hexBytes = (hex: string): Uint8Array => hexToBytes(hex);

/** Every offset at which `hexNeedle` occurs in `plain`. */
function occurrencesOf(plain: Uint8Array, hexNeedle: string): number[] {
  const needle = hexBytes(hexNeedle);
  const out: number[] = [];
  outer: for (let i = 0; i + needle.length <= plain.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (plain[i + j] !== needle[j]) continue outer;
    }
    out.push(i);
  }
  return out;
}

/* ---- corpus locations ----------------------------------------------------- */

const EMU = emulatorDir();

function corpusFile(...parts: readonly string[]): string | null {
  if (EMU === null) return null;
  const file = path.join(EMU, 'data', 'corpus', ...parts);
  return existsSync(file) ? file : null;
}

/** The five real images, by their vendored corpus paths (the SEEK_DUMPS
 *  copies are byte-identical, sha-checked in the sibling repo's records). */
const CORPUS_IMAGES = {
  'compact-1.3.0.8-8hz': corpusFile(
    'compact',
    '2017.01.06-11.16.17-1.3.0.8',
    'no-serial',
    '32k_43x0_1.3.0.8_compact-insecure-8hz_public_-_compact_jan_6_2017_11-16-17_99.28_gabiz_ro_firmware.bin',
  ),
  'compact-1.3.0.8-ff': corpusFile(
    'compact',
    '2017.01.06-11.17.29-1.3.0.8-FF',
    'no-serial',
    '32k_43x0_1.3.0.8_compact-16hz_public_-_compact_ff_jan_6_2017_11-17-29_99.28_gabiz_ro_firmware.bin',
  ),
  'compact-pro-1.0.3.0': corpusFile(
    'compact_pro',
    '2016.07.06-17.04.49-1.0.3.0',
    'no-serial',
    '80k_4330_1.0.3.0-9hz_public_-_compact_pro_jul_6_2016_17-04-49_84.00_gabiz_ro_firmware.bin',
  ),
  'compact-pro-1.0.3.2-9hz': corpusFile(
    'compact_pro',
    '2017.01.06-15.45.07-1.0.3.2',
    'no-serial',
    '80k_4330_1.0.3.2_compact-9hz_public_-_compact_pro_jan_6_2017_15-45-07_84.00_gabiz_ro_firmware.bin',
  ),
  'compact-pro-1.0.3.2-18hzff': corpusFile(
    'compact_pro',
    '2017.01.06-15.45.44-1.0.3.2-FF',
    'no-serial',
    '80k_4330_1.0.3.2_compact-18hz_public_-_compact_pro_jan_6_2017_15-45-44_84.00_gabiz_ro_firmware.bin',
  ),
} as const;

const CORPUS_MISSING: readonly string[] = Object.entries(CORPUS_IMAGES)
  .filter(([, file]) => file === null)
  .map(([id]) => id);

const readImage = (file: string | null): Uint8Array => new Uint8Array(readFileSync(file ?? '/'));

/* ---- synthetic images ------------------------------------------------------
 *
 * One deterministic random fill, then the shapes placed at fixed offsets, the
 * real key-block values, a header, and a balance word — everything the
 * table's detect hooks read, nothing else for them to find.
 */

/* Version words as stored (little-endian bytes low first): 1.3.0.8 for BOTH
 * 1.3.0.8 builds — the whole point — and 1.0.3.2 / 1.0.3.0 for the Pro line. */
const VERSION_WORD_1308 = 0x0800_0301;
const VERSION_WORD_1032 = 0x0203_0001;
const VERSION_WORD_1030 = 0x0003_0001;

const LADDER_HEX = '00000614000005140000021400000014';
const WIDEN_2014_HEX = '4ff480336360e360';
const WIDEN_2016_HEX = '63614ff48033a3602361';
const GUARD_HEX = '022b06d10420';
const LADDER_AT = 0x3000;
const WIDEN_2014_AT = LADDER_AT - 0x4a; /* the measured widen->ladder span */
const WIDEN_2016_AT = LADDER_AT - 0x4c;
const GUARD_AT = LADDER_AT - 0x154; /* the measured guard->ladder span */
const GUARD_D1_AT = GUARD_AT + 3; /* the patched byte inside the shape */
const HOOK_AT = 0x2a00;
const HOOK_CALLEE_AT = 0x0400; /* raw; VMA = + V1_PAYLOAD_VMA_BASE */
const KEY_FF = {
  block0: '5d7984797c47eb9354fa35898ab11701',
  block1: 'b5541579754be4b33b6f1ba975a8badc',
};
const KEY_CP103 = {
  block0: '67a3ea21824fecc4b3c3b0a8da514669',
  block1: 'faacb3c6f1412469bd122fb82d78160d',
};
const KEY_CP1032FF = {
  block0: '58d6abe5a94e4de650ae3a84f9f8f281',
  block1: '6da05a33f540100034e2c8947d05708c',
};

/** Encodes the Thumb-2 BL from raw offset `src` to `targetVma`. */
function blBytes(src: number, targetVma: number): number[] {
  const base = (V1_PAYLOAD_VMA_BASE + src + 4) >>> 0;
  const diff = (targetVma - base) | 0;
  const field = (diff >> 1) & 0xffffff; /* arithmetic shift: the sign rides in */
  const s = (field >>> 23) & 1;
  const i1 = (field >>> 22) & 1;
  const i2 = (field >>> 21) & 1;
  const imm10 = (field >>> 11) & 0x3ff;
  const imm11 = field & 0x7ff;
  const j1 = ~(i1 ^ s) & 1;
  const j2 = ~(i2 ^ s) & 1;
  const hi = 0xf000 | (s << 10) | imm10;
  const lo = 0xd000 | (j1 << 13) | (j2 << 11) | imm11;
  return [hi & 0xff, (hi >> 8) & 0xff, lo & 0xff, (lo >> 8) & 0xff];
}

interface SyntheticOptions {
  readonly version: number;
  /** The raw word sum the image must carry (0, or the FF build's 0xFFFF). */
  readonly targetSum: number;
  readonly ladder: boolean;
  readonly widen2014?: boolean;
  readonly widen2016?: boolean;
  readonly guard?: boolean;
  /** The arm-tail hook: a real callee, a bx lr stub, or absent. */
  readonly hook?: 'real' | 'stub';
  readonly keys?: { readonly block0: string; readonly block1: string } | null;
}

function syntheticImage(options: SyntheticOptions): Uint8Array {
  const bytes = new Uint8Array(0x4000);
  let state = 0x2468ace1;
  for (let i = 0; i < bytes.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    bytes[i] = state & 0xff;
  }
  const put = (at: number, hex: string): void => {
    bytes.set(hexBytes(hex), at);
  };
  if (options.ladder) put(LADDER_AT, LADDER_HEX);
  if (options.widen2014 === true) put(WIDEN_2014_AT, WIDEN_2014_HEX);
  if (options.widen2016 === true) put(WIDEN_2016_AT, WIDEN_2016_HEX);
  if (options.guard === true) put(GUARD_AT, GUARD_HEX);
  if (options.hook !== undefined) {
    bytes.set(
      [...blBytes(HOOK_AT, V1_PAYLOAD_VMA_BASE + HOOK_CALLEE_AT), 0x28, 0x46, 0x70, 0xbd],
      HOOK_AT,
    );
    if (options.hook === 'stub') {
      put(HOOK_CALLEE_AT, '7047'); /* bx lr: the harmless tail */
    } else {
      /* The real refresh: the measured prologue, then the struct literal at
       * callee + 0x18 that names WHICH struct it drives. */
      put(HOOK_CALLEE_AT, '054b1a8801321a809b78022b02d10520');
      put(HOOK_CALLEE_AT + 0x18, '28300010');
    }
  }
  if (options.keys != null) {
    put(0x2800, options.keys.block0);
    put(0x2810, options.keys.block1);
  }
  const dv = new DataView(bytes.buffer);
  dv.setUint32(0x200, 0xa1b2c3d4, true);
  dv.setUint32(0x204, bytes.length, true);
  dv.setUint32(0x20c, options.version, true);
  dv.setUint32(REBALANCE_WORD_OFFSET, 0, true);
  /* Balance LAST, through a word far from every shape. */
  const scratch = 0x3ff0;
  dv.setUint32(scratch, 0, true);
  dv.setUint32(scratch, ((options.targetSum - wordSum(bytes)) | 0) >>> 0, true);
  expect(wordSum(bytes) >>> 0).toBe(options.targetSum >>> 0);
  return bytes;
}

const SYN_8HZ = (): Uint8Array =>
  syntheticImage({ version: VERSION_WORD_1308, targetSum: 0, ladder: true, widen2014: true });
const SYN_FF = (): Uint8Array =>
  syntheticImage({
    version: VERSION_WORD_1308,
    targetSum: 0xffff,
    ladder: true,
    widen2014: true,
    guard: true,
    keys: KEY_FF,
  });
const SYN_1030 = (): Uint8Array =>
  syntheticImage({
    version: VERSION_WORD_1030,
    targetSum: 0,
    ladder: true,
    widen2016: true,
    guard: true,
    hook: 'stub',
    keys: KEY_CP103,
  });
const SYN_1032 = (): Uint8Array =>
  syntheticImage({
    version: VERSION_WORD_1032,
    targetSum: 0,
    ladder: true,
    widen2016: true,
    guard: true,
    hook: 'real',
    keys: KEY_CP103,
  });

/* ==================================================================== *
 * detection: one profile per image, chosen by image properties
 * ==================================================================== */

describe('the build table — detection by image properties', () => {
  it('each synthetic build matches exactly its own profile', () => {
    expect(buildV1Patch(SYN_8HZ()).buildId).toBe('compact-1.3.0.8-8hz');
    expect(buildV1Patch(SYN_FF()).buildId).toBe('compact-1.3.0.8-ff');
    expect(buildV1Patch(SYN_1030()).buildId).toBe('compact-pro-1.0.3.0');
    expect(buildV1Patch(SYN_1032()).buildId).toBe('compact-pro-1.0.3.2-9hz');
  });

  it('1.3.0.8 and 1.3.0.8-FF carry the SAME version word and still get different builds', () => {
    const eightHz = buildV1Patch(SYN_8HZ());
    const ff = buildV1Patch(SYN_FF());
    expect(eightHz.buildId).not.toBe(ff.buildId);
    expect(eightHz.family).toBe('v1-2014');
    expect(ff.family).toBe('v1-2014-ff');
    expect(ff.route).toBe('recovery-only');
    expect(ff.stagedForm).toBe('xor-ks0-ksD');
    /* The discrimination is the properties, not the string. */
    expect(wordSum(SYN_FF()) >>> 0).toBe(0xffff);
    expect(wordSum(SYN_8HZ()) >>> 0).toBe(0);
  });

  it('the 8 Hz detect refuses the FF bytes (fed under the 8 Hz name, it does not build)', () => {
    const ff = SYN_FF();
    const eightHz = BUILD_PATCH_PROFILES.find((p) => p.buildId === 'compact-1.3.0.8-8hz');
    expect(eightHz, 'the 8 Hz profile is in the table').toBeDefined();
    expect(eightHz?.detect(ff) ?? false).toBe(false);
    /* ...and the legacy trio table refuses them too. */
    const legacy = BUILD_PATCH_PROFILES.find((p) => p.buildId === 'v1-2014');
    expect(legacy?.detect(ff) ?? false).toBe(false);
  });

  it('the arm-tail hook tells 1.0.3.0 from 1.0.3.2 — same key pair, different build', () => {
    const ten30 = buildV1Patch(SYN_1030());
    const ten32 = buildV1Patch(SYN_1032());
    expect(ten30.buildId).toBe('compact-pro-1.0.3.0');
    expect(ten30.sites.length).toBe(2); /* the stub hook needs no site */
    expect(ten32.buildId).toBe('compact-pro-1.0.3.2-9hz');
    expect(ten32.sites.length).toBe(3); /* the real hook gets its nop */
  });

  it('a 2018+ modern/nano image refuses, pointed at Dump & decrypt for 4.x and Nano', () => {
    /* A 4.x image with none of the shapes: the modern generation needs no
     * widening patch, and the refusal says so instead of mumbling about
     * before-bytes. */
    const modern = syntheticImage({ version: 0x0701_0804, targetSum: 0, ladder: false });
    expect(() => buildV1Patch(modern)).toThrow(/use Dump & decrypt for 4\.x and Nano instead/);
    expect(() => buildV1Patch(modern)).toThrow(/63 of the 64 flash windows/);
  });

  it('a foreign image keeps the pinned refusal order: the word sum first', () => {
    /* The 3.bin shape: not any table build, unbalanced — the measured first
     * gate is the sum, not the shapes. */
    const foreign = syntheticImage({ version: 0xdeadbeef, targetSum: 0x9ad27d5f, ladder: false });
    expect(() => buildV1Patch(foreign)).toThrow(/word sum is not 0/);
    /* Balanced but shapeless: the legacy site gate, with the guidance. */
    const balanced = syntheticImage({ version: 0xdeadbeef, targetSum: 0, ladder: false });
    expect(() => buildV1Patch(balanced)).toThrow(/does not carry the v1 2014 update machinery/);
  });

  it('guard + widen + FF keys + the 0xFFFF sum is the FF build and nothing else', () => {
    /* A synthetic chimera that could plausibly straddle profiles: the 8 Hz
     * detect rejects it on the sum, the legacy table on its trio, the 2016
     * family on its shapes and keys. */
    const both = syntheticImage({
      version: VERSION_WORD_1308,
      targetSum: 0xffff,
      ladder: true,
      widen2014: true,
      guard: true,
      keys: KEY_FF,
    });
    expect(buildV1Patch(both).buildId).toBe('compact-1.3.0.8-ff');
  });

  it('every site is before-byte gated at its located offset', () => {
    /* Flip one byte, then re-balance through the scratch word back to the
     * image's original sum so ONLY the site gate can fire (the sum gate
     * predates it, and the FF sentinel is a sum too). */
    const flip = (img: Uint8Array, off: number): Uint8Array => {
      const wanted = wordSum(img) >>> 0;
      const out = new Uint8Array(img);
      out[off] = (out[off] ?? 0) ^ 0xff;
      const dv = new DataView(out.buffer);
      const scratch = 0x3ff0;
      dv.setUint32(scratch, 0, true);
      dv.setUint32(scratch, ((wanted - wordSum(out)) | 0) >>> 0, true);
      expect(wordSum(out) >>> 0).toBe(wanted);
      return out;
    };
    /* The guard's `06 d1`, precisely. */
    expect(() => buildV1Patch(flip(SYN_FF(), GUARD_D1_AT))).toThrow(SeekError);
    /* The widen byte of the 8 Hz build: the 8 Hz detect fails, nothing else
     * matches, and the fallback fires the legacy site message (with the
     * guidance appended). */
    expect(() => buildV1Patch(flip(SYN_8HZ(), WIDEN_2014_AT + 3))).toThrow(
      /does not carry the v1 2014 update machinery/,
    );
    /* The hook call's before-bytes are read from the image the shape located
     * (a BL encoding moves with its call site), so the hook's gate IS the
     * detection: corrupting the struct literal the callee reads stops the
     * 1.0.3.2 profile from matching — and the image then builds as the
     * harmless-tail 1.0.3.0 shape, with two sites. */
    const wrongStruct = flip(SYN_1032(), HOOK_CALLEE_AT + 0x18);
    const as1030 = buildV1Patch(wrongStruct);
    expect(as1030.buildId).toBe('compact-pro-1.0.3.0');
    expect(as1030.sites.length).toBe(2);
  });

  it('the hook detector reads the callee the BL names, not a fixed address', () => {
    const profile = BUILD_PATCH_PROFILES.find((p) => p.buildId === 'compact-pro-1.0.3.2-9hz');
    expect(profile?.detect(SYN_1032()) ?? false).toBe(true);
    /* The same shapes with a stub callee fall to the 1.0.3.0 profile. */
    expect(buildV1Patch(SYN_1030()).buildId).toBe('compact-pro-1.0.3.0');
  });
});

/* ==================================================================== *
 * the staged forms: the two new keystream algebras (synthetic)
 * ==================================================================== */

describe('the cipher families — staged forms and what the commit turns them into', () => {
  it('xor-ks0: staged = patched ^ ks0; the app transform reproduces the slot bytes', () => {
    const patch = buildV1Patch(SYN_1030());
    const plain = patch.factory;
    const ks0 = keystream(keyWordsOf(KEY_CP103.block0), plain.length >> 2);
    const ks1 = keystream(keyWordsOf(KEY_CP103.block1), plain.length >> 2);
    expect(patch.stagedForm).toBe('xor-ks0');
    expect(wordSum(patch.patched)).toBe(0); /* the 2016 acceptance: DECRYPTED sum 0 */

    /* The staged wire-80 payload of a commit. */
    const staged = stagedFormOf(patch, patch.patched);
    expect(staged).toStrictEqual(xorWindowVerbatim(patch.patched, ks0));
    /* Header words 128..143 pass verbatim; the rest is really encrypted. */
    for (let i = 0x200; i < 0x240; i++) expect(staged[i]).toBe(patch.patched[i]);
    let encrypted = 0;
    for (let i = 0x240; i < staged.length; i++) if (staged[i] !== patch.patched[i]) encrypted++;
    expect(encrypted).toBeGreaterThan(0x100);

    /* The commit's own two-stream transform: staged ^ ks0 ^ ks1 == the slot
     * bytes of the patched image — exactly what conjugating the capture
     * predicts, which is what the pre-check compares against. */
    const capture = xorWindowVerbatim(plain, ks1); /* the bank as stored */
    const slotAfterCommit = xorWindowVerbatim(xorWindowVerbatim(staged, ks0), ks1);
    expect(slotAfterCommit).toStrictEqual(conjugateCapture(capture, patch));

    /* The restore payload is the FACTORY image in staged form, and its
     * transform reproduces the original capture — the round trip that makes
     * the restore step correct on a cipher family. */
    const restore = stagedFormOf(patch, plain);
    expect(xorWindowVerbatim(xorWindowVerbatim(restore, ks0), ks1)).toStrictEqual(capture);
  });

  it('xor-ks0-ksD: the double accept collapses to sum(staged ^ ks0) == 0xFFFF', () => {
    const patch = buildV1Patch(SYN_FF());
    const plain = patch.factory;
    const ks0 = keystream(keyWordsOf(KEY_FF.block0), plain.length >> 2);
    const ksD = keystream(keyWordsOf(KEY_FF.block1), plain.length >> 2);
    expect(patch.stagedForm).toBe('xor-ks0-ksD');
    expect(patch.acceptanceSum).toBe(0xffff);

    const staged = stagedFormOf(patch, patch.patched);
    /* THE identity, end to end: staged ^ ks0 reads the 0xFFFF acceptance... */
    expect(stagedAcceptanceSum(patch, staged)).toBe(0xffff);
    /* ...and the commit's two-stream transform lands the PLAINTEXT in the
     * slot (the 2014 donor's banks are plaintext, and recovery is unchecked). */
    const slot = xorWindowVerbatim(xorWindowVerbatim(staged, ks0), ksD);
    expect(bytesEqual(slot, patch.patched)).toBe(true);
    /* The header window rode through both keystreams verbatim. */
    for (let i = 0x200; i < 0x240; i++) expect(slot[i]).toBe(patch.patched[i]);

    /* The rebalance word is NOT a raw-sum rebalance: the patched raw sum is
     * neither 0 nor 0xFFFF — the free header word is spent on the accept. */
    expect(patch.rebalanceWord).not.toBe(0);
    expect(patch.patchedWordSum >>> 0).not.toBe(0);
    expect(patch.patchedWordSum >>> 0).not.toBe(0xffff);
  });

  it('the FF rebalance is the exact solve of the acceptance: nudge it and it breaks', () => {
    const patch = buildV1Patch(SYN_FF());
    expect(stagedAcceptanceSum(patch, stagedFormOf(patch, patch.patched))).toBe(0xffff);
    for (const delta of [1, -1, 0x100, 0x12345678]) {
      const nudged = new Uint8Array(patch.patched);
      const dv = new DataView(nudged.buffer);
      dv.setUint32(REBALANCE_WORD_OFFSET, (patch.rebalanceWord + delta) >>> 0, true);
      const probe = { ...patch, patched: nudged };
      expect(stagedAcceptanceSum(probe, stagedFormOf(probe, nudged))).not.toBe(0xffff);
    }
  });
});

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/* ==================================================================== *
 * the gates: capability table and commit route
 * ==================================================================== */

/** A hand-built state past the commit, writing `targets`, with the build facts `fields` names. */
function handState(
  fields: {
    buildStorage: PreserveFamilyId;
    buildId?: string;
    stagedForm?: StagedFormId;
    restoreForm?: RestoreFormId;
    route?: CommitRouteId;
    routeNote?: string | null;
    capability?: DrainCapability;
  },
  targets: readonly BankKey[] = ['a'],
): PreserveRunState {
  const banks = {
    a: bankRecordOf('a'),
    b: bankRecordOf('b'),
    r: bankRecordOf('r'),
  };
  return handRunState({
    runId: 'families',
    expectedVersion: '1.3.0.8',
    nextStep: 'commit',
    targets,
    banks,
    ...fields,
  });
}

const neverLoader = (): Promise<Uint8Array | null> => Promise.resolve(null);

describe('the capability table and the commit route, in the gates', () => {
  it('a build with no whole-part drain refuses the DRAIN step with the documented reason', async () => {
    const note =
      'no whole-part single-arm drain exists on this build: 128 B is the lossless read ' +
      'unit (larger asks silently lose bytes), the EP0 sessions die at ~64-81 KB and the ' +
      'upgrade descriptors reset on re-enumeration, and the widened reach is proven ' +
      'byte-exact only to 0x13c00. This run supports backup, patch, commit, restore ' +
      'and verify — the whole-part dump is not one of them (doc 1032 sec. 5).';
    const state = handState({
      buildStorage: 'compact-2016',
      buildId: 'compact-pro-1.0.3.2-9hz',
      capability: { wholePart: false, losslessReadUnit: 128, maxPerArmReach: 0x13c00, note },
    });
    const refusal = await describeStepGate('drain', state, neverLoader);
    expect(refusal).toMatch(/no whole-part single-arm drain exists on this build/);
    expect(refusal).toMatch(/128 B is the lossless read unit/);
    expect(refusal).toMatch(/EP0 sessions die at ~64-81 KB/);
    /* Every other step keeps its ordinary refusal, not this one. */
    for (const step of ['commit', 'restore'] as const) {
      const other = await describeStepGate(step, state, neverLoader);
      expect(other ?? '').not.toMatch(/whole-part/);
    }
  });

  it('a recovery-only route refuses writing A or B, and stays silent when the run writes R', async () => {
    const ff = {
      buildStorage: 'v1-2014-ff' as const,
      buildId: 'compact-1.3.0.8-ff',
      route: 'recovery-only' as const,
      routeNote: 'the 2014 bootloader rejects the 0xFFFF sum at slots A/B',
    };
    const onBankA = handState(ff, ['a']);
    /* The commit gate's own "already done" check sits in front of the route
     * check, so the commit case runs on the pre-commit state. */
    const pendingCommit: PreserveRunState = JSON.parse(JSON.stringify(onBankA)) as PreserveRunState;
    delete pendingCommit.steps.commit;
    for (const [step, state] of [
      ['commit', pendingCommit],
      ['drain', onBankA],
      ['restore', onBankA],
    ] as const) {
      const refusal = await describeStepGate(step, state, neverLoader);
      expect(refusal).toMatch(/boots from recovery R only/);
      expect(refusal).toMatch(/would write slot A, where the bootloader never runs it/);
    }
    /* The same run writing recovery R: no route refusal (any remaining
     * refusal is an ordinary prerequisite one). */
    const onRecovery = handState(ff, ['r']);
    const recoveryPending: PreserveRunState = JSON.parse(
      JSON.stringify(onRecovery),
    ) as PreserveRunState;
    delete recoveryPending.steps.commit;
    expect((await describeStepGate('commit', recoveryPending, neverLoader)) ?? '').not.toMatch(
      /recovery R only/,
    );
    for (const step of ['drain', 'restore'] as const) {
      const refusal = await describeStepGate(step, onRecovery, neverLoader);
      expect(refusal ?? '').not.toMatch(/recovery R only/);
    }
  });

  it('the FF build restoreForm is none: the gate refuses with the measured constant', async () => {
    /* The measured fact behind the refusal, from the corpus image when it is
     * here: accept1 on the factory two-stream staged form is 0xB7AB9D17, not
     * the 0xFFFF the app demands. */
    const ffImage = CORPUS_IMAGES['compact-1.3.0.8-ff'];
    if (ffImage !== null) {
      const patch = buildV1Patch(readImage(ffImage));
      expect(patch.restoreForm).toBe('none');
      const ksD = keystream(keyWordsOf(patch.keys?.block1Hex ?? ''), patch.factory.length >> 2);
      const accept1 = wordSum(xorWindowVerbatim(patch.factory, ksD) /* header at face value */);
      expect(accept1).toBe(0xb7ab9d17);
      expect(accept1).not.toBe(0xffff);
    }
    const state = handState(
      {
        buildStorage: 'v1-2014-ff',
        buildId: 'compact-1.3.0.8-ff',
        restoreForm: 'none',
      },
      ['r'],
    );
    const refusal = await describeStepGate('restore', state, neverLoader);
    expect(refusal).toMatch(/the restore step refuses on [^:]+: no form of the original firmware/);
    expect(refusal).toMatch(/0xB7AB9D17/);
  });

  it('a cipher-family restore needs the factory plaintext; a plain-family restore does not', async () => {
    const cipher = handState({
      buildStorage: 'compact-2016',
      buildId: 'compact-pro-1.0.3.0',
      stagedForm: 'xor-ks0',
    });
    const refusal = await describeStepGate('restore', cipher, neverLoader);
    expect(refusal).toMatch(/preserve_bank_a_plain\.bin/);

    const plainOnly = handState({
      buildStorage: 'v1-2014',
      stagedForm: 'plain',
    });
    const plainRefusal = await describeStepGate('restore', plainOnly, neverLoader);
    expect(plainRefusal).toMatch(/restore needs preserve_bank_a_capture\.bin \(/);
    expect(plainRefusal ?? '').not.toMatch(/plain\.bin/);
  });
});

/* ==================================================================== *
 * the real builds (corpus-gated): every derived value pinned to its doc
 * ==================================================================== */

describe('the build table — the five real builds, pinned to the RE records', () => {
  it.skipIf(CORPUS_MISSING.length > 0)(
    'every corpus image is present and sha-identical to its RE record',
    () => {
      expect(CORPUS_MISSING).toEqual([]);
      const shas: Record<string, string> = {
        'compact-1.3.0.8-8hz': '2969d0df5bfeac74b88e6ee608ee8b2657fecf2e0234e9ce2731add2408f3d1c',
        'compact-1.3.0.8-ff': 'b97ced91fff9f0949a02f35fceab697634cc109a0fe2a2fbbfe6ccfadb7d4d16',
        'compact-pro-1.0.3.0': '5e1f3f24c8bc1e85bcb67e73e0ee23f301864ee7839a48135598fca961373e26',
        'compact-pro-1.0.3.2-9hz':
          'c776924773ed42468957de742284636461e9dafef8d4ab431f5627795b5cfa0c',
        'compact-pro-1.0.3.2-18hzff':
          '196560c05096369165c8858f6a3f66239b6651ad73ff84f26a3fccdcf8c193d3',
      };
      for (const [id, file] of Object.entries(CORPUS_IMAGES)) {
        expect(sha256(readImage(file ?? null)), id).toBe(shas[id] ?? '(no pin)');
      }
    },
  );

  it.skipIf(CORPUS_IMAGES['compact-1.3.0.8-8hz'] === null)(
    '1.3.0.8 8 Hz: ONE site, word 142 := 0x3000, two bytes move, staged == patched',
    () => {
      const patch = buildV1Patch(readImage(CORPUS_IMAGES['compact-1.3.0.8-8hz'] ?? null));
      expect(patch.buildId).toBe('compact-1.3.0.8-8hz');
      expect(patch.sites.length).toBe(1);
      expect(patch.sites[0]?.offset).toBe(0x3cba);
      expect(patch.rebalanceWord).toBe(0x3000);
      expect([...patch.diffOffsets]).toEqual([0x239, 0x3cbd]);
      /* Staged = plain bytes: the stored bank IS the image. */
      expect(patch.stagedForm).toBe('plain');
      const staged = stagedFormOf(patch, patch.patched);
      expect(staged.length).toBe(49128);
      expect(sum16(staged)).toBe(0x5a21);
      expect(sha256(staged)).toBe(
        '2a1814eed01ef861ca3a260e84e479c06c6fa19e29361b2bf9c01825cd4fc7d2',
      );
      expect(patch.capability.wholePart).toBe(true);
      expect(patch.route).toBe('active-bank');
    },
  );

  it.skipIf(CORPUS_IMAGES['compact-1.3.0.8-ff'] === null)(
    '1.3.0.8-FF: guard + widen, word 142 := 0x485523E8, six bytes, staged sha b31c19aa…',
    () => {
      const image = readImage(CORPUS_IMAGES['compact-1.3.0.8-ff'] ?? null);
      const patch = buildV1Patch(image);
      expect(patch.buildId).toBe('compact-1.3.0.8-ff');
      expect(patch.sites.length).toBe(2);
      expect(patch.sites[0]?.offset).toBe(0x3d68);
      expect(patch.sites[1]?.offset).toBe(0x3e6e);
      expect(patch.rebalanceWord).toBe(0x485523e8);
      expect([...patch.diffOffsets]).toEqual([0x238, 0x239, 0x23a, 0x23b, 0x3d69, 0x3e71]);
      expect(patch.patchedWordSum >>> 0).toBe(0x485602e7);
      /* The keys, located BY VALUE where the doc found them. */
      expect(patch.keys?.block0Hex).toBe(KEY_FF.block0);
      expect(patch.keys?.block1Hex).toBe(KEY_FF.block1);
      expect(occurrencesOf(image, KEY_FF.block0)).toEqual([0xb484]);
      expect(occurrencesOf(image, KEY_FF.block1)).toEqual([0xb494]);
      expect(patch.route).toBe('recovery-only');
      expect(patch.capability.wholePart).toBe(true);
      /* The staged form and its pinned transfer checksum. */
      const staged = stagedFormOf(patch, patch.patched);
      expect(staged.length).toBe(49308);
      expect(Math.ceil(staged.length / 64)).toBe(771);
      expect(sum16(staged)).toBe(0x9f58);
      expect(sha256(staged)).toBe(
        'b31c19aa8b8b02d83ecf9943856607d2958972b95f56a43af9b0c77f8338d7b6',
      );
      expect(sha256(patch.patched)).toBe(
        '52ed5611ed43dc72ff6abbd599acb9f21e4a81c39a497b443fe3f6e3a32209c7',
      );
      expect(stagedAcceptanceSum(patch, staged)).toBe(0xffff);
    },
  );

  it.skipIf(CORPUS_IMAGES['compact-pro-1.0.3.0'] === null)(
    '1.0.3.0: guard + widen, word 142 := 0xF1003000, the four-byte doc-33 diff',
    () => {
      const patch = buildV1Patch(readImage(CORPUS_IMAGES['compact-pro-1.0.3.0'] ?? null));
      expect(patch.buildId).toBe('compact-pro-1.0.3.0');
      expect(patch.sites.length).toBe(2); /* the hook is a bx lr stub here */
      expect(patch.sites[0]?.offset).toBe(0x352e);
      expect(patch.sites[1]?.offset).toBe(0x3636);
      expect(patch.rebalanceWord).toBe(0xf1003000);
      expect([...patch.diffOffsets]).toEqual([0x239, 0x23b, 0x352f, 0x3639]);
      expect(patch.stagedForm).toBe('xor-ks0');
      expect(patch.capability.wholePart).toBe(true);
      expect(patch.route).toBe('active-bank');
    },
  );

  for (const [id, reach, keyPair] of [
    ['compact-pro-1.0.3.2-9hz', 0x13c00, KEY_CP103],
    ['compact-pro-1.0.3.2-18hzff', 0x17500, KEY_CP1032FF],
  ] as const) {
    it.skipIf(CORPUS_IMAGES[id] === null)(
      `${id}: three sites, word 142 := 0x29FD6B0F, drain capability wholePart=false`,
      () => {
        const patch = buildV1Patch(readImage(CORPUS_IMAGES[id] ?? null));
        expect(patch.buildId).toBe(id);
        expect(patch.sites.length).toBe(3);
        expect(patch.sites[0]?.offset).toBe(0x3596);
        expect(patch.sites[1]?.offset).toBe(0x369e);
        expect(patch.sites[2]?.offset).toBe(0x36b6);
        expect([...(patch.sites[2]?.after ?? [])]).toEqual([0x00, 0xbf, 0x00, 0xbf]);
        expect(patch.rebalanceWord).toBe(0x29fd6b0f);
        expect([...patch.diffOffsets]).toEqual([
          0x238, 0x239, 0x23a, 0x23b, 0x3597, 0x36a1, 0x36b6, 0x36b7, 0x36b8, 0x36b9,
        ]);
        expect(patch.keys?.block0Hex).toBe(keyPair.block0);
        expect(patch.keys?.block1Hex).toBe(keyPair.block1);
        /* THE HARD LIMITS, encoded where the drain gate reads them. */
        expect(patch.capability.wholePart).toBe(false);
        expect(patch.capability.losslessReadUnit).toBe(128);
        expect(patch.capability.maxPerArmReach).toBe(reach);
      },
    );
  }

  it.skipIf(
    CORPUS_IMAGES['compact-1.3.0.8-8hz'] === null || CORPUS_IMAGES['compact-1.3.0.8-ff'] === null,
  )('the same version string, two different builds — and neither builds the other', () => {
    const eightHz = buildV1Patch(readImage(CORPUS_IMAGES['compact-1.3.0.8-8hz'] ?? null));
    const ff = buildV1Patch(readImage(CORPUS_IMAGES['compact-1.3.0.8-ff'] ?? null));
    /* Both images report 1.3.0.8 on the wire; the patch table told them apart
     * by the 0xFFFF sentinel and the key blocks, never the string. */
    expect(eightHz.buildId).toBe('compact-1.3.0.8-8hz');
    expect(ff.buildId).toBe('compact-1.3.0.8-ff');
    expect(ff.family).toBe('v1-2014-ff');
    /* The FF bytes can never build the 8 Hz patch: that one's staged form is
     * plain and its route the active bank — the opposite of what FF needs. */
    const eightHzProfile: BuildPatchProfile | undefined = BUILD_PATCH_PROFILES.find(
      (p) => p.buildId === 'compact-1.3.0.8-8hz',
    );
    expect(
      eightHzProfile?.detect(readImage(CORPUS_IMAGES['compact-1.3.0.8-ff'] ?? null)) ?? false,
    ).toBe(false);
  });
});

/* ==================================================================== *
 * known derivations: the board patch on Compact PRO 1.0.3.0 (TESTING.md
 * sec. 38) — a factory image with a balanced edit of its own, identified
 * exactly, patched on top, and put back as the slot held it
 * ==================================================================== */

describe('known derivations — the 1.0.3.0 board patch, identified and balanced on', () => {
  const adjust = (image: Uint8Array): number =>
    new DataView(image.buffer, image.byteOffset).getUint32(REBALANCE_WORD_OFFSET, true);

  it('locateDerivation names the edit and hands back the factory image under it', () => {
    const factory = cp1030Plain();
    const asHeld = boardPatched(factory);
    expect(locateDerivation(factory)).toBeNull();
    const located = locateDerivation(asHeld);
    expect(located?.derivation.id).toBe('compact-pro-1.0.3.0-accept-pn297');
    expect(located?.base).toEqual(factory);
    expect(located?.balanceWord).toBe(adjust(asHeld));
    /* the edit moved its eight bytes and the adjust word, and the sum not at all */
    expect(adjust(asHeld)).not.toBe(0);
    expect(wordSum(asHeld)).toBe(0);
    const moved = [...asHeld.keys()].filter((i) => asHeld[i] !== factory[i]);
    expect(moved.every((i) => (i >= 0x238 && i < 0x23c) || (i >= 0x6d4c && i < 0x6d54))).toBe(true);
  });

  it('the patch balances ON TOP of the edit: the word is the sum of the two shares', () => {
    const factory = cp1030Plain();
    const asHeld = boardPatched(factory);
    const onFactory = buildV1Patch(factory);
    const onHeld = buildV1Patch(asHeld);
    expect(onFactory.derivation).toBeNull();
    expect(onHeld.buildId).toBe('compact-pro-1.0.3.0');
    expect(onHeld.derivation?.derivation.id).toBe('compact-pro-1.0.3.0-accept-pn297');
    expect(onHeld.derivation?.balanceWord).toBe(adjust(asHeld));
    /* linear: factory 0 + the edit's share + the patch's share */
    expect(onHeld.rebalanceWord).toBe((adjust(asHeld) + onFactory.rebalanceWord) >>> 0);
    expect(wordSum(onHeld.patched)).toBe(0);
    /* the same instruction sites, the edit untouched */
    expect(onHeld.sites).toEqual(onFactory.sites);
    expect([...onHeld.patched.subarray(0x6d4c, 0x6d54)]).toEqual(BOARD_PATCH.site.after);
    const sitesOnly = (offsets: readonly number[]): number[] =>
      offsets.filter((o) => o < 0x238 || o >= 0x23c);
    expect(sitesOnly(onHeld.diffOffsets)).toEqual(sitesOnly(onFactory.diffOffsets));
    /* the two edits commute: the board patch applied to the factory image's
     * patched bytes is exactly the patch built on the board-patched image */
    expect(applyDerivation(onFactory.patched, BOARD_PATCH)).toEqual(onHeld.patched);
  });

  it('the restore stages the image as the slot held it — the commit transform lands the original bank', () => {
    const asHeld = boardPatched();
    const patch = buildV1Patch(asHeld);
    const ks0 = keystream(keyWordsOf(KEY_CP103.block0), asHeld.length >> 2);
    const ks1 = keystream(keyWordsOf(KEY_CP103.block1), asHeld.length >> 2);
    const capture = xorWindowVerbatim(asHeld, ks1);
    /* the commit: staged patched image -> the conjugated capture */
    const committed = xorWindowVerbatim(
      xorWindowVerbatim(stagedFormOf(patch, patch.patched), ks0),
      ks1,
    );
    expect(committed).toEqual(conjugateCapture(capture, patch));
    /* the restore: the staged slot image -> the capture, board patch and all */
    const restored = xorWindowVerbatim(xorWindowVerbatim(stagedFormOf(patch, asHeld), ks0), ks1);
    expect(restored).toEqual(capture);
    /* the head the pre-checks compare differs between the two */
    expect(committed.subarray(0, 0x400)).not.toEqual(capture.subarray(0, 0x400));
  });

  it('an adjust word that is not the edit’s balance refuses, naming the edits Preserve knows', () => {
    const asHeld = boardPatched();
    const dv = new DataView(asHeld.buffer);
    /* move one unit between the word and the scratch word: the sum stays 0 */
    dv.setUint32(
      REBALANCE_WORD_OFFSET,
      (dv.getUint32(REBALANCE_WORD_OFFSET, true) + 1) >>> 0,
      true,
    );
    dv.setUint32(0x7ff0, (dv.getUint32(0x7ff0, true) - 1) >>> 0, true);
    expect(wordSum(asHeld)).toBe(0);
    expect(locateDerivation(asHeld)).toBeNull();
    expect(() => buildV1Patch(asHeld)).toThrow(/the rebalance word at 0x00000238 is not free/);
    expect(() => buildV1Patch(asHeld)).toThrow(/compact-pro-1\.0\.3\.0-accept-pn297/);
  });

  it('a factory 1.0.3.0 image with a busy word and no known edit refuses the same way', () => {
    const factory = cp1030Plain();
    const dv = new DataView(factory.buffer);
    dv.setUint32(REBALANCE_WORD_OFFSET, 0x12345678, true);
    dv.setUint32(0x7ff0, (dv.getUint32(0x7ff0, true) - 0x12345678) >>> 0, true);
    expect(locateDerivation(factory)).toBeNull();
    expect(() => buildV1Patch(factory)).toThrow(/holds 0x12345678, the balance of an edit/);
  });

  it('the edit’s bytes on an image whose base is not the build it was written for are not the derivation', () => {
    /* the board patch's after-bytes on a 1.3.0.8 8 Hz-shaped image */
    const image = new Uint8Array(0x8000);
    image.set(SYN_8HZ(), 0);
    image.set(BOARD_PATCH.site.before, BOARD_PATCH.site.offset);
    new DataView(image.buffer).setUint32(0x204, image.length, true);
    expect(locateDerivation(applyDerivation(image, BOARD_PATCH))).toBeNull();
  });

  it('armResetsCursor: the 2016 tail does it stock, the 2014 trio by the fifth site, 1.3.0.8 not at all', () => {
    expect(buildV1Patch(cp1030Plain()).armResetsCursor).toBe(true);
    expect(buildV1Patch(boardPatched()).armResetsCursor).toBe(true);
    expect(buildV1Patch(cp1030Plain({ noArmTail: true })).armResetsCursor).toBe(false);
    expect(buildV1Patch(SYN_8HZ()).armResetsCursor).toBe(false);
  });

  it.skipIf(CORPUS_IMAGES['compact-pro-1.0.3.0'] === null)(
    'the REAL 1.0.3.0 image: the board patch lands the bench camera’s adjust word, and the patch builds on it',
    () => {
      const factory = readImage(CORPUS_IMAGES['compact-pro-1.0.3.0'] ?? null);
      const asHeld = applyDerivation(factory, BOARD_PATCH);
      /* the bench camera's banks carry exactly this word (J-Link, 2026-10-06) */
      expect(adjust(asHeld)).toBe(0x6322e32a);
      expect(locateDerivation(asHeld)?.base).toEqual(factory);
      const patch = buildV1Patch(asHeld);
      expect(patch.buildId).toBe('compact-pro-1.0.3.0');
      expect(patch.derivation?.balanceWord).toBe(0x6322e32a);
      /* 0x6322E32A + 0xF1003000, the factory patch's word */
      expect(patch.rebalanceWord).toBe(0x5423132a);
      expect([...patch.diffOffsets]).toEqual([0x239, 0x23a, 0x23b, 0x352f, 0x3639]);
      expect(patch.sites.map((site) => site.offset)).toEqual([0x352e, 0x3636]);
      expect(patch.armResetsCursor).toBe(true);
      expect(wordSum(patch.patched)).toBe(0);
    },
  );
});

/* ==================================================================== *
 * the 0.x line — the eight 2014 Compact builds doc 36 reached
 * (corpus-gated; every number is the doc's own, byte-verified)
 * ==================================================================== */

const ZERO_X_DIR: Record<string, string> = {
  'compact-0.7.0.7': '2014.09.04-14.15.36-0.7.0.7',
  'compact-0.7.0.8': '2014.09.06-10.24.56-0.7.0.8',
  'compact-0.8.0.0': '2014.09.17-09.17.37-0.8.0.0',
  'compact-0.9.0.2': '2014.09.29-13.38.48-0.9.0.2',
  'compact-0.9.0.6': '2014.10.03-15.32.39-0.9.0.6',
  'compact-0.9.0.7': '2014.10.03-18.31.47-0.9.0.7',
  'compact-0.9.1.0': '2014.10.02-13.48.57-0.9.1.0',
  'compact-0.10.0.0': '2014.10.02-14.16.26-0.10.0.0',
};

const ZERO_X_IMAGES: Record<string, string | null> = Object.fromEntries(
  Object.entries(ZERO_X_DIR).map(([id, dir]) => {
    if (EMU === null) return [id, null];
    const dirPath = path.join(EMU, 'data', 'corpus', 'compact', dir, 'no-serial');
    if (!existsSync(dirPath)) return [id, null];
    const bin = readdirSync(dirPath).find((f) => f.endsWith('.bin'));
    return [id, bin === undefined ? null : path.join(dirPath, bin)];
  }),
);

interface ZeroXPin {
  /** The factory image sha, doc 36.1. */
  readonly factorySha: string;
  /** Site offsets: widen, trio, (extra). */
  readonly sites: readonly number[];
  /** Word 142 after the rebalance. */
  readonly rebalance: number;
  /** The enumerated diff set, factory -> patched. */
  readonly diffs: readonly number[];
  /** The staged (= patched plain) sha256, doc 36.3.2 / 36.5. */
  readonly stagedSha: string;
  readonly sum16: number;
  readonly chunks: number;
  readonly hazardSite?: number;
  readonly rotates?: boolean;
}

const ZERO_X_PINS: Record<string, ZeroXPin> = {
  'compact-0.7.0.7': {
    factorySha: '60fdda7276573fc4994192e4c9d7f3c24f0131db4faab308bb6a5b99adfbad33',
    sites: [0x3c86, 0x3ae4, 0x3b30, 0x3b38, 0x3c98],
    rebalance: 0x0000b300,
    diffs: [0x239, 0x3ae4, 0x3ae5, 0x3b30, 0x3b31, 0x3b38, 0x3b39, 0x3c89, 0x3c98, 0x3c99],
    stagedSha: 'd0c9ed3419953f5b2b9229db823ed5a9850ed4a68dcea04174b81940f211f685',
    sum16: 0x1c76,
    chunks: 752,
    rotates: true,
  },
  'compact-0.7.0.8': {
    factorySha: '6bac46abf3023d02cf0ba8a43bfbebdd7a85c77ffbedbab08d53e2f297a3e1ea',
    sites: [0x3c2c, 0x3a84, 0x3ad0, 0x3ad8, 0x3c3e, 0x3bac],
    rebalance: 0x50c00b5b,
    diffs: [
      0x238, 0x239, 0x23a, 0x23b, 0x3a84, 0x3a85, 0x3ad0, 0x3ad1, 0x3ad8, 0x3ad9, 0x3bac, 0x3bad,
      0x3c2f, 0x3c3e, 0x3c3f,
    ],
    stagedSha: '4855be72454f8980a7c3888b31d1d39f81ef9980969d3fa2de775abda2677236',
    sum16: 0x8359,
    chunks: 729,
    hazardSite: 0x3bac,
  },
  'compact-0.8.0.0': {
    factorySha: '9f5d9006f8bce9539e3f913ab5aad55e7ca6bc84e55839d1fe8d48c1c7463836',
    sites: [0x3d64, 0x3bbc, 0x3c08, 0x3c10, 0x3d76, 0x3ce4],
    rebalance: 0x50c00b5b,
    diffs: [
      0x238, 0x239, 0x23a, 0x23b, 0x3bbc, 0x3bbd, 0x3c08, 0x3c09, 0x3c10, 0x3c11, 0x3ce4, 0x3ce5,
      0x3d67, 0x3d76, 0x3d77,
    ],
    stagedSha: 'fb8af8e36727e927b9acc6bf53fa19542a1003883e693686d497d3c7bdac8cf0',
    sum16: 0x0506,
    chunks: 738,
    hazardSite: 0x3ce4,
  },
  'compact-0.9.0.2': {
    factorySha: '3c597b72f5f4081d5f76e9348cc0d6a1d46a13453a2ca9c5005b117930df57d8',
    sites: [0x3dcc, 0x3c34, 0x3c80, 0x3c88, 0x3dde],
    rebalance: 0x50c06240,
    diffs: [
      0x238, 0x239, 0x23a, 0x23b, 0x3c34, 0x3c35, 0x3c80, 0x3c81, 0x3c88, 0x3c89, 0x3dcf, 0x3dde,
      0x3ddf,
    ],
    stagedSha: '3a9dc359e8fad086e0c386cb3dacb81238eb4bee50dc76ade5ae41d093107932',
    sum16: 0x29f0,
    chunks: 741,
  },
  'compact-0.9.0.6': {
    factorySha: 'c07c3c3f913415bbfe3aed926a8fda94dd91ea2b8fbb023a02c1b958d26abdab',
    sites: [0x3dcc, 0x3c34, 0x3c80, 0x3c88, 0x3dde],
    rebalance: 0x50c06240,
    diffs: [
      0x238, 0x239, 0x23a, 0x23b, 0x3c34, 0x3c35, 0x3c80, 0x3c81, 0x3c88, 0x3c89, 0x3dcf, 0x3dde,
      0x3ddf,
    ],
    stagedSha: '43a698f5ab736f6927375436beaa4f8343a6c2b20a9e9683c542aab055804e64',
    sum16: 0xf112,
    chunks: 737,
  },
  'compact-0.9.0.7': {
    factorySha: 'f3ecc810260a1ddf96e25bf9f9d0c405d8bce9975ef47497f6f2e7c4da020182',
    sites: [0x3db4, 0x3c1c, 0x3c68, 0x3c70, 0x3dc6],
    rebalance: 0x50c06240,
    diffs: [
      0x238, 0x239, 0x23a, 0x23b, 0x3c1c, 0x3c1d, 0x3c68, 0x3c69, 0x3c70, 0x3c71, 0x3db7, 0x3dc6,
      0x3dc7,
    ],
    stagedSha: '6d73ff334a12ff25057f0e0baf22ad5ed4df487eefcf3556b49ba6c5ae4f2daa',
    sum16: 0x27f1,
    chunks: 740,
  },
  'compact-0.9.1.0': {
    factorySha: 'f0ff04d53111b858c17affefd64dee2fa12d3320f14b6ca3260581f49917a62d',
    sites: [0x3dcc, 0x3c34, 0x3c80, 0x3c88, 0x3dde],
    rebalance: 0x50c06240,
    diffs: [
      0x238, 0x239, 0x23a, 0x23b, 0x3c34, 0x3c35, 0x3c80, 0x3c81, 0x3c88, 0x3c89, 0x3dcf, 0x3dde,
      0x3ddf,
    ],
    stagedSha: '5226c29019c07f8b8920990e513bed2c2d55b0dd1007c44f7197a90a15d81951',
    sum16: 0x29f0,
    chunks: 741,
  },
  'compact-0.10.0.0': {
    factorySha: '68b314052b80d40f0b28dd8c91f3530a9c1bdba5585f4f2c02b4fe98ba69d988',
    sites: [0x3dcc, 0x3c34, 0x3c80, 0x3c88, 0x3dde],
    rebalance: 0x50c06240,
    diffs: [
      0x238, 0x239, 0x23a, 0x23b, 0x3c34, 0x3c35, 0x3c80, 0x3c81, 0x3c88, 0x3c89, 0x3dcf, 0x3dde,
      0x3ddf,
    ],
    stagedSha: '3aaceba59c1fa7b3996d891121b52575e66e0d34253a1efa00be5a9ebd597e9f',
    sum16: 0x2aee,
    chunks: 741,
  },
};

const ZERO_X_MISSING: readonly string[] = Object.entries(ZERO_X_IMAGES)
  .filter(([, file]) => file === null)
  .map(([id]) => id);

/** One of the STOPPED pre-0.7 generation (doc 36.7), for the refusal test. */
const PRE_0502_IMAGE: string | null = (() => {
  if (EMU === null) return null;
  const dir = path.join(
    EMU,
    'data',
    'corpus',
    'compact',
    '2014.06.26-17.10.04-0.5.0.2',
    'no-serial',
  );
  if (!existsSync(dir)) return null;
  const bin = readdirSync(dir).find((f) => f.endsWith('.bin'));
  return bin === undefined ? null : path.join(dir, bin);
})();

const zeroXImage = (id: string): Uint8Array => readImage(ZERO_X_IMAGES[id] ?? null);

describe('the 0.x line — the eight builds doc 36 reached, pinned to the RE record', () => {
  it.skipIf(ZERO_X_MISSING.length > 0)(
    'every corpus image is present and sha-identical to its RE record',
    () => {
      expect(ZERO_X_MISSING).toEqual([]);
      for (const [id, pin] of Object.entries(ZERO_X_PINS)) {
        expect(sha256(zeroXImage(id)), id).toBe(pin.factorySha);
      }
    },
  );

  it.skipIf(ZERO_X_MISSING.length > 0)(
    'each build detects as exactly its own profile — no sibling, no the 1.x table',
    () => {
      for (const [id] of Object.entries(ZERO_X_PINS)) {
        const image = zeroXImage(id);
        const matching = BUILD_PATCH_PROFILES.filter((profile) => profile.detect(image)).map(
          (profile) => profile.buildId,
        );
        expect(matching, id).toEqual([id]);
        const patch = buildV1Patch(image);
        expect(patch.buildId).toBe(id);
        expect(patch.family).toBe('v1-2014');
        expect(patch.stagedForm).toBe('plain');
        expect(patch.restoreForm).toBe('capture-verbatim');
        expect(patch.route).toBe('active-bank');
        expect(patch.keys).toBeNull();
      }
    },
  );

  for (const [id, pin] of Object.entries(ZERO_X_PINS)) {
    it.skipIf(ZERO_X_IMAGES[id] === null)(
      `${id}: sites at the doc offsets, word 142 := 0x${pin.rebalance.toString(16)}, ` +
        `${String(pin.diffs.length)} bytes, staged sha ${pin.stagedSha.slice(0, 8)}…`,
      () => {
        const patch = buildV1Patch(zeroXImage(id));
        expect(patch.sites.map((site) => site.offset)).toEqual([...pin.sites]);
        expect(patch.rebalanceWord).toBe(pin.rebalance);
        expect([...patch.diffOffsets]).toEqual([...pin.diffs]);
        /* Staged == patched plain: the donor's banks are plaintext and the
         * types-7/8/9 commit programs verbatim (doc 36.3.2). */
        const staged = stagedFormOf(patch, patch.patched);
        expect(staged).toBe(patch.patched);
        expect(sum16(staged)).toBe(pin.sum16);
        expect(Math.ceil(staged.length / 64)).toBe(pin.chunks);
        expect(sha256(staged)).toBe(pin.stagedSha);
        /* The capability line, as measured. */
        expect(patch.capability.wholePart).toBe(true);
        expect(patch.capability.losslessReadUnit).toBe(64);
        if (pin.hazardSite !== undefined) {
          expect(patch.capability.modeTwoHazardSites).toEqual([pin.hazardSite]);
        } else {
          expect(patch.capability.modeTwoHazardSites).toBeUndefined();
        }
        expect(patch.capability.rotation).toEqual(
          pin.rotates === true ? { walk: 'upgrade-target', measuredBase: 0x14060000 } : undefined,
        );
      },
    );
  }

  it.skipIf(ZERO_X_IMAGES['compact-0.9.0.2'] === null)(
    'a flipped trio byte refuses with the before-byte gate, never patches blind',
    () => {
      const image = new Uint8Array(zeroXImage('compact-0.9.0.2'));
      image[0x3c34] = (image[0x3c34] ?? 0) ^ 0xff;
      /* Re-balance through a word far from every site, so ONLY the site gate
       * can fire (the sum gate predates it). */
      const dv = new DataView(image.buffer);
      dv.setUint32(0x8000, 0, true);
      dv.setUint32(0x8000, (0 - wordSum(image)) >>> 0, true);
      expect(() => buildV1Patch(image)).toThrow(/are not the expected/);
      /* The detect hook is itself the before-byte gate for the 0.x layouts:
       * the corrupted trio byte stops the profile from matching at all, and
       * the pinned fallback carries the refusal. */
      const profile = BUILD_PATCH_PROFILES.find((p) => p.buildId === 'compact-0.9.0.2');
      expect(profile?.detect(image) ?? true).toBe(false);
    },
  );

  it.skipIf(ZERO_X_IMAGES['compact-0.9.0.7'] === null)(
    '0.9.0.7 and 1.0.0.0 are byte-identical siblings apart from version identity — ' +
      'and the table still refuses to guess',
    () => {
      /* The doc's fact, asserted on the vendored images: every differing byte
       * between the two builds is version identity (header word, version
       * strings, build timestamps). */
      const p1000 = path.join(
        EMU!,
        'data',
        'corpus',
        'compact',
        '2014.10.07-14.55.43-1.0.0.0',
        'no-serial',
      );
      const bin = existsSync(p1000)
        ? readdirSync(p1000).find((f) => f.endsWith('.bin'))
        : undefined;
      if (bin === undefined) return; /* corpus-gated */
      const a = zeroXImage('compact-0.9.0.7');
      const b = readImage(path.join(p1000, bin));
      expect(a.length).toBe(b.length);
      const diffs: number[] = [];
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diffs.push(i);
      expect(diffs.length).toBeGreaterThan(0);
      for (const at of diffs) {
        const inIdentity =
          (at >= 0x208 && at < 0x210) /* the header's image-id/version words */ ||
          (at >= 0xb250 && at < 0xb6e0); /* the version and timestamp strings */
        expect(inIdentity, `byte ${at.toString(16)} differs`).toBe(true);
      }
      /* ...and the version word is what keeps the four-site 1.x table and the
       * 0.9.0.7 profile from both matching. */
      expect(buildV1Patch(a).buildId).toBe('compact-0.9.0.7');
      expect(buildV1Patch(b).buildId).toBe('v1-2014');
    },
  );

  it.skipIf(PRE_0502_IMAGE === null)(
    'a pre-0.7 build (0.5.0.2) refuses with the doc-cited stage-3 verdict',
    () => {
      const pre = readImage(PRE_0502_IMAGE);
      expect(() => buildV1Patch(pre)).toThrow(/predates the widening route/);
      expect(() => buildV1Patch(pre)).toThrow(
        /the size the patch would change is stored in a different way/,
      );
      expect(() => buildV1Patch(pre)).toThrow(/measured on 0\.3\.0\.1/);
    },
  );
});

/* ==================================================================== *
 * the 0.7.x reader wire — the selection policy, and the facts behind it
 * ==================================================================== */

describe('the 0.7.x reader answers on wire 88, not 79', () => {
  it('legacyReaderOp sends the 0.7.x builds to 0x58 and everything else to 0x4f', () => {
    expect(legacyReaderOp('0.7.0.7')).toBe(0x58);
    expect(legacyReaderOp('0.7.0.8')).toBe(0x58);
    expect(legacyReaderOp('0.8.0.0')).toBe(0x4f);
    expect(legacyReaderOp('0.9.0.2')).toBe(0x4f);
    expect(legacyReaderOp('0.10.0.0')).toBe(0x4f);
    expect(legacyReaderOp('1.3.0.0')).toBe(0x4f);
    expect(legacyReaderOp('1.0.3.0')).toBe(0x4f);
    expect(legacyReaderOp('4.18.2.0')).toBe(0x4f);
    expect(legacyReaderOp(null)).toBe(0x4f);
  });

  it('the facts pin the 0.7.x read handler in wire 0x58’s getter column, shared with 0x4f’s setter', () => {
    const images = facts.images as Record<
      string,
      {
        version: string;
        rpcHandlers: { name: string; getter: string | null; setter: string | null }[] | null;
      }
    >;
    for (const [id, f] of Object.entries(images)) {
      if (f.rpcHandlers === null) continue;
      const row58 = f.rpcHandlers[0x58 - facts.wireIdBase];
      const row4f = f.rpcHandlers[0x4f - facts.wireIdBase];
      if (f.version.startsWith('0.7.')) {
        /* The doc 36.5.0 shape: the SAME handler address, 0x58's getter and
         * 0x4F's setter — wire 79 cannot serve a read on these builds. */
        expect(row58?.name, id).toBe('GetFeaturedData');
        expect(row58?.getter, id).not.toBeNull();
        expect(row58?.setter, id).toBeNull();
        expect(row4f?.name, id).toBe('GetFeaturedFirmwareData');
        expect(row4f?.getter, id).toBeNull();
        expect(row4f?.setter, id).toBe(row58?.getter);
      } else if (Number(f.version[0]) >= 1 || f.version.startsWith('0.8.')) {
        /* 0.8.0.0 and later: the reader is 0x4F's getter; 0x58 routes to it
         * too, but 0x4F is what the toolkit speaks. */
        expect(row4f?.getter, id).not.toBeNull();
        expect(row4f?.name, id).toBe('GetFeaturedFirmwareData');
      }
    }
  });
});

/* ==================================================================== *
 * An unknown image on every family Preserve writes (TESTING.md 42.95)
 * ==================================================================== */

/** The corpus's decrypted images, by the sha256 of their header length, for the stock images the
 *  frame-rate table names. */
function stockImagesInCorpus(): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  if (EMU === null) return out;
  const wanted = new Set(FPS_PATCHES.map((patch) => patch.stockSha256));
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const file = path.join(dir, name);
      const stat = statSync(file);
      if (stat.isDirectory()) walk(file);
      else if (name.endsWith('.bin') && stat.size >= 0x8000 && stat.size <= 0x100000) {
        const bytes = new Uint8Array(readFileSync(file));
        const length = fpsImageLength(bytes);
        if (length === null) continue;
        const sha = sha256(bytes.subarray(0, length));
        if (wanted.has(sha) && !out.has(sha)) out.set(sha, bytes.slice(0, length));
      }
    }
  };
  const root = path.join(EMU, 'data', 'corpus');
  if (existsSync(root)) walk(root);
  return out;
}

/** A 64 KiB bank as the family stores `image`: as is on the plain families, under the build's
 *  at-rest key (key block 1) on the cipher families, the header window verbatim. */
function storedBank(image: Uint8Array, profile: BuildPatchProfile): Uint8Array {
  const bank = new Uint8Array(0x10000).fill(0xff);
  const block1 = profile.keysOf(image)?.block1Hex ?? null;
  bank.set(
    profile.stagedForm === 'plain' || block1 === null
      ? image
      : xorWindowVerbatim(image, keystream(keyWordsOf(block1), image.length >> 2)),
    0,
  );
  return bank;
}

/** The image an EARLIER frame-rate patch wrote from `image`: the entry's edits but one (the no-skip
 *  branch joined the entries later, TESTING.md 42.97), the adjust word moved to keep the sum, when
 *  that image is a known earlier patch (FPS_KNOWN_BUILDS); null when no such image is known. */
function earlierPatchOf(image: Uint8Array, patch: FpsPatch): Uint8Array | null {
  for (let skip = 0; skip < patch.edits.length; skip++) {
    const out = image.slice();
    patch.edits.forEach((edit, index) => {
      if (index !== skip) out.set(edit.after, edit.offset);
    });
    const view = new DataView(out.buffer);
    const delta = (wordSum32(out, out.length) - wordSum32(image, image.length)) >>> 0;
    view.setUint32(0x238, (view.getUint32(0x238, true) - delta) >>> 0, true);
    if (FPS_KNOWN_BUILDS.get(sha256(out))?.earlierPatch === true) return out;
  }
  return null;
}

describe('a known frame-rate build on every family Preserve writes — named, never patched (TESTING.md 42.105)', () => {
  const stock = stockImagesInCorpus();
  /* The table entries whose stock image Preserve builds a patch for: the families it writes. */
  const covered = FPS_PATCHES.flatMap((patch) => {
    const image = stock.get(patch.stockSha256);
    if (image === undefined) return [];
    const profiles = BUILD_PATCH_PROFILES.filter((profile) => profile.detect(image));
    const profile = profiles.length === 1 ? profiles[0] : undefined;
    return profile === undefined ? [] : [{ patch, image, profile }];
  });

  it.skipIf(EMU === null)(
    'the corpus holds a frame-rate entry for every family Preserve writes',
    () => {
      expect(covered.map(({ patch }) => `${patch.version} ${String(patch.targetHz)} Hz`)).toEqual([
        '1.0.3.0 18 Hz',
        '1.0.3.2 18 Hz',
        '1.3.0.8 32 Hz',
        '1.3.0.0 32 Hz',
        '0.7.0.8 32 Hz',
        '0.8.0.0 32 Hz',
        '0.9.0.2 32 Hz',
        '0.9.0.6 32 Hz',
        '0.9.0.7 32 Hz',
        '0.9.1.0 32 Hz',
        '0.10.0.0 32 Hz',
        '1.0.0.0 32 Hz',
        '1.2.0.0 32 Hz',
        '1.3.0.8-FF 32 Hz',
      ]);
      /* The 1.3.0.0 bench image ef90c94a (32 Hz, no USB fix) is among the earlier patches named. */
      const entry = covered.find(({ patch }) => patch.version === '1.3.0.0');
      const earlier = entry === undefined ? null : earlierPatchOf(entry.image, entry.patch);
      expect(earlier === null ? null : sha256(earlier).slice(0, 8)).toBe('ef90c94a');
      expect(new Set(covered.map(({ profile }) => profile.family))).toEqual(
        new Set(['v1-2014', 'v1-2014-ff', 'compact-2016']),
      );
    },
  );

  for (const { patch, image, profile } of covered) {
    it(`${patch.version} (${profile.buildId}): the stock bank derives, the ${String(patch.targetHz)} Hz bank is a known frame-rate build`, () => {
      const version = parseImageHeader(image)?.versionStr ?? '';
      const patched = applyFpsPatch(image, patch);
      expect(identifyFpsImage(patched).patchedEntries.map((entry) => entry.id)).toContain(patch.id);
      expect(bankImageRefusal(storedBank(image, profile), version, 'a')).toBeNull();
      const words = bankImageRefusal(storedBank(patched, profile), version, 'a');
      expect(words).toBe(frameRateImageWords(version, { hz: patch.targetHz, earlierPatch: false }));
      expect(words).not.toBe(unknownImageWords(version));
      expect(words).toMatch(
        new RegExp(
          `^it holds a known frame-rate build: the stock ${version.replace(/\./g, '\\.')} firmware with the ${String(patch.targetHz)} Hz frame-rate patch\\. .* To include this bank, write the stock image back to it first`,
        ),
      );
      for (const name of PRESERVE_CODE_NAMES) expect(words).not.toMatch(name);
      /* An image an earlier frame-rate patch wrote is named too, as an earlier patch. */
      const earlier = earlierPatchOf(image, patch);
      if (earlier !== null) {
        expect(bankImageRefusal(storedBank(earlier, profile), version, 'a')).toBe(
          frameRateImageWords(version, { hz: patch.targetHz, earlierPatch: true }),
        );
      }
    });
  }
});

/* ==================================================================== *
 * Preserve's own read patch, left by a run stopped before its restore (TESTING.md 42.113)
 * ==================================================================== */

/** Every image in the corpus the build table detects as exactly one build, once per sha256. */
function patchableImagesInCorpus(): { image: Uint8Array; profile: BuildPatchProfile }[] {
  const out = new Map<string, { image: Uint8Array; profile: BuildPatchProfile }>();
  if (EMU === null) return [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const file = path.join(dir, name);
      const stat = statSync(file);
      if (stat.isDirectory()) walk(file);
      else if (name.endsWith('.bin') && stat.size >= 0x8000 && stat.size <= 0x100000) {
        const bytes = new Uint8Array(readFileSync(file));
        const length = fpsImageLength(bytes);
        if (length === null) continue;
        const image = bytes.slice(0, length);
        const profiles = BUILD_PATCH_PROFILES.filter((profile) => profile.detect(image));
        const profile = profiles.length === 1 ? profiles[0] : undefined;
        const sha = sha256(image);
        if (profile !== undefined && !out.has(sha)) out.set(sha, { image, profile });
      }
    }
  };
  const root = path.join(EMU, 'data', 'corpus');
  if (existsSync(root)) walk(root);
  return [...out.values()];
}

describe('Preserve’s own read patch in a bank — the stock image taken back out on every build (TESTING.md 42.113)', () => {
  const images = patchableImagesInCorpus();

  it.skipIf(EMU === null)('the corpus holds every build the patch builder handles', () => {
    expect(new Set(images.map(({ profile }) => profile.buildId))).toEqual(
      new Set(BUILD_PATCH_PROFILES.map((profile) => profile.buildId)),
    );
  });

  it.skipIf(EMU === null)(
    'the owner’s camera (Compact 1.3.0.0, run stopped before its restore): slot A’s 8473b5e4 is the 862717a8 stock image with the patch',
    () => {
      const entry = images.find(({ image }) => sha256(image).startsWith('862717a8'));
      expect(entry).toBeDefined();
      const stock = entry?.image ?? new Uint8Array();
      const patch = buildV1Patch(stock);
      expect(sha256(patch.patched).slice(0, 8)).toBe('8473b5e4');
      expect(patch.diffOffsets.length).toBe(13);
      expect(patch.rebalanceWord).toBe(0x50c06240);
      expect(patch.sites.length).toBe(5);
      const found = locateOwnReadPatch(patch.patched);
      expect(found?.kind).toBe('exact');
      expect(sha256(found?.stock ?? new Uint8Array()).slice(0, 8)).toBe('862717a8');
      /* The bank as the reader serves it: the patched image, then the bank's own tail. */
      const bank = new Uint8Array(0x10000).fill(0xff);
      bank.set(patch.patched, 0);
      expect(buildV1PatchRefuses(patch.patched)).toBe(true);
      expect(bankImageRefusal(bank, '1.3.0.0', 'a')).toBeNull();
    },
  );

  for (const { image, profile } of images) {
    const version = parseImageHeader(image)?.versionStr ?? '';
    it(`${version} (${profile.buildId}): the patched bank derives to the stock image; a stock bank is not a patch`, () => {
      const patch = buildV1Patch(image);
      const found = locateOwnReadPatch(patch.patched);
      expect(found?.kind).toBe('exact');
      expect(found?.stock).toEqual(image);
      expect(found?.patch.patched).toEqual(patch.patched);
      expect(locateOwnReadPatch(image)).toBeNull();
      expect(bankImageRefusal(storedBank(image, profile), version, 'a')).toBeNull();
      if (profile.family === 'v1-2014-ff') {
        /* The FF build's patched bank as its commit leaves it, plain (the record's only FF form
         * with the patch in it: the emulator's donor); under the at-rest key the FF solver's
         * 0xFFFF sentinel gate refuses the patched image, so it stays an unknown image there. */
        const plain = new Uint8Array(0x10000).fill(0xff);
        plain.set(patch.patched, 0);
        expect(bankImageRefusal(plain, version, 'r')).toBeNull();
        expect(bankImageRefusal(storedBank(patch.patched, profile), version, 'r')).toBe(
          unknownImageWords(version),
        );
      } else {
        expect(bankImageRefusal(storedBank(patch.patched, profile), version, 'a')).toBeNull();
      }
      /* One site short of this release's patch: named as Preserve's patch, never taken back out. */
      const short = patch.patched.slice();
      const site = patch.sites[patch.sites.length - 1];
      if (site === undefined) throw new Error('no site');
      short.set(site.before, site.offset);
      const view = new DataView(short.buffer);
      if (profile.family !== 'v1-2014-ff') {
        view.setUint32(REBALANCE_WORD_OFFSET, 0, true);
        view.setUint32(REBALANCE_WORD_OFFSET, (0 - wordSum(short)) >>> 0, true);
      }
      expect(locateOwnReadPatch(short)?.kind ?? null).not.toBe('exact');
    });
  }

  it('the 2016 board patch under the read patch: the stock image that comes back keeps the edit', () => {
    const held = boardPatched();
    const patch = buildV1Patch(held);
    const found = locateOwnReadPatch(patch.patched);
    expect(found?.kind).toBe('exact');
    expect(found?.stock).toEqual(held);
    expect(found?.patch.derivation?.derivation.id).toBe(BOARD_PATCH.id);
    expect(locateDerivation(found?.stock ?? new Uint8Array())?.base).toEqual(cp1030Plain());
  });
});

/** Whether the patch builder refuses `image` (an already-patched image has no factory build). */
function buildV1PatchRefuses(image: Uint8Array): boolean {
  try {
    buildV1Patch(image);
    return false;
  } catch {
    return true;
  }
}
