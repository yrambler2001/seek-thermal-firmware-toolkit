/**
 * Namespace `scan` (lv), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Vēl nav nolasīts.',
  'status.reading': 'Nolasa rūpnīcas bloku ...',
  'status.read.scan': 'Nolasīts: kamera sevi pieteic kā Seek Scan.',
  'status.read.mosaic': 'Nolasīts: kamera sevi pieteic kā Mosaic 206x156.',
  'status.read.mixed': 'Nolasīts: četri lauki neatbilst nevienam modelim, tāpēc nav ko pārveidot.',
  'status.writing': 'Raksta rūpnīcas bloku — neatvienojiet kameru ...',
  'status.written': 'Ierakstīts un pārbaudīts. Atvienojiet kameru un pievienojiet to vēlreiz.',
  'status.mismatch': 'Atpakaļ nolasītais bloks nesakrīt. Skatiet ziņojumu virs žurnāla.',
  'read.title': 'Nolasīt rūpnīcas bloku',
  'read.description':
    'Nolasa aparātprogrammatūras versiju un rūpnīcas bloku adresē `0x14020000` (64 KB, divreiz; abiem nolasījumiem jāsakrīt). Tiek pieņemta tikai aparātprogrammatūra 3.8.1.24. **Šajā solī nekas netiek ierakstīts.**',
  'read.button': 'Nolasīt kameru',
  'read.camera': 'Aparātprogrammatūra {version}, sērijas numurs {serial}.',
  'read.noSerial': 'nav paziņots',
  'state.scan':
    'Visos četros laukos ir Seek Scan vērtības: šo kameru var pārveidot par Mosaic 206x156.',
  'state.mosaic':
    'Visos četros laukos ir Mosaic 206x156 vērtības: šī kamera jau ir pārveidota. To var pārveidot atpakaļ par Seek Scan.',
  'state.mixed':
    'Četros laukos nav ne visu Seek Scan, ne visu Mosaic vērtību, tāpēc šī cilne šo kameru nepārveidos. Tabulā redzama katra lauka vērtība.',
  'fields.caption': 'Četri lauki, kas nosaka modeli',
  'fields.field': 'Lauks',
  'fields.offset': 'Nobīde blokā',
  'fields.current': 'Šajā kamerā',
  'fields.neither': 'neviens',
  'write.title': 'Pārveidot',
  'write.description':
    'Pārveidošana pārraksta tikai šos četrus laukus; katrs cits bloka baits, ieskaitot sērijas numuru un kalibrēšanu, tiek ierakstīts atpakaļ tieši tāds, kāds tika nolasīts. Kamera izdzēš visu 64 KB bloku un ieprogrammē to no jauna, pēc tam bloks tiek nolasīts atpakaļ un salīdzināts pa baitam. **Šī cilne raksta zibatmiņā.**',
  'write.toMosaic': 'Pārveidot par Mosaic',
  'write.toScan': 'Pārveidot atpakaļ par Scan',
  'backup.note':
    '**Vispirms lejupielādējiet rezerves kopiju: līdz tam rakstīšanas pogas ir izslēgtas.** Strāvas zudums vai atvienošana dažās rakstīšanas sekundēs var atstāt bloku tukšu, un tiktu zaudēts sērijas numurs un kalibrēšana. Saglabājiet failu: zemāk esošā „Atjaunošana” to ieraksta atpakaļ.',
  'backup.button': 'Lejupielādēt rezerves kopiju (64 KB)',
  'backup.needed': 'Lejupielādējiet rezerves kopiju, lai ieslēgtu rakstīšanas pogas.',
  'backup.saved': 'Rezerves kopija lejupielādēta: {file}',
  'confirm.title': 'Apstipriniet rakstīšanu',
  'confirm.text':
    'Vai tagad izdzēst un no jauna ieprogrammēt šīs kameras rūpnīcas bloku? Neatvienojiet to, līdz parādās rezultāts.',
  'confirm.write': 'Rakstīt tagad',
  'outcome.done':
    'Ierakstīts, un atpakaļ nolasītais bloks ir vienāds ar ierakstīto. Atvienojiet kameru un pievienojiet to vēlreiz: datora programma nolasa bloku, kad atver kameru.',
  'outcome.mismatch':
    'ATPAKAĻ NOLASĪTAIS BLOKS NESAKRĪT ar ierakstīto (atšķirīgo baitu: {count}). Neatvienojiet kameru: zemāk sadaļā „Atjaunošana” izvēlieties lejupielādēto rezerves kopiju un ierakstiet to atpakaļ.',
  'outcome.failed':
    'Rakstīšana netika pabeigta: skatiet žurnālu. Ja tā neizdevās apstiprināšanas brīdī, bloks var būt bojāts: nolasiet kameru vēlreiz un izmantojiet „Atjaunošanu” ar lejupielādēto rezerves kopiju.',
  'restore.title': 'Atjaunošana no rezerves kopijas faila',
  'restore.description':
    'Ieraksta **šīs** kameras rezerves kopiju atpakaļ tās rūpnīcas blokā. Tiek pieņemts tikai 64 KB fails, kura četros laukos ir visas Seek Scan vai visas Mosaic vērtības un kura identifikatori un sērijas numurs pieder šai kamerai, lai vienas kameras kalibrēšanu nevarētu ierakstīt citā.',
  'restore.pick': 'Izvēlēties rezerves kopijas failu',
  'restore.button': 'Ierakstīt rezerves kopiju kamerā',
  'restore.needsRead': 'Vispirms nolasiet kameru.',
  'restore.same': 'kamerā jau ir tieši šis fails; nav ko ierakstīt.',
  'restore.changes': 'pieņemts. Baiti, kas mainītos: {count}.',
  'restore.refused.size':
    'noraidīts: fails ir {length} baiti; rūpnīcas bloka rezerves kopija ir tieši 65536.',
  'restore.refused.header': 'noraidīts: fails nesākas ar rūpnīcas bloka galveni.',
  'restore.refused.state':
    'noraidīts: tā četros laukos nav visu Seek Scan vai visu Mosaic vērtību.',
  'restore.refused.identity':
    'noraidīts: fails pieder citai kamerai (tā sērijas numurs {fileSerial}, šīs kameras {cameraSerial}).',
  'restore.refused.identityUnknown':
    'noraidīts: šīs kameras blokā nav sērijas numura un kamera to nepaziņo, tāpēc failu nevar ar to sasaistīt.',
  log: 'Seek Scan žurnāls',
} satisfies Translation<'scan', 'lv'>;
