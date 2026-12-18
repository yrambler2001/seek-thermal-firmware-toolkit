/**
 * Namespace `scan` (sr), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Još nije pročitano.',
  'status.reading': 'Čitanje fabričkog bloka ...',
  'status.read.scan': 'Pročitano: kamera se predstavlja kao Seek Scan.',
  'status.read.mosaic': 'Pročitano: kamera se predstavlja kao Mosaic 206x156.',
  'status.read.mixed':
    'Pročitano: četiri polja ne odgovaraju nijednom modelu, pa nema šta da se konvertuje.',
  'status.writing': 'Upis fabričkog bloka — ne isključujte kameru ...',
  'status.written': 'Upisano i provereno. Isključite kameru i ponovo je priključite.',
  'status.mismatch': 'Ponovo pročitani blok se ne poklapa. Pogledajte poruku iznad dnevnika.',
  'read.title': 'Pročitaj fabrički blok',
  'read.description':
    'Čita verziju firmvera i fabrički blok na adresi `0x14020000` (64 KB, dvaput; oba čitanja moraju da se poklope). Prihvata se samo firmver 3.8.1.24. **U ovom koraku se ništa ne upisuje.**',
  'read.button': 'Pročitaj kameru',
  'read.camera': 'Firmver {version}, serijski broj {serial}.',
  'read.noSerial': 'nije prijavljen',
  'state.scan':
    'Sva četiri polja imaju vrednosti Seek Scan: ova kamera može da se konvertuje u Mosaic 206x156.',
  'state.mosaic':
    'Sva četiri polja imaju vrednosti Mosaic 206x156: ova kamera je već konvertovana. Može da se konvertuje nazad u Seek Scan.',
  'state.mixed':
    'Četiri polja nemaju ni sve vrednosti Seek Scan ni sve vrednosti Mosaic, pa ova kartica neće konvertovati ovu kameru. Tabela prikazuje vrednost svakog polja.',
  'fields.caption': 'Četiri polja koja određuju model',
  'fields.field': 'Polje',
  'fields.offset': 'Pomak u bloku',
  'fields.current': 'Na ovoj kameri',
  'fields.neither': 'nijedan',
  'write.title': 'Konvertuj',
  'write.description':
    'Konverzija prepisuje samo ova četiri polja; svaki drugi bajt bloka, uključujući serijski broj i kalibraciju, upisuje se nazad tačno onako kako je pročitan. Kamera briše ceo blok od 64 KB i ponovo ga programira, a zatim se blok ponovo čita i poredi bajt po bajt. **Ova kartica upisuje u fleš memoriju.**',
  'write.toMosaic': 'Konvertuj u Mosaic',
  'write.toScan': 'Konvertuj nazad u Scan',
  'backup.note':
    '**Prvo preuzmite rezervnu kopiju: do tada su dugmad za upis isključena.** Nestanak napajanja ili isključivanje tokom nekoliko sekundi upisa može da ostavi blok prazan, pa se serijski broj i kalibracija gube. Sačuvajte datoteku: „Vraćanje“ ispod je upisuje nazad.',
  'backup.button': 'Preuzmi rezervnu kopiju (64 KB)',
  'backup.needed': 'Preuzmite rezervnu kopiju da biste uključili dugmad za upis.',
  'backup.saved': 'Rezervna kopija preuzeta: {file}',
  'confirm.title': 'Potvrdite upis',
  'confirm.text':
    'Obrisati i ponovo programirati fabrički blok ove kamere sada? Držite je priključenu dok se ne pojavi rezultat.',
  'confirm.write': 'Upiši sada',
  'outcome.done':
    'Upisano, i ponovo pročitani blok je jednak upisanom. Isključite kameru i ponovo je priključite: program na računaru čita blok kada otvara kameru.',
  'outcome.mismatch':
    'PONOVO PROČITANI BLOK SE NE POKLAPA sa upisanim (bajtova koji se razlikuju: {count}). Ne isključujte kameru: u odeljku „Vraćanje“ ispod izaberite preuzetu rezervnu kopiju i upišite je nazad.',
  'outcome.failed':
    'Upis nije završen: pogledajte dnevnik. Ako nije uspeo pri potvrđivanju, blok može biti oštećen: ponovo pročitajte kameru i upotrebite „Vraćanje“ sa preuzetom rezervnom kopijom.',
  'restore.title': 'Vraćanje iz datoteke rezervne kopije',
  'restore.description':
    'Upisuje rezervnu kopiju **ove** kamere nazad u njen fabrički blok. Prihvata se samo datoteka od 64 KB čija četiri polja imaju sve vrednosti Seek Scan ili sve vrednosti Mosaic i čiji identifikatori i serijski broj pripadaju ovoj kameri, tako da kalibracija jedne kamere ne može da se upiše u drugu.',
  'restore.pick': 'Izaberi datoteku rezervne kopije',
  'restore.button': 'Upiši rezervnu kopiju u kameru',
  'restore.needsRead': 'Prvo pročitajte kameru.',
  'restore.same': 'kamera već sadrži tačno ovu datoteku; nema šta da se upiše.',
  'restore.changes': 'prihvaćeno. Bajtova koji bi se promenili: {count}.',
  'restore.refused.size':
    'odbijeno: datoteka ima {length} bajtova; rezervna kopija fabričkog bloka ima tačno 65536.',
  'restore.refused.header': 'odbijeno: datoteka ne počinje zaglavljem fabričkog bloka.',
  'restore.refused.state':
    'odbijeno: njena četiri polja nemaju sve vrednosti Seek Scan ni sve vrednosti Mosaic.',
  'restore.refused.identity':
    'odbijeno: datoteka pripada drugoj kameri (njen serijski broj {fileSerial}, ova kamera {cameraSerial}).',
  'restore.refused.identityUnknown':
    'odbijeno: blok ove kamere ne sadrži serijski broj, a kamera ga ne prijavljuje, pa datoteka ne može da se poveže sa njom.',
  log: 'Dnevnik Seek Scan',
} satisfies Translation<'scan', 'sr'>;
