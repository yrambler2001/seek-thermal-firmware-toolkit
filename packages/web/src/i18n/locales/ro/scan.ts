/**
 * Namespace `scan` (ro), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Încă necitit.',
  'status.reading': 'Se citește blocul de fabrică ...',
  'status.read.scan': 'Citit: camera se prezintă ca Seek Scan.',
  'status.read.mosaic': 'Citit: camera se prezintă ca Mosaic 206x156.',
  'status.read.mixed':
    'Citit: cele patru câmpuri nu corespund niciunui model, deci nu se poate converti nimic.',
  'status.writing': 'Se scrie blocul de fabrică — țineți camera conectată ...',
  'status.written': 'Scris și verificat. Deconectați camera și conectați-o din nou.',
  'status.mismatch': 'Blocul recitit nu corespunde. Vedeți mesajul de deasupra jurnalului.',
  'read.title': 'Citește blocul de fabrică',
  'read.description':
    'Citește versiunea firmware-ului și blocul de fabrică de la `0x14020000` (64 KB, de două ori; cele două citiri trebuie să coincidă). Este acceptat doar firmware-ul 3.8.1.24. **La acest pas nu se scrie nimic.**',
  'read.button': 'Citește camera',
  'read.camera': 'Firmware {version}, număr de serie {serial}.',
  'read.noSerial': 'neraportat',
  'state.scan':
    'Toate cele patru câmpuri au valorile Seek Scan: această cameră poate fi convertită în Mosaic 206x156.',
  'state.mosaic':
    'Toate cele patru câmpuri au valorile Mosaic 206x156: această cameră este deja convertită. Poate fi convertită înapoi în Seek Scan.',
  'state.mixed':
    'Cele patru câmpuri nu au nici toate valorile Seek Scan, nici toate valorile Mosaic, așa că această filă nu va converti această cameră. Tabelul arată valoarea fiecărui câmp.',
  'fields.caption': 'Cele patru câmpuri care indică modelul',
  'fields.field': 'Câmp',
  'fields.offset': 'Deplasament în bloc',
  'fields.current': 'Pe această cameră',
  'fields.neither': 'niciunul',
  'write.title': 'Convertește',
  'write.description':
    'O conversie rescrie doar aceste patru câmpuri; orice alt octet al blocului, inclusiv numărul de serie și calibrarea, este scris înapoi exact așa cum a fost citit. Camera șterge tot blocul de 64 KB și îl programează din nou, apoi blocul este recitit și comparat octet cu octet. **Această filă scrie în memoria flash.**',
  'write.toMosaic': 'Convertește în Mosaic',
  'write.toScan': 'Convertește înapoi în Scan',
  'backup.note':
    '**Descărcați mai întâi copia de rezervă: până atunci butoanele de scriere rămân dezactivate.** O pană de curent sau o deconectare în cele câteva secunde ale scrierii poate lăsa blocul gol, iar numărul de serie și calibrarea se pierd. Păstrați fișierul: „Restaurare” de mai jos îl scrie înapoi.',
  'backup.button': 'Descarcă copia de rezervă (64 KB)',
  'backup.needed': 'Descărcați copia de rezervă pentru a activa butoanele de scriere.',
  'backup.saved': 'Copie de rezervă descărcată: {file}',
  'confirm.title': 'Confirmați scrierea',
  'confirm.text':
    'Ștergeți și reprogramați acum blocul de fabrică al acestei camere? Țineți-o conectată până apare rezultatul.',
  'confirm.write': 'Scrie acum',
  'outcome.done':
    'Scris, iar blocul recitit este egal cu ce s-a scris. Deconectați camera și conectați-o din nou: programul de pe computer citește blocul când deschide camera.',
  'outcome.mismatch':
    'BLOCUL RECITIT NU CORESPUNDE cu ce s-a scris (octeți diferiți: {count}). Nu deconectați camera: alegeți copia de rezervă descărcată la „Restaurare” mai jos și scrieți-o înapoi.',
  'outcome.failed':
    'Scrierea nu s-a terminat: vedeți jurnalul. Dacă a eșuat la confirmare, blocul poate fi deteriorat: citiți din nou camera și folosiți „Restaurare” cu copia de rezervă descărcată.',
  'restore.title': 'Restaurare dintr-un fișier de rezervă',
  'restore.description':
    'Scrie o copie de rezervă a **acestei** camere înapoi în blocul ei de fabrică. Este acceptat doar un fișier de 64 KB ale cărui patru câmpuri au toate valorile Seek Scan sau toate valorile Mosaic și ale cărui identificatoare și număr de serie sunt ale acestei camere, astfel încât calibrarea unei camere să nu poată fi scrisă în alta.',
  'restore.pick': 'Alegeți un fișier de rezervă',
  'restore.button': 'Scrie copia de rezervă în cameră',
  'restore.needsRead': 'Citiți mai întâi camera.',
  'restore.same': 'camera conține deja exact acest fișier; nu este nimic de scris.',
  'restore.changes': 'acceptat. Octeți care s-ar schimba: {count}.',
  'restore.refused.size':
    'refuzat: fișierul are {length} octeți; o copie a blocului de fabrică are exact 65536.',
  'restore.refused.header': 'refuzat: fișierul nu începe cu antetul blocului de fabrică.',
  'restore.refused.state':
    'refuzat: cele patru câmpuri ale sale nu au toate valorile Seek Scan sau toate valorile Mosaic.',
  'restore.refused.identity':
    'refuzat: fișierul aparține altei camere (numărul său de serie {fileSerial}, această cameră {cameraSerial}).',
  'restore.refused.identityUnknown':
    'refuzat: blocul acestei camere nu conține număr de serie și camera nu raportează niciunul, deci fișierul nu poate fi asociat cu ea.',
  log: 'Jurnal Seek Scan',
} satisfies Translation<'scan', 'ro'>;
