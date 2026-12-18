/**
 * Exit codes, the CLI's own error type, and the translation from core's
 * `SeekError.code` into something a person can act on.
 *
 * The rule here is that a user never sees a raw libusb string or a stack trace
 * unless they asked for one with `--verbose`. Every failure the tool can
 * anticipate gets a hint that names the next thing to try.
 */

import { AES_TAB, aesToolkitLines } from '@seek-fw/core';
import { CancelledError, isSeekError, type SeekErrorCode } from '@seek-fw/core';

export const EXIT_OK = 0;
export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;
/** A planned stop (`preserve`: the start entered a bank the run did not patch). Not a failure:
 *  the run's next step is recorded, and resuming it goes on (TESTING.md 42.105). */
export const EXIT_STOPPED = 3;
export const EXIT_CANCELLED = 130;

/* An error whose words the command has already printed in its own line (preserve's "Backup refused: …").
 * The run still fails with its own status and its JSON error, but `error: <the same words>` is not printed
 * a second time (TESTING.md 42.108). */
const SAID = new WeakSet<object>();

/** Marks an error as said by the command: the CLI prints no `error:` line for it. Returns it, to throw. */
export function markSaid<T extends object>(error: T): T {
  SAID.add(error);
  return error;
}

/** True when the command has already printed this error's words. */
export function wasSaid(error: unknown): boolean {
  return typeof error === 'object' && error !== null && SAID.has(error);
}

/** A failure the CLI itself diagnosed. Carries the exit code it deserves. */
export class CliError extends Error {
  readonly exitCode: number;
  readonly hint: string | undefined;
  readonly code: string;

  constructor(
    message: string,
    options: { readonly exitCode?: number; readonly hint?: string; readonly code?: string } = {},
  ) {
    super(message);
    this.name = 'CliError';
    this.hint = options.hint;
    this.code = options.code ?? 'cli/failed';
    /* `cli/usage` is the one code whose exit status is not the caller's to
     * choose: `run` prints the usage block for it, and the documented contract
     * is that a usage error exits 2. Commands that name the code without the
     * number — `decrypt` and `flash` both do — would otherwise print usage and
     * exit 1. */
    this.exitCode = this.code === 'cli/usage' ? EXIT_USAGE : (options.exitCode ?? EXIT_FAILED);
  }
}

/** Bad command line. Always exit 2, and always accompanied by usage text. */
export class UsageError extends CliError {
  constructor(message: string, hint?: string) {
    super(
      message,
      hint === undefined
        ? { exitCode: EXIT_USAGE, code: 'cli/usage' }
        : { exitCode: EXIT_USAGE, code: 'cli/usage', hint },
    );
    this.name = 'UsageError';
  }
}

export const UDEV_HINT =
  'On Linux the camera needs a udev rule before a normal user can open it:\n' +
  '\n' +
  '  # /etc/udev/rules.d/70-seek-thermal.rules\n' +
  '  SUBSYSTEM=="usb", ATTR{idVendor}=="289d", MODE="0666", TAG+="uaccess"\n' +
  '\n' +
  '  sudo udevadm control --reload-rules && sudo udevadm trigger\n' +
  '\n' +
  'Then unplug and replug the camera.';

export const WINDOWS_HINT =
  'On Windows the camera needs the WinUSB driver bound to it with Zadig (https://zadig.akeo.ie/):\n' +
  '\n' +
  '  1. Tick Options → List All Devices and untick Options → Ignore Hubs or Composite Parents.\n' +
  "  2. Pick the camera's entry ending in (Composite Parent) if there is one, e.g.\n" +
  '     "PIR206 Thermal Camera (Composite Parent)", otherwise the one named after the camera,\n' +
  '     e.g. "CompactPRO FF". Never an entry ending in (Interface N), nor "iAP Interface".\n' +
  '  3. Choose WinUSB and click Replace Driver.\n' +
  '\n' +
  'Then unplug and replug the camera.';

/** The platform-specific "you probably cannot open the device" advice. */
export function permissionHint(platform: string): string {
  if (platform === 'linux') return UDEV_HINT;
  if (platform === 'win32') return WINDOWS_HINT;
  return 'Close any other program that might be holding the camera, then unplug and replug it.';
}

/** True for the libusb permission failures that a udev rule fixes. */
export function looksLikeAccessError(error: unknown): boolean {
  const text = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    text.includes('libusb_error_access') ||
    text.includes('access denied') ||
    text.includes('insufficient permissions') ||
    text.includes('permission denied') ||
    text.includes('operation not permitted') ||
    text.includes('eacces')
  );
}

const SEEK_HINTS: Partial<Record<SeekErrorCode, string>> = {
  'options/invalid': 'Run `seek-fw --help` for the accepted range of each option.',
  'usb/timeout':
    'The camera accepted the request and never answered. Unplug and replug it, then try a ' +
    'smaller --chunk (64 is the value that works everywhere).',
  'usb/stalled':
    'The camera rejected the request. This usually means the firmware does not implement it — ' +
    'check `seek-fw info --families` and try --family with the family your camera belongs to.',
  'usb/not-open':
    'Another program or a system driver is holding the camera. Close it, or try ' +
    '--recipient device, which does not need the interface claimed.',
  'usb/transfer-failed': 'Unplug and replug the camera, then try again.',
  'device/mode':
    'The camera would not leave imaging mode. Unplug it, wait for it to power down fully, ' +
    'and plug it back in.',
  'device/window':
    'The selector map this family uses did not match the camera. Try `seek-fw dump --all-selectors` ' +
    'to see what the camera actually exposes.',
  'device/version-unknown':
    'Nothing that could change the camera was sent. Unplug it, plug it back in, let it finish ' +
    'starting up and run the command again; a camera that answers GetFirmwareInfo is read ' +
    'normally.',
  'image/malformed': 'The file is not a decrypted Seek firmware image.',
  'image/unsupported': 'This image cannot be packaged for the camera as it is.',
  'image/key-table':
    'The image does not carry the key pair its filename claims. Use the decrypted file exactly ' +
    'as `seek-fw decrypt` or `seek-fw slots dump` wrote it, name and all.',
  'flash/refused': 'Nothing was written to the camera.',
  /* 'flash/commit' has no hint: its message says what the commit did to the bank (a refusal before anything
   * was written, an erase that may have started, or a bank that may be partly written) and that the backup
   * saved before the write is kept. The old hint said every rejected commit left the flash untouched. */
  'family/unsupported':
    'Override detection with --family <id> only if you know which family the camera is; ' +
    '`seek-fw info --families` lists them.',
};

/** `retryDelayMs` -> `retry-delay`: core's field names as this CLI spells them. */
function flagFor(option: string): string {
  if (option === 'retryDelayMs') return 'retry-delay';
  return option.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

export interface DescribedError {
  readonly code: string;
  readonly message: string;
  readonly hint: string | undefined;
  readonly exitCode: number;
  readonly cancelled: boolean;
}

/** Turns anything thrown into the message, hint and exit code to report. */
export function describeError(error: unknown, platform: string = process.platform): DescribedError {
  if (error instanceof CancelledError) {
    return {
      code: 'cancelled',
      message: 'cancelled',
      hint: undefined,
      exitCode: EXIT_CANCELLED,
      cancelled: true,
    };
  }
  if (error instanceof CliError) {
    return {
      code: error.code,
      message: error.message,
      hint: error.hint,
      exitCode: error.exitCode,
      cancelled: false,
    };
  }
  if (isSeekError(error)) {
    const access = looksLikeAccessError(error);
    /* A rejected option is a usage error wherever it was caught: core names the
     * offending field in `detail.option`, so the message can point at the flag
     * the user typed rather than at the internal field name. */
    if (error.code === 'options/invalid') {
      const option = error.detail?.option;
      const flag = typeof option === 'string' ? `--${flagFor(option)}: ` : '';
      return {
        code: error.code,
        message: `${flag}${error.message}`,
        hint: SEEK_HINTS['options/invalid'],
        exitCode: EXIT_USAGE,
        cancelled: false,
      };
    }
    /* A 3.x / AES camera's refusal (core profiles/aes.ts) names the page's AES tab, which has no
     * command: the hint is that tab's two links. */
    const aes = error.message.includes(AES_TAB) ? aesToolkitLines().join('\n') : undefined;
    return {
      code: error.code,
      message: error.message,
      hint: access ? permissionHint(platform) : (aes ?? SEEK_HINTS[error.code]),
      exitCode: EXIT_FAILED,
      cancelled: false,
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  return {
    code: 'cli/failed',
    message,
    hint: looksLikeAccessError(error) ? permissionHint(platform) : undefined,
    exitCode: EXIT_FAILED,
    cancelled: false,
  };
}
