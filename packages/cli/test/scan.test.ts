/**
 * `seek-fw scan` over a fake 3.8.1.24 camera serving a synthesized factory block (core's
 * test/scan/fixture.ts): check, both conversions with their backup and read-back, restore, and every
 * refusal. No real camera, no emulator.
 */

import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { diffBlocks, SCAN_MOSAIC_FIELDS } from '@seek-fw/core';
import {
  TEST_SERIAL,
  blockOf,
  scanCamera,
  syntheticFactoryBlock,
} from '../../core/test/scan/fixture.js';
import { run } from '../src/cli.js';
import { EXIT_FAILED, EXIT_OK, EXIT_USAGE } from '../src/errors.js';
import { usageFor } from '../src/usage.js';
import { fixedBackend, tempDir, testIo } from './helpers.js';

const STAGE_OP = 0x50;
const COMMIT_OP = 0x51;
const CHANGED = [0x0c05, 0x0c06, 0x131d, 0x1328, 0x132a];

type Camera = ReturnType<typeof scanCamera>;
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

async function outDir(): Promise<string> {
  const dir = await tempDir();
  cleanups.push(dir.cleanup);
  return dir.path;
}

async function scan(
  camera: Camera,
  argv: readonly string[],
  extra: Parameters<typeof testIo>[0] = {},
): Promise<{ code: number; json: Record<string, unknown>; stderr: string; questions: string[] }> {
  const { io, stdout, stderr, questions } = testIo({ backend: fixedBackend([camera]), ...extra });
  const code = await run(['scan', ...argv, '--json'], io, new AbortController().signal);
  return {
    code,
    json: JSON.parse(stdout.text) as Record<string, unknown>,
    stderr: stderr.text,
    questions,
  };
}

const writes = (camera: Camera): number =>
  camera.calls.filter((c) => c.op === STAGE_OP || c.op === COMMIT_OP).length;

describe('seek-fw scan check', () => {
  it('reads the four fields and writes nothing', async () => {
    const camera = scanCamera(syntheticFactoryBlock('scan'));
    const result = await scan(camera, ['check']);
    expect(result.code, result.stderr).toBe(EXIT_OK);
    expect(result.json).toMatchObject({
      command: 'scan',
      ok: true,
      action: 'check',
      version: '3.8.1.24',
      serial: TEST_SERIAL,
      state: 'scan',
      written: false,
    });
    expect((result.json.fields as { current: string }[]).map((f) => f.current)).toEqual([
      '"3150"',
      '0x1000',
      '103',
      '78',
    ]);
    expect(writes(camera)).toBe(0);
  });

  it('refuses another firmware before reading the block', async () => {
    const camera = scanCamera(syntheticFactoryBlock(), { version: [4, 8, 2, 1] });
    const result = await scan(camera, ['check']);
    expect(result.code).toBe(EXIT_FAILED);
    expect(result.stderr).toMatch(/runs 4\.8\.2\.1/);
    expect(camera.arms).toEqual([]);
  });
});

describe('seek-fw scan to-mosaic / to-scan', () => {
  it('converts, saves the backup first, reads back, and converts back to the original bytes', async () => {
    const original = syntheticFactoryBlock('scan');
    const camera = scanCamera(original);
    const dir = await outDir();
    const toMosaic = await scan(camera, ['to-mosaic', '--yes', '--out', dir]);
    expect(toMosaic.code, toMosaic.stderr).toBe(EXIT_OK);
    expect(toMosaic.json).toMatchObject({
      written: true,
      verified: true,
      changes: 5,
      state: 'scan',
    });
    expect(diffBlocks(original, blockOf(camera)).map((c) => c.offset)).toEqual(CHANGED);
    const backup = toMosaic.json.backup as string;
    expect(path.dirname(backup)).toBe(dir);
    expect(path.basename(backup)).toMatch(
      new RegExp(`^seek-factory-${TEST_SERIAL}-scan-.*\\.bin$`),
    );
    expect(new Uint8Array(await readFile(backup))).toEqual(original);

    const toScan = await scan(camera, ['to-scan', '--yes', '--out', dir]);
    expect(toScan.code, toScan.stderr).toBe(EXIT_OK);
    expect(toScan.json).toMatchObject({ written: true, verified: true, state: 'mosaic' });
    expect(blockOf(camera)).toEqual(original);
    expect(await readdir(dir)).toHaveLength(2);
  });

  it('a camera that is already Mosaic is told so, and nothing is written', async () => {
    const camera = scanCamera(syntheticFactoryBlock('mosaic'));
    const dir = await outDir();
    const result = await scan(camera, ['to-mosaic', '--yes', '--out', dir]);
    expect(result.code).toBe(EXIT_FAILED);
    expect(result.stderr).toMatch(/already holds the Mosaic 206x156 values/);
    expect(writes(camera)).toBe(0);
    expect(await readdir(dir)).toEqual([]);
  });

  for (const spec of SCAN_MOSAIC_FIELDS) {
    it(`a Scan whose ${spec.id} is off is refused with every field's value`, async () => {
      const block = syntheticFactoryBlock('scan');
      block[spec.offset] = 0x7a;
      const camera = scanCamera(block);
      const result = await scan(camera, ['to-mosaic', '--yes', '--out', await outDir()]);
      expect(result.code).toBe(EXIT_FAILED);
      expect(result.json).toMatchObject({ ok: false, error: { code: 'scan/refused' } });
      expect(result.stderr).toMatch(/not all Seek Scan values.*part_number.*scale.*width.*height/);
      expect(writes(camera)).toBe(0);
      expect(blockOf(camera)).toEqual(block);
    });
  }

  it('without --yes and without a terminal it refuses, before saving or writing anything', async () => {
    const camera = scanCamera(syntheticFactoryBlock());
    const dir = await outDir();
    const result = await scan(camera, ['to-mosaic', '--out', dir]);
    expect(result.code).toBe(EXIT_FAILED);
    expect(result.stderr).toMatch(/without confirmation/);
    expect(writes(camera)).toBe(0);
    expect(await readdir(dir)).toEqual([]);
  });

  it('on a terminal it asks, and a no writes nothing', async () => {
    const camera = scanCamera(syntheticFactoryBlock());
    const result = await scan(camera, ['to-mosaic', '--out', await outDir()], {
      stdinIsTty: true,
      answer: false,
    });
    expect(result.code).toBe(EXIT_FAILED);
    expect(result.questions[0]).toMatch(/Mosaic 206x156.*0x14020000/);
    expect(writes(camera)).toBe(0);
  });

  it('a backup that cannot be saved stops the write', async () => {
    const camera = scanCamera(syntheticFactoryBlock());
    const dir = await outDir();
    const notADir = path.join(dir, 'file');
    await writeFile(notADir, 'x');
    const result = await scan(camera, ['to-mosaic', '--yes', '--out', notADir]);
    expect(result.code).toBe(EXIT_FAILED);
    expect(result.stderr).toMatch(/could not save the backup.*nothing was written/);
    expect(writes(camera)).toBe(0);
  });

  it('a read-back that differs exits 1 and names the restore command', async () => {
    const camera = scanCamera(syntheticFactoryBlock(), {
      commitTransform: (staged) => {
        const out = staged.slice();
        out[0x132a] = 0;
        return out;
      },
    });
    const result = await scan(camera, ['to-mosaic', '--yes', '--out', await outDir()]);
    expect(result.code).toBe(EXIT_FAILED);
    expect(result.json).toMatchObject({ ok: false, error: { code: 'scan/verify-failed' } });
    expect(result.stderr).toMatch(/WRITE NOT VERIFIED.*1 byte.*\+0x132A/);
    expect(result.stderr).toMatch(/seek-fw scan restore .*seek-factory-/);
  });
});

describe('seek-fw scan restore', () => {
  it("writes this camera's own backup back", async () => {
    const original = syntheticFactoryBlock('scan');
    const camera = scanCamera(syntheticFactoryBlock('mosaic'));
    const dir = await outDir();
    const file = path.join(dir, 'backup.bin');
    await writeFile(file, original);
    const result = await scan(camera, ['restore', file, '--yes', '--out', dir]);
    expect(result.code, result.stderr).toBe(EXIT_OK);
    expect(result.json).toMatchObject({ written: true, verified: true, changes: 5 });
    expect(blockOf(camera)).toEqual(original);
  });

  it.each([
    ['another camera', syntheticFactoryBlock('scan', 'OTHERCAMERA1'), /another camera/],
    ['a 4 MiB dump', new Uint8Array(4 * 1024 * 1024), /exactly 65536/],
    [
      'mixed fields',
      (() => {
        const b = syntheticFactoryBlock('scan');
        b[0x1328] = 206;
        return b;
      })(),
      /not all Scan or all Mosaic/,
    ],
  ])('refuses %s and writes nothing', async (_name, bytes, pattern) => {
    const camera = scanCamera(syntheticFactoryBlock('mosaic'));
    const dir = await outDir();
    const file = path.join(dir, 'backup.bin');
    await writeFile(file, bytes);
    const result = await scan(camera, ['restore', file, '--yes', '--out', dir]);
    expect(result.code).toBe(EXIT_FAILED);
    expect(result.stderr).toMatch(pattern);
    expect(writes(camera)).toBe(0);
  });
});

describe('seek-fw scan usage', () => {
  it('the help says what the conversion gives, as reported', () => {
    const help = usageFor('scan');
    for (const name of ['Seek Simple Viewer', 'SDK 4.4', 'Seek Thermal Compact', 'Mosaic C204']) {
      expect(help).toContain(name);
    }
  });

  it.each([[[]], [['frobnicate']], [['restore']], [['check', 'extra']]])(
    'scan %j exits 2',
    async (argv) => {
      const { io, stderr } = testIo({
        backend: () => {
          throw new Error('no camera may be opened');
        },
      });
      expect(await run(['scan', ...argv], io, new AbortController().signal)).toBe(EXIT_USAGE);
      expect(stderr.text).toMatch(/scan/);
    },
  );
});
