/**
 * Namespace `scan` (de), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Noch nicht gelesen.',
  'status.reading': 'Werksblock wird gelesen ...',
  'status.read.scan': 'Gelesen: Die Kamera gibt sich als Seek Scan aus.',
  'status.read.mosaic': 'Gelesen: Die Kamera gibt sich als Mosaic 206x156 aus.',
  'status.read.mixed':
    'Gelesen: Die vier Felder passen zu keinem der beiden Modelle, daher lässt sich nichts umwandeln.',
  'status.writing': 'Werksblock wird geschrieben — Kamera angeschlossen lassen ...',
  'status.written': 'Geschrieben und geprüft. Kamera abziehen und wieder anstecken.',
  'status.mismatch':
    'Der zurückgelesene Block stimmt nicht überein. Siehe die Meldung über dem Protokoll.',
  'read.title': 'Werksblock lesen',
  'read.description':
    'Liest die Firmware-Version und den Werksblock bei `0x14020000` (64 KB, zweimal; beide Lesevorgänge müssen übereinstimmen). Nur Firmware 3.8.1.24 wird angenommen. **In diesem Schritt wird nichts geschrieben.**',
  'read.button': 'Kamera lesen',
  'read.camera': 'Firmware {version}, Seriennummer {serial}.',
  'read.noSerial': 'nicht gemeldet',
  'state.scan':
    'Alle vier Felder enthalten die Werte der Seek Scan: Diese Kamera lässt sich in eine Mosaic 206x156 umwandeln.',
  'state.mosaic':
    'Alle vier Felder enthalten die Werte der Mosaic 206x156: Diese Kamera ist bereits umgewandelt. Sie lässt sich zurück in eine Seek Scan umwandeln.',
  'state.mixed':
    'Die vier Felder enthalten weder alle Werte der Seek Scan noch alle der Mosaic, daher wandelt dieser Tab diese Kamera nicht um. Die Tabelle zeigt den Wert jedes Felds.',
  'fields.caption': 'Die vier Felder, die das Modell angeben',
  'fields.field': 'Feld',
  'fields.offset': 'Offset im Block',
  'fields.current': 'Auf dieser Kamera',
  'fields.neither': 'keines',
  'write.title': 'Umwandeln',
  'write.description':
    'Eine Umwandlung schreibt nur diese vier Felder neu; jedes andere Byte des Blocks, Seriennummer und Kalibrierung eingeschlossen, wird genau so zurückgeschrieben, wie es gelesen wurde. Die Kamera löscht den ganzen 64-KB-Block und programmiert ihn neu, danach wird der Block zurückgelesen und Byte für Byte verglichen. **Dieser Tab schreibt in den Flash.**',
  'write.toMosaic': 'In Mosaic umwandeln',
  'write.toScan': 'Zurück in Scan umwandeln',
  'backup.note':
    '**Laden Sie zuerst die Sicherung herunter: Bis dahin bleiben die Schreibknöpfe aus.** Ein Stromausfall oder Abziehen während der wenigen Sekunden des Schreibens kann den Block leer hinterlassen, womit Seriennummer und Kalibrierung verloren sind. Bewahren Sie die Datei auf: „Wiederherstellen“ unten schreibt sie zurück.',
  'backup.button': 'Sicherung herunterladen (64 KB)',
  'backup.needed': 'Laden Sie die Sicherung herunter, um die Schreibknöpfe freizugeben.',
  'backup.saved': 'Sicherung heruntergeladen: {file}',
  'confirm.title': 'Schreiben bestätigen',
  'confirm.text':
    'Den Werksblock dieser Kamera jetzt löschen und neu programmieren? Lassen Sie sie angeschlossen, bis das Ergebnis erscheint.',
  'confirm.write': 'Jetzt schreiben',
  'outcome.done':
    'Geschrieben, und der zurückgelesene Block entspricht dem geschriebenen. Kamera abziehen und wieder anstecken: Die Software auf dem Rechner liest den Block, wenn sie die Kamera öffnet.',
  'outcome.mismatch':
    'DER ZURÜCKGELESENE BLOCK STIMMT NICHT mit dem geschriebenen überein (abweichende Bytes: {count}). Kamera nicht abziehen: Wählen Sie unter „Wiederherstellen“ die heruntergeladene Sicherung und schreiben Sie sie zurück.',
  'outcome.failed':
    'Das Schreiben wurde nicht abgeschlossen: siehe Protokoll. Schlug es beim Commit fehl, kann der Block beschädigt sein: Kamera erneut lesen und mit der heruntergeladenen Sicherung „Wiederherstellen“ verwenden.',
  'restore.title': 'Aus einer Sicherungsdatei wiederherstellen',
  'restore.description':
    'Schreibt eine Sicherung **dieser** Kamera zurück in ihren Werksblock. Angenommen wird nur eine 64-KB-Datei, deren vier Felder alle Werte der Seek Scan oder alle der Mosaic enthalten und deren Kennungen und Seriennummer zu dieser Kamera gehören, damit die Kalibrierung einer Kamera nicht auf eine andere gelangt.',
  'restore.pick': 'Sicherungsdatei wählen',
  'restore.button': 'Sicherung auf die Kamera schreiben',
  'restore.needsRead': 'Lesen Sie zuerst die Kamera.',
  'restore.same': 'Die Kamera enthält bereits genau diese Datei; es gibt nichts zu schreiben.',
  'restore.changes': 'angenommen. Bytes, die sich ändern würden: {count}.',
  'restore.refused.size':
    'abgelehnt: Die Datei hat {length} Bytes; eine Sicherung des Werksblocks hat genau 65536.',
  'restore.refused.header': 'abgelehnt: Die Datei beginnt nicht mit dem Kopf des Werksblocks.',
  'restore.refused.state':
    'abgelehnt: Ihre vier Felder enthalten weder alle Werte der Seek Scan noch alle der Mosaic.',
  'restore.refused.identity':
    'abgelehnt: Die Datei gehört zu einer anderen Kamera (ihre Seriennummer {fileSerial}, diese Kamera {cameraSerial}).',
  'restore.refused.identityUnknown':
    'abgelehnt: Der Block dieser Kamera enthält keine Seriennummer und die Kamera meldet keine, daher lässt sich die Datei ihr nicht zuordnen.',
  log: 'Seek-Scan-Protokoll',
} satisfies Translation<'scan', 'de'>;
