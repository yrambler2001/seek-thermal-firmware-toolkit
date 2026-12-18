/**
 * `seek-fw scan` — the Seek Scan tab: present a Seek Scan as a Mosaic 206x156 core, and back.
 *
 *   seek-fw scan check                 read the factory block and say what it is (writes nothing)
 *   seek-fw scan to-mosaic             Scan values -> Mosaic values
 *   seek-fw scan to-scan               Mosaic values -> Scan values
 *   seek-fw scan restore <file>        write a 64 KiB backup of THIS camera's block back
 *
 * Every write saves the camera's block to a file first (`--out <dir>`, the working directory by
 * default) and refuses to go on when it cannot. The four fields are the gate: a block that is not
 * exactly one model is refused with every field's value. After the write the block is read back
 * and compared byte for byte; a mismatch exits 1 and points at `scan restore`.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  checkRestoreFile,
  convertFactoryBlock,
  describeFields,
  factoryBackupName,
  modelName,
  readFactoryBlock,
  restoreRefusalText,
  writeFactoryBlock,
  type ByteChange,
  type CoreModel,
  type FactoryReading,
  type FactoryWriteResult,
} from '@seek-fw/core';
import type { CommandContext, CommandResult } from '../cli.js';
import { CliError } from '../errors.js';
import { openSession } from './shared.js';

export const SCAN_ACTIONS = ['check', 'to-mosaic', 'to-scan', 'restore'] as const;
export type ScanAction = (typeof SCAN_ACTIONS)[number];

export function isScanAction(value: string): value is ScanAction {
  return (SCAN_ACTIONS as readonly string[]).includes(value);
}

/** What a converted Scan does, as reported from a converted camera (not checked by this tool). */
const MOSAIC_RESULT =
  'Reported after this conversion: the camera works with Seek Simple Viewer, shows correct ' +
  'temperatures with SDK 4.4, and gives a full-resolution image like a Seek Thermal Compact or Mosaic C204.';

const REPLUG =
  'Unplug the camera and plug it in again: the host software reads the block when it opens the camera.';

function changesText(changes: readonly ByteChange[]): string {
  if (changes.length === 0) return 'no byte changes';
  const shown = changes
    .slice(0, 12)
    .map(
      (c) =>
        `+0x${c.offset.toString(16).toUpperCase().padStart(4, '0')} ` +
        `${c.before.toString(16).padStart(2, '0')}->${c.after.toString(16).padStart(2, '0')}`,
    );
  return `${String(changes.length)} byte(s) change: ${shown.join(', ')}${changes.length > 12 ? ', ...' : ''}`;
}

function fieldsJson(reading: FactoryReading): Record<string, unknown> {
  return {
    version: reading.version,
    serial: reading.reportedSerial,
    state: reading.check.state,
    fields: reading.check.fields.map((f) => ({
      id: f.id,
      offset: f.offset,
      sdkName: f.sdkName,
      current: f.current,
      scan: f.scan,
      mosaic: f.mosaic,
      matches: f.matches,
    })),
  };
}

function verdict(reading: FactoryReading): string {
  switch (reading.check.state) {
    case 'scan':
      return 'all four fields hold the Seek Scan values: `seek-fw scan to-mosaic` converts it';
    case 'mosaic':
      return 'all four fields hold the Mosaic 206x156 values: already converted (`seek-fw scan to-scan` converts it back)';
    case 'mixed':
      return 'the four fields are neither all Scan nor all Mosaic values: the conversion refuses this camera';
  }
}

/** Saves the block before any write; a failure to save stops the command. */
async function saveBackup(ctx: CommandContext, block: Uint8Array): Promise<string> {
  const dir = path.resolve(ctx.options.out ?? '.');
  const file = path.join(dir, factoryBackupName(block, ctx.io.now?.() ?? new Date()));
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(file, block, { flag: 'wx' });
    const back = new Uint8Array(await readFile(file));
    if (back.length !== block.length || back.some((b, i) => b !== block[i])) {
      throw new Error('the file read back differs from the block');
    }
  } catch (error) {
    throw new CliError(
      `could not save the backup of the factory block to ${file} (${error instanceof Error ? error.message : String(error)}); nothing was written to the camera`,
      { code: 'scan/refused', hint: 'Pass --out <dir> to name a folder you can write to.' },
    );
  }
  ctx.reporter.log(`backup of the factory block saved: ${file}`, 'ok');
  return file;
}

async function confirmOrRefuse(ctx: CommandContext, question: string): Promise<void> {
  if (ctx.options.yes) {
    ctx.reporter.log('--yes given: skipping the confirmation', 'warn');
    return;
  }
  if (!ctx.io.stdinIsTty) {
    throw new CliError(
      'refusing to write the factory block without confirmation: stdin is not a terminal, so there is nobody to ask',
      {
        code: 'scan/refused',
        hint: 'Pass --yes to confirm non-interactively, or run it on a terminal.',
      },
    );
  }
  if (!(await ctx.io.confirm(question))) {
    throw new CliError('aborted at the confirmation prompt; nothing was written', {
      code: 'scan/refused',
    });
  }
}

function verifiedOrThrow(result: FactoryWriteResult, backup: string): void {
  if (result.verified) return;
  const what =
    result.readBack === null
      ? `the block could not be read back (${result.readBackError ?? 'no reason'})`
      : `the block read back differs from the block written in ${String(result.mismatches)} byte(s), the first at +0x${(result.firstMismatch ?? 0).toString(16).toUpperCase()}`;
  throw new CliError(`WRITE NOT VERIFIED: ${what}`, {
    code: 'scan/verify-failed',
    hint: `Do not unplug the camera. Run \`seek-fw scan restore ${backup}\` to write the backup back.`,
  });
}

export async function scanCommand(ctx: CommandContext): Promise<CommandResult> {
  const [actionWord, file] = ctx.args ?? [];
  const action: ScanAction =
    actionWord !== undefined && isScanAction(actionWord) ? actionWord : 'check';
  /* The file is read before the camera is opened: a bad file costs no USB traffic. */
  const restoreFile =
    action === 'restore' && file !== undefined ? new Uint8Array(await readFile(file)) : null;

  const session = await openSession(ctx);
  try {
    const ctxCore = { device: session.device, reporter: ctx.reporter, signal: ctx.signal };
    const reading = await readFactoryBlock(ctxCore);
    if (ctx.human) {
      ctx.out(`firmware ${reading.version}, serial ${reading.reportedSerial ?? '(not reported)'}`);
      for (const line of describeFields(reading.check)) ctx.out(`  ${line}`);
      ctx.out(verdict(reading));
    }
    if (action === 'check') return { action, ...fieldsJson(reading), written: false };

    let intended: Uint8Array;
    let target: string;
    let changes: readonly ByteChange[];
    if (restoreFile !== null) {
      const check = checkRestoreFile(restoreFile, reading.block, reading.reportedSerial);
      if (check.refusal !== null) {
        throw new CliError(
          `the backup file is refused: ${restoreRefusalText(check.refusal)}; nothing was written`,
          {
            code: 'scan/refused',
          },
        );
      }
      if (check.changes.length === 0) {
        if (ctx.human) ctx.out('the camera already holds exactly this file; nothing to write');
        return { action, ...fieldsJson(reading), written: false, changes: 0 };
      }
      intended = restoreFile;
      target = `the backup (${check.fileCheck?.state ?? '?'} values, serial ${check.fileSerial ?? '?'})`;
      changes = check.changes;
    } else {
      const to: CoreModel = action === 'to-mosaic' ? 'mosaic' : 'scan';
      let conversion;
      try {
        conversion = convertFactoryBlock(reading.block, to);
      } catch (error) {
        throw new CliError(error instanceof Error ? error.message : String(error), {
          code: 'scan/refused',
        });
      }
      intended = conversion.block;
      target = modelName(to);
      changes = conversion.changes;
    }
    if (ctx.human) ctx.out(`write ${target}: ${changesText(changes)}`);

    await confirmOrRefuse(
      ctx,
      `Write ${target} to this camera's factory block (erase and reprogram 64 KiB at 0x14020000)?`,
    );
    const backup = await saveBackup(ctx, reading.block);
    const result = await writeFactoryBlock(ctxCore, reading.block, intended);
    verifiedOrThrow(result, backup);
    if (ctx.human) {
      ctx.out(`written and read back equal: the camera's factory block now holds ${target}`);
      ctx.out(REPLUG);
      if (action === 'to-mosaic') ctx.out(MOSAIC_RESULT);
    }
    return {
      action,
      ...fieldsJson(reading),
      written: true,
      verified: true,
      changes: changes.length,
      backup,
    };
  } finally {
    await session.close();
  }
}
