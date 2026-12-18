/**
 * Namespace `scan`, English source: the Seek Scan tab (views/ScanView.tsx, hooks/useScanPanel.ts).
 *
 * src/i18n/README.md has the conventions. "Seek Scan" and "Mosaic 206x156" are product names and stay as they are.
 */

import type { NamespaceMessages } from '../../types';

export default {
  'status.idle': 'Not read yet.',
  'status.reading': 'Reading the factory block ...',
  'status.read.scan': 'Read: the camera presents itself as a Seek Scan.',
  'status.read.mosaic': 'Read: the camera presents itself as a Mosaic 206x156.',
  'status.read.mixed': 'Read: the four fields match neither model, so nothing can be converted.',
  'status.writing': 'Writing the factory block — keep the camera plugged in ...',
  'status.written': 'Written and verified. Unplug the camera and plug it in again.',
  'status.mismatch': 'The block read back does not match. See the message above the log.',
  'read.title': 'Read the factory block',
  'read.description':
    'Reads the firmware version and the factory block at `0x14020000` (64 KiB, read twice; the two reads must agree). Only firmware 3.8.1.24 is accepted. **Nothing is written by this step.**',
  'read.button': 'Read the camera',
  'read.camera': 'Firmware {version}, serial {serial}.',
  'read.noSerial': 'not reported',
  'state.scan':
    'All four fields hold the Seek Scan values: this camera can be converted to a Mosaic 206x156.',
  'state.mosaic':
    'All four fields hold the Mosaic 206x156 values: this camera is already converted. It can be converted back to a Seek Scan.',
  'state.mixed':
    "The four fields are neither all Seek Scan values nor all Mosaic values, so this tab will not convert this camera. The table shows each field's value.",
  'fields.caption': 'The four fields that name the model',
  'fields.field': 'Field',
  'fields.offset': 'Offset in the block',
  'fields.current': 'On this camera',
  'fields.neither': 'neither',
  'write.title': 'Convert',
  'write.description':
    'A conversion rewrites only these four fields; every other byte of the block, the serial and the calibration included, is written back exactly as it was read. The camera erases the whole 64 KiB block and programs it again, then the block is read back and compared byte for byte. **This tab writes to flash.**',
  'write.toMosaic': 'Convert to Mosaic',
  'write.toScan': 'Convert back to Scan',
  'backup.note':
    '**Download the backup first: the write buttons stay off until you do.** A power cut or an unplug during the few seconds of the write can leave the block blank, which loses the serial and the calibration. Keep the file: Restore below writes it back.',
  'backup.button': 'Download the backup (64 KiB)',
  'backup.needed': 'Download the backup to enable the write buttons.',
  'backup.saved': 'Backup downloaded: {file}',
  'confirm.title': 'Confirm the write',
  'confirm.text':
    'Erase and reprogram the factory block of this camera now? Keep it plugged in until the result shows.',
  'confirm.write': 'Write now',
  'outcome.done':
    'Written, and the block read back equals what was written. Unplug the camera and plug it in again: the host software reads the block when it opens the camera.',
  'outcome.mismatch':
    'THE BLOCK READ BACK DOES NOT MATCH what was written (bytes that differ: {count}). Do not unplug the camera: choose the backup you downloaded under Restore below and write it back.',
  'outcome.failed':
    'The write did not finish: see the log. If it failed at the commit, the block may be damaged: read the camera again and use Restore with the backup you downloaded.',
  'restore.title': 'Restore from a backup file',
  'restore.description':
    "Writes a backup of **this** camera back to its factory block. Only a 64 KiB file is accepted whose four fields are all Seek Scan or all Mosaic values and whose ids and serial are this camera's, so one camera's calibration cannot be written to another.",
  'restore.pick': 'Choose a backup file',
  'restore.button': 'Write the backup to the camera',
  'restore.needsRead': 'Read the camera first.',
  'restore.same': 'the camera already holds exactly this file; there is nothing to write.',
  'restore.changes': 'accepted. Bytes that would change: {count}.',
  'restore.refused.size':
    'refused: the file is {length} bytes; a factory block backup is exactly 65536.',
  'restore.refused.header': 'refused: the file does not start with the factory block header.',
  'restore.refused.state': 'refused: its four fields are not all Seek Scan or all Mosaic values.',
  'restore.refused.identity':
    'refused: the file belongs to another camera (its serial {fileSerial}, this camera {cameraSerial}).',
  'restore.refused.identityUnknown':
    "refused: this camera's block holds no serial and the camera reports none, so the file cannot be matched to it.",
  log: 'Seek Scan log',
} as const satisfies NamespaceMessages;
