/**
 * Namespace `scan` (zh-Hans), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': '尚未读取。',
  'status.reading': '正在读取出厂数据块……',
  'status.read.scan': '已读取：相机自报为 Seek Scan。',
  'status.read.mosaic': '已读取：相机自报为 Mosaic 206x156。',
  'status.read.mixed': '已读取：四个字段与两种型号都不符，因此无法转换。',
  'status.writing': '正在写入出厂数据块——请勿拔下相机……',
  'status.written': '已写入并校验。请拔下相机再重新插上。',
  'status.mismatch': '读回的数据块不一致。请看日志上方的消息。',
  'read.title': '读取出厂数据块',
  'read.description':
    '读取固件版本和位于 `0x14020000` 的出厂数据块（64 KB，读取两次，两次结果必须一致）。只接受固件 3.8.1.24。**此步骤不写入任何内容。**',
  'read.button': '读取相机',
  'read.camera': '固件 {version}，序列号 {serial}。',
  'read.noSerial': '未报告',
  'state.scan': '四个字段均为 Seek Scan 的值：这台相机可以转换为 Mosaic 206x156。',
  'state.mosaic':
    '四个字段均为 Mosaic 206x156 的值：这台相机已经转换过。可以将其转换回 Seek Scan。',
  'state.mixed':
    '四个字段既不全是 Seek Scan 的值，也不全是 Mosaic 的值，因此此标签页不会转换这台相机。表格列出每个字段的值。',
  'fields.caption': '决定型号的四个字段',
  'fields.field': '字段',
  'fields.offset': '块内偏移',
  'fields.current': '本相机上',
  'fields.neither': '都不是',
  'write.title': '转换',
  'write.description':
    '转换只改写这四个字段；数据块的其他每个字节（包括序列号和校准数据）都按读取时的原样写回。相机会擦除整个 64 KB 数据块并重新编程，之后读回数据块并逐字节比较。**此标签页会写入闪存。**',
  'write.toMosaic': '转换为 Mosaic',
  'write.toScan': '转换回 Scan',
  'backup.note':
    '**请先下载备份：在此之前写入按钮保持禁用。**写入的几秒钟内若断电或拔下相机，数据块可能被留空，序列号和校准数据会因此丢失。请保留该文件：下方的“恢复”可将其写回。',
  'backup.button': '下载备份（64 KB）',
  'backup.needed': '下载备份后才能使用写入按钮。',
  'backup.saved': '备份已下载：{file}',
  'confirm.title': '确认写入',
  'confirm.text': '现在擦除并重新编程这台相机的出厂数据块吗？在结果显示之前请保持相机连接。',
  'confirm.write': '立即写入',
  'outcome.done':
    '已写入，读回的数据块与写入的一致。请拔下相机再重新插上：电脑上的软件在打开相机时读取该数据块。',
  'outcome.mismatch':
    '读回的数据块与写入的不一致（不同的字节数：{count}）。请勿拔下相机：在下方“恢复”中选择已下载的备份并将其写回。',
  'outcome.failed':
    '写入未完成：请查看日志。如果在提交时失败，数据块可能已损坏：请重新读取相机，并用已下载的备份执行“恢复”。',
  'restore.title': '从备份文件恢复',
  'restore.description':
    '将**这台**相机的备份写回其出厂数据块。只接受 64 KB 的文件，且其四个字段须全为 Seek Scan 的值或全为 Mosaic 的值，其 ID 和序列号须属于这台相机，以免把一台相机的校准数据写入另一台。',
  'restore.pick': '选择备份文件',
  'restore.button': '将备份写入相机',
  'restore.needsRead': '请先读取相机。',
  'restore.same': '相机中已经正好是这个文件，无需写入。',
  'restore.changes': '已接受。将改变的字节数：{count}。',
  'restore.refused.size': '已拒绝：文件为 {length} 字节；出厂数据块的备份正好是 65536 字节。',
  'restore.refused.header': '已拒绝：文件不是以出厂数据块的头部开始。',
  'restore.refused.state': '已拒绝：其四个字段既不全是 Seek Scan 的值，也不全是 Mosaic 的值。',
  'restore.refused.identity':
    '已拒绝：该文件属于另一台相机（其序列号 {fileSerial}，本相机 {cameraSerial}）。',
  'restore.refused.identityUnknown':
    '已拒绝：这台相机的数据块中没有序列号，相机也未报告序列号，因此无法将文件与之对应。',
  log: 'Seek Scan 日志',
} satisfies Translation<'scan', 'zh-Hans'>;
