/**
 * The camera report the Info tab shows once it has read the camera: the same fields, in the same order, as
 * `seek-fw info` prints (TESTING.md 42.64). Camera, firmware, profile, boot, keys, every bank, and how the
 * camera can be written. The values come from the same core functions the CLI uses (the boot and key rows
 * and the writing verdict are core's workflows/device-report.ts, TESTING.md 42.84, 42.89); the words are the
 * CLI's, except where the page's own tabs are named.
 */

import type { ReactElement } from 'react';
import {
  bankWritingOf,
  type BankWriting,
  bootableDescriptionMessage,
  acceptsDescriptionMessage,
  detectedReportMessage,
  hexUp,
  keyReportMessageRows,
  recordedParam,
  runningApplicationOf,
  type DeviceState,
  type ThreeXFamily,
  type ReportMessageRow,
  type SlotKey,
  type SlotState,
  bankNameOf,
  bankNameParam,
  bootedReportMessage,
  lastStartReportMessage,
  nextStartReportMessage,
  upgradeTargetWarningMessage,
  keyNameParam,
  type CoreParam,
} from '@seek-fw/core';
import {
  cfg0Words,
  coreParamText,
  coreText,
  coreTexts,
  evidenceTexts,
  nullableCoreText,
  recordedText,
} from '@/lib/core-text';
import { pageUpgradeWarning } from '@/lib/page-hidden';
import { KeyValue } from './KeyValue';
import { Panel, PanelTitle } from './Panel';
import { Prose } from './Prose';
import { Alert } from './ui/alert';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHeader,
} from './ui/table';
import { t } from '@/i18n';

/** The Writing panel's sentence for each way a bank is staged (core's `report.staged.*` clause, said whole). */
const ONE_BANK = {
  plain: 'info:report.oneBank.plain',
  'slot-keystream-ciphertext': 'info:report.oneBank.slotKeystream',
  'key-a-ciphertext': 'info:report.oneBank.keyA',
  'ff-vendor': 'info:report.oneBank.ffVendor',
} as const satisfies Record<NonNullable<BankWriting['stagedForm']>, string>;

export interface CameraReportProps {
  readonly state: DeviceState;
}

function yesNo(value: boolean): string {
  return value ? t('info:report.yes') : t('info:report.no');
}

function slotName(state: DeviceState, key: SlotKey): string {
  return state.byKey.get(key)?.name ?? key;
}

/** A row of core's report (`keyReportMessageRows`), labelled as the page labels it: core's words, capitalised. */
function pageRow([label, value]: ReportMessageRow): [string, string] {
  const words = coreText(label);
  return [words.charAt(0).toUpperCase() + words.slice(1), coreText(value)];
}

/** The running row, on 1.3.0.8 only: the build the camera's own per-bank answers name, or why not. */
function runningText(state: DeviceState): string | null {
  if (state.version !== '1.3.0.8') return null;
  const run = runningApplicationOf(state);
  if (run.build === null) {
    return t('info:report.buildNotKnown', { why: coreText(run.whyMessage) });
  }
  const build = run.build === 'ff-1308' ? t('info:report.buildFf') : t('info:report.build8Hz');
  return t('info:report.buildWhy', { build, why: coreText(run.whyMessage) });
}

function bankPresence(
  state: DeviceState,
  slot: SlotState,
): {
  readonly version: string;
  readonly size: string;
  readonly key: string;
  readonly accepts: string;
  readonly footer: string;
  readonly bootable: string;
} {
  return {
    version: slot.present ? (slot.plainHeader?.versionStr ?? slot.header?.versionStr ?? '?') : '—',
    size: slot.header === null ? '—' : t('info:report.bytes', { count: slot.header.length }),
    key:
      slot.keyName == null
        ? slot.plain === null
          ? '—'
          : t('info:report.plaintext')
        : coreParamText(keyNameParam(slot.keyName)),
    accepts: coreText(acceptsDescriptionMessage(slot)),
    /* "n/a" where the bootloader reads no footer: a missing one is not a fault there */
    footer: slot.present
      ? state.profile.boot.checksFooter
        ? yesNo(slot.footerOk)
        : t('info:report.notApplicable')
      : '—',
    bootable: slot.present ? coreText(bootableDescriptionMessage(slot)) : '—',
  };
}

/**
 * The report of a 3.x / AES camera (core's profiles/aes.ts): the camera, its firmware and its family.
 * Its key table, slots, active-slot word and acceptance sums were not checked, so no panel of them is shown.
 */
function ThreeXReport({ state, found }: { state: DeviceState; found: ThreeXFamily }): ReactElement {
  return (
    <>
      <Panel>
        <PanelTitle>{t('info:report.camera')}</PanelTitle>
        <KeyValue
          rows={[
            [t('info:report.product'), state.description.productName ?? t('info:report.noProduct')],
            [
              t('info:report.serial'),
              state.serial ?? state.description.serialNumber ?? t('info:report.unreadable'),
            ],
          ]}
        />
      </Panel>
      <Panel>
        <PanelTitle>{t('info:report.firmware')}</PanelTitle>
        <KeyValue
          rows={[
            [
              t('info:report.running'),
              state.version === null
                ? t('info:report.unreadable')
                : `${state.version}${state.buildString === null ? '' : `  ${state.buildString}`}`,
            ],
            [
              t('info:report.bootloader'),
              state.bootloaderVersion === null
                ? t('info:report.unreadable')
                : `${state.bootloaderVersion}${
                    state.bootloaderString === null ? '' : `  ${state.bootloaderString}`
                  }`,
            ],
          ]}
        />
      </Panel>
      <Panel>
        <PanelTitle>{t('info:report.family')}</PanelTitle>
        <KeyValue rows={[[t('shared:deviceInfo.family'), coreText(found.nameMessage)]]} />
        <Prose className="mt-2">
          <ul>
            <li>{coreText(found.reasonMessage)}</li>
          </ul>
          <p>{t('info:report.threeX')}</p>
        </Prose>
      </Panel>
    </>
  );
}

export function CameraReport({ state }: CameraReportProps): ReactElement {
  if (state.threeX !== undefined && state.threeX !== null) {
    return <ThreeXReport state={state} found={state.threeX} />;
  }
  const warning = nullableCoreText(
    /* A bank the read did not list is still named as a bank ("Slot B"), never by its bare letter. */
    pageUpgradeWarning(
      upgradeTargetWarningMessage(state, (slot, key) =>
        bankNameParam(slot?.name ?? bankNameOf(key), key),
      ),
    ),
  );
  const running = runningText(state);
  const best = state.detection.best;
  const evidence = evidenceTexts(best);
  const nameOf = (key: SlotKey): string => slotName(state, key);
  const nameParam = (key: SlotKey): CoreParam => bankNameParam(nameOf(key), key);
  /* How the banks are written, on every line (core's `bankWritingOf`, the CLI's Writing section). */
  const bankWriting = bankWritingOf(state);
  const refusals = coreTexts(bankWriting.refusalMessages, bankWriting.refusals);

  return (
    <>
      <Panel>
        <PanelTitle>{t('info:report.camera')}</PanelTitle>
        <KeyValue
          rows={[
            [t('info:report.product'), state.description.productName ?? t('info:report.noProduct')],
            [
              t('info:report.manufacturer'),
              state.description.manufacturerName ?? t('info:report.none'),
            ],
            [
              t('info:report.serial'),
              state.serial ?? state.description.serialNumber ?? t('info:report.unreadable'),
            ],
            [t('info:report.platform'), state.platform ?? t('info:report.unreadable')],
            [
              t('info:report.usbLink'),
              state.usbSpeed === null
                ? t('info:report.unreadable')
                : recordedText(state.usbSpeedMessage, state.usbSpeed),
            ],
          ]}
        />
      </Panel>

      <Panel>
        <PanelTitle>{t('info:report.firmware')}</PanelTitle>
        <KeyValue
          rows={[
            [
              t('info:report.running'),
              state.version === null
                ? t('info:report.unreadable')
                : `${state.version}${state.buildString === null ? '' : `  ${state.buildString}`}`,
            ],
            [
              t('info:report.bootloader'),
              state.bootloaderVersion === null
                ? t('info:report.unreadable')
                : `${state.bootloaderVersion}${
                    state.bootloaderString === null ? '' : `  ${state.bootloaderString}`
                  }`,
            ],
          ]}
        />
      </Panel>

      <Panel>
        <PanelTitle>{t('info:report.family')}</PanelTitle>
        <KeyValue
          rows={[
            [t('info:report.readUnder'), state.profile.name],
            [t('info:report.detected'), coreText(detectedReportMessage(state.detection))],
          ]}
        />
        {best.reasons.length > 0 && (
          <Prose className="mt-2">
            <ul>
              {best.reasons.map((reason, index) => (
                <li key={reason}>{evidence[index] ?? reason}</li>
              ))}
            </ul>
          </Prose>
        )}
      </Panel>

      <Panel>
        <PanelTitle>{t('info:report.boot')}</PanelTitle>
        <KeyValue
          rows={[
            [
              'cfg[0]',
              state.cfg0 === null
                ? t('info:report.unreadable')
                : `${hexUp(state.cfg0)} — ${cfg0Words(state.profile.boot, state.cfg0)}`,
            ],
            [t('info:report.booted'), nullableCoreText(bootedReportMessage(state, nameParam))],
            [t('info:report.lastStart'), nullableCoreText(lastStartReportMessage(state))],
            [t('info:report.running1308'), running],
            [
              t('info:report.nextStart'),
              nullableCoreText(nextStartReportMessage(state, nameParam)),
            ],
            [
              t('info:report.upgradeTarget'),
              state.boot === null
                ? t('info:report.notReplayed')
                : state.targetConfirmed === null
                  ? coreParamText(nameParam(state.boot.target))
                  : t('info:report.targetConfirmed', {
                      slot: coreParamText(nameParam(state.boot.target)),
                    }),
            ],
          ]}
        />
        {warning !== null && (
          <Alert tone="warn" className="mt-3">
            <p>{warning}</p>
          </Alert>
        )}
      </Panel>

      <Panel>
        <PanelTitle>{t('info:report.keys')}</PanelTitle>
        <KeyValue rows={keyReportMessageRows(state).map(pageRow)} />
      </Panel>

      <Panel>
        <PanelTitle>{t('info:report.slots')}</PanelTitle>
        <Table>
          <TableCaption>{t('info:report.slotsCaption')}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{t('info:report.slot')}</TableHead>
              <TableHead>{t('info:report.address')}</TableHead>
              <TableHead>{t('info:report.version')}</TableHead>
              <TableHead>{t('info:report.size')}</TableHead>
              <TableHead>{t('info:report.key')}</TableHead>
              <TableHead>{t('info:report.accepts')}</TableHead>
              <TableHead>{t('info:report.footer')}</TableHead>
              <TableHead>{t('info:report.bootable')}</TableHead>
              <TableHead>SHA-256</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {state.slots.map((slot) => {
              const cells = bankPresence(state, slot);
              return (
                <TableRow key={slot.key}>
                  <TableRowHeader className="font-semibold">
                    {coreParamText(bankNameParam(slot.name, slot.key))}
                  </TableRowHeader>
                  <TableCell label={t('info:report.address')} className="font-mono">
                    {hexUp(slot.address)}
                  </TableCell>
                  <TableCell label={t('info:report.version')}>{cells.version}</TableCell>
                  <TableCell label={t('info:report.size')}>{cells.size}</TableCell>
                  <TableCell label={t('info:report.key')}>{cells.key}</TableCell>
                  <TableCell label={t('info:report.accepts')}>{cells.accepts}</TableCell>
                  <TableCell label={t('info:report.footer')}>{cells.footer}</TableCell>
                  <TableCell label={t('info:report.bootable')}>{cells.bootable}</TableCell>
                  <TableCell label="SHA-256" className="font-mono">
                    {slot.sha256 === null ? '—' : slot.sha256.slice(0, 16)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {state.slots.some((slot) => slot.reason !== null) && (
          <Prose className="mt-2">
            <ul>
              {state.slots
                .filter((slot) => slot.reason !== null)
                .map((slot) => (
                  <li key={slot.key}>
                    {t('info:report.slotReason', {
                      slot: coreParamText(bankNameParam(slot.name, slot.key)),
                      reason: coreText(recordedParam(slot.reasonMessage, slot.reason ?? '')),
                    })}
                  </li>
                ))}
            </ul>
          </Prose>
        )}
      </Panel>

      <Panel>
        <PanelTitle>{t('info:report.writing')}</PanelTitle>
        {bankWriting.stagedForm === null ? (
          <Prose>
            <p>{t('info:report.noBankWritten')}</p>
            <ul>
              {refusals.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </Prose>
        ) : (
          <Prose>
            <p>{t(ONE_BANK[bankWriting.stagedForm])}</p>
            {refusals.length > 0 && (
              <>
                <p>{t('info:report.refusesEvery')}</p>
                <ul>
                  {refusals.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </>
            )}
          </Prose>
        )}
      </Panel>
    </>
  );
}
