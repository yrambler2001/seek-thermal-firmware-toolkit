/**
 * Namespace `scan` (lt), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Dar neperskaityta.',
  'status.reading': 'Skaitomas gamyklinis blokas ...',
  'status.read.scan': 'Perskaityta: kamera prisistato kaip Seek Scan.',
  'status.read.mosaic': 'Perskaityta: kamera prisistato kaip Mosaic 206x156.',
  'status.read.mixed':
    'Perskaityta: keturi laukai neatitinka nė vieno modelio, todėl nėra ką konvertuoti.',
  'status.writing': 'Rašomas gamyklinis blokas — neatjunkite kameros ...',
  'status.written': 'Įrašyta ir patikrinta. Atjunkite kamerą ir vėl ją prijunkite.',
  'status.mismatch': 'Atgal perskaitytas blokas nesutampa. Žr. pranešimą virš žurnalo.',
  'read.title': 'Perskaityti gamyklinį bloką',
  'read.description':
    'Perskaito mikroprogramos versiją ir gamyklinį bloką adresu `0x14020000` (64 KB, du kartus; abu skaitymai turi sutapti). Priimama tik mikroprograma 3.8.1.24. **Šiame žingsnyje niekas neįrašoma.**',
  'read.button': 'Perskaityti kamerą',
  'read.camera': 'Mikroprograma {version}, serijos numeris {serial}.',
  'read.noSerial': 'nepranešta',
  'state.scan':
    'Visuose keturiuose laukuose yra Seek Scan reikšmės: šią kamerą galima konvertuoti į Mosaic 206x156.',
  'state.mosaic':
    'Visuose keturiuose laukuose yra Mosaic 206x156 reikšmės: ši kamera jau konvertuota. Ją galima konvertuoti atgal į Seek Scan.',
  'state.mixed':
    'Keturiuose laukuose nėra nei visų Seek Scan, nei visų Mosaic reikšmių, todėl šis skirtukas šios kameros nekonvertuos. Lentelėje rodoma kiekvieno lauko reikšmė.',
  'fields.caption': 'Keturi laukai, nurodantys modelį',
  'fields.field': 'Laukas',
  'fields.offset': 'Poslinkis bloke',
  'fields.current': 'Šioje kameroje',
  'fields.neither': 'nė vienas',
  'write.title': 'Konvertuoti',
  'write.description':
    'Konvertavimas perrašo tik šiuos keturis laukus; kiekvienas kitas bloko baitas, įskaitant serijos numerį ir kalibravimą, įrašomas atgal lygiai toks, koks buvo perskaitytas. Kamera ištrina visą 64 KB bloką ir užprogramuoja jį iš naujo, tada blokas perskaitomas atgal ir palyginamas baitas po baito. **Šis skirtukas rašo į „flash“ atmintį.**',
  'write.toMosaic': 'Konvertuoti į Mosaic',
  'write.toScan': 'Konvertuoti atgal į Scan',
  'backup.note':
    '**Pirmiausia atsisiųskite atsarginę kopiją: iki tol rašymo mygtukai išjungti.** Dingus maitinimui ar atjungus kamerą per kelias rašymo sekundes, blokas gali likti tuščias ir būtų prarasti serijos numeris bei kalibravimas. Išsaugokite failą: toliau esantis „Atkūrimas“ jį įrašo atgal.',
  'backup.button': 'Atsisiųsti atsarginę kopiją (64 KB)',
  'backup.needed': 'Atsisiųskite atsarginę kopiją, kad įsijungtų rašymo mygtukai.',
  'backup.saved': 'Atsarginė kopija atsisiųsta: {file}',
  'confirm.title': 'Patvirtinkite rašymą',
  'confirm.text':
    'Ištrinti ir iš naujo užprogramuoti šios kameros gamyklinį bloką dabar? Neatjunkite jos, kol pasirodys rezultatas.',
  'confirm.write': 'Rašyti dabar',
  'outcome.done':
    'Įrašyta, o atgal perskaitytas blokas lygus įrašytam. Atjunkite kamerą ir vėl ją prijunkite: kompiuterio programa perskaito bloką, kai atveria kamerą.',
  'outcome.mismatch':
    'ATGAL PERSKAITYTAS BLOKAS NESUTAMPA su įrašytu (besiskiriančių baitų: {count}). Neatjunkite kameros: toliau skiltyje „Atkūrimas“ pasirinkite atsisiųstą atsarginę kopiją ir įrašykite ją atgal.',
  'outcome.failed':
    'Rašymas nebaigtas: žr. žurnalą. Jei nepavyko patvirtinimo metu, blokas gali būti sugadintas: vėl perskaitykite kamerą ir naudokite „Atkūrimą“ su atsisiųsta atsargine kopija.',
  'restore.title': 'Atkūrimas iš atsarginės kopijos failo',
  'restore.description':
    'Įrašo **šios** kameros atsarginę kopiją atgal į jos gamyklinį bloką. Priimamas tik 64 KB failas, kurio keturiuose laukuose yra visos Seek Scan arba visos Mosaic reikšmės, o identifikatoriai ir serijos numeris priklauso šiai kamerai, kad vienos kameros kalibravimas nepatektų į kitą.',
  'restore.pick': 'Pasirinkti atsarginės kopijos failą',
  'restore.button': 'Įrašyti atsarginę kopiją į kamerą',
  'restore.needsRead': 'Pirmiausia perskaitykite kamerą.',
  'restore.same': 'kameroje jau yra būtent šis failas; nėra ką įrašyti.',
  'restore.changes': 'priimta. Baitų, kurie pasikeistų: {count}.',
  'restore.refused.size':
    'atmesta: failas yra {length} baitų; gamyklinio bloko atsarginė kopija yra lygiai 65536.',
  'restore.refused.header': 'atmesta: failas neprasideda gamyklinio bloko antrašte.',
  'restore.refused.state':
    'atmesta: jo keturiuose laukuose nėra visų Seek Scan ar visų Mosaic reikšmių.',
  'restore.refused.identity':
    'atmesta: failas priklauso kitai kamerai (jo serijos numeris {fileSerial}, šios kameros {cameraSerial}).',
  'restore.refused.identityUnknown':
    'atmesta: šios kameros bloke nėra serijos numerio ir kamera jo nepraneša, todėl failo negalima susieti su ja.',
  log: 'Seek Scan žurnalas',
} satisfies Translation<'scan', 'lt'>;
