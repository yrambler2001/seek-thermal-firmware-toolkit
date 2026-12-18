/**
 * The Seek Scan tab's states, over a stub panel built from core's own check on a synthesized
 * factory block (no byte from a real camera): what each state shows, which buttons it enables,
 * and that a write goes out only through the confirmation and only after the backup.
 */

import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SCAN_MOSAIC_FIELDS,
  checkFactoryBlock,
  checkRestoreFile,
  type CoreModel,
  type FactoryReading,
} from '@seek-fw/core';
import { useReporter, type ReporterHandle } from '@/hooks/useReporter';
import type { ScanOutcome, ScanPanelApi, ScanRestoreFile } from '@/hooks/useScanPanel';
import { buttonByText, render, renderHook, type RenderHandle } from '@/test-helpers';
import { ScanView } from './ScanView';

const SERIAL = 'TEST0SCAN001';

function block(model: CoreModel, serial = SERIAL): Uint8Array {
  const out = new Uint8Array(0x10000).fill(0xff);
  out.fill(0, 0, 0x1400);
  out.set([0x00, 0x00, 0x31, 0xf7, 0x11, 0x00, 0x22, 0x00], 0);
  for (let i = 0; i < serial.length; i++) out[0x10 + i] = serial.charCodeAt(i);
  for (const spec of SCAN_MOSAIC_FIELDS) out.set(spec[model], spec.offset);
  return out;
}

function reading(bytes: Uint8Array): FactoryReading {
  return {
    version: '3.8.1.24',
    block: bytes,
    check: checkFactoryBlock(bytes),
    reportedSerial: SERIAL,
  };
}

let reporter: ReporterHandle;
let view: RenderHandle | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
});

function stub(overrides: Partial<ScanPanelApi> = {}): ScanPanelApi {
  reporter = renderHook(() => useReporter()).result.current;
  return {
    reporter,
    running: false,
    reading: null,
    backupName: null,
    outcome: null,
    restore: null,
    read: vi.fn(() => Promise.resolve()),
    saveBackup: vi.fn(),
    write: vi.fn(() => Promise.resolve()),
    pickRestore: vi.fn(() => Promise.resolve()),
    cancel: vi.fn(),
    ...overrides,
  };
}

function show(scan: ScanPanelApi, connected = true): HTMLElement {
  view = render(<ScanView scan={scan} connected={connected} busy={false} />);
  return view.container;
}

const disabled = (container: HTMLElement, text: string): boolean =>
  buttonByText(container, text).disabled;

function click(button: HTMLButtonElement): void {
  act(() => {
    button.click();
  });
}

describe('ScanView', () => {
  it('before a read: only the read button works', () => {
    const container = show(stub());
    expect(disabled(container, 'Read the camera')).toBe(false);
    expect(disabled(container, 'Download the backup (64 KiB)')).toBe(true);
    expect(disabled(container, 'Convert to Mosaic')).toBe(true);
    expect(disabled(container, 'Convert back to Scan')).toBe(true);
    expect(disabled(container, 'Write the backup to the camera')).toBe(true);
    expect(container.textContent).toContain('Read the camera first.');
  });

  it('without a camera the read button is off', () => {
    expect(disabled(show(stub(), false), 'Read the camera')).toBe(true);
  });

  it('a Scan, not yet backed up: the fields and the verdict show, the writes wait for the backup', () => {
    const scan = stub({ reading: reading(block('scan')) });
    const container = show(scan);
    expect(container.textContent).toContain('All four fields hold the Seek Scan values');
    expect(container.textContent).toContain('Firmware 3.8.1.24, serial TEST0SCAN001.');
    expect(container.textContent).toContain('"3150"');
    expect(container.textContent).toContain('+0x132A');
    expect(disabled(container, 'Convert to Mosaic')).toBe(true);
    expect(container.textContent).toContain('Download the backup to enable the write buttons.');
    click(buttonByText(container, 'Download the backup (64 KiB)'));
    expect(scan.saveBackup).toHaveBeenCalledTimes(1);
  });

  it('a Scan, backed up: Convert to Mosaic asks first, then writes', () => {
    const scan = stub({ reading: reading(block('scan')), backupName: 'seek-factory-x.bin' });
    const container = show(scan);
    expect(container.textContent).toContain('Backup downloaded: seek-factory-x.bin');
    expect(disabled(container, 'Convert back to Scan')).toBe(true);
    click(buttonByText(container, 'Convert to Mosaic'));
    expect(scan.write).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alertdialog"]')?.textContent).toContain(
      'Erase and reprogram the factory block',
    );
    click(buttonByText(container, 'Write now'));
    expect(scan.write).toHaveBeenCalledWith('mosaic');
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it('the confirmation can be cancelled, and nothing is written', () => {
    const scan = stub({ reading: reading(block('scan')), backupName: 'b.bin' });
    const container = show(scan);
    click(buttonByText(container, 'Convert to Mosaic'));
    click(buttonByText(container, 'Cancel'));
    expect(scan.write).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it('a Mosaic, backed up: already converted, only Convert back works', () => {
    const scan = stub({ reading: reading(block('mosaic')), backupName: 'b.bin' });
    const container = show(scan);
    expect(container.textContent).toContain('this camera is already converted');
    expect(disabled(container, 'Convert to Mosaic')).toBe(true);
    click(buttonByText(container, 'Convert back to Scan'));
    click(buttonByText(container, 'Write now'));
    expect(scan.write).toHaveBeenCalledWith('scan');
  });

  it('mixed fields: refused, the odd field marked, no write button works even after a backup', () => {
    const bytes = block('scan');
    bytes.set([0x7a, 0x00], 0x1328);
    const container = show(stub({ reading: reading(bytes), backupName: 'b.bin' }));
    expect(container.querySelector('[data-testid="scan-verdict"]')?.textContent).toContain(
      'this tab will not convert this camera',
    );
    expect(container.textContent).toContain('122 (neither)');
    expect(disabled(container, 'Convert to Mosaic')).toBe(true);
    expect(disabled(container, 'Convert back to Scan')).toBe(true);
  });

  it.each<[ScanOutcome, RegExp]>([
    [{ kind: 'done' }, /read back equals what was written/],
    [{ kind: 'mismatch', mismatches: 3 }, /DOES NOT MATCH.*bytes that differ: 3.*Restore/],
    [{ kind: 'failed' }, /did not finish/],
  ])('outcome %j is said', (outcome, pattern) => {
    const container = show(stub({ reading: reading(block('mosaic')), outcome }));
    expect(container.textContent).toMatch(pattern);
  });

  function restoreOf(file: Uint8Array, current: Uint8Array): ScanRestoreFile {
    return { fileName: 'backup.bin', bytes: file, check: checkRestoreFile(file, current, SERIAL) };
  }

  it("restore: this camera's backup is accepted with its byte count and written through the confirmation", () => {
    const current = block('mosaic');
    const scan = stub({
      reading: reading(current),
      backupName: 'b.bin',
      restore: restoreOf(block('scan'), current),
    });
    const container = show(scan);
    expect(container.textContent).toContain('accepted. Bytes that would change: 5.');
    expect(container.textContent).toContain('+0x0C05 30→31');
    click(buttonByText(container, 'Write the backup to the camera'));
    click(buttonByText(container, 'Write now'));
    expect(scan.write).toHaveBeenCalledWith('restore');
  });

  it.each([
    [
      'another camera',
      block('scan', 'OTHERCAMERA1'),
      /belongs to another camera \(its serial OTHERCAMERA1, this camera TEST0SCAN001\)/,
    ],
    ['a wrong size', new Uint8Array(100), /the file is 100 bytes/],
  ])('restore: %s is refused and cannot be written', (_name, file, pattern) => {
    const current = block('mosaic');
    const container = show(
      stub({ reading: reading(current), backupName: 'b.bin', restore: restoreOf(file, current) }),
    );
    expect(container.querySelector('[data-testid="scan-restore-check"]')?.textContent).toMatch(
      pattern,
    );
    expect(disabled(container, 'Write the backup to the camera')).toBe(true);
  });
});
