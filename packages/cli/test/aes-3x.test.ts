/**
 * The CLI on a 3.x / AES camera (core profiles/aes.ts): `info` prints the family and the AES tab's two
 * links, `slots` refuses at once with the links, and `dump` saves the plain 4 MiB dump without decrypting
 * it. The camera is a fake whose bootloader block is SYNTHESIZED (seeded pseudo-random bytes): no real dump,
 * bootloader or serial is here.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AES_TOOLKIT_LINKS, FLASH_SIZE, modern4x } from '@seek-fw/core';
import { fakeCamera } from '../../core/test/fake-transport.js';
import { run } from '../src/cli.js';
import { EXIT_FAILED, EXIT_OK } from '../src/errors.js';
import { FLASH_BASE, fixedBackend, tempDir, testIo } from './helpers.js';

let dir = '';
let cleanup: () => Promise<void> = (): Promise<void> => Promise.resolve();

beforeEach(async () => {
  const temp = await tempDir();
  dir = temp.path;
  cleanup = temp.cleanup;
});
afterEach(async () => {
  await cleanup();
});

function signal(): AbortSignal {
  return new AbortController().signal;
}

/** 8 KiB of xorshift32 bytes at the bootloader block (as flat as ciphertext), then 0xFF. */
function aesFlash(): Uint8Array {
  const flash = new Uint8Array(FLASH_SIZE).fill(0xff);
  let x = 0x2468ace1;
  for (let i = 0; i < 0x2000; i++) {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    flash[i] = x & 0xff;
  }
  return flash;
}

function aesCamera(version: readonly number[]): ReturnType<typeof fakeCamera> {
  const block = new Uint8Array(36);
  block.set(version, 0);
  block.set(new TextEncoder().encode('Jan  1 2026 00:00:00'), 4);
  return fakeCamera({
    flash: aesFlash(),
    windows: modern4x
      .windowMap()
      .map((entry) => ({ subcmd: entry.subcmd, offset: entry.address - FLASH_BASE })),
    fwInfo: new Map([[0, block]]),
  });
}

describe('seek-fw info on a 3.x / AES camera', () => {
  it('prints the family AES and the two links, and no slot, key or "no bank" line', async () => {
    const { io, stdout } = testIo({ backend: fixedBackend([aesCamera([3, 8, 1, 24])]) });
    expect(await run(['info'], io, signal())).toBe(EXIT_OK);
    const text = stdout.text;
    expect(text).toMatch(/family +AES/);
    expect(text).toContain(AES_TOOLKIT_LINKS.github);
    expect(text).toContain(AES_TOOLKIT_LINKS.website);
    /* 3.8.1.24 is the Scan / Mosaic build: the Seek Scan tab applies too. */
    expect(text).toContain('`seek-fw scan`');
    expect(text).not.toMatch(/no bank can be written|could not confirm|no image header/);
    expect(text).not.toMatch(/^Slots$/m);
    expect(text).toContain('Dump & decrypt & patch 3.x AES');
  });

  it('carries the family in --json', async () => {
    const { io, stdout } = testIo({ backend: fixedBackend([aesCamera([3, 10, 1, 25])]) });
    expect(await run(['info', '--json'], io, signal())).toBe(EXIT_OK);
    const json = JSON.parse(stdout.text) as { threeX?: { kind?: string; family?: string } };
    expect(json.threeX?.kind).toBe('aes');
    expect(json.threeX?.family).toBe('AES');
    /* 3.10.1.25 is not the build the Seek Scan tab converts. */
    expect(stdout.text).not.toContain('`seek-fw scan`');
  });
});

describe('seek-fw slots on a 3.x camera', () => {
  it('refuses at once and prints the two links', async () => {
    const camera = aesCamera([3, 8, 1, 24]);
    const { io, stderr } = testIo({ backend: fixedBackend([camera]) });
    expect(await run(['slots', 'list'], io, signal())).toBe(EXIT_FAILED);
    expect(stderr.text).toContain('3.x build');
    expect(stderr.text).toContain(AES_TOOLKIT_LINKS.github);
    expect(stderr.text).toContain(AES_TOOLKIT_LINKS.website);
    /* Only the identify probe every command starts with (a plain and an authenticated arm of a
     * protected bank, then the open bank); the refusal comes from the version, before any bank read. */
    expect(camera.arms).toEqual([5, 5, 1]);
  });
});

describe('seek-fw dump on a 3.x / AES camera', () => {
  it('saves the plain dump, skips the decrypt and prints the two links', async () => {
    const { io, stdout } = testIo({ backend: fixedBackend([aesCamera([3, 8, 1, 24])]) });
    expect(await run(['dump', '--out', dir, '--chunk', '65536'], io, signal())).toBe(EXIT_OK);
    expect(stdout.text).toContain('firmware family AES: the dump is saved as read');
    expect(stdout.text).toContain(AES_TOOLKIT_LINKS.github);
    expect(stdout.text).toContain(AES_TOOLKIT_LINKS.website);
  });
});
