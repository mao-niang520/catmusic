import zlib from 'node:zlib'

/**
 * 一个极简 ZIP 读写器，只支持 STORE / DEFLATE，足够迁移备份使用。
 * 不依赖第三方包，避免打包时再带一个压缩库。
 */

const LOCAL_SIG = 0x04034b50
const CENTRAL_SIG = 0x02014b50
const EOCD_SIG = 0x06054b50
const FLAG_UTF8 = 0x0800

const MAX_ENTRIES = 5000
const MAX_ENTRY_BYTES = 64 * 1024 * 1024
const MAX_TOTAL_BYTES = 512 * 1024 * 1024

export interface ZipEntry {
  name: string
  data: Buffer
}

let crcTable: Uint32Array | null = null

function crc32(buf: Buffer): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function dosDateTime(date = new Date()): { time: number; date: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  }
}

export function createZip(entries: ZipEntry[]): Buffer {
  if (entries.length > MAX_ENTRIES) throw new Error('备份文件条目过多')
  const stamp = dosDateTime()
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const name = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8')
    const raw = entry.data
    if (raw.length > MAX_ENTRY_BYTES) throw new Error(`备份条目过大：${entry.name}`)
    const deflated = zlib.deflateRawSync(raw, { level: 6 })
    const useDeflate = deflated.length < raw.length
    const body = useDeflate ? deflated : raw
    const method = useDeflate ? 8 : 0
    const crc = crc32(raw)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(LOCAL_SIG, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(FLAG_UTF8, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(stamp.time, 10)
    local.writeUInt16LE(stamp.date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(CENTRAL_SIG, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(FLAG_UTF8, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt16LE(stamp.time, 12)
    central.writeUInt16LE(stamp.date, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)

    locals.push(local, name, body)
    centrals.push(central, name)
    offset += local.length + name.length + body.length
  }

  const centralSize = centrals.reduce((sum, b) => sum + b.length, 0)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(EOCD_SIG, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralSize, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...locals, ...centrals, eocd])
}

export function readZip(buffer: Buffer): Map<string, Buffer> {
  if (buffer.length < 22) throw new Error('不是有效的 ZIP 文件')
  let eocd = -1
  const floor = Math.max(0, buffer.length - 66_000)
  for (let i = buffer.length - 22; i >= floor; i--) {
    if (buffer.readUInt32LE(i) === EOCD_SIG) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP 文件')

  const count = buffer.readUInt16LE(eocd + 10)
  const centralSize = buffer.readUInt32LE(eocd + 12)
  const centralOffset = buffer.readUInt32LE(eocd + 16)
  if (count > MAX_ENTRIES) throw new Error('备份文件条目过多')
  if (centralOffset + centralSize > buffer.length) throw new Error('ZIP 目录损坏')

  const files = new Map<string, Buffer>()
  let total = 0
  let p = centralOffset
  for (let i = 0; i < count; i++) {
    if (p + 46 > buffer.length) throw new Error('ZIP 目录损坏')
    if (buffer.readUInt32LE(p) !== CENTRAL_SIG) throw new Error('ZIP 目录损坏')
    const flags = buffer.readUInt16LE(p + 8)
    const method = buffer.readUInt16LE(p + 10)
    const compressedSize = buffer.readUInt32LE(p + 20)
    const size = buffer.readUInt32LE(p + 24)
    const nameLen = buffer.readUInt16LE(p + 28)
    const extraLen = buffer.readUInt16LE(p + 30)
    const commentLen = buffer.readUInt16LE(p + 32)
    const localOffset = buffer.readUInt32LE(p + 42)
    if (p + 46 + nameLen > buffer.length) throw new Error('ZIP 目录损坏')
    const rawName = buffer.subarray(p + 46, p + 46 + nameLen)
    const name = rawName
      .toString(flags & FLAG_UTF8 ? 'utf8' : 'latin1')
      .replace(/\\/g, '/')
    p += 46 + nameLen + extraLen + commentLen

    if (size > MAX_ENTRY_BYTES) throw new Error(`备份条目过大：${name}`)
    total += size
    if (total > MAX_TOTAL_BYTES) throw new Error('备份文件解压后过大')

    if (localOffset + 30 > buffer.length) throw new Error('ZIP 数据损坏')
    if (buffer.readUInt32LE(localOffset) !== LOCAL_SIG) throw new Error('ZIP 数据损坏')
    const localNameLen = buffer.readUInt16LE(localOffset + 26)
    const localExtraLen = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    if (dataStart + compressedSize > buffer.length) throw new Error('ZIP 数据损坏')
    const payload = buffer.subarray(dataStart, dataStart + compressedSize)

    let data: Buffer
    if (method === 0) {
      data = Buffer.from(payload)
    } else if (method === 8) {
      data = zlib.inflateRawSync(payload, { maxOutputLength: MAX_ENTRY_BYTES })
    } else {
      throw new Error(`不支持的 ZIP 压缩方式：${method}`)
    }
    if (data.length > MAX_ENTRY_BYTES) throw new Error(`备份条目过大：${name}`)
    files.set(name, data)
  }
  return files
}
