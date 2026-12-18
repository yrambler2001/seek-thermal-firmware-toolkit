/**
 * Namespace `scan` (hu), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Még nincs beolvasva.',
  'status.reading': 'A gyári blokk olvasása ...',
  'status.read.scan': 'Beolvasva: a kamera Seek Scanként jelentkezik.',
  'status.read.mosaic': 'Beolvasva: a kamera Mosaic 206x156-ként jelentkezik.',
  'status.read.mixed':
    'Beolvasva: a négy mező egyik modellnek sem felel meg, így nincs mit átalakítani.',
  'status.writing': 'A gyári blokk írása — ne húzza ki a kamerát ...',
  'status.written': 'Megírva és ellenőrizve. Húzza ki a kamerát, majd csatlakoztassa újra.',
  'status.mismatch': 'A visszaolvasott blokk nem egyezik. Lásd a napló feletti üzenetet.',
  'read.title': 'A gyári blokk olvasása',
  'read.description':
    'Beolvassa a firmware verzióját és a gyári blokkot a `0x14020000` címen (64 KB, kétszer; a két olvasásnak egyeznie kell). Csak a 3.8.1.24-es firmware fogadható el. **Ebben a lépésben semmi sem íródik.**',
  'read.button': 'Kamera beolvasása',
  'read.camera': 'Firmware {version}, sorozatszám {serial}.',
  'read.noSerial': 'nincs jelentve',
  'state.scan':
    'Mind a négy mező a Seek Scan értékeit tartalmazza: ez a kamera átalakítható Mosaic 206x156-tá.',
  'state.mosaic':
    'Mind a négy mező a Mosaic 206x156 értékeit tartalmazza: ez a kamera már át van alakítva. Visszaalakítható Seek Scanné.',
  'state.mixed':
    'A négy mező sem csupa Seek Scan, sem csupa Mosaic értéket nem tartalmaz, ezért ez a lap nem alakítja át a kamerát. A táblázat minden mező értékét mutatja.',
  'fields.caption': 'A modellt megadó négy mező',
  'fields.field': 'Mező',
  'fields.offset': 'Eltolás a blokkban',
  'fields.current': 'Ezen a kamerán',
  'fields.neither': 'egyik sem',
  'write.title': 'Átalakítás',
  'write.description':
    'Az átalakítás csak ezt a négy mezőt írja át; a blokk minden más bájtja, a sorozatszámot és a kalibrációt is beleértve, pontosan úgy íródik vissza, ahogy beolvasták. A kamera törli a teljes 64 KB-os blokkot és újraprogramozza, majd a blokkot visszaolvassuk és bájtról bájtra összevetjük. **Ez a lap a flashbe ír.**',
  'write.toMosaic': 'Átalakítás Mosaic-ká',
  'write.toScan': 'Vissza Scanné',
  'backup.note':
    '**Előbb töltse le a biztonsági mentést: addig az írógombok ki vannak kapcsolva.** Ha az írás néhány másodperce alatt áramszünet lesz vagy kihúzzák a kamerát, a blokk üresen maradhat, és elvész a sorozatszám és a kalibráció. Őrizze meg a fájlt: a lenti „Visszaállítás” visszaírja.',
  'backup.button': 'Biztonsági mentés letöltése (64 KB)',
  'backup.needed': 'Töltse le a biztonsági mentést az írógombok bekapcsolásához.',
  'backup.saved': 'Biztonsági mentés letöltve: {file}',
  'confirm.title': 'Írás megerősítése',
  'confirm.text':
    'Most törli és újraprogramozza a kamera gyári blokkját? Ne húzza ki, amíg meg nem jelenik az eredmény.',
  'confirm.write': 'Írás most',
  'outcome.done':
    'Megírva, és a visszaolvasott blokk megegyezik a megírttal. Húzza ki a kamerát, majd csatlakoztassa újra: a számítógépes program a kamera megnyitásakor olvassa be a blokkot.',
  'outcome.mismatch':
    'A VISSZAOLVASOTT BLOKK NEM EGYEZIK a megírttal (eltérő bájtok: {count}). Ne húzza ki a kamerát: a lenti „Visszaállítás” résznél válassza ki a letöltött biztonsági mentést, és írja vissza.',
  'outcome.failed':
    'Az írás nem fejeződött be: lásd a naplót. Ha a véglegesítésnél hiúsult meg, a blokk sérült lehet: olvassa be újra a kamerát, és használja a „Visszaállítás”-t a letöltött biztonsági mentéssel.',
  'restore.title': 'Visszaállítás biztonsági mentés fájlból',
  'restore.description':
    'Visszaírja **ennek** a kamerának a biztonsági mentését a gyári blokkjába. Csak olyan 64 KB-os fájl fogadható el, amelynek négy mezője csupa Seek Scan vagy csupa Mosaic értéket tartalmaz, és amelynek azonosítói és sorozatszáma ehhez a kamerához tartoznak, így egy kamera kalibrációja nem kerülhet egy másikra.',
  'restore.pick': 'Biztonsági mentés fájl kiválasztása',
  'restore.button': 'Biztonsági mentés írása a kamerára',
  'restore.needsRead': 'Előbb olvassa be a kamerát.',
  'restore.same': 'a kamera már pontosan ezt a fájlt tartalmazza; nincs mit írni.',
  'restore.changes': 'elfogadva. Megváltozó bájtok: {count}.',
  'restore.refused.size':
    'elutasítva: a fájl {length} bájtos; a gyári blokk mentése pontosan 65536 bájt.',
  'restore.refused.header': 'elutasítva: a fájl nem a gyári blokk fejlécével kezdődik.',
  'restore.refused.state':
    'elutasítva: a négy mezője nem csupa Seek Scan vagy csupa Mosaic értéket tartalmaz.',
  'restore.refused.identity':
    'elutasítva: a fájl egy másik kameráé (sorozatszáma {fileSerial}, ennek a kamerának {cameraSerial}).',
  'restore.refused.identityUnknown':
    'elutasítva: ennek a kamerának a blokkja nem tartalmaz sorozatszámot, és a kamera sem jelent ilyet, így a fájl nem párosítható hozzá.',
  log: 'Seek Scan napló',
} satisfies Translation<'scan', 'hu'>;
