/* ==================================================================== *
 * The Seek Scan <-> Mosaic 206x156 conversion: the pure half.
 *
 * A Seek Scan carries the same 206x156 core as a Mosaic; its factory block
 * (flash 0x14020000, one 64 KiB block, plaintext) tells the host software it
 * is a 103x78 part. Four fields say so, in the SDK's factory settings struct
 * (`factory_settings_types.h`, SDK 4.3.0.2):
 *
 *   field                                block off  Scan            Mosaic
 *   part_number char[16]                 0x0C04     "3150" + 12 NUL  "3070" + 12 NUL
 *   operating_characteristics scale u16  0x131C     0x1000          0x0800
 *   output width u16                     0x1328     103             206
 *   output height u16                    0x132A     78              156
 *
 * Measured in two real dumps, a Scan and a Mosaic, both 3.8.1.24: the blocks
 * differ in 93 bytes, and only these four fields belong to the model. The rest
 * is per camera (serial and ids at +0x04..+0x1B, calibration floats, the date
 * string, gradient_cell and peak_threshold) and is never touched here.
 *
 * THE GATE. A block is converted only when all four fields hold exactly one
 * model's values; anything else is refused with every field's current value.
 * A conversion changes only the bytes of those fields; every other byte of the
 * block is written back as it was read.
 * ==================================================================== */

import { SeekError } from '../errors.js';

/** Flash address of the factory block. */
export const FACTORY_BLOCK_ADDRESS = 0x14020000;
/** One 64 KiB block: the commit erases all of it, so the whole block is always sent. */
export const FACTORY_BLOCK_BYTES = 0x10000;
/** The BeginFirmwareUpgrade data type that arms 0x14020000 (3.8.1.24: `case 1: case 4:`). */
export const FACTORY_BLOCK_SELECTOR = 1;
/**
 * The builds whose write path for this block is read from source: 3.8.1.24's CompleteMemoryUpgrade
 * sends data types 1 and 4 to its `default:` arm, which erases the 64 KiB block and programs the
 * staged bytes as they are, with no AES and no image check (FW-V1 `compact_8hz_3_8_1_24`,
 * `rpc_cmds.c`). Every known Scan, and the reference Mosaic, runs it. Another build is refused
 * before anything is read: what its commit does to this block is not known.
 */
export const SCAN_MOSAIC_VERSIONS: readonly string[] = Object.freeze(['3.8.1.24']);

/** The per-camera identity at the head of the block: six u16 ids and the 12-character serial. */
export const IDENTITY_START = 0x04;
export const IDENTITY_END = 0x1c;
const SERIAL_START = 0x10;

export type CoreModel = 'scan' | 'mosaic';
export type ScanFieldId = 'partNumber' | 'scale' | 'width' | 'height';

export interface ScanFieldSpec {
  readonly id: ScanFieldId;
  /** Offset in the block (flash address - 0x14020000). */
  readonly offset: number;
  readonly length: number;
  /** The SDK struct member, for the logs. */
  readonly sdkName: string;
  readonly scan: Uint8Array;
  readonly mosaic: Uint8Array;
  readonly kind: 'text' | 'hex16' | 'dec16';
}

function u16(value: number): Uint8Array {
  return Uint8Array.of(value & 0xff, value >>> 8);
}

function partNumber(text: string): Uint8Array {
  const out = new Uint8Array(16);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

export const SCAN_MOSAIC_FIELDS: readonly ScanFieldSpec[] = Object.freeze([
  {
    id: 'partNumber',
    offset: 0x0c04,
    length: 16,
    sdkName: 'part_number',
    scan: partNumber('3150'),
    mosaic: partNumber('3070'),
    kind: 'text',
  },
  {
    id: 'scale',
    offset: 0x131c,
    length: 2,
    sdkName: 'operating_characteristics.scale',
    scan: u16(0x1000),
    mosaic: u16(0x0800),
    kind: 'hex16',
  },
  {
    id: 'width',
    offset: 0x1328,
    length: 2,
    sdkName: 'output width',
    scan: u16(103),
    mosaic: u16(206),
    kind: 'dec16',
  },
  {
    id: 'height',
    offset: 0x132a,
    length: 2,
    sdkName: 'output height',
    scan: u16(78),
    mosaic: u16(156),
    kind: 'dec16',
  },
] as const satisfies readonly ScanFieldSpec[]);

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function hexBytes(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
}

/** A field's bytes as a person reads them: the text, `0x1000`, or `206`. */
export function formatFieldValue(spec: ScanFieldSpec, bytes: Uint8Array): string {
  if (spec.kind === 'text') {
    const end = bytes.indexOf(0);
    const text = end < 0 ? bytes : bytes.subarray(0, end);
    const restClear = end >= 0 && bytes.subarray(end).every((b) => b === 0);
    const printable = text.every((b) => b >= 0x20 && b < 0x7f);
    if (restClear && printable) return `"${String.fromCharCode(...text)}"`;
    return hexBytes(bytes);
  }
  const value = (bytes[0] ?? 0) | ((bytes[1] ?? 0) << 8);
  return spec.kind === 'hex16'
    ? `0x${value.toString(16).toUpperCase().padStart(4, '0')}`
    : String(value);
}

export interface ScanFieldReading {
  readonly id: ScanFieldId;
  readonly offset: number;
  readonly sdkName: string;
  /** The block's value, formatted (`formatFieldValue`). */
  readonly current: string;
  readonly scan: string;
  readonly mosaic: string;
  /** Which model the field's bytes are exactly, or null for neither. */
  readonly matches: CoreModel | null;
}

/** `scan` or `mosaic` when all four fields are exactly that model; `mixed` otherwise. */
export type FactoryBlockState = CoreModel | 'mixed';

export interface FactoryBlockCheck {
  readonly state: FactoryBlockState;
  readonly fields: readonly ScanFieldReading[];
}

function assertBlockSize(block: Uint8Array, what: string): void {
  if (block.length !== FACTORY_BLOCK_BYTES) {
    throw new SeekError(
      'flash/refused',
      `${what} is ${String(block.length)} bytes; the factory block is exactly ${String(FACTORY_BLOCK_BYTES)} (64 KiB)`,
      { detail: { length: block.length } },
    );
  }
}

/** Reads the four fields and says which model the block is, or that it is neither. */
export function checkFactoryBlock(block: Uint8Array): FactoryBlockCheck {
  assertBlockSize(block, 'the block');
  const fields = SCAN_MOSAIC_FIELDS.map((spec): ScanFieldReading => {
    const bytes = block.subarray(spec.offset, spec.offset + spec.length);
    const matches: CoreModel | null = equalBytes(bytes, spec.scan)
      ? 'scan'
      : equalBytes(bytes, spec.mosaic)
        ? 'mosaic'
        : null;
    return {
      id: spec.id,
      offset: spec.offset,
      sdkName: spec.sdkName,
      current: formatFieldValue(spec, bytes),
      scan: formatFieldValue(spec, spec.scan),
      mosaic: formatFieldValue(spec, spec.mosaic),
      matches,
    };
  });
  const state: FactoryBlockState = fields.every((f) => f.matches === 'scan')
    ? 'scan'
    : fields.every((f) => f.matches === 'mosaic')
      ? 'mosaic'
      : 'mixed';
  return { state, fields };
}

/** One byte that differs between two blocks. */
export interface ByteChange {
  readonly offset: number;
  readonly before: number;
  readonly after: number;
}

export function diffBlocks(before: Uint8Array, after: Uint8Array): readonly ByteChange[] {
  const out: ByteChange[] = [];
  const n = Math.max(before.length, after.length);
  for (let i = 0; i < n; i++) {
    const b = before[i] ?? -1;
    const a = after[i] ?? -1;
    if (a !== b) out.push({ offset: i, before: b, after: a });
  }
  return out;
}

/** One line per field: `name @ +0x0C04: "3150" (Scan "3150", Mosaic "3070")`. */
export function describeFields(check: FactoryBlockCheck): readonly string[] {
  return check.fields.map(
    (f) =>
      `${f.sdkName} @ +0x${f.offset.toString(16).toUpperCase().padStart(4, '0')}: ${f.current}` +
      ` (Scan ${f.scan}, Mosaic ${f.mosaic})${f.matches === null ? '  <- neither' : ''}`,
  );
}

export interface FactoryConversion {
  readonly from: CoreModel;
  readonly to: CoreModel;
  /** The block to write: the input with the four fields set to `to`, every other byte as it was. */
  readonly block: Uint8Array;
  readonly changes: readonly ByteChange[];
}

/**
 * The block converted to `to`. Refused (SeekError `flash/refused`, nothing built) unless all four
 * fields are exactly the other model: a block that is already `to` says so, and a mixed block lists
 * every field's current value.
 */
export function convertFactoryBlock(block: Uint8Array, to: CoreModel): FactoryConversion {
  const check = checkFactoryBlock(block);
  const from: CoreModel = to === 'mosaic' ? 'scan' : 'mosaic';
  if (check.state === to) {
    throw new SeekError(
      'flash/refused',
      `the factory block already holds the ${modelName(to)} values; nothing to convert`,
      { detail: { state: check.state, already: true } },
    );
  }
  if (check.state !== from) {
    throw new SeekError(
      'flash/refused',
      `the factory block's four fields are not all ${modelName(from)} values, so it is not ` +
        `converted; nothing was written. ${describeFields(check).join('; ')}`,
      { detail: { state: check.state } },
    );
  }
  const out = block.slice();
  for (const spec of SCAN_MOSAIC_FIELDS) out.set(spec[to], spec.offset);
  return { from, to, block: out, changes: diffBlocks(block, out) };
}

export function modelName(model: CoreModel): string {
  return model === 'scan' ? 'Seek Scan' : 'Mosaic 206x156';
}

/** The block's serial (+0x10..+0x1B), or null when it is erased or not printable. */
export function serialOfBlock(block: Uint8Array): string | null {
  const bytes = block.subarray(SERIAL_START, IDENTITY_END);
  const end = bytes.indexOf(0);
  const text = end < 0 ? bytes : bytes.subarray(0, end);
  if (text.length === 0 || !text.every((b) => b > 0x20 && b < 0x7f)) return null;
  return String.fromCharCode(...text);
}

function identityErased(block: Uint8Array): boolean {
  return block.subarray(IDENTITY_START, IDENTITY_END).every((b) => b === 0xff);
}

export type RestoreRefusal =
  | { readonly code: 'size'; readonly length: number }
  | { readonly code: 'header' }
  | { readonly code: 'state'; readonly check: FactoryBlockCheck }
  | {
      readonly code: 'identity';
      readonly fileSerial: string | null;
      readonly cameraSerial: string | null;
    }
  | { readonly code: 'identityUnknown'; readonly fileSerial: string | null };

export interface RestoreCheck {
  /** Null when the file may be written; else why not. */
  readonly refusal: RestoreRefusal | null;
  /** The file's four fields, when it is 64 KiB. */
  readonly fileCheck: FactoryBlockCheck | null;
  /** The bytes the write would change, against the camera's block as read. */
  readonly changes: readonly ByteChange[];
  readonly fileSerial: string | null;
  /** How the file was matched to this camera. */
  readonly matchedBy: 'block' | 'reported-serial' | null;
}

/**
 * Whether a backup file may be written to the connected camera's factory block.
 *
 * The file must be one 64 KiB block that starts with the block's header word, whose four fields
 * are all Scan or all Mosaic, and that belongs to THIS camera: its identity bytes (+0x04..+0x1B,
 * the ids and the serial) must equal the camera's block. When the camera's block has lost them
 * (erased by an interrupted write), the file's serial must equal the serial the camera reports
 * over USB (the RAM copy it made at boot), and a camera reporting none is refused: one camera's
 * calibration is never written to another.
 */
export function checkRestoreFile(
  file: Uint8Array,
  current: Uint8Array,
  cameraSerial: string | null,
): RestoreCheck {
  assertBlockSize(current, "the camera's block");
  const none = { fileCheck: null, changes: [], fileSerial: null, matchedBy: null } as const;
  if (file.length !== FACTORY_BLOCK_BYTES) {
    return { ...none, refusal: { code: 'size', length: file.length } };
  }
  const fileSerial = serialOfBlock(file);
  const fileCheck = checkFactoryBlock(file);
  const changes = diffBlocks(current, file);
  const base = { fileCheck, changes, fileSerial };
  const head = file[0];
  if (!((head === 0 || head === 1) && file[1] === 0 && file[2] === 0x31 && file[3] === 0xf7)) {
    return { ...base, matchedBy: null, refusal: { code: 'header' } };
  }
  if (fileCheck.state === 'mixed') {
    return { ...base, matchedBy: null, refusal: { code: 'state', check: fileCheck } };
  }
  if (!identityErased(current)) {
    const same = equalBytes(
      file.subarray(IDENTITY_START, IDENTITY_END),
      current.subarray(IDENTITY_START, IDENTITY_END),
    );
    return same
      ? { ...base, matchedBy: 'block', refusal: null }
      : {
          ...base,
          matchedBy: null,
          refusal: { code: 'identity', fileSerial, cameraSerial: serialOfBlock(current) },
        };
  }
  const reported = cameraSerial?.trim() ?? '';
  if (reported === '' || !/^[\x21-\x7e]+$/.test(reported)) {
    return { ...base, matchedBy: null, refusal: { code: 'identityUnknown', fileSerial } };
  }
  return fileSerial === reported
    ? { ...base, matchedBy: 'reported-serial', refusal: null }
    : {
        ...base,
        matchedBy: null,
        refusal: { code: 'identity', fileSerial, cameraSerial: reported },
      };
}

/** English for a restore refusal (the CLI's words; the page has its own). */
export function restoreRefusalText(refusal: RestoreRefusal): string {
  switch (refusal.code) {
    case 'size':
      return `the file is ${String(refusal.length)} bytes; a factory block backup is exactly 65536`;
    case 'header':
      return 'the file does not start with the factory block header word (00|01 00 31 f7)';
    case 'state':
      return (
        "the file's four fields are not all Scan or all Mosaic values: " +
        describeFields(refusal.check).join('; ')
      );
    case 'identity':
      return (
        `the file belongs to another camera: its serial is ${refusal.fileSerial ?? '(none)'}, ` +
        `this camera's is ${refusal.cameraSerial ?? '(none)'}`
      );
    case 'identityUnknown':
      return (
        "this camera's factory block holds no identity and the camera reports no serial, so the " +
        `file (serial ${refusal.fileSerial ?? '(none)'}) cannot be matched to it`
      );
  }
}

/** The plain 16-bit byte sum CompleteMemoryUpgrade checks the staged bytes against. */
export function byteSum16(bytes: Uint8Array): number {
  let sum = 0;
  for (const b of bytes) sum = (sum + b) & 0xffff;
  return sum;
}

function stamp(now: Date): string {
  return now
    .toISOString()
    .replace(/[:.]/g, '-')
    .replace(/-\d{3}Z$/, 'Z');
}

/** `seek-factory-<serial>-<scan|mosaic|mixed>-<time>.bin`: the backup of one camera's block. */
export function factoryBackupName(block: Uint8Array, now: Date): string {
  const serial = (serialOfBlock(block) ?? 'unknown').replace(/[^\w.-]/g, '_');
  const state = block.length === FACTORY_BLOCK_BYTES ? checkFactoryBlock(block).state : 'partial';
  return `seek-factory-${serial}-${state}-${stamp(now)}.bin`;
}
