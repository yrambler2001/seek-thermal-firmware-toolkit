/**
 * Namespace `scan` (fr), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Pas encore lu.',
  'status.reading': 'Lecture du bloc d’usine ...',
  'status.read.scan': 'Lu : la caméra se présente comme une Seek Scan.',
  'status.read.mosaic': 'Lu : la caméra se présente comme une Mosaic 206x156.',
  'status.read.mixed':
    'Lu : les quatre champs ne correspondent à aucun des deux modèles, rien ne peut donc être converti.',
  'status.writing': 'Écriture du bloc d’usine — gardez la caméra branchée ...',
  'status.written': 'Écrit et vérifié. Débranchez la caméra puis rebranchez-la.',
  'status.mismatch': 'Le bloc relu ne correspond pas. Voir le message au-dessus du journal.',
  'read.title': 'Lire le bloc d’usine',
  'read.description':
    'Lit la version du firmware et le bloc d’usine à `0x14020000` (64 Ko, lu deux fois ; les deux lectures doivent concorder). Seul le firmware 3.8.1.24 est accepté. **Rien n’est écrit à cette étape.**',
  'read.button': 'Lire la caméra',
  'read.camera': 'Firmware {version}, numéro de série {serial}.',
  'read.noSerial': 'non communiqué',
  'state.scan':
    'Les quatre champs contiennent les valeurs de la Seek Scan : cette caméra peut être convertie en Mosaic 206x156.',
  'state.mosaic':
    'Les quatre champs contiennent les valeurs de la Mosaic 206x156 : cette caméra est déjà convertie. Elle peut être reconvertie en Seek Scan.',
  'state.mixed':
    'Les quatre champs ne contiennent ni toutes les valeurs de la Seek Scan ni toutes celles de la Mosaic : cet onglet ne convertira donc pas cette caméra. Le tableau montre la valeur de chaque champ.',
  'fields.caption': 'Les quatre champs qui désignent le modèle',
  'fields.field': 'Champ',
  'fields.offset': 'Décalage dans le bloc',
  'fields.current': 'Sur cette caméra',
  'fields.neither': 'aucun',
  'write.title': 'Convertir',
  'write.description':
    'Une conversion ne réécrit que ces quatre champs ; tous les autres octets du bloc, numéro de série et étalonnage compris, sont réécrits exactement tels qu’ils ont été lus. La caméra efface tout le bloc de 64 Ko et le reprogramme, puis le bloc est relu et comparé octet par octet. **Cet onglet écrit dans la mémoire flash.**',
  'write.toMosaic': 'Convertir en Mosaic',
  'write.toScan': 'Reconvertir en Scan',
  'backup.note':
    '**Téléchargez d’abord la sauvegarde : les boutons d’écriture restent désactivés jusque-là.** Une coupure de courant ou un débranchement pendant les quelques secondes de l’écriture peut laisser le bloc vide, ce qui fait perdre le numéro de série et l’étalonnage. Gardez le fichier : « Restaurer » ci-dessous le réécrit.',
  'backup.button': 'Télécharger la sauvegarde (64 Ko)',
  'backup.needed': 'Téléchargez la sauvegarde pour activer les boutons d’écriture.',
  'backup.saved': 'Sauvegarde téléchargée : {file}',
  'confirm.title': 'Confirmer l’écriture',
  'confirm.text':
    'Effacer et reprogrammer maintenant le bloc d’usine de cette caméra ? Gardez-la branchée jusqu’à l’affichage du résultat.',
  'confirm.write': 'Écrire maintenant',
  'outcome.done':
    'Écrit, et le bloc relu est identique à ce qui a été écrit. Débranchez la caméra puis rebranchez-la : le logiciel de l’ordinateur lit le bloc à l’ouverture de la caméra.',
  'outcome.mismatch':
    'LE BLOC RELU NE CORRESPOND PAS à ce qui a été écrit (octets différents : {count}). Ne débranchez pas la caméra : choisissez la sauvegarde téléchargée sous « Restaurer » ci-dessous et réécrivez-la.',
  'outcome.failed':
    'L’écriture ne s’est pas terminée : voir le journal. Si elle a échoué à la validation, le bloc peut être endommagé : relisez la caméra et utilisez « Restaurer » avec la sauvegarde téléchargée.',
  'restore.title': 'Restaurer depuis un fichier de sauvegarde',
  'restore.description':
    'Réécrit une sauvegarde de **cette** caméra dans son bloc d’usine. Seul un fichier de 64 Ko est accepté, dont les quatre champs contiennent toutes les valeurs de la Seek Scan ou toutes celles de la Mosaic, et dont les identifiants et le numéro de série sont ceux de cette caméra : l’étalonnage d’une caméra ne peut pas être écrit dans une autre.',
  'restore.pick': 'Choisir un fichier de sauvegarde',
  'restore.button': 'Écrire la sauvegarde dans la caméra',
  'restore.needsRead': 'Lisez d’abord la caméra.',
  'restore.same': 'la caméra contient déjà exactement ce fichier ; il n’y a rien à écrire.',
  'restore.changes': 'accepté. Octets qui changeraient : {count}.',
  'restore.refused.size':
    'refusé : le fichier fait {length} octets ; une sauvegarde du bloc d’usine en fait exactement 65536.',
  'restore.refused.header': 'refusé : le fichier ne commence pas par l’en-tête du bloc d’usine.',
  'restore.refused.state':
    'refusé : ses quatre champs ne contiennent ni toutes les valeurs de la Seek Scan ni toutes celles de la Mosaic.',
  'restore.refused.identity':
    'refusé : le fichier appartient à une autre caméra (son numéro de série {fileSerial}, cette caméra {cameraSerial}).',
  'restore.refused.identityUnknown':
    'refusé : le bloc de cette caméra ne contient aucun numéro de série et la caméra n’en communique aucun, le fichier ne peut donc pas lui être associé.',
  log: 'Journal Seek Scan',
} satisfies Translation<'scan', 'fr'>;
