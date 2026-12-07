/* ====================================================================
 * A bank that holds Preserve's temporary read patch, on the slots page and in `seek-fw slots` (TESTING.md
 * 42.115). A run stopped before its step 04 leaves the bank it patched holding Preserve's read patch. Its
 * frame-rate plan now says so (`fps.plan.readPatch`, found with Preserve's own detector, locateOwnReadPatch),
 * names the stock firmware under it, and names another bank to copy the stock image from only when one holds
 * it byte for byte. The every-bank patch leaves the bank as it is with the same reason. The Info tab's bank
 * line names the patch too.
 *
 * Without the corpus the stock image is synthetic (a 1.3.0.8 8 Hz shape set, as families.test.ts builds it);
 * with it (SEEK_EMU_DIR, or FW-V1 beside this repository) the owner's case is pinned: the Compact 1.3.0.0
 * stock image 862717a8 and Preserve's patch on it, 8473b5e4 (the owner's slot A), with recovery R stock.
 * ==================================================================== */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { hexToBytes } from '../../src/bytes.js';
import { wordSum32 } from '../../src/image/bank.js';
import { IMAGE_MAGIC, LENGTH_OFFSET } from '../../src/image/header.js';
import { buildV1Patch, REBALANCE_WORD_OFFSET, wordSum } from '../../src/preservation/patch.js';
import { getProfile } from '../../src/profiles/registry.js';
import { buildSlotPlan } from '../../src/slots/capability.js';
import {
  fpsEveryBankPlan,
  fpsPlanOfBank,
  patchBankFps,
  patchEveryBankFps,
  readPatchHeldBy,
} from '../../src/slots/fps-patch.js';
import type { SlotKey, SlotsReport } from '../../src/slots/types.js';
import { frameRateNote } from '../../src/workflows/device-info.js';
import type { DeviceState, SlotState, WorkflowContext } from '../../src/workflows/types.js';
import { emulatorDir } from '../emulator/harness.js';
import { reportFor } from './write-fixtures.js';

const legacy = getProfile('legacy-auth');
const BANK = 0x10000;
const READ_PATCH =
  'this bank holds Preserve’s temporary read patch (from a run that stopped before its step 04)';

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/* ---- a synthetic stock image Preserve's patch builder takes (families.test.ts's 8 Hz 1.3.0.8 shapes) ---- */

const LADDER_AT = 0x3000;
const WIDEN_2014_AT = LADDER_AT - 0x4a;
const VERSION_WORD_1308 = 0x0800_0301;

/** A 1.3.0.8 8 Hz stock image: a random fill, the ladder and the widen shape, the header, word sum 0. */
function syntheticStock(seed = 0x2468ace1): Uint8Array {
  const bytes = new Uint8Array(0x4000);
  let state = seed;
  for (let i = 0; i < bytes.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    bytes[i] = state & 0xff;
  }
  bytes.set(hexToBytes('00000614000005140000021400000014'), LADDER_AT);
  bytes.set(hexToBytes('4ff480336360e360'), WIDEN_2014_AT);
  const dv = new DataView(bytes.buffer);
  dv.setUint32(0x200, IMAGE_MAGIC, true);
  dv.setUint32(LENGTH_OFFSET, bytes.length, true);
  dv.setUint32(0x20c, VERSION_WORD_1308, true);
  dv.setUint32(REBALANCE_WORD_OFFSET, 0, true);
  dv.setUint32(0x3ff0, 0, true);
  dv.setUint32(0x3ff0, (0 - wordSum(bytes)) >>> 0, true);
  return bytes;
}

/** A plain image no patch builder takes: the magic, its length, a sum of 0. */
function otherImage(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  let s = seed >>> 0;
  for (let i = 0; i < length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out[i] = s >>> 24;
  }
  const dv = new DataView(out.buffer);
  dv.setUint32(0x200, IMAGE_MAGIC, true);
  dv.setUint32(LENGTH_OFFSET, length, true);
  dv.setUint32(0x238, 0, true);
  dv.setUint32(0x238, (0 - wordSum32(out, length)) >>> 0, true);
  return out;
}

/* ---- a camera on the 2014 plaintext chain with the banks given ---- */

function slotWith(key: SlotKey, image: Uint8Array | null): SlotState {
  const raw = new Uint8Array(BANK).fill(0xff);
  if (image !== null) raw.set(image, 0);
  return {
    key,
    name: `slot ${key}`,
    subcmd: null,
    address: 0,
    present: image !== null,
    reason: image === null ? 'no image header (magic 0xffffffff)' : null,
    blank: image === null,
    unread: false,
    header: null,
    raw,
    plain: image,
    sha256: image === null ? null : sha256(image),
    plainSha256: null,
    keyName: null,
    bootable: image !== null,
    bootability: image === null ? 'not-bootable' : 'bootable',
  } as unknown as SlotState;
}

/** The camera with banks A, B and R as given; it boots `booted` (the owner's: slot A, the patched bank). */
function cameraWith(
  version: string,
  banks: {
    readonly a: Uint8Array | null;
    readonly b: Uint8Array | null;
    readonly r: Uint8Array | null;
  },
  booted: SlotKey = 'a',
): SlotsReport {
  const slots = (['a', 'b', 'r'] as const).map((key) => slotWith(key, banks[key]));
  const state = {
    version,
    serial: 'READPATCH',
    cfg0: 0,
    profile: legacy,
    slots,
    byKey: new Map(slots.map((bank) => [bank.key, bank])),
    boot: { booted, target: booted },
    plainChain: true,
    keyTable: null,
    keyWhiteningK: legacy.cipher.whiteningK,
    storeKey: { name: 'Key B', key: null, programmed: false },
    deviceKeySlot: null,
    bankWriteRefusals: [],
    bankVerdicts: null,
  } as unknown as DeviceState;
  return reportFor(state, buildSlotPlan(legacy, version));
}

/** A context whose device must never be touched: any use is a test failure. */
function untouchableContext(): WorkflowContext {
  const device = new Proxy(
    {},
    {
      get(_target, property) {
        throw new Error(`the device was touched (${String(property)}) by a refused patch`);
      },
    },
  );
  return {
    device,
    profile: legacy,
    detection: null,
    reporter: {} as never,
    signal: new AbortController().signal,
  } as unknown as WorkflowContext;
}

const options = { acknowledgeRisk: true, saveBackup: () => Promise.resolve(true) };

describe('a bank that holds Preserve’s temporary read patch — the frame-rate plan says so (synthetic)', () => {
  const stock = syntheticStock();
  const patched = buildV1Patch(stock).patched;

  it('names the patch, the stock firmware under it, and the bank that holds that stock image', () => {
    const report = cameraWith('1.3.0.8', { a: patched, b: null, r: stock });
    const plan = fpsPlanOfBank(report, 'a');
    expect(plan.status).toBe('refused');
    if (plan.status !== 'refused') return;
    expect(plan.reason).toBe(READ_PATCH);
    expect(plan.reasonMessage?.code).toBe('fps.plan.readPatch');
    expect(plan.readPatch).toEqual({ stockVersion: '1.3.0.8', copyFrom: 'r' });
    /* The stock bank itself is no read patch: its own reason, unchanged. */
    const r = fpsPlanOfBank(report, 'r');
    expect(r.status === 'refused' ? r.readPatch : 'offer').toBeUndefined();
  });

  it('names no bank to copy from when none holds the stock image (another image, or empty)', () => {
    for (const r of [otherImage(0x4000, 7), syntheticStock(0x1357), null]) {
      const plan = fpsPlanOfBank(cameraWith('1.3.0.8', { a: patched, b: null, r }), 'a');
      expect(plan.status === 'refused' ? plan.readPatch : null).toEqual({
        stockVersion: '1.3.0.8',
        copyFrom: null,
      });
    }
  });

  it('takes the first bank, A, B then R, that holds the stock image; any bank may hold the patch', () => {
    expect(readPatchHeldBy(cameraWith('1.3.0.8', { a: patched, b: stock, r: stock }), 'a')).toEqual(
      {
        stockVersion: '1.3.0.8',
        copyFrom: 'b',
      },
    );
    expect(readPatchHeldBy(cameraWith('1.3.0.8', { a: stock, b: null, r: patched }), 'r')).toEqual({
      stockVersion: '1.3.0.8',
      copyFrom: 'a',
    });
    expect(
      readPatchHeldBy(cameraWith('1.3.0.8', { a: stock, b: null, r: patched }), 'a'),
    ).toBeNull();
  });

  it('finds the patch in a decrypted bank longer than its image (the bank’s tail after it)', () => {
    const bank = new Uint8Array(BANK).fill(0xff);
    bank.set(patched, 0);
    const report = cameraWith('1.3.0.8', { a: bank, b: null, r: stock });
    expect(readPatchHeldBy(report, 'a')).toEqual({ stockVersion: '1.3.0.8', copyFrom: 'r' });
  });

  it('refuses the patch of that bank with the same reason, before the device is touched', async () => {
    const report = cameraWith('1.3.0.8', { a: patched, b: null, r: stock });
    await expect(patchBankFps(untouchableContext(), report, 'a', options)).rejects.toThrow(
      `${READ_PATCH}.`,
    );
  });

  it('"Make N FPS in every bank" leaves the bank as it is, with the same reason', async () => {
    const report = cameraWith('1.3.0.8', { a: patched, b: null, r: stock });
    const plan = fpsEveryBankPlan(report);
    expect(plan.order).not.toContain('a');
    const a = plan.others.find((other) => other.key === 'a');
    expect(a?.plan.status === 'refused' ? a.plan.readPatch?.copyFrom : null).toBe('r');
    await expect(patchEveryBankFps(untouchableContext(), report, options)).rejects.toThrow(
      `Slot A: ${READ_PATCH}`,
    );
  });

  it('the Info tab’s bank line names the patch; a stock image and an unknown one stay unnamed', () => {
    expect(frameRateNote(patched)).toBe(
      ', Preserve’s temporary read patch (from a run that stopped before its step 04)',
    );
    expect(frameRateNote(stock)).toBe('');
    expect(frameRateNote(otherImage(0x4000, 9))).toBe('');
  });
});

/* ---- the owner's camera, from the corpus ---- */

const EMU = emulatorDir();
const STOCK_1300 =
  EMU === null
    ? null
    : path.join(
        EMU,
        'data',
        'corpus',
        'compact',
        '2014.10.21-14.58.29-1.3.0.0',
        'no-serial',
        'subi_lpc43xx_lpcopen_1.3.0.0_-_compact_oct_21_2014_14-58-29_99.28_gabiz_ro_firmware.bin',
      );
const HAS_1300 = STOCK_1300 !== null && existsSync(STOCK_1300);

describe('the owner’s Compact 1.3.0.0 (2014 plain chain): slot A patched, slot B erased, recovery R stock', () => {
  it.skipIf(!HAS_1300)(
    'slot A (8473b5e4) says it holds the read patch over the 862717a8 stock image R holds; R alone is patched for the frame rate',
    () => {
      const stock = new Uint8Array(readFileSync(STOCK_1300 ?? '/'));
      expect(sha256(stock).slice(0, 8)).toBe('862717a8');
      const patched = buildV1Patch(stock).patched;
      expect(sha256(patched).slice(0, 8)).toBe('8473b5e4');
      const report = cameraWith('1.3.0.0', { a: patched, b: null, r: stock });

      const a = fpsPlanOfBank(report, 'a');
      expect(a.status).toBe('refused');
      if (a.status !== 'refused') return;
      /* Before 42.115 this bank said its image is not in the frame-rate patch table. */
      expect(a.reason).toBe(READ_PATCH);
      expect(a.readPatch).toEqual({ stockVersion: '1.3.0.0', copyFrom: 'r' });

      const r = fpsPlanOfBank(report, 'r');
      expect(r.status === 'offer' ? [r.patch.id, r.fromHz, r.toHz] : r.status).toEqual([
        'compact_32k-1.3.0.0-to32',
        8,
        32,
      ]);

      const every = fpsEveryBankPlan(report);
      expect(every.order).toEqual(['r']);
      expect(every.others.map((other) => other.key)).toEqual(['a', 'b']);
      expect(frameRateNote(patched)).toContain('Preserve’s temporary read patch');
    },
  );
});
