/**
 * Namespace `scan` (sl), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Še ni prebrano.',
  'status.reading': 'Branje tovarniškega bloka ...',
  'status.read.scan': 'Prebrano: kamera se predstavlja kot Seek Scan.',
  'status.read.mosaic': 'Prebrano: kamera se predstavlja kot Mosaic 206x156.',
  'status.read.mixed':
    'Prebrano: štiri polja se ne ujemajo z nobenim modelom, zato ni mogoče ničesar pretvoriti.',
  'status.writing': 'Pisanje tovarniškega bloka — kamere ne odklapljajte ...',
  'status.written': 'Zapisano in preverjeno. Odklopite kamero in jo znova priklopite.',
  'status.mismatch': 'Ponovno prebrani blok se ne ujema. Glejte sporočilo nad dnevnikom.',
  'read.title': 'Preberi tovarniški blok',
  'read.description':
    'Prebere različico vdelane programske opreme in tovarniški blok na naslovu `0x14020000` (64 KB, dvakrat; obe branji se morata ujemati). Sprejeta je samo različica 3.8.1.24. **V tem koraku se nič ne zapiše.**',
  'read.button': 'Preberi kamero',
  'read.camera': 'Vdelana programska oprema {version}, serijska številka {serial}.',
  'read.noSerial': 'ni sporočena',
  'state.scan':
    'Vsa štiri polja imajo vrednosti Seek Scan: to kamero je mogoče pretvoriti v Mosaic 206x156.',
  'state.mosaic':
    'Vsa štiri polja imajo vrednosti Mosaic 206x156: ta kamera je že pretvorjena. Mogoče jo je pretvoriti nazaj v Seek Scan.',
  'state.mixed':
    'Štiri polja nimajo niti vseh vrednosti Seek Scan niti vseh vrednosti Mosaic, zato ta zavihek te kamere ne bo pretvoril. Tabela prikazuje vrednost vsakega polja.',
  'fields.caption': 'Štiri polja, ki določajo model',
  'fields.field': 'Polje',
  'fields.offset': 'Odmik v bloku',
  'fields.current': 'Na tej kameri',
  'fields.neither': 'nobeden',
  'write.title': 'Pretvori',
  'write.description':
    'Pretvorba prepiše samo ta štiri polja; vsak drug bajt bloka, vključno s serijsko številko in kalibracijo, se zapiše nazaj natanko tak, kot je bil prebran. Kamera izbriše celoten 64-KB blok in ga znova sprogramira, nato se blok ponovno prebere in primerja bajt za bajtom. **Ta zavihek piše v pomnilnik flash.**',
  'write.toMosaic': 'Pretvori v Mosaic',
  'write.toScan': 'Pretvori nazaj v Scan',
  'backup.note':
    '**Najprej prenesite varnostno kopijo: do takrat so gumbi za pisanje izklopljeni.** Izpad napajanja ali odklop med nekaj sekundami pisanja lahko pusti blok prazen, s tem pa se izgubita serijska številka in kalibracija. Datoteko shranite: »Obnovitev« spodaj jo zapiše nazaj.',
  'backup.button': 'Prenesi varnostno kopijo (64 KB)',
  'backup.needed': 'Prenesite varnostno kopijo, da se vklopijo gumbi za pisanje.',
  'backup.saved': 'Varnostna kopija prenesena: {file}',
  'confirm.title': 'Potrdite pisanje',
  'confirm.text':
    'Ali želite zdaj izbrisati in znova sprogramirati tovarniški blok te kamere? Ne odklapljajte je, dokler se ne prikaže rezultat.',
  'confirm.write': 'Zapiši zdaj',
  'outcome.done':
    'Zapisano in ponovno prebrani blok je enak zapisanemu. Odklopite kamero in jo znova priklopite: program v računalniku prebere blok, ko odpre kamero.',
  'outcome.mismatch':
    'PONOVNO PREBRANI BLOK SE NE UJEMA z zapisanim (različnih bajtov: {count}). Kamere ne odklapljajte: pod »Obnovitev« spodaj izberite preneseno varnostno kopijo in jo zapišite nazaj.',
  'outcome.failed':
    'Pisanje se ni končalo: glejte dnevnik. Če je spodletelo pri potrditvi, je blok morda poškodovan: kamero preberite znova in uporabite »Obnovitev« s preneseno varnostno kopijo.',
  'restore.title': 'Obnovitev iz datoteke varnostne kopije',
  'restore.description':
    'Zapiše varnostno kopijo **te** kamere nazaj v njen tovarniški blok. Sprejeta je samo 64-KB datoteka, katere štiri polja imajo vse vrednosti Seek Scan ali vse vrednosti Mosaic in katere identifikatorji in serijska številka pripadajo tej kameri, tako da kalibracije ene kamere ni mogoče zapisati v drugo.',
  'restore.pick': 'Izberi datoteko varnostne kopije',
  'restore.button': 'Zapiši varnostno kopijo v kamero',
  'restore.needsRead': 'Najprej preberite kamero.',
  'restore.same': 'kamera že vsebuje natanko to datoteko; ničesar ni treba zapisati.',
  'restore.changes': 'sprejeto. Bajti, ki bi se spremenili: {count}.',
  'restore.refused.size':
    'zavrnjeno: datoteka ima {length} bajtov; varnostna kopija tovarniškega bloka ima natanko 65536.',
  'restore.refused.header': 'zavrnjeno: datoteka se ne začne z glavo tovarniškega bloka.',
  'restore.refused.state':
    'zavrnjeno: njena štiri polja nimajo vseh vrednosti Seek Scan niti vseh vrednosti Mosaic.',
  'restore.refused.identity':
    'zavrnjeno: datoteka pripada drugi kameri (njena serijska številka {fileSerial}, ta kamera {cameraSerial}).',
  'restore.refused.identityUnknown':
    'zavrnjeno: blok te kamere ne vsebuje serijske številke in kamera je ne sporoča, zato datoteke ni mogoče povezati z njo.',
  log: 'Dnevnik Seek Scan',
} satisfies Translation<'scan', 'sl'>;
