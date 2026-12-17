/**
 * A synthesized Seek Scan factory block and a fake camera that serves it. No byte here comes from a
 * real camera: the header word is the one every block carries, the ids, serial and "calibration"
 * are made up, and the four model fields are the documented Scan values.
 */

import { FACTORY_BLOCK_BYTES, SCAN_MOSAIC_FIELDS, type CoreModel } from '../../src/scan/index.js';
import { fakeCamera, type FakeCamera, type FakeCameraOptions } from '../fake-transport.js';

export const TEST_SERIAL = 'TEST0SCAN001';
/** Where the block sits in the fake camera's flash (flash 0x14020000). */
export const BLOCK_OFFSET = 0x20000;

export function syntheticFactoryBlock(model: CoreModel = 'scan', serial = TEST_SERIAL): Uint8Array {
  const block = new Uint8Array(FACTORY_BLOCK_BYTES).fill(0xff);
  block.fill(0, 0, 0x1400);
  block.set([0x00, 0x00, 0x31, 0xf7], 0);
  block.set([0x11, 0x00, 0x22, 0x00, 0x33, 0x00, 0x44, 0x00, 0x55, 0x00, 0x66, 0x00], 0x04);
  for (let i = 0; i < serial.length; i++) block[0x10 + i] = serial.charCodeAt(i);
  /* stand-ins for the per-camera data the conversion must not touch */
  for (let i = 0x50; i < 0xa8; i++) block[i] = (i * 37 + 11) & 0xff;
  block.set([0x9a, 0x99, 0x99, 0x3f, 0x00, 0x00, 0xf0, 0x41], 0x420);
  for (let i = 0x853; i < 0x880; i++) block[i] = 0x30 + (i % 10);
  block.set([0xce, 0x00, 0x9c, 0x00], 0x1318);
  for (const spec of SCAN_MOSAIC_FIELDS) block.set(spec[model], spec.offset);
  return block;
}

/** GetFirmwareInfo selector 0: four version bytes, then a date string. */
export function versionBlock(version: readonly number[]): Uint8Array {
  const out = new Uint8Array(36);
  out.set(version, 0);
  const date = 'Jan  1 2020 00:00:00';
  for (let i = 0; i < date.length; i++) out[4 + i] = date.charCodeAt(i);
  return out;
}

/** The RAM device-id block (SetRamDataFeatures case 0): the block's first 124 bytes. */
export function ramIdOf(block: Uint8Array): Uint8Array {
  const ram = new Uint8Array(248);
  ram.set(block.subarray(0, 124));
  return ram;
}

/** A fake 3.8.1.24 camera whose selector 1 serves `block` at 0x14020000 and commits to it. */
export function scanCamera(
  block: Uint8Array,
  options: Omit<FakeCameraOptions, 'flash' | 'windows'> & {
    readonly version?: readonly number[];
  } = {},
): FakeCamera {
  const flash = new Uint8Array(BLOCK_OFFSET + FACTORY_BLOCK_BYTES).fill(0xff);
  flash.set(block, BLOCK_OFFSET);
  const { version, ...rest } = options;
  return fakeCamera({
    fwInfo: new Map([[0, versionBlock(version ?? [3, 8, 1, 24])]]),
    ramData: ramIdOf(block),
    ...rest,
    flash,
    windows: [{ subcmd: 1, offset: BLOCK_OFFSET }],
  });
}

export function blockOf(camera: FakeCamera): Uint8Array {
  return camera.flash.slice(BLOCK_OFFSET, BLOCK_OFFSET + FACTORY_BLOCK_BYTES);
}
