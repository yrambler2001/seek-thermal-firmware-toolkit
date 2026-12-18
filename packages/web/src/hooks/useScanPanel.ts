/**
 * The Seek Scan tab: read the factory block, save it, convert it to Mosaic 206x156 values or back,
 * or write a backup of this camera back (`seek-fw scan` does the same; core `src/scan/`).
 *
 * The backup is mandatory: a write is refused until the block that was read has been downloaded,
 * and a write's result block needs a new download before the next write. The write itself re-reads
 * the block and refuses when it no longer equals the one that was read and saved.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CancelledError,
  SeekDevice,
  checkFactoryBlock,
  checkRestoreFile,
  convertFactoryBlock,
  errorMessage,
  factoryBackupName,
  readFactoryBlock,
  writeFactoryBlock,
  type FactoryReading,
  type RestoreCheck,
} from '@seek-fw/core';
import { t } from '@/i18n';
import { reportInUseElsewhere } from '../lib/camera-lock';
import { downloadBytes } from '../lib/download';
import { logHint } from '../lib/hints';
import { readOptions, type OptionsForm } from '../lib/options';
import { useReporter, type ReporterHandle } from './useReporter';
import type { DeviceHandle } from './useDevice';
import type { Runner } from './useRunner';

export const SCAN_PANEL_ID = 'scan';

const READ_STATUS = {
  scan: 'scan:status.read.scan',
  mosaic: 'scan:status.read.mosaic',
  mixed: 'scan:status.read.mixed',
} as const;

export type ScanWriteTarget = 'mosaic' | 'scan' | 'restore';

export type ScanOutcome =
  | { readonly kind: 'done' }
  | { readonly kind: 'mismatch'; readonly mismatches: number }
  | { readonly kind: 'failed' };

export interface ScanRestoreFile {
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly check: RestoreCheck;
}

export interface ScanPanelApi {
  readonly reporter: ReporterHandle;
  readonly running: boolean;
  /** The last read, or the block as read back after a write. Null until read. */
  readonly reading: FactoryReading | null;
  /** The file name of the backup downloaded for `reading`, or null. */
  readonly backupName: string | null;
  readonly outcome: ScanOutcome | null;
  readonly restore: ScanRestoreFile | null;
  read: () => Promise<void>;
  saveBackup: () => void;
  write: (target: ScanWriteTarget) => Promise<void>;
  pickRestore: (file: File) => Promise<void>;
  cancel: () => void;
}

export interface ScanPanelParams {
  readonly runner: Runner;
  readonly device: DeviceHandle;
  readonly form: OptionsForm;
  /** Injected by the tests; the page downloads. */
  readonly download?: (bytes: Uint8Array, name: string) => void;
}

const liveDownload = (bytes: Uint8Array, name: string): void => {
  downloadBytes(bytes, name);
};

export function useScanPanel(params: ScanPanelParams): ScanPanelApi {
  const { runner, device, form, download = liveDownload } = params;
  const reporter = useReporter(t('scan:status.idle'));
  const [reading, setReading] = useState<FactoryReading | null>(null);
  const [backupName, setBackupName] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [restore, setRestore] = useState<ScanRestoreFile | null>(null);
  const running = runner.active === SCAN_PANEL_ID;

  useEffect(() => {
    setReading(null);
    setBackupName(null);
    setOutcome(null);
    setRestore(null);
  }, [device.generation]);

  /** Opens a session, runs `work`, closes it; every failure goes to the log. */
  const withCamera = useCallback(
    async (
      status: string,
      work: (ctx: {
        device: SeekDevice;
        reporter: typeof reporter.reporter;
        signal: AbortSignal;
      }) => Promise<void>,
      onError: () => void,
    ): Promise<void> => {
      const result = await runner.start(SCAN_PANEL_ID, async (signal) => {
        reporter.reset(status);
        let transport: ReturnType<DeviceHandle['makeTransport']> | null = null;
        try {
          const options = readOptions(form);
          transport = device.makeTransport({
            recipient: options.recipient,
            onWarning: (message) => {
              reporter.reporter.log(message, 'warn');
            },
          });
          const client = new SeekDevice(transport, { reporter: reporter.reporter, signal });
          await transport.open();
          await work({ device: client, reporter: reporter.reporter, signal });
        } catch (error) {
          if (error instanceof CancelledError) {
            reporter.log('cancelled', 'warn');
            reporter.setStatus(t('shared:status.cancelled'));
          } else {
            reporter.log(`ERROR: ${errorMessage(error)}`, 'error');
            logHint(reporter.log, error);
            reporter.setStatus(t('shared:status.failedSeeLog'));
          }
          onError();
        } finally {
          if (transport !== null) await transport.close();
          reporter.flush();
        }
      });
      if (result === 'in-use-elsewhere') reportInUseElsewhere(reporter);
    },
    [device, form, reporter, runner],
  );

  const read = useCallback(async (): Promise<void> => {
    setReading(null);
    setBackupName(null);
    setOutcome(null);
    setRestore(null);
    await withCamera(
      t('scan:status.reading'),
      async (ctx) => {
        const got = await readFactoryBlock(ctx);
        setReading(got);
        reporter.setStatus(t(READ_STATUS[got.check.state]));
      },
      () => undefined,
    );
  }, [reporter, withCamera]);

  const saveBackup = useCallback((): void => {
    if (reading === null) return;
    const name = factoryBackupName(reading.block, new Date());
    download(reading.block, name);
    reporter.log(`backup of the factory block downloaded: ${name}`, 'ok');
    setBackupName(name);
  }, [download, reading, reporter]);

  const write = useCallback(
    async (target: ScanWriteTarget): Promise<void> => {
      if (reading === null || backupName === null) return;
      let intended: Uint8Array;
      try {
        if (target === 'restore') {
          if (restore?.check.refusal !== null) return;
          intended = restore.bytes;
        } else {
          intended = convertFactoryBlock(reading.block, target).block;
        }
      } catch (error) {
        reporter.log(`refused: ${errorMessage(error)}`, 'error');
        return;
      }
      setOutcome(null);
      await withCamera(
        t('scan:status.writing'),
        async (ctx) => {
          const result = await writeFactoryBlock(ctx, reading.block, intended);
          if (result.readBack !== null) {
            setReading({
              ...reading,
              block: result.readBack,
              check: checkFactoryBlock(result.readBack),
            });
            setBackupName(null);
            setRestore(null);
          }
          if (result.verified) {
            setOutcome({ kind: 'done' });
            reporter.setStatus(t('scan:status.written'));
          } else {
            setOutcome({ kind: 'mismatch', mismatches: result.mismatches });
            reporter.setStatus(t('scan:status.mismatch'));
          }
        },
        () => {
          setOutcome({ kind: 'failed' });
        },
      );
    },
    [backupName, reading, reporter, restore, withCamera],
  );

  const pickRestore = useCallback(
    async (file: File): Promise<void> => {
      if (reading === null) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const check = checkRestoreFile(bytes, reading.block, reading.reportedSerial);
      setRestore({ fileName: file.name, bytes, check });
      reporter.log(
        check.refusal === null
          ? `${file.name}: accepted, ${String(check.changes.length)} byte(s) differ from the camera's block`
          : `${file.name}: refused (${check.refusal.code})`,
        check.refusal === null ? 'ok' : 'warn',
      );
    },
    [reading, reporter],
  );

  const cancel = useCallback((): void => {
    runner.cancel();
    reporter.setStatus(t('shared:status.cancelling'));
  }, [reporter, runner]);

  return useMemo(
    () => ({
      reporter,
      running,
      reading,
      backupName,
      outcome,
      restore,
      read,
      saveBackup,
      write,
      pickRestore,
      cancel,
    }),
    [
      reporter,
      running,
      reading,
      backupName,
      outcome,
      restore,
      read,
      saveBackup,
      write,
      pickRestore,
      cancel,
    ],
  );
}
