/**
 * The exit-code contract, pinned where it is decided.
 *
 * `run` prints the usage block for any error whose code is `cli/usage`, so the
 * code and the number have to agree — a command that prints usage and exits 1
 * is a CLI that lies about what went wrong.
 */

import { describe, expect, it } from 'vitest';
import { parseCli, type CommandContext } from '../src/cli.js';
import { decryptCommand } from '../src/commands/decrypt.js';
import { slotsCommand } from '../src/commands/slots.js';
import {
  CliError,
  EXIT_FAILED,
  EXIT_USAGE,
  UsageError,
  describeError,
  permissionHint,
} from '../src/errors.js';
import { TerminalReporter } from '../src/reporter.js';
import { MemorySink } from '../src/sink.js';
import { testIo } from './helpers.js';

/**
 * A context with no positional arguments. Argument parsing rejects that first today, so this is
 * the only way to reach the guard the commands still carry.
 */
function contextWithoutArguments(): CommandContext {
  const parsed = parseCli(['decrypt', 'file', 'unused.bin']);
  if (parsed.kind !== 'run') throw new Error(`expected a run, got ${parsed.kind}`);
  const sink = new MemorySink();
  const { io } = testIo();
  return {
    options: parsed.options,
    args: [],
    reporter: new TerminalReporter({
      log: sink,
      progress: sink,
      color: false,
      quiet: true,
      verbose: false,
    }),
    io,
    signal: new AbortController().signal,
    human: false,
    color: false,
    out: (text: string): void => {
      sink.write(text);
    },
  };
}

async function refusal(work: Promise<unknown>): Promise<CliError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof CliError) return error;
    throw error;
  }
  throw new Error('expected the command to refuse');
}

describe('CliError', () => {
  it('exits 2 for cli/usage, whatever the caller asked for', () => {
    expect(new CliError('bad', { code: 'cli/usage' }).exitCode).toBe(EXIT_USAGE);
    expect(new CliError('bad', { code: 'cli/usage', exitCode: EXIT_FAILED }).exitCode).toBe(
      EXIT_USAGE,
    );
    expect(new UsageError('bad').exitCode).toBe(EXIT_USAGE);
    /* Everything else keeps the old behaviour. */
    expect(new CliError('bad').exitCode).toBe(EXIT_FAILED);
    expect(new CliError('bad', { code: 'flash/refused' }).exitCode).toBe(EXIT_FAILED);
    expect(new CliError('bad', { code: 'cli/no-input', exitCode: 7 }).exitCode).toBe(7);
  });

  it('carries that through describeError, which is what run() acts on', () => {
    expect(describeError(new CliError('bad', { code: 'cli/usage' })).exitCode).toBe(EXIT_USAGE);
  });
});

describe('the commands that raise cli/usage themselves', () => {
  it('ask for exit 2, not exit 1', async () => {
    const fromDecrypt = await refusal(decryptCommand(contextWithoutArguments()));
    expect(fromDecrypt.code).toBe('cli/usage');
    expect(fromDecrypt.exitCode).toBe(EXIT_USAGE);

    const fromSlots = await refusal(slotsCommand(contextWithoutArguments()));
    expect(fromSlots.code).toBe('cli/usage');
    expect(fromSlots.exitCode).toBe(EXIT_USAGE);
  });
});

describe('the Windows driver steps', () => {
  /* Zadig hides composite parents by default, and an (Interface N) entry is the wrong one: the
   * steps confirmed on a Windows machine, the same as the page's. */
  it('shows composite parents, picks the (Composite Parent) entry and never an (Interface N) one', () => {
    const hint = permissionHint('win32');
    expect(hint).toContain('zadig.akeo.ie');
    expect(hint).toContain('untick Options → Ignore Hubs or Composite Parents');
    expect(hint).toContain('"PIR206 Thermal Camera (Composite Parent)"');
    expect(hint).toContain('"CompactPRO FF"');
    expect(hint).toContain('Never an entry ending in (Interface N)');
    expect(hint).toContain('Choose WinUSB and click Replace Driver.');
  });
});
