/**
 * The Seek Scan <-> Mosaic conversion (src/scan/): the four-field gate, the conversion both ways,
 * the restore check, and the device write over a fake 3.8.1.24 camera. Every block is synthesized
 * (fixture.ts); no byte comes from a real camera.
 */

import { describe, expect, it } from 'vitest';
import { SeekError } from '../../src/errors.js';
import { silentReporter } from '../../src/events.js';
import { OP } from '../../src/protocol/ops.js';
import { SeekDevice } from '../../src/protocol/client.js';
import {
  FACTORY_BLOCK_BYTES,
  SCAN_MOSAIC_FIELDS,
  byteSum16,
  checkFactoryBlock,
  checkRestoreFile,
  convertFactoryBlock,
  diffBlocks,
  factoryBackupName,
  readFactoryBlock,
  restoreRefusalText,
  serialOfBlock,
  writeFactoryBlock,
  type CoreModel,
} from '../../src/scan/index.js';
import { TEST_SERIAL, blockOf, scanCamera, syntheticFactoryBlock } from './fixture.js';

const MODELS: readonly CoreModel[] = ['scan', 'mosaic'];
const other = (model: CoreModel): CoreModel => (model === 'scan' ? 'mosaic' : 'scan');

/** The only block offsets a conversion changes (the rest of each field is equal in both models). */
const CHANGED_OFFSETS = [0x0c05, 0x0c06, 0x131d, 0x1328, 0x132a];

function refusedWith(fn: () => unknown, pattern: RegExp): void {
  let caught: unknown = null;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(SeekError);
  expect((caught as SeekError).code).toBe('flash/refused');
  expect((caught as SeekError).message).toMatch(pattern);
}

describe('checkFactoryBlock: the four-field gate', () => {
  it.each(MODELS)('a block with all four %s values is that model', (model) => {
    const check = checkFactoryBlock(syntheticFactoryBlock(model));
    expect(check.state).toBe(model);
    expect(check.fields.map((f) => f.matches)).toEqual([model, model, model, model]);
  });

  it('reads the values as a person does', () => {
    const scan = checkFactoryBlock(syntheticFactoryBlock('scan'));
    expect(scan.fields.map((f) => f.current)).toEqual(['"3150"', '0x1000', '103', '78']);
    expect(scan.fields.map((f) => f.mosaic)).toEqual(['"3070"', '0x0800', '206', '156']);
    expect(scan.fields.map((f) => f.offset)).toEqual([0x0c04, 0x131c, 0x1328, 0x132a]);
  });

  for (const model of MODELS) {
    for (const spec of SCAN_MOSAIC_FIELDS) {
      it(`a ${model} block with ${spec.id} changed alone is mixed, and only that field matches nothing`, () => {
        const block = syntheticFactoryBlock(model);
        block[spec.offset + spec.length - 1] = (block[spec.offset + spec.length - 1] ?? 0) ^ 0x40;
        const check = checkFactoryBlock(block);
        expect(check.state).toBe('mixed');
        for (const field of check.fields) {
          expect(field.matches, field.id).toBe(field.id === spec.id ? null : model);
        }
      });
      it(`a ${model} block with ${spec.id} set to the other model alone is mixed`, () => {
        const block = syntheticFactoryBlock(model);
        block.set(spec[other(model)], spec.offset);
        expect(checkFactoryBlock(block).state).toBe('mixed');
      });
    }
  }

  it('the part number is checked over all 16 bytes, not only its text', () => {
    const block = syntheticFactoryBlock('scan');
    block[0x0c04 + 15] = 0x01;
    const check = checkFactoryBlock(block);
    expect(check.state).toBe('mixed');
    expect(check.fields[0]?.current).toMatch(/^33 31 35 30 00/);
  });

  it('two fields Scan and two Mosaic is mixed', () => {
    const block = syntheticFactoryBlock('scan');
    block.set(SCAN_MOSAIC_FIELDS[2]!.mosaic, 0x1328);
    block.set(SCAN_MOSAIC_FIELDS[3]!.mosaic, 0x132a);
    expect(checkFactoryBlock(block).state).toBe('mixed');
  });

  it.each([0, 0x1400, FACTORY_BLOCK_BYTES - 1, FACTORY_BLOCK_BYTES + 1])(
    'a %d-byte block is refused',
    (length) => {
      refusedWith(() => checkFactoryBlock(new Uint8Array(length)), /exactly 65536/);
    },
  );

  it('an erased block is mixed', () => {
    expect(checkFactoryBlock(new Uint8Array(FACTORY_BLOCK_BYTES).fill(0xff)).state).toBe('mixed');
  });
});

describe('convertFactoryBlock', () => {
  it('Scan -> Mosaic changes the five model bytes and nothing else; back gives the original', () => {
    const scan = syntheticFactoryBlock('scan');
    const copy = scan.slice();
    const toMosaic = convertFactoryBlock(scan, 'mosaic');
    expect(scan).toEqual(copy); /* the input is not modified */
    expect(toMosaic.from).toBe('scan');
    expect(toMosaic.changes.map((c) => c.offset)).toEqual(CHANGED_OFFSETS);
    expect(checkFactoryBlock(toMosaic.block).state).toBe('mosaic');
    expect(toMosaic.block).toEqual(syntheticFactoryBlock('mosaic'));
    const back = convertFactoryBlock(toMosaic.block, 'scan');
    expect(back.changes.map((c) => c.offset)).toEqual(CHANGED_OFFSETS);
    expect(back.block).toEqual(scan);
  });

  it.each(MODELS)('a block that is already %s is refused as already converted', (model) => {
    refusedWith(() => convertFactoryBlock(syntheticFactoryBlock(model), model), /already holds/);
  });

  for (const spec of SCAN_MOSAIC_FIELDS) {
    it(`a Scan block with ${spec.id} off is refused, and the refusal shows every field's value`, () => {
      const block = syntheticFactoryBlock('scan');
      block[spec.offset] = (block[spec.offset] ?? 0) ^ 0x02;
      refusedWith(
        () => convertFactoryBlock(block, 'mosaic'),
        /not all Seek Scan values.*part_number @ \+0x0C04.*scale @ \+0x131C.*width @ \+0x1328.*height @ \+0x132A/,
      );
    });
  }

  it('a mixed block is refused both ways', () => {
    const block = syntheticFactoryBlock('scan');
    block.set(SCAN_MOSAIC_FIELDS[1]!.mosaic, 0x131c);
    refusedWith(() => convertFactoryBlock(block, 'mosaic'), /not all Seek Scan values/);
    refusedWith(() => convertFactoryBlock(block, 'scan'), /not all Mosaic 206x156 values/);
  });

  it('a block of the wrong size is refused', () => {
    refusedWith(() => convertFactoryBlock(new Uint8Array(0x1400), 'mosaic'), /exactly 65536/);
  });
});

describe('checkRestoreFile', () => {
  it.each(MODELS)('a %s backup of this camera is accepted, with the bytes it changes', (model) => {
    const current = syntheticFactoryBlock('mosaic');
    const result = checkRestoreFile(syntheticFactoryBlock(model), current, TEST_SERIAL);
    expect(result.refusal).toBeNull();
    expect(result.matchedBy).toBe('block');
    expect(result.changes.map((c) => c.offset)).toEqual(model === 'mosaic' ? [] : CHANGED_OFFSETS);
  });

  it.each([0, 0x1400, FACTORY_BLOCK_BYTES - 1, 4 * 1024 * 1024])(
    'a %d-byte file is refused',
    (n) => {
      const result = checkRestoreFile(new Uint8Array(n), syntheticFactoryBlock(), TEST_SERIAL);
      expect(result.refusal).toEqual({ code: 'size', length: n });
      expect(restoreRefusalText(result.refusal!)).toMatch(/exactly 65536/);
    },
  );

  it('a file without the header word is refused', () => {
    const file = syntheticFactoryBlock();
    file[2] = 0;
    expect(checkRestoreFile(file, syntheticFactoryBlock(), TEST_SERIAL).refusal?.code).toBe(
      'header',
    );
  });

  it('a file whose fields are mixed is refused, with its fields', () => {
    const file = syntheticFactoryBlock('scan');
    file.set(SCAN_MOSAIC_FIELDS[3]!.mosaic, 0x132a);
    const result = checkRestoreFile(file, syntheticFactoryBlock(), TEST_SERIAL);
    expect(result.refusal?.code).toBe('state');
    expect(restoreRefusalText(result.refusal!)).toMatch(/height @ \+0x132A: 156/);
  });

  it("another camera's backup is refused, by its serial", () => {
    const file = syntheticFactoryBlock('scan', 'OTHERCAMERA1');
    const result = checkRestoreFile(file, syntheticFactoryBlock(), TEST_SERIAL);
    expect(result.refusal).toEqual({
      code: 'identity',
      fileSerial: 'OTHERCAMERA1',
      cameraSerial: TEST_SERIAL,
    });
  });

  it('another camera with the same serial text but other ids is refused', () => {
    const file = syntheticFactoryBlock();
    file[0x06] = (file[0x06] ?? 0) ^ 1;
    expect(checkRestoreFile(file, syntheticFactoryBlock(), TEST_SERIAL).refusal?.code).toBe(
      'identity',
    );
  });

  it('an erased camera block is matched by the serial the camera reports, and only by it', () => {
    const erased = new Uint8Array(FACTORY_BLOCK_BYTES).fill(0xff);
    const file = syntheticFactoryBlock('scan');
    const ok = checkRestoreFile(file, erased, TEST_SERIAL);
    expect(ok.refusal).toBeNull();
    expect(ok.matchedBy).toBe('reported-serial');
    expect(checkRestoreFile(file, erased, 'OTHERCAMERA1').refusal?.code).toBe('identity');
    expect(checkRestoreFile(file, erased, null).refusal?.code).toBe('identityUnknown');
    expect(checkRestoreFile(file, erased, '\u00ff\u00ff').refusal?.code).toBe('identityUnknown');
  });
});

describe('helpers', () => {
  it('byteSum16 is the plain byte sum, modulo 0x10000', () => {
    expect(byteSum16(Uint8Array.of(1, 2, 0xff))).toBe(0x102);
    expect(byteSum16(new Uint8Array(FACTORY_BLOCK_BYTES).fill(0xff))).toBe(
      (0xff * 0x10000) & 0xffff,
    );
  });
  it('the backup name carries the serial, the state and the time', () => {
    expect(serialOfBlock(syntheticFactoryBlock())).toBe(TEST_SERIAL);
    expect(factoryBackupName(syntheticFactoryBlock(), new Date('2026-12-18T10:20:30.456Z'))).toBe(
      `seek-factory-${TEST_SERIAL}-scan-2026-12-18T10-20-30Z.bin`,
    );
  });
});

describe('the camera: readFactoryBlock and writeFactoryBlock over a fake 3.8.1.24', () => {
  function session(camera: ReturnType<typeof scanCamera>): {
    device: SeekDevice;
    reporter: typeof silentReporter;
  } {
    return { device: new SeekDevice(camera), reporter: silentReporter };
  }

  it('reads, converts to Mosaic, reads back equal, and converts back to the original bytes', async () => {
    const original = syntheticFactoryBlock('scan');
    const camera = scanCamera(original);
    const ctx = session(camera);
    const reading = await readFactoryBlock(ctx);
    expect(reading.version).toBe('3.8.1.24');
    expect(reading.check.state).toBe('scan');
    expect(reading.reportedSerial).toBe(TEST_SERIAL);
    expect(reading.block).toEqual(original);

    const toMosaic = convertFactoryBlock(reading.block, 'mosaic');
    const written = await writeFactoryBlock(ctx, reading.block, toMosaic.block);
    expect(written).toMatchObject({ verified: true, mismatches: 0, firstMismatch: null });
    expect(diffBlocks(original, blockOf(camera)).map((c) => c.offset)).toEqual(CHANGED_OFFSETS);
    /* the whole block went out: 1024 chunks of 64 bytes, one commit */
    expect(camera.calls.filter((c) => c.op === OP.SET_FEATURED_FIRMWARE_DATA)).toHaveLength(1024);
    expect(camera.calls.filter((c) => c.op === OP.COMPLETE_MEMORY_UPGRADE)).toHaveLength(1);
    expect(camera.calls.some((c) => c.op === 0x59 /* ResetDevice */)).toBe(false);

    const again = await readFactoryBlock(ctx);
    expect(again.check.state).toBe('mosaic');
    const back = await writeFactoryBlock(
      ctx,
      again.block,
      convertFactoryBlock(again.block, 'scan').block,
    );
    expect(back.verified).toBe(true);
    expect(blockOf(camera)).toEqual(original);
  });

  it('refuses another build before reading anything but the version', async () => {
    const camera = scanCamera(syntheticFactoryBlock(), { version: [4, 9, 5, 0] });
    await expect(readFactoryBlock(session(camera))).rejects.toThrow(
      /runs 4\.9\.5\.0.*nothing was read but the version/,
    );
    expect(camera.calls.some((c) => c.op === OP.BEGIN_FIRMWARE_UPGRADE)).toBe(false);
  });

  it('refuses to write when the block changed since it was read, and sends nothing', async () => {
    const camera = scanCamera(syntheticFactoryBlock());
    const ctx = session(camera);
    const reading = await readFactoryBlock(ctx);
    camera.flash[0x20000 + 0x60] = (camera.flash[0x20000 + 0x60] ?? 0) ^ 1;
    await expect(
      writeFactoryBlock(ctx, reading.block, convertFactoryBlock(reading.block, 'mosaic').block),
    ).rejects.toThrow(/differs from the one read before in 1 byte/);
    expect(camera.calls.some((c) => c.op === OP.SET_FEATURED_FIRMWARE_DATA)).toBe(false);
  });

  it('a commit that programs something else is reported as a read-back mismatch, not as success', async () => {
    const camera = scanCamera(syntheticFactoryBlock(), {
      commitTransform: (staged) => {
        const out = staged.slice();
        out[0x1328] = 0;
        return out;
      },
    });
    const ctx = session(camera);
    const reading = await readFactoryBlock(ctx);
    const result = await writeFactoryBlock(
      ctx,
      reading.block,
      convertFactoryBlock(reading.block, 'mosaic').block,
    );
    expect(result).toMatchObject({ verified: false, mismatches: 1, firstMismatch: 0x1328 });
  });

  it("a commit the camera refuses throws the commit's own error", async () => {
    const camera = scanCamera(syntheticFactoryBlock(), { commitTransform: () => null });
    const ctx = session(camera);
    const reading = await readFactoryBlock(ctx);
    await expect(
      writeFactoryBlock(ctx, reading.block, convertFactoryBlock(reading.block, 'mosaic').block),
    ).rejects.toMatchObject({ code: 'flash/commit' });
  });
});
