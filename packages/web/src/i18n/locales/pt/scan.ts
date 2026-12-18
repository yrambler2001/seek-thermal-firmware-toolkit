/**
 * Namespace `scan` (pt), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Ainda não lido.',
  'status.reading': 'A ler o bloco de fábrica ...',
  'status.read.scan': 'Lido: a câmara apresenta-se como uma Seek Scan.',
  'status.read.mosaic': 'Lido: a câmara apresenta-se como uma Mosaic 206x156.',
  'status.read.mixed':
    'Lido: os quatro campos não correspondem a nenhum modelo, por isso nada pode ser convertido.',
  'status.writing': 'A escrever o bloco de fábrica — mantenha a câmara ligada ...',
  'status.written': 'Escrito e verificado. Desligue a câmara e volte a ligá-la.',
  'status.mismatch': 'O bloco relido não corresponde. Veja a mensagem acima do registo.',
  'read.title': 'Ler o bloco de fábrica',
  'read.description':
    'Lê a versão do firmware e o bloco de fábrica em `0x14020000` (64 KB, duas vezes; as duas leituras têm de coincidir). Só é aceite o firmware 3.8.1.24. **Nada é escrito neste passo.**',
  'read.button': 'Ler a câmara',
  'read.camera': 'Firmware {version}, número de série {serial}.',
  'read.noSerial': 'não indicado',
  'state.scan':
    'Os quatro campos têm os valores da Seek Scan: esta câmara pode ser convertida numa Mosaic 206x156.',
  'state.mosaic':
    'Os quatro campos têm os valores da Mosaic 206x156: esta câmara já está convertida. Pode ser convertida de volta numa Seek Scan.',
  'state.mixed':
    'Os quatro campos não têm todos os valores da Seek Scan nem todos os da Mosaic, por isso este separador não converte esta câmara. A tabela mostra o valor de cada campo.',
  'fields.caption': 'Os quatro campos que indicam o modelo',
  'fields.field': 'Campo',
  'fields.offset': 'Deslocamento no bloco',
  'fields.current': 'Nesta câmara',
  'fields.neither': 'nenhum',
  'write.title': 'Converter',
  'write.description':
    'Uma conversão reescreve apenas estes quatro campos; todos os outros bytes do bloco, incluindo o número de série e a calibração, são escritos de volta exatamente como foram lidos. A câmara apaga todo o bloco de 64 KB e programa-o de novo; depois o bloco é relido e comparado byte a byte. **Este separador escreve na memória flash.**',
  'write.toMosaic': 'Converter em Mosaic',
  'write.toScan': 'Converter de volta em Scan',
  'backup.note':
    '**Transfira primeiro a cópia de segurança: até lá os botões de escrita ficam desativados.** Uma falha de energia ou uma desconexão durante os poucos segundos da escrita pode deixar o bloco vazio, perdendo o número de série e a calibração. Guarde o ficheiro: «Restaurar», abaixo, volta a escrevê-lo.',
  'backup.button': 'Transferir a cópia de segurança (64 KB)',
  'backup.needed': 'Transfira a cópia de segurança para ativar os botões de escrita.',
  'backup.saved': 'Cópia de segurança transferida: {file}',
  'confirm.title': 'Confirmar a escrita',
  'confirm.text':
    'Apagar e reprogramar agora o bloco de fábrica desta câmara? Mantenha-a ligada até aparecer o resultado.',
  'confirm.write': 'Escrever agora',
  'outcome.done':
    'Escrito, e o bloco relido é igual ao que foi escrito. Desligue a câmara e volte a ligá-la: o programa do computador lê o bloco ao abrir a câmara.',
  'outcome.mismatch':
    'O BLOCO RELIDO NÃO CORRESPONDE ao que foi escrito (bytes diferentes: {count}). Não desligue a câmara: escolha a cópia de segurança transferida em «Restaurar», abaixo, e escreva-a de volta.',
  'outcome.failed':
    'A escrita não terminou: veja o registo. Se falhou na confirmação, o bloco pode estar danificado: leia a câmara de novo e use «Restaurar» com a cópia de segurança transferida.',
  'restore.title': 'Restaurar a partir de um ficheiro de cópia de segurança',
  'restore.description':
    'Escreve uma cópia de segurança **desta** câmara de volta no seu bloco de fábrica. Só é aceite um ficheiro de 64 KB cujos quatro campos tenham todos os valores da Seek Scan ou todos os da Mosaic e cujos identificadores e número de série sejam desta câmara, para que a calibração de uma câmara não seja escrita noutra.',
  'restore.pick': 'Escolher um ficheiro de cópia de segurança',
  'restore.button': 'Escrever a cópia de segurança na câmara',
  'restore.needsRead': 'Leia primeiro a câmara.',
  'restore.same': 'a câmara já contém exatamente este ficheiro; não há nada a escrever.',
  'restore.changes': 'aceite. Bytes que mudariam: {count}.',
  'restore.refused.size':
    'recusado: o ficheiro tem {length} bytes; uma cópia do bloco de fábrica tem exatamente 65536.',
  'restore.refused.header': 'recusado: o ficheiro não começa com o cabeçalho do bloco de fábrica.',
  'restore.refused.state':
    'recusado: os seus quatro campos não têm todos os valores da Seek Scan nem todos os da Mosaic.',
  'restore.refused.identity':
    'recusado: o ficheiro pertence a outra câmara (o seu número de série {fileSerial}, esta câmara {cameraSerial}).',
  'restore.refused.identityUnknown':
    'recusado: o bloco desta câmara não contém número de série e a câmara não indica nenhum, por isso o ficheiro não pode ser associado a ela.',
  log: 'Registo da Seek Scan',
} satisfies Translation<'scan', 'pt'>;
