/**
 * Namespace `scan` (es), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Aún no leído.',
  'status.reading': 'Leyendo el bloque de fábrica ...',
  'status.read.scan': 'Leído: la cámara se presenta como una Seek Scan.',
  'status.read.mosaic': 'Leído: la cámara se presenta como una Mosaic 206x156.',
  'status.read.mixed':
    'Leído: los cuatro campos no coinciden con ningún modelo, así que no se puede convertir nada.',
  'status.writing': 'Escribiendo el bloque de fábrica: mantén la cámara conectada ...',
  'status.written': 'Escrito y verificado. Desconecta la cámara y vuelve a conectarla.',
  'status.mismatch': 'El bloque releído no coincide. Mira el mensaje encima del registro.',
  'read.title': 'Leer el bloque de fábrica',
  'read.description':
    'Lee la versión del firmware y el bloque de fábrica en `0x14020000` (64 KB, dos veces; las dos lecturas deben coincidir). Solo se acepta el firmware 3.8.1.24. **En este paso no se escribe nada.**',
  'read.button': 'Leer la cámara',
  'read.camera': 'Firmware {version}, número de serie {serial}.',
  'read.noSerial': 'no informado',
  'state.scan':
    'Los cuatro campos tienen los valores de la Seek Scan: esta cámara se puede convertir en Mosaic 206x156.',
  'state.mosaic':
    'Los cuatro campos tienen los valores de la Mosaic 206x156: esta cámara ya está convertida. Se puede volver a convertir en Seek Scan.',
  'state.mixed':
    'Los cuatro campos no tienen ni todos los valores de la Seek Scan ni todos los de la Mosaic, así que esta pestaña no convertirá esta cámara. La tabla muestra el valor de cada campo.',
  'fields.caption': 'Los cuatro campos que indican el modelo',
  'fields.field': 'Campo',
  'fields.offset': 'Desplazamiento en el bloque',
  'fields.current': 'En esta cámara',
  'fields.neither': 'ninguno',
  'write.title': 'Convertir',
  'write.description':
    'Una conversión reescribe solo estos cuatro campos; cualquier otro byte del bloque, incluidos el número de serie y la calibración, se vuelve a escribir exactamente como se leyó. La cámara borra todo el bloque de 64 KB y lo programa de nuevo; después el bloque se relee y se compara byte a byte. **Esta pestaña escribe en la memoria flash.**',
  'write.toMosaic': 'Convertir en Mosaic',
  'write.toScan': 'Volver a convertir en Scan',
  'backup.note':
    '**Descarga primero la copia de seguridad: hasta entonces los botones de escritura están desactivados.** Un corte de corriente o una desconexión durante los pocos segundos de la escritura puede dejar el bloque vacío, y se perderían el número de serie y la calibración. Guarda el archivo: «Restaurar», más abajo, lo vuelve a escribir.',
  'backup.button': 'Descargar la copia de seguridad (64 KB)',
  'backup.needed': 'Descarga la copia de seguridad para activar los botones de escritura.',
  'backup.saved': 'Copia de seguridad descargada: {file}',
  'confirm.title': 'Confirmar la escritura',
  'confirm.text':
    '¿Borrar y volver a programar ahora el bloque de fábrica de esta cámara? Mantenla conectada hasta que aparezca el resultado.',
  'confirm.write': 'Escribir ahora',
  'outcome.done':
    'Escrito, y el bloque releído es igual a lo escrito. Desconecta la cámara y vuelve a conectarla: el programa del ordenador lee el bloque al abrir la cámara.',
  'outcome.mismatch':
    'EL BLOQUE RELEÍDO NO COINCIDE con lo escrito (bytes distintos: {count}). No desconectes la cámara: elige la copia de seguridad descargada en «Restaurar», más abajo, y vuelve a escribirla.',
  'outcome.failed':
    'La escritura no terminó: mira el registro. Si falló al confirmar, el bloque puede estar dañado: vuelve a leer la cámara y usa «Restaurar» con la copia de seguridad descargada.',
  'restore.title': 'Restaurar desde un archivo de copia de seguridad',
  'restore.description':
    'Escribe una copia de seguridad de **esta** cámara de vuelta en su bloque de fábrica. Solo se acepta un archivo de 64 KB cuyos cuatro campos tengan todos los valores de la Seek Scan o todos los de la Mosaic y cuyos identificadores y número de serie sean los de esta cámara, para que la calibración de una cámara no se escriba en otra.',
  'restore.pick': 'Elegir un archivo de copia de seguridad',
  'restore.button': 'Escribir la copia de seguridad en la cámara',
  'restore.needsRead': 'Lee primero la cámara.',
  'restore.same': 'la cámara ya contiene exactamente este archivo; no hay nada que escribir.',
  'restore.changes': 'aceptado. Bytes que cambiarían: {count}.',
  'restore.refused.size':
    'rechazado: el archivo tiene {length} bytes; una copia del bloque de fábrica tiene exactamente 65536.',
  'restore.refused.header':
    'rechazado: el archivo no empieza con la cabecera del bloque de fábrica.',
  'restore.refused.state':
    'rechazado: sus cuatro campos no tienen todos los valores de la Seek Scan ni todos los de la Mosaic.',
  'restore.refused.identity':
    'rechazado: el archivo pertenece a otra cámara (su número de serie {fileSerial}, esta cámara {cameraSerial}).',
  'restore.refused.identityUnknown':
    'rechazado: el bloque de esta cámara no contiene número de serie y la cámara no informa ninguno, así que el archivo no se puede asociar a ella.',
  log: 'Registro de Seek Scan',
} satisfies Translation<'scan', 'es'>;
