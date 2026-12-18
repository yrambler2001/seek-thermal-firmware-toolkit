/**
 * The Seek Scan tab: the factory block's four model fields, the mandatory backup, Convert to Mosaic,
 * Convert back to Scan, and Restore from a backup file. `seek-fw scan` is the same tab.
 */

import { useState, type ReactElement } from 'react';
import { ArchiveRestore, Download, RefreshCw, ScanSearch, Shuffle } from 'lucide-react';
import { FilePickerButton } from '@/components/FilePickerButton';
import { Prose } from '@/components/Prose';
import { RunPanel } from '@/components/RunPanel';
import { Section } from '@/components/Section';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHeader,
} from '@/components/ui/table';
import { Toolbar } from '@/components/ui/toolbar';
import type { ScanPanelApi, ScanWriteTarget } from '@/hooks/useScanPanel';
import { visibleLogLines } from '@/lib/log-lines';
import { useT } from '@/i18n';

export interface ScanViewProps {
  readonly scan: ScanPanelApi;
  readonly connected: boolean;
  readonly busy: boolean;
}

const STATE_TEXT = {
  scan: 'scan:state.scan',
  mosaic: 'scan:state.mosaic',
  mixed: 'scan:state.mixed',
} as const;

const PLAIN_REFUSAL = {
  header: 'scan:restore.refused.header',
  state: 'scan:restore.refused.state',
  identityUnknown: 'scan:restore.refused.identityUnknown',
} as const;

function hex4(offset: number): string {
  return `+0x${offset.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function ScanView({ scan, connected, busy }: ScanViewProps): ReactElement {
  const { t, rich } = useT();
  const [pending, setPending] = useState<ScanWriteTarget | null>(null);
  const { reading, backupName, outcome, restore } = scan;
  const state = reading?.check.state ?? null;
  const canWrite = connected && !busy && reading !== null && backupName !== null;

  const confirm = (target: ScanWriteTarget): ReactElement | null =>
    pending === target ? (
      <Alert tone="warn" role="alertdialog" aria-label={t('scan:confirm.title')}>
        <p>{t('scan:confirm.text')}</p>
        <Toolbar label={t('scan:confirm.title')}>
          <Button
            variant="destructive"
            onClick={() => {
              setPending(null);
              void scan.write(target);
            }}
          >
            {t('scan:confirm.write')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setPending(null);
            }}
          >
            {t('common:cancel')}
          </Button>
        </Toolbar>
      </Alert>
    ) : null;

  return (
    <>
      <Section id="scan-read" step="2" title={t('scan:read.title')} icon={<ScanSearch />}>
        <Prose>
          <p>{rich('scan:read.description')}</p>
        </Prose>
        <Toolbar label={t('scan:read.title')}>
          <Button
            variant="default"
            disabled={!connected || busy}
            onClick={() => {
              setPending(null);
              void scan.read();
            }}
          >
            <RefreshCw />
            {t('scan:read.button')}
          </Button>
          {scan.running && (
            <Button variant="ghost" onClick={scan.cancel}>
              {t('common:cancel')}
            </Button>
          )}
        </Toolbar>

        {reading !== null && (
          <>
            <p className="text-sm">
              {t('scan:read.camera', {
                version: reading.version,
                serial: reading.reportedSerial ?? t('scan:read.noSerial'),
              })}
            </p>
            <Alert tone={state === 'mixed' ? 'err' : 'info'} data-testid="scan-verdict">
              <p>{t(STATE_TEXT[reading.check.state])}</p>
            </Alert>
            <Table>
              <TableCaption>{t('scan:fields.caption')}</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('scan:fields.field')}</TableHead>
                  <TableHead>{t('scan:fields.offset')}</TableHead>
                  <TableHead>{t('scan:fields.current')}</TableHead>
                  <TableHead>Seek Scan</TableHead>
                  <TableHead>Mosaic 206x156</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reading.check.fields.map((field) => (
                  <TableRow key={field.id}>
                    <TableRowHeader>
                      <code>{field.sdkName}</code>
                    </TableRowHeader>
                    <TableCell>
                      <code>{hex4(field.offset)}</code>
                    </TableCell>
                    <TableCell className={field.matches === null ? 'text-destructive' : undefined}>
                      <code>{field.current}</code>
                      {field.matches === null && ` (${t('scan:fields.neither')})`}
                    </TableCell>
                    <TableCell>
                      <code>{field.scan}</code>
                    </TableCell>
                    <TableCell>
                      <code>{field.mosaic}</code>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </Section>

      <Section
        id="scan-write"
        step="3"
        title={t('scan:write.title')}
        icon={<Shuffle />}
        tone="danger"
      >
        <Prose>
          <p>{rich('scan:write.description')}</p>
          <p>{rich('scan:backup.note')}</p>
        </Prose>
        <Toolbar label={t('scan:write.title')}>
          <Button variant="default" disabled={reading === null || busy} onClick={scan.saveBackup}>
            <Download />
            {t('scan:backup.button')}
          </Button>
          <Button
            variant="danger"
            disabled={!canWrite || state !== 'scan'}
            onClick={() => {
              setPending('mosaic');
            }}
          >
            {t('scan:write.toMosaic')}
          </Button>
          <Button
            variant="danger"
            disabled={!canWrite || state !== 'mosaic'}
            onClick={() => {
              setPending('scan');
            }}
          >
            {t('scan:write.toScan')}
          </Button>
        </Toolbar>
        {reading !== null && backupName === null && (
          <p className="text-sm text-muted-foreground">{t('scan:backup.needed')}</p>
        )}
        {backupName !== null && (
          <p className="text-sm">{t('scan:backup.saved', { file: backupName })}</p>
        )}
        {confirm('mosaic')}
        {confirm('scan')}
        {outcome?.kind === 'done' && (
          <Alert tone="ok" role="status">
            <p>{t('scan:outcome.done')}</p>
          </Alert>
        )}
        {outcome?.kind === 'mismatch' && (
          <Alert tone="err" role="alert">
            <p>{t('scan:outcome.mismatch', { count: outcome.mismatches })}</p>
          </Alert>
        )}
        {outcome?.kind === 'failed' && (
          <Alert tone="err" role="alert">
            <p>{t('scan:outcome.failed')}</p>
          </Alert>
        )}
      </Section>

      <Section id="scan-restore" step="4" title={t('scan:restore.title')} icon={<ArchiveRestore />}>
        <Prose>
          <p>{rich('scan:restore.description')}</p>
        </Prose>
        <Toolbar label={t('scan:restore.title')}>
          <FilePickerButton
            id="scan-restore-file"
            label={t('scan:restore.pick')}
            accept=".bin,application/octet-stream"
            disabled={reading === null || busy}
            onPick={(file) => {
              setPending(null);
              void scan.pickRestore(file);
            }}
          />
          <Button
            variant="danger"
            disabled={
              !canWrite || restore?.check.refusal !== null || restore.check.changes.length === 0
            }
            onClick={() => {
              setPending('restore');
            }}
          >
            {t('scan:restore.button')}
          </Button>
        </Toolbar>
        {reading === null && (
          <p className="text-sm text-muted-foreground">{t('scan:restore.needsRead')}</p>
        )}
        {restore !== null && (
          <Alert
            tone={restore.check.refusal === null ? 'info' : 'err'}
            data-testid="scan-restore-check"
          >
            <p>
              <code>{restore.fileName}</code>
              {': '}
              {restore.check.refusal === null
                ? restore.check.changes.length === 0
                  ? t('scan:restore.same')
                  : t('scan:restore.changes', { count: restore.check.changes.length })
                : restore.check.refusal.code === 'size'
                  ? t('scan:restore.refused.size', { length: restore.check.refusal.length })
                  : restore.check.refusal.code === 'identity'
                    ? t('scan:restore.refused.identity', {
                        fileSerial: restore.check.refusal.fileSerial ?? '-',
                        cameraSerial: restore.check.refusal.cameraSerial ?? '-',
                      })
                    : t(PLAIN_REFUSAL[restore.check.refusal.code])}
            </p>
            {restore.check.refusal === null && restore.check.changes.length > 0 && (
              <p>
                <code>
                  {restore.check.changes
                    .slice(0, 16)
                    .map(
                      (c) =>
                        `${hex4(c.offset)} ${c.before.toString(16).padStart(2, '0')}→${c.after.toString(16).padStart(2, '0')}`,
                    )
                    .join(', ')}
                  {restore.check.changes.length > 16 ? ', …' : ''}
                </code>
              </p>
            )}
          </Alert>
        )}
        {confirm('restore')}
      </Section>

      <RunPanel
        id="scan-log"
        label={t('scan:log')}
        progress={scan.reporter.progress}
        lines={visibleLogLines(scan.reporter.lines, true)}
        trimmed={scan.reporter.trimmed}
        tone="danger"
      />
    </>
  );
}
