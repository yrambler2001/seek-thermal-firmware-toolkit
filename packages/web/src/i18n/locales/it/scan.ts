/**
 * Namespace `scan` (it), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Non ancora letto.',
  'status.reading': 'Lettura del blocco di fabbrica ...',
  'status.read.scan': 'Letto: la fotocamera si presenta come una Seek Scan.',
  'status.read.mosaic': 'Letto: la fotocamera si presenta come una Mosaic 206x156.',
  'status.read.mixed':
    'Letto: i quattro campi non corrispondono a nessuno dei due modelli, quindi non si può convertire nulla.',
  'status.writing': 'Scrittura del blocco di fabbrica — tieni collegata la fotocamera ...',
  'status.written': 'Scritto e verificato. Scollega la fotocamera e ricollegala.',
  'status.mismatch': 'Il blocco riletto non corrisponde. Vedi il messaggio sopra il registro.',
  'read.title': 'Leggi il blocco di fabbrica',
  'read.description':
    'Legge la versione del firmware e il blocco di fabbrica a `0x14020000` (64 KB, due volte; le due letture devono coincidere). È accettato solo il firmware 3.8.1.24. **In questo passo non viene scritto nulla.**',
  'read.button': 'Leggi la fotocamera',
  'read.camera': 'Firmware {version}, numero di serie {serial}.',
  'read.noSerial': 'non indicato',
  'state.scan':
    'Tutti e quattro i campi hanno i valori della Seek Scan: questa fotocamera può essere convertita in Mosaic 206x156.',
  'state.mosaic':
    'Tutti e quattro i campi hanno i valori della Mosaic 206x156: questa fotocamera è già convertita. Può essere riconvertita in Seek Scan.',
  'state.mixed':
    'I quattro campi non hanno né tutti i valori della Seek Scan né tutti quelli della Mosaic, quindi questa scheda non convertirà questa fotocamera. La tabella mostra il valore di ogni campo.',
  'fields.caption': 'I quattro campi che indicano il modello',
  'fields.field': 'Campo',
  'fields.offset': 'Offset nel blocco',
  'fields.current': 'Su questa fotocamera',
  'fields.neither': 'nessuno',
  'write.title': 'Converti',
  'write.description':
    'Una conversione riscrive solo questi quattro campi; ogni altro byte del blocco, numero di serie e calibrazione compresi, viene riscritto esattamente come è stato letto. La fotocamera cancella l’intero blocco da 64 KB e lo riprogramma, poi il blocco viene riletto e confrontato byte per byte. **Questa scheda scrive nella memoria flash.**',
  'write.toMosaic': 'Converti in Mosaic',
  'write.toScan': 'Riconverti in Scan',
  'backup.note':
    '**Scarica prima il backup: fino ad allora i pulsanti di scrittura restano disattivati.** Un’interruzione di corrente o uno scollegamento durante i pochi secondi della scrittura può lasciare il blocco vuoto, perdendo numero di serie e calibrazione. Conserva il file: «Ripristina» qui sotto lo riscrive.',
  'backup.button': 'Scarica il backup (64 KB)',
  'backup.needed': 'Scarica il backup per attivare i pulsanti di scrittura.',
  'backup.saved': 'Backup scaricato: {file}',
  'confirm.title': 'Conferma la scrittura',
  'confirm.text':
    'Cancellare e riprogrammare ora il blocco di fabbrica di questa fotocamera? Tienila collegata finché non compare il risultato.',
  'confirm.write': 'Scrivi ora',
  'outcome.done':
    'Scritto, e il blocco riletto è uguale a quanto scritto. Scollega la fotocamera e ricollegala: il programma sul computer legge il blocco quando apre la fotocamera.',
  'outcome.mismatch':
    'IL BLOCCO RILETTO NON CORRISPONDE a quanto scritto (byte diversi: {count}). Non scollegare la fotocamera: scegli il backup scaricato in «Ripristina» qui sotto e riscrivilo.',
  'outcome.failed':
    'La scrittura non è terminata: vedi il registro. Se è fallita al commit, il blocco può essere danneggiato: rileggi la fotocamera e usa «Ripristina» con il backup scaricato.',
  'restore.title': 'Ripristina da un file di backup',
  'restore.description':
    'Riscrive un backup di **questa** fotocamera nel suo blocco di fabbrica. È accettato solo un file da 64 KB i cui quattro campi abbiano tutti i valori della Seek Scan o tutti quelli della Mosaic e i cui identificativi e numero di serie siano di questa fotocamera, così la calibrazione di una fotocamera non può finire su un’altra.',
  'restore.pick': 'Scegli un file di backup',
  'restore.button': 'Scrivi il backup sulla fotocamera',
  'restore.needsRead': 'Leggi prima la fotocamera.',
  'restore.same': 'la fotocamera contiene già esattamente questo file; non c’è nulla da scrivere.',
  'restore.changes': 'accettato. Byte che cambierebbero: {count}.',
  'restore.refused.size':
    'rifiutato: il file è di {length} byte; un backup del blocco di fabbrica è esattamente di 65536.',
  'restore.refused.header':
    'rifiutato: il file non inizia con l’intestazione del blocco di fabbrica.',
  'restore.refused.state':
    'rifiutato: i suoi quattro campi non hanno tutti i valori della Seek Scan né tutti quelli della Mosaic.',
  'restore.refused.identity':
    'rifiutato: il file appartiene a un’altra fotocamera (il suo numero di serie {fileSerial}, questa fotocamera {cameraSerial}).',
  'restore.refused.identityUnknown':
    'rifiutato: il blocco di questa fotocamera non contiene un numero di serie e la fotocamera non ne indica alcuno, quindi il file non può esserle associato.',
  log: 'Registro Seek Scan',
} satisfies Translation<'scan', 'it'>;
