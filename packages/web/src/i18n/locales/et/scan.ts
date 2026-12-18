/**
 * Namespace `scan` (et), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Veel lugemata.',
  'status.reading': 'Tehaseploki lugemine ...',
  'status.read.scan': 'Loetud: kaamera esitleb end kui Seek Scan.',
  'status.read.mosaic': 'Loetud: kaamera esitleb end kui Mosaic 206x156.',
  'status.read.mixed':
    'Loetud: neli välja ei vasta kummalegi mudelile, seega pole midagi teisendada.',
  'status.writing': 'Tehaseploki kirjutamine — ärge ühendage kaamerat lahti ...',
  'status.written': 'Kirjutatud ja kontrollitud. Ühendage kaamera lahti ja uuesti külge.',
  'status.mismatch': 'Tagasi loetud plokk ei klapi. Vaadake logi kohal olevat teadet.',
  'read.title': 'Loe tehaseplokk',
  'read.description':
    'Loeb püsivara versiooni ja tehaseploki aadressilt `0x14020000` (64 KB, kaks korda; mõlemad lugemised peavad kattuma). Lubatud on ainult püsivara 3.8.1.24. **Selles sammus ei kirjutata midagi.**',
  'read.button': 'Loe kaamerat',
  'read.camera': 'Püsivara {version}, seerianumber {serial}.',
  'read.noSerial': 'pole teatatud',
  'state.scan':
    'Kõigil neljal väljal on Seek Scani väärtused: selle kaamera saab teisendada Mosaic 206x156-ks.',
  'state.mosaic':
    'Kõigil neljal väljal on Mosaic 206x156 väärtused: kaamera on juba teisendatud. Selle saab tagasi Seek Scaniks teisendada.',
  'state.mixed':
    'Neljal väljal pole ei kõiki Seek Scani ega kõiki Mosaicu väärtusi, seega see vaheleht seda kaamerat ei teisenda. Tabel näitab iga välja väärtust.',
  'fields.caption': 'Neli välja, mis määravad mudeli',
  'fields.field': 'Väli',
  'fields.offset': 'Nihe plokis',
  'fields.current': 'Selles kaameras',
  'fields.neither': 'kumbki',
  'write.title': 'Teisenda',
  'write.description':
    'Teisendus kirjutab üle ainult need neli välja; ploki iga teine bait, sh seerianumber ja kalibreering, kirjutatakse tagasi täpselt sellisena, nagu see loeti. Kaamera kustutab kogu 64 KB ploki ja programmeerib selle uuesti, seejärel loetakse plokk tagasi ja võrreldakse baidi kaupa. **See vaheleht kirjutab välkmällu.**',
  'write.toMosaic': 'Teisenda Mosaicuks',
  'write.toScan': 'Teisenda tagasi Scaniks',
  'backup.note':
    '**Laadige esmalt alla varukoopia: seni on kirjutusnupud välja lülitatud.** Toitekatkestus või lahtiühendamine kirjutamise mõne sekundi jooksul võib jätta ploki tühjaks, mis kaotab seerianumbri ja kalibreeringu. Hoidke fail alles: allpool olev „Taastamine” kirjutab selle tagasi.',
  'backup.button': 'Laadi varukoopia alla (64 KB)',
  'backup.needed': 'Kirjutusnuppude lubamiseks laadige varukoopia alla.',
  'backup.saved': 'Varukoopia alla laaditud: {file}',
  'confirm.title': 'Kinnitage kirjutamine',
  'confirm.text':
    'Kas kustutada ja programmeerida selle kaamera tehaseplokk kohe uuesti? Hoidke kaamera ühendatuna, kuni tulemus ilmub.',
  'confirm.write': 'Kirjuta kohe',
  'outcome.done':
    'Kirjutatud ja tagasi loetud plokk võrdub kirjutatuga. Ühendage kaamera lahti ja uuesti külge: arvuti tarkvara loeb plokki kaamera avamisel.',
  'outcome.mismatch':
    'TAGASI LOETUD PLOKK EI KLAPI kirjutatuga (erinevaid baite: {count}). Ärge ühendage kaamerat lahti: valige allpool jaotises „Taastamine” allalaaditud varukoopia ja kirjutage see tagasi.',
  'outcome.failed':
    'Kirjutamine ei lõppenud: vaadake logi. Kui see ebaõnnestus kinnitamisel, võib plokk olla kahjustatud: lugege kaamerat uuesti ja kasutage „Taastamist” allalaaditud varukoopiaga.',
  'restore.title': 'Taasta varukoopia failist',
  'restore.description':
    'Kirjutab **selle** kaamera varukoopia tagasi tema tehaseplokki. Lubatud on ainult 64 KB fail, mille neljal väljal on kõik Seek Scani või kõik Mosaicu väärtused ning mille identifikaatorid ja seerianumber kuuluvad sellele kaamerale, et ühe kaamera kalibreeringut ei saaks teisele kirjutada.',
  'restore.pick': 'Vali varukoopia fail',
  'restore.button': 'Kirjuta varukoopia kaamerasse',
  'restore.needsRead': 'Lugege esmalt kaamerat.',
  'restore.same': 'kaameras on juba täpselt see fail; pole midagi kirjutada.',
  'restore.changes': 'vastu võetud. Muutuvaid baite: {count}.',
  'restore.refused.size':
    'keeldutud: fail on {length} baiti; tehaseploki varukoopia on täpselt 65536.',
  'restore.refused.header': 'keeldutud: fail ei alga tehaseploki päisega.',
  'restore.refused.state':
    'keeldutud: selle neljal väljal pole kõiki Seek Scani ega kõiki Mosaicu väärtusi.',
  'restore.refused.identity':
    'keeldutud: fail kuulub teisele kaamerale (selle seerianumber {fileSerial}, selle kaamera oma {cameraSerial}).',
  'restore.refused.identityUnknown':
    'keeldutud: selle kaamera plokis pole seerianumbrit ja kaamera ei teata seda, seega ei saa faili sellega siduda.',
  log: 'Seek Scani logi',
} satisfies Translation<'scan', 'et'>;
