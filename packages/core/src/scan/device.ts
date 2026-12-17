/* ==================================================================== *
 * The Seek Scan <-> Mosaic conversion: the camera half. Shared by the page's
 * "Seek Scan" tab and `seek-fw scan`.
 *
 * READ. The version first (nothing else goes out to a build this file does not
 * know), then the factory block through BeginFirmwareUpgrade data type 1, read
 * TWICE: the two reads must agree byte for byte, because the block read is the
 * source of the write and of the backup.
 *
 * WRITE. Data type 1 arms 0x14020000 with a 64 KiB staging window; the whole
 * block is staged in 64-byte chunks (`stageAndCommit`, the slot writer's own
 * loop), and CompleteMemoryUpgrade with the byte sum erases the block and
 * programs it, plaintext, inside that one transfer. The whole 64 KiB is sent,
 * not only the used head: the erase clears all of it, so sending every byte
 * read is what keeps the block's tail exactly as it was, whatever it holds.
 * Nothing is erased before the commit, so a failure while staging changes
 * nothing; a power cut DURING the commit can leave the block erased, which is
 * why the caller saves the backup before this runs.
 *
 * Right before staging, the block is read again and must still equal the one
 * the caller planned from (and backed up). After the commit it is read back and
 * compared byte for byte; a mismatch is returned, loudly, never swallowed.
 *
 * NOT SENT: ResetDevice. The firmware copies only the first 100 bytes of this
 * block at boot (unchanged by a conversion) and the host software reads the
 * block itself, so the camera needs a replug, which the caller asks for.
 * ==================================================================== */

import { errorMessage, SeekError } from '../errors.js';
import type { Reporter } from '../events.js';
import type { SeekDevice } from '../protocol/client.js';
import type { WindowEntry } from '../profiles/types.js';
import { stageAndCommit } from '../slots/write-commit.js';
import { readRunningFirmware } from '../workflows/capability.js';
import {
  FACTORY_BLOCK_ADDRESS,
  FACTORY_BLOCK_BYTES,
  FACTORY_BLOCK_SELECTOR,
  SCAN_MOSAIC_VERSIONS,
  byteSum16,
  checkFactoryBlock,
  diffBlocks,
  type FactoryBlockCheck,
} from './factory-block.js';

export interface ScanContext {
  readonly device: SeekDevice;
  readonly reporter: Reporter;
  readonly signal?: AbortSignal;
}

/** The window the block is read and written through. */
export const FACTORY_BLOCK_WINDOW: WindowEntry = Object.freeze({
  subcmd: FACTORY_BLOCK_SELECTOR,
  address: FACTORY_BLOCK_ADDRESS,
  note: 'factory block',
});

export interface FactoryReading {
  readonly version: string;
  readonly block: Uint8Array;
  readonly check: FactoryBlockCheck;
  /** The serial the camera reports over USB (its RAM copy), or null. */
  readonly reportedSerial: string | null;
}

/** Refused before anything but the version was read. */
function versionRefusal(version: string | null): SeekError {
  const said = version ?? 'no version';
  return new SeekError(
    'flash/refused',
    `this camera runs ${said}; the Seek Scan conversion knows the factory-block write of ` +
      `${SCAN_MOSAIC_VERSIONS.join(', ')} only, so nothing was read but the version`,
    { detail: { version } },
  );
}

async function readBlockOnce(ctx: ScanContext): Promise<Uint8Array> {
  const got = await ctx.device.readWindow(FACTORY_BLOCK_WINDOW);
  if (got.data.length !== FACTORY_BLOCK_BYTES) {
    throw new SeekError(
      'device/window',
      `the factory block read stopped at ${String(got.data.length)} of ${String(FACTORY_BLOCK_BYTES)} B` +
        (got.stopReason === null ? '' : ` (${got.stopReason})`) +
        '; nothing was written',
    );
  }
  return got.data;
}

/** The version, the block (read twice, the reads equal) and the four fields. Writes nothing. */
export async function readFactoryBlock(ctx: ScanContext): Promise<FactoryReading> {
  const { device, reporter } = ctx;
  if (!device.transport.isOpen) await device.transport.open();
  const running = await readRunningFirmware(device);
  if (running.version === null || !SCAN_MOSAIC_VERSIONS.includes(running.version)) {
    throw versionRefusal(running.version);
  }
  reporter.log(`firmware ${running.version}`, 'ok');
  reporter.log('reading the factory block at 0x14020000 (twice)', 'detail');
  const first = await readBlockOnce(ctx);
  const second = await readBlockOnce(ctx);
  const differ = diffBlocks(first, second).length;
  if (differ !== 0) {
    throw new SeekError(
      'device/window',
      `two reads of the factory block differ in ${String(differ)} byte(s), so neither is trusted; ` +
        'nothing was written. Replug the camera and read again',
      { detail: { differ } },
    );
  }
  const reportedSerial = await device.readSerial();
  const check = checkFactoryBlock(first);
  reporter.log(`factory block read: ${check.state}`, 'ok');
  return { version: running.version, block: first, check, reportedSerial };
}

export interface FactoryWriteResult {
  /** True when the read-back equals the written block byte for byte. */
  readonly verified: boolean;
  /** Bytes that differ between the block written and the block read back. */
  readonly mismatches: number;
  readonly firstMismatch: number | null;
  /** The block as read back after the commit, or null when the read-back failed. */
  readonly readBack: Uint8Array | null;
  /** Why the read-back could not be made, when it could not. */
  readonly readBackError: string | null;
}

/**
 * Writes `intended` to the factory block, which must still hold `expected` (the block the caller
 * read, planned from and saved). Throws, with nothing written, when the block changed or staging
 * failed; throws the commit's own error (`commitRefusal`: it says what the status proves) when the
 * commit fails. Otherwise reads the block back and says whether it matches.
 */
export async function writeFactoryBlock(
  ctx: ScanContext,
  expected: Uint8Array,
  intended: Uint8Array,
): Promise<FactoryWriteResult> {
  const { device, reporter } = ctx;
  if (expected.length !== FACTORY_BLOCK_BYTES || intended.length !== FACTORY_BLOCK_BYTES) {
    throw new SeekError(
      'flash/refused',
      'the factory block write takes exactly 64 KiB; nothing was written',
    );
  }
  if (!device.transport.isOpen) await device.transport.open();
  const running = await readRunningFirmware(device);
  if (running.version === null || !SCAN_MOSAIC_VERSIONS.includes(running.version)) {
    throw versionRefusal(running.version);
  }
  const now = await readBlockOnce(ctx);
  const drift = diffBlocks(expected, now).length;
  if (drift !== 0) {
    throw new SeekError(
      'flash/refused',
      `the factory block differs from the one read before in ${String(drift)} byte(s); ` +
        'nothing was written. Read the camera again',
      { detail: { drift } },
    );
  }
  const sum = byteSum16(intended);
  reporter.log(
    `writing the factory block: ${String(diffBlocks(expected, intended).length)} byte(s) change, ` +
      `the whole 64 KiB is sent (sum 0x${sum.toString(16).toUpperCase().padStart(4, '0')})`,
    'warn',
  );
  await stageAndCommit(ctx, { name: 'the factory block' }, FACTORY_BLOCK_WINDOW, intended, sum);

  let readBack: Uint8Array | null = null;
  let readBackError: string | null = null;
  try {
    readBack = await readBlockOnce(ctx);
  } catch (error) {
    readBackError = errorMessage(error);
  }
  if (readBack === null) {
    reporter.log(`the read-back failed: ${readBackError ?? ''}`, 'error');
    return { verified: false, mismatches: -1, firstMismatch: null, readBack, readBackError };
  }
  const mismatch = diffBlocks(intended, readBack);
  const verified = mismatch.length === 0;
  reporter.log(
    verified
      ? 'read back: the factory block equals the block written, byte for byte'
      : `READ-BACK MISMATCH: ${String(mismatch.length)} byte(s) differ from the block written`,
    verified ? 'ok' : 'error',
  );
  return {
    verified,
    mismatches: mismatch.length,
    firstMismatch: mismatch[0]?.offset ?? null,
    readBack,
    readBackError,
  };
}
