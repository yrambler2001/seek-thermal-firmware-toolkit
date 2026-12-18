/**
 * Namespace `scan` (cs), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Zatím nenačteno.',
  'status.reading': 'Čtení továrního bloku ...',
  'status.read.scan': 'Načteno: kamera se hlásí jako Seek Scan.',
  'status.read.mosaic': 'Načteno: kamera se hlásí jako Mosaic 206x156.',
  'status.read.mixed': 'Načteno: čtyři pole neodpovídají žádnému modelu, takže nelze nic převést.',
  'status.writing': 'Zápis továrního bloku — kameru neodpojujte ...',
  'status.written': 'Zapsáno a ověřeno. Odpojte kameru a znovu ji připojte.',
  'status.mismatch': 'Zpětně přečtený blok nesouhlasí. Viz zpráva nad protokolem.',
  'read.title': 'Přečíst tovární blok',
  'read.description':
    'Přečte verzi firmwaru a tovární blok na adrese `0x14020000` (64 KB, dvakrát; obě čtení se musí shodovat). Přijímá se jen firmware 3.8.1.24. **V tomto kroku se nic nezapisuje.**',
  'read.button': 'Přečíst kameru',
  'read.camera': 'Firmware {version}, sériové číslo {serial}.',
  'read.noSerial': 'neuvedeno',
  'state.scan':
    'Všechna čtyři pole mají hodnoty Seek Scan: tuto kameru lze převést na Mosaic 206x156.',
  'state.mosaic':
    'Všechna čtyři pole mají hodnoty Mosaic 206x156: kamera už je převedená. Lze ji převést zpět na Seek Scan.',
  'state.mixed':
    'Čtyři pole nemají ani všechny hodnoty Seek Scan, ani všechny hodnoty Mosaic, takže tato karta kameru nepřevede. Tabulka ukazuje hodnotu každého pole.',
  'fields.caption': 'Čtyři pole, která určují model',
  'fields.field': 'Pole',
  'fields.offset': 'Posun v bloku',
  'fields.current': 'V této kameře',
  'fields.neither': 'žádný',
  'write.title': 'Převést',
  'write.description':
    'Převod přepíše jen tato čtyři pole; každý jiný bajt bloku, včetně sériového čísla a kalibrace, se zapíše zpět přesně tak, jak byl přečten. Kamera smaže celý blok 64 KB a znovu ho naprogramuje, potom se blok přečte zpět a porovná bajt po bajtu. **Tato karta zapisuje do flash paměti.**',
  'write.toMosaic': 'Převést na Mosaic',
  'write.toScan': 'Převést zpět na Scan',
  'backup.note':
    '**Nejdřív stáhněte zálohu: do té doby jsou tlačítka zápisu vypnutá.** Výpadek napájení nebo odpojení během několika sekund zápisu může blok nechat prázdný, a sériové číslo i kalibrace se ztratí. Soubor si uschovejte: „Obnovení“ níže ho zapíše zpět.',
  'backup.button': 'Stáhnout zálohu (64 KB)',
  'backup.needed': 'Stáhněte zálohu, aby se zapnula tlačítka zápisu.',
  'backup.saved': 'Záloha stažena: {file}',
  'confirm.title': 'Potvrďte zápis',
  'confirm.text':
    'Smazat a znovu naprogramovat tovární blok této kamery hned teď? Nechte ji připojenou, dokud se neukáže výsledek.',
  'confirm.write': 'Zapsat teď',
  'outcome.done':
    'Zapsáno a zpětně přečtený blok se rovná zapsanému. Odpojte kameru a znovu ji připojte: program v počítači čte blok, když kameru otevírá.',
  'outcome.mismatch':
    'ZPĚTNĚ PŘEČTENÝ BLOK NESOUHLASÍ se zapsaným (lišících se bajtů: {count}). Kameru neodpojujte: v části „Obnovení“ níže vyberte staženou zálohu a zapište ji zpět.',
  'outcome.failed':
    'Zápis nebyl dokončen: viz protokol. Pokud selhal při potvrzení, blok může být poškozený: přečtěte kameru znovu a použijte „Obnovení“ se staženou zálohou.',
  'restore.title': 'Obnovení ze souboru zálohy',
  'restore.description':
    'Zapíše zálohu **této** kamery zpět do jejího továrního bloku. Přijímá se jen soubor o velikosti 64 KB, jehož čtyři pole mají všechny hodnoty Seek Scan nebo všechny hodnoty Mosaic a jehož identifikátory a sériové číslo patří této kameře, takže kalibraci jedné kamery nelze zapsat do jiné.',
  'restore.pick': 'Vybrat soubor zálohy',
  'restore.button': 'Zapsat zálohu do kamery',
  'restore.needsRead': 'Nejdřív přečtěte kameru.',
  'restore.same': 'kamera už obsahuje přesně tento soubor; není co zapisovat.',
  'restore.changes': 'přijato. Bajtů, které by se změnily: {count}.',
  'restore.refused.size':
    'odmítnuto: soubor má {length} bajtů; záloha továrního bloku má přesně 65536.',
  'restore.refused.header': 'odmítnuto: soubor nezačíná hlavičkou továrního bloku.',
  'restore.refused.state':
    'odmítnuto: jeho čtyři pole nemají všechny hodnoty Seek Scan ani všechny hodnoty Mosaic.',
  'restore.refused.identity':
    'odmítnuto: soubor patří jiné kameře (jeho sériové číslo {fileSerial}, této kamery {cameraSerial}).',
  'restore.refused.identityUnknown':
    'odmítnuto: blok této kamery neobsahuje sériové číslo a kamera žádné nehlásí, takže soubor k ní nelze přiřadit.',
  log: 'Protokol Seek Scan',
} satisfies Translation<'scan', 'cs'>;
