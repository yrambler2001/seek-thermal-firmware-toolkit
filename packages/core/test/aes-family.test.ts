/**
 * The 3.x / AES family (src/profiles/aes.ts): the entropy rule, the order of the decision, and what the
 * Info read, the dump and the slots read do with it. Every byte here is SYNTHESIZED (a seeded xorshift32
 * stands in for ciphertext, a skewed draw for code, 0xFF for the erased tail): no real dump, bootloader
 * or serial is in this file.
 */

import { describe, expect, it } from 'vitest';
import {
  AES_ENTROPY_BYTES,
  AES_ENTROPY_THRESHOLD,
  AES_TAB,
  bootloaderEntropy,
  shannonEntropy,
  threeXFamilyOf,
} from '../src/profiles/aes.js';
import { modern4x, FLASH_SIZE, SLOT_A_BASE, SLOT_B_BASE } from '../src/profiles/modern-4x.js';
import { SeekDevice } from '../src/protocol/client.js';
import type { Reporter } from '../src/events.js';
import { buildSlotPlan } from '../src/slots/capability.js';
import { inspectSlots } from '../src/slots/inspect.js';
import { readDeviceInfo } from '../src/workflows/device-info.js';
import { runDump } from '../src/workflows/dump.js';
import type { WorkflowContext } from '../src/workflows/types.js';
import { fakeCamera, type FakeCamera, type StallPoint } from './fake-transport.js';

/* ---- synthesized bytes ---------------------------------------------------- */

/** xorshift32 bytes: as flat as ciphertext over 8 KiB (about 7.98 bits per byte). */
function randomBytes(length: number, seed = 0x2468ace1): Uint8Array {
  const out = new Uint8Array(length);
  let x = seed >>> 0;
  for (let i = 0; i < length; i++) {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    out[i] = x & 0xff;
  }
  return out;
}

/** Bytes skewed toward small values, as code and tables are: well under the threshold. */
function codeLikeBytes(length: number, seed = 0x13579bdf): Uint8Array {
  const flat = randomBytes(length, seed);
  return flat.map((byte) => Math.floor((byte / 256) ** 3 * 256));
}

/** A whole 4 MiB part: `head` at the bootloader block, the rest 0xFF. */
function flashWith(head: Uint8Array): Uint8Array {
  const flash = new Uint8Array(FLASH_SIZE).fill(0xff);
  flash.set(head, 0);
  return flash;
}

/** The AES part's bootloader block as measured: 8 KiB of ciphertext, then 0xFF. */
const AES_HEAD = randomBytes(AES_ENTROPY_BYTES);

/* ---- a fake camera on the modern map -------------------------------------- */

function buildBlock(version: string): Uint8Array {
  const out = new Uint8Array(36);
  out.set(
    version.split('.').map((n) => Number.parseInt(n, 10)),
    0,
  );
  out.set(new TextEncoder().encode('Jan  1 2026 00:00:00'), 4);
  return out;
}

function cameraOf(
  version: string,
  flash: Uint8Array,
  stallAt: readonly StallPoint[] = [],
): FakeCamera {
  return fakeCamera({
    flash,
    windows: modern4x
      .windowMap()
      .map((entry) => ({
        subcmd: entry.subcmd,
        offset: entry.address - modern4x.memory.flashBase,
      })),
    fwInfo: new Map([[0, buildBlock(version)]]),
    ...(stallAt.length > 0 ? { stallAt } : {}),
  });
}

interface Logged {
  readonly reporter: Reporter;
  readonly lines: string[];
}

function logged(): Logged {
  const lines: string[] = [];
  return {
    lines,
    reporter: {
      log: (message: string) => {
        lines.push(message);
      },
      progress: () => undefined,
      artifact: () => undefined,
    },
  };
}

async function contextOf(camera: FakeCamera, reporter: Reporter): Promise<WorkflowContext> {
  await camera.open();
  return {
    device: new SeekDevice(camera, { reporter }),
    profile: modern4x,
    detection: null,
    reporter,
  };
}

/** The window addresses the camera was asked to arm, by its BeginFirmwareUpgrade history. */
function armedAddresses(camera: FakeCamera): number[] {
  const addresses = new Map(modern4x.windowMap().map((entry) => [entry.subcmd, entry.address]));
  return camera.arms.map((subcmd) => addresses.get(subcmd) ?? -1);
}

/* ---- the entropy rule ---------------------------------------------------- */

describe('shannonEntropy and bootloaderEntropy', () => {
  it('puts 8 KiB of seeded pseudo-random bytes above 7.90, as the AES parts measure', () => {
    const bits = shannonEntropy(AES_HEAD);
    expect(bits).toBeGreaterThan(AES_ENTROPY_THRESHOLD);
    expect(bits).toBeLessThanOrEqual(8);
  });

  it('puts code-like bytes and an erased block below it', () => {
    expect(shannonEntropy(codeLikeBytes(AES_ENTROPY_BYTES))).toBeLessThan(AES_ENTROPY_THRESHOLD);
    expect(shannonEntropy(codeLikeBytes(AES_ENTROPY_BYTES))).toBeGreaterThan(5);
    expect(shannonEntropy(new Uint8Array(AES_ENTROPY_BYTES).fill(0xff))).toBe(0);
    expect(shannonEntropy(new Uint8Array(0))).toBe(0);
  });

  it('measures the first 8 KiB only: the 0xFF tail dilutes 16 and 64 KiB below the threshold', () => {
    const block16 = flashWith(AES_HEAD).subarray(0, 0x4000);
    const block64 = flashWith(AES_HEAD).subarray(0, 0x10000);
    expect(shannonEntropy(block16)).toBeLessThan(AES_ENTROPY_THRESHOLD);
    expect(shannonEntropy(block64)).toBeLessThan(AES_ENTROPY_THRESHOLD);
    expect(bootloaderEntropy(block16)).toBeGreaterThan(AES_ENTROPY_THRESHOLD);
    expect(bootloaderEntropy(block64)).toBeCloseTo(shannonEntropy(AES_HEAD), 10);
  });

  it('says nothing about a read shorter than 8 KiB', () => {
    expect(bootloaderEntropy(AES_HEAD.subarray(0, AES_ENTROPY_BYTES - 1))).toBeNull();
    expect(bootloaderEntropy(null)).toBeNull();
    expect(bootloaderEntropy(undefined)).toBeNull();
  });
});

/* ---- the order of the decision ------------------------------------------- */

describe('threeXFamilyOf', () => {
  const aes = shannonEntropy(AES_HEAD);
  const code = shannonEntropy(codeLikeBytes(AES_ENTROPY_BYTES));

  it('is AES above the threshold, whatever the version says', () => {
    for (const firmwareVersion of ['3.8.1.24', '3.10.1.25', '4.8.2.1', undefined]) {
      const found = threeXFamilyOf({
        ...(firmwareVersion === undefined ? {} : { firmwareVersion }),
        bootloaderEntropy: aes,
      });
      expect(found?.kind).toBe('aes');
      expect(found?.name).toBe('AES');
      expect(found?.reason).toContain('first 8 KiB of the bootloader block');
    }
  });

  it('is "3.x, unencrypted bootloader" for a 3.x version at or below the threshold', () => {
    const found = threeXFamilyOf({ firmwareVersion: '3.10.1.25', bootloaderEntropy: code });
    expect(found?.kind).toBe('plain-3x');
    expect(found?.name).toBe('3.x, unencrypted bootloader');
    /* The threshold itself is not "above". */
    expect(
      threeXFamilyOf({ firmwareVersion: '3.8.1.24', bootloaderEntropy: AES_ENTROPY_THRESHOLD })
        ?.kind,
    ).toBe('plain-3x');
  });

  it('comes from the version only when a 3.x bootloader block was not read', () => {
    const found = threeXFamilyOf({ firmwareVersion: '3.8.1.24' });
    expect(found?.kind).toBe('unread-3x');
    expect(found?.entropy).toBeNull();
    expect(found?.reason).toContain('comes from the version only');
    /* A dump's image version counts like the camera's. */
    expect(threeXFamilyOf({ imageVersions: ['3.8.1.24'] })?.kind).toBe('unread-3x');
  });

  it('leaves every other camera to its profile', () => {
    for (const firmwareVersion of ['0.9.0.6', '1.3.0.8', '2.27.1.33', '4.8.2.1', '42.32.3.10']) {
      expect(threeXFamilyOf({ firmwareVersion })).toBeNull();
      expect(threeXFamilyOf({ firmwareVersion, bootloaderEntropy: code })).toBeNull();
    }
    expect(threeXFamilyOf({})).toBeNull();
  });
});

/* ---- the surfaces -------------------------------------------------------- */

describe('the Info read on a 3.x / AES camera', () => {
  it('stops after the bootloader block: family AES, no slot, key table or "no bank" line', async () => {
    const camera = cameraOf('3.8.1.24', flashWith(AES_HEAD));
    const log = logged();
    const state = await readDeviceInfo(await contextOf(camera, log.reporter), { chunk: 4096 });

    expect(state.threeX?.kind).toBe('aes');
    expect(state.version).toBe('3.8.1.24');
    expect(state.evidence.bootloaderEntropy).toBeGreaterThan(AES_ENTROPY_THRESHOLD);
    expect(state.slots).toEqual([]);
    expect(state.keyTable).toBeNull();
    expect(state.activeSlotWord).toBeNull();
    expect(state.bankWriteRefusals).toEqual([]);
    const text = log.lines.join('\n');
    expect(text).toContain('firmware family: AES');
    expect(text).toContain(AES_TAB);
    expect(text).not.toMatch(
      /no bank can be written|key table —|could not confirm|no image header/,
    );
    /* No slot window was armed. */
    const armed = armedAddresses(camera);
    expect(armed).toContain(modern4x.memory.flashBase);
    expect(armed).not.toContain(SLOT_A_BASE);
    expect(armed).not.toContain(SLOT_B_BASE);
  });

  it('names a 3.x camera with a plaintext bootloader "3.x, unencrypted bootloader"', async () => {
    const camera = cameraOf('3.10.1.25', flashWith(codeLikeBytes(0x8000)));
    const state = await readDeviceInfo(await contextOf(camera, logged().reporter), {
      chunk: 4096,
    });
    expect(state.threeX?.kind).toBe('plain-3x');
    expect(state.slots).toEqual([]);
  });

  it('falls back to the version when the bootloader block does not read', async () => {
    const camera = cameraOf('3.8.1.24', flashWith(AES_HEAD), [{ subcmd: 2, offset: 0 }]);
    const state = await readDeviceInfo(await contextOf(camera, logged().reporter), {
      chunk: 4096,
    });
    expect(state.threeX?.kind).toBe('unread-3x');
    expect(state.slots).toEqual([]);
  });

  it('is AES on a 4.x version too when the bootloader block is ciphertext', async () => {
    const camera = cameraOf('4.8.2.1', flashWith(AES_HEAD));
    const state = await readDeviceInfo(await contextOf(camera, logged().reporter), {
      chunk: 4096,
    });
    expect(state.threeX?.kind).toBe('aes');
  });

  it('leaves a 4.x camera with a code-like bootloader to the modern checks', async () => {
    const camera = cameraOf('4.8.2.1', flashWith(codeLikeBytes(0x8000)));
    const state = await readDeviceInfo(await contextOf(camera, logged().reporter), {
      chunk: 4096,
    });
    expect(state.threeX ?? null).toBeNull();
    expect(state.slots.map((slot) => slot.key)).toEqual(['a', 'b', 'r']);
  });
});

describe('the dump of a 3.x / AES camera', () => {
  it('saves the whole 4 MiB as read and does not decrypt it', async () => {
    const flash = flashWith(AES_HEAD);
    const camera = cameraOf('3.8.1.24', flash);
    const log = logged();
    const result = await runDump(await contextOf(camera, log.reporter), { chunk: 4096 });

    expect(result.threeX?.kind).toBe('aes');
    expect(result.combined.subarray(0, AES_ENTROPY_BYTES)).toEqual(AES_HEAD);
    expect(result.windowsRead).toBe(result.windowsExpected);
    expect(JSON.stringify(result.manifest.decryption)).toContain(AES_TAB);
    expect(result.artifacts.some((artifact) => /decrypted/i.test(artifact.name))).toBe(false);
    expect(log.lines.join('\n')).toContain('not decrypted');
  });

  it('leaves a 4.x dump with a code-like bootloader alone', async () => {
    const camera = cameraOf('4.8.2.1', flashWith(codeLikeBytes(0x8000)));
    const result = await runDump(await contextOf(camera, logged().reporter), {
      chunk: 4096,
      decrypt: false,
    });
    expect(result.threeX).toBeNull();
  });
});

describe('the slots read of a 3.x / AES camera', () => {
  it('refuses a 3.x build from its version, before anything is read', async () => {
    const plan = buildSlotPlan(modern4x, '3.8.1.24');
    expect(plan.supportedBuild.supported).toBe(false);
    if (!plan.supportedBuild.supported) expect(plan.supportedBuild.reason).toContain(AES_TAB);

    const camera = cameraOf('3.8.1.24', flashWith(AES_HEAD));
    const ctx = await contextOf(camera, logged().reporter);
    await expect(inspectSlots(ctx)).rejects.toThrow(AES_TAB);
    expect(armedAddresses(camera)).toEqual([]);
  });

  it('refuses an AES camera whose version is not 3.x once the read names the family', async () => {
    const camera = cameraOf('4.8.2.1', flashWith(AES_HEAD));
    const ctx = await contextOf(camera, logged().reporter);
    await expect(inspectSlots(ctx)).rejects.toThrow(/the firmware family is AES/);
    expect(armedAddresses(camera)).not.toContain(SLOT_A_BASE);
  });
});
