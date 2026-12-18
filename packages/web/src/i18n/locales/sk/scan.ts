/**
 * Namespace `scan` (sk), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Zatiaľ neprečítané.',
  'status.reading': 'Čítanie továrenského bloku ...',
  'status.read.scan': 'Prečítané: kamera sa hlási ako Seek Scan.',
  'status.read.mosaic': 'Prečítané: kamera sa hlási ako Mosaic 206x156.',
  'status.read.mixed':
    'Prečítané: štyri polia nezodpovedajú žiadnemu modelu, takže nie je čo previesť.',
  'status.writing': 'Zápis továrenského bloku — kameru neodpájajte ...',
  'status.written': 'Zapísané a overené. Odpojte kameru a znova ju pripojte.',
  'status.mismatch': 'Spätne prečítaný blok nesúhlasí. Pozrite správu nad protokolom.',
  'read.title': 'Prečítať továrenský blok',
  'read.description':
    'Prečíta verziu firmvéru a továrenský blok na adrese `0x14020000` (64 KB, dvakrát; obe čítania sa musia zhodovať). Prijíma sa len firmvér 3.8.1.24. **V tomto kroku sa nič nezapisuje.**',
  'read.button': 'Prečítať kameru',
  'read.camera': 'Firmvér {version}, sériové číslo {serial}.',
  'read.noSerial': 'neuvedené',
  'state.scan':
    'Všetky štyri polia majú hodnoty Seek Scan: túto kameru možno previesť na Mosaic 206x156.',
  'state.mosaic':
    'Všetky štyri polia majú hodnoty Mosaic 206x156: kamera je už prevedená. Možno ju previesť späť na Seek Scan.',
  'state.mixed':
    'Štyri polia nemajú ani všetky hodnoty Seek Scan, ani všetky hodnoty Mosaic, takže táto karta kameru neprevedie. Tabuľka ukazuje hodnotu každého poľa.',
  'fields.caption': 'Štyri polia, ktoré určujú model',
  'fields.field': 'Pole',
  'fields.offset': 'Posun v bloku',
  'fields.current': 'V tejto kamere',
  'fields.neither': 'žiadny',
  'write.title': 'Previesť',
  'write.description':
    'Prevod prepíše len tieto štyri polia; každý iný bajt bloku, vrátane sériového čísla a kalibrácie, sa zapíše späť presne tak, ako bol prečítaný. Kamera zmaže celý blok 64 KB a znova ho naprogramuje, potom sa blok prečíta späť a porovná bajt po bajte. **Táto karta zapisuje do flash pamäte.**',
  'write.toMosaic': 'Previesť na Mosaic',
  'write.toScan': 'Previesť späť na Scan',
  'backup.note':
    '**Najprv stiahnite zálohu: dovtedy sú tlačidlá zápisu vypnuté.** Výpadok napájania alebo odpojenie počas niekoľkých sekúnd zápisu môže nechať blok prázdny a sériové číslo aj kalibrácia sa stratia. Súbor si uschovajte: „Obnovenie“ nižšie ho zapíše späť.',
  'backup.button': 'Stiahnuť zálohu (64 KB)',
  'backup.needed': 'Stiahnite zálohu, aby sa zapli tlačidlá zápisu.',
  'backup.saved': 'Záloha stiahnutá: {file}',
  'confirm.title': 'Potvrďte zápis',
  'confirm.text':
    'Zmazať a znova naprogramovať továrenský blok tejto kamery teraz? Nechajte ju pripojenú, kým sa neukáže výsledok.',
  'confirm.write': 'Zapísať teraz',
  'outcome.done':
    'Zapísané a spätne prečítaný blok sa rovná zapísanému. Odpojte kameru a znova ju pripojte: program v počítači číta blok, keď kameru otvára.',
  'outcome.mismatch':
    'SPÄTNE PREČÍTANÝ BLOK NESÚHLASÍ so zapísaným (líšiacich sa bajtov: {count}). Kameru neodpájajte: v časti „Obnovenie“ nižšie vyberte stiahnutú zálohu a zapíšte ju späť.',
  'outcome.failed':
    'Zápis sa nedokončil: pozrite protokol. Ak zlyhal pri potvrdení, blok môže byť poškodený: prečítajte kameru znova a použite „Obnovenie“ so stiahnutou zálohou.',
  'restore.title': 'Obnovenie zo súboru zálohy',
  'restore.description':
    'Zapíše zálohu **tejto** kamery späť do jej továrenského bloku. Prijíma sa len súbor s veľkosťou 64 KB, ktorého štyri polia majú všetky hodnoty Seek Scan alebo všetky hodnoty Mosaic a ktorého identifikátory a sériové číslo patria tejto kamere, takže kalibráciu jednej kamery nemožno zapísať do inej.',
  'restore.pick': 'Vybrať súbor zálohy',
  'restore.button': 'Zapísať zálohu do kamery',
  'restore.needsRead': 'Najprv prečítajte kameru.',
  'restore.same': 'kamera už obsahuje presne tento súbor; nie je čo zapisovať.',
  'restore.changes': 'prijaté. Bajtov, ktoré by sa zmenili: {count}.',
  'restore.refused.size':
    'odmietnuté: súbor má {length} bajtov; záloha továrenského bloku má presne 65536.',
  'restore.refused.header': 'odmietnuté: súbor sa nezačína hlavičkou továrenského bloku.',
  'restore.refused.state':
    'odmietnuté: jeho štyri polia nemajú všetky hodnoty Seek Scan ani všetky hodnoty Mosaic.',
  'restore.refused.identity':
    'odmietnuté: súbor patrí inej kamere (jeho sériové číslo {fileSerial}, tejto kamery {cameraSerial}).',
  'restore.refused.identityUnknown':
    'odmietnuté: blok tejto kamery neobsahuje sériové číslo a kamera žiadne nehlási, takže súbor k nej nemožno priradiť.',
  log: 'Protokol Seek Scan',
} satisfies Translation<'scan', 'sk'>;
