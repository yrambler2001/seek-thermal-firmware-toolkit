/**
 * `seek-fw scan` on the emulated Seek Scan 3.8.1.24 (FW-V1 emulator, the corpus's `seek_scan` full
 * dump): the real firmware's BeginFirmwareUpgrade type 1, SetFeaturedFirmwareData and
 * CompleteMemoryUpgrade erase and program the emulated flash at 0x14020000.
 *
 *   scan check                      Scan values
 *   scan to-mosaic --yes            written, read back equal; the backup is the block as booted
 *   scan check                      Mosaic values
 *   scan to-scan --yes              written, read back equal; its backup differs from the first
 *                                   in exactly the five model bytes
 *   scan restore <first backup>     "already holds exactly this file": the block is byte-identical
 *                                   to the one the camera booted with
 *
 * The Scan is not in the suites' corpus (NOT_OFFERED_FAMILIES in harness.ts), so the entry is looked
 * up here by family. Skipped without the emulator (SEEK_EMU_DIR, default ../FW-V1/emu).
 */

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { diffBlocks, type UsbBackend } from '@seek-fw/core';
import { RowEmulators, type Emulator } from '../../core/test/emulator/harness.js';
import {
  BOOT_TIMEOUT_MS,
  EMU_DIR,
  FILL_SCOPE,
  FILL_SEED,
  URB_TIMEOUT_MS,
  announceSkip,
} from '../../core/test/emulator/suite.js';
import { NodeUsbBackend, type BackendOptions } from '../src/backend.js';
import { run } from '../src/cli.js';
import { EXIT_OK } from '../src/errors.js';
import { testIo } from './helpers.js';
import { nodeUsbOverUsbIp, type NodeUsbOverUsbIp } from './node-usb-over-usbip.js';

const TIMEOUT_MS = Number(process.env.SEEK_EMU_SCAN_CLI_TIMEOUT_MS ?? '1800000');

function scanEntryId(dir: string): string | null {
  const manifest = JSON.parse(
    readFileSync(path.join(dir, 'data', 'corpus', 'MANIFEST.json'), 'utf8'),
  ) as { entries: { id: string; family: string; kind: string; version: string }[] };
  return (
    manifest.entries.find(
      (e) => e.family === 'seek_scan' && e.kind === 'full-dump' && e.version === '3.8.1.24',
    )?.id ?? null
  );
}

const ENTRY = EMU_DIR === null ? null : scanEntryId(EMU_DIR);
if (ENTRY === null) announceSkip('seek-fw scan on the emulated Seek Scan');

type Json = Record<string, unknown>;
interface CliRun {
  readonly code: number;
  readonly json: Json;
  readonly stderr: string;
}

const OUT = mkdtempSync(path.join(tmpdir(), 'seek-fw-scan-emu-'));

async function cli(argv: readonly string[], device: NodeUsbOverUsbIp): Promise<CliRun> {
  const backend = (options: BackendOptions): UsbBackend =>
    new NodeUsbBackend({
      ...options,
      enumerate: () => Promise.resolve([device]),
      clock: device.usbip.deadlineClock,
    });
  const { io, stdout, stderr } = testIo({ backend });
  const code = await run(['scan', ...argv, '--json'], io, new AbortController().signal);
  return { code, json: JSON.parse(stdout.text) as Json, stderr: stderr.text };
}

interface Sequence {
  check1: CliRun | null;
  toMosaic: CliRun | null;
  check2: CliRun | null;
  toScan: CliRun | null;
  restore: CliRun | null;
  resetsSent: number;
}

describe.skipIf(ENTRY === null)('seek-fw scan on the emulated Seek Scan 3.8.1.24', () => {
  const seq: Sequence = {
    check1: null,
    toMosaic: null,
    check2: null,
    toScan: null,
    restore: null,
    resetsSent: 0,
  };

  beforeAll(async () => {
    const row = new RowEmulators(ENTRY!);
    try {
      const emu: Emulator = await row.start(EMU_DIR!, {
        entryId: ENTRY!,
        fillSeed: FILL_SEED,
        fillScope: FILL_SCOPE,
        readyTimeoutMs: BOOT_TIMEOUT_MS,
      });
      await row.guard(emu, async () => {
        const device = await nodeUsbOverUsbIp(await emu.attach({ urbTimeoutMs: URB_TIMEOUT_MS }));
        seq.check1 = await cli(['check'], device);
        seq.toMosaic = await cli(['to-mosaic', '--yes', '--out', OUT], device);
        seq.check2 = await cli(['check'], device);
        seq.toScan = await cli(['to-scan', '--yes', '--out', OUT], device);
        const first = seq.toMosaic.json.backup;
        if (typeof first === 'string') {
          seq.restore = await cli(['restore', first, '--yes', '--out', OUT], device);
        }
        for (const [key, count] of Object.entries(emu.ledger.snapshot().requests)) {
          if (/\/0x59$/i.test(key)) seq.resetsSent += count.sent;
        }
      });
    } finally {
      await row.finish();
    }
  }, TIMEOUT_MS);

  afterAll(() => undefined);

  it('scan check: 3.8.1.24, all four fields Scan', () => {
    expect(seq.check1?.code, seq.check1?.stderr).toBe(EXIT_OK);
    expect(seq.check1?.json).toMatchObject({ version: '3.8.1.24', state: 'scan', written: false });
  });

  it('scan to-mosaic: written and read back equal; the backup is the block as it was', () => {
    expect(seq.toMosaic?.code, seq.toMosaic?.stderr).toBe(EXIT_OK);
    expect(seq.toMosaic?.json).toMatchObject({ written: true, verified: true, changes: 5 });
    expect(seq.check2?.json).toMatchObject({ state: 'mosaic' });
    expect((seq.check2?.json.fields as { current: string }[]).map((f) => f.current)).toEqual([
      '"3070"',
      '0x0800',
      '206',
      '156',
    ]);
  });

  it('scan to-scan: written and read back equal; the two backups differ in the five model bytes only', () => {
    expect(seq.toScan?.code, seq.toScan?.stderr).toBe(EXIT_OK);
    expect(seq.toScan?.json).toMatchObject({ written: true, verified: true, changes: 5 });
    const first = new Uint8Array(readFileSync(seq.toMosaic?.json.backup as string));
    const second = new Uint8Array(readFileSync(seq.toScan?.json.backup as string));
    expect(first.length).toBe(0x10000);
    expect(diffBlocks(first, second).map((c) => c.offset)).toEqual([
      0x0c05, 0x0c06, 0x131d, 0x1328, 0x132a,
    ]);
  });

  it('after the round trip the block is byte-identical to the one the camera booted with', () => {
    expect(seq.restore?.code, seq.restore?.stderr).toBe(EXIT_OK);
    expect(seq.restore?.json).toMatchObject({ written: false, changes: 0 });
  });

  it('no ResetDevice was sent', () => {
    expect(seq.resetsSent).toBe(0);
  });
});
