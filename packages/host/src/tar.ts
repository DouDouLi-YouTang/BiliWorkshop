// Free, no-dependency npm tarball extraction for the host (targets Node 16 /
// Electron 22). Parses the ustar / pax headers npm produces and extracts only
// regular files and directories; links, device nodes and traversal names are
// rejected. Kept free of Electron imports so it can be unit-tested directly.

export interface TarEntry {
  /** Normalized entry path using forward slashes. */
  name: string
  type: 'file' | 'directory'
  mode: number
  data: Buffer
}

const BLOCK = 512
const MAX_FILE_BYTES = 50 * 1024 * 1024
const MAX_TOTAL_BYTES = 50 * 1024 * 1024
const MAX_ENTRIES = 10_000

function readString(header: Buffer, start: number, length: number): string {
  const slice = header.subarray(start, start + length)
  const zero = slice.indexOf(0)
  return (zero === -1 ? slice : slice.subarray(0, zero)).toString('utf8').trim()
}

function readOctal(header: Buffer, start: number, length: number): number {
  // GNU base-256 encoding for large values.
  const first = header[start]
  if (first !== undefined && (first & 0x80) !== 0) {
    let value = 0
    for (let index = start + 1; index < start + length; index += 1) {
      value = value * 256 + header[index]!
    }
    return value
  }
  const text = readString(header, start, length)
  if (!text) return 0
  if (!/^[0-7]+$/.test(text)) throw new Error(`tar 头字段非法：${text.slice(0, 40)}`)
  return Number.parseInt(text, 8)
}

function isZeroBlock(block: Buffer): boolean {
  for (let index = 0; index < block.length; index += 1) {
    if (block[index] !== 0) return false
  }
  return true
}

function normalizeEntryName(raw: string): string {
  const slash = raw.replace(/\\/g, '/').replace(/^\.\//, '')
  const name = slash.replace(/\/+$/, '')
  if (!name) return ''
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) {
    throw new Error(`tar 条目含绝对路径：${raw.slice(0, 120)}`)
  }
  const parts: string[] = []
  for (const part of name.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') throw new Error(`tar 条目含非法路径：${raw.slice(0, 120)}`)
    parts.push(part)
  }
  if (parts.length === 0) return ''
  return parts.join('/')
}

function parsePaxRecords(data: Buffer): Record<string, string> {
  const records: Record<string, string> = {}
  let offset = 0
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset)
    if (space === -1) break
    const length = Number.parseInt(data.subarray(offset, space).toString('ascii'), 10)
    if (!Number.isFinite(length) || length <= 0) break
    const record = data.subarray(space + 1, offset + length - 1).toString('utf8')
    const equals = record.indexOf('=')
    if (equals > 0) records[record.slice(0, equals)] = record.slice(equals + 1)
    offset += length
  }
  return records
}

/**
 * Decodes an in-memory tar archive into entries. Only regular files and
 * directories are returned; symlinks/hardlinks/device nodes are rejected.
 */
export function decodeTarBuffer(input: Buffer): TarEntry[] {
  if (input.length % BLOCK !== 0) {
    throw new Error('tar 数据不完整（长度不是 512 字节对齐）')
  }
  const entries: TarEntry[] = []
  let offset = 0
  let totalBytes = 0
  let pax: Record<string, string> | null = null
  let nextLongName: string | null = null

  while (offset + BLOCK <= input.length) {
    const header = input.subarray(offset, offset + BLOCK)
    if (isZeroBlock(header)) break
    offset += BLOCK

    const rawName = readString(header, 0, 100)
    const rawSize = readOctal(header, 124, 12)
    const typeFlag = header[156] === undefined ? '0' : String.fromCharCode(header[156])
    const linkName = readString(header, 157, 100)
    const prefix = readString(header, 345, 155)

    const dataSize = pax && pax.size ? Number.parseInt(pax.size, 10) : rawSize
    if (!Number.isFinite(dataSize) || dataSize < 0) throw new Error('tar 条目大小非法')
    if (dataSize > MAX_FILE_BYTES) throw new Error('tar 条目超过 50 MB 限制')
    const padded = Math.ceil(dataSize / BLOCK) * BLOCK
    if (offset + padded > input.length) throw new Error('tar 数据不完整')
    const data = input.subarray(offset, offset + dataSize)
    offset += padded

    // PAX metadata entries carry the real path / size for the next entry.
    if (typeFlag === 'x') {
      pax = parsePaxRecords(data)
      continue
    }
    if (typeFlag === 'g') continue

    let name = pax?.path ?? nextLongName ?? (prefix ? `${prefix}/${rawName}` : rawName)
    if (typeFlag === 'L') {
      nextLongName = data.toString('utf8').replace(/\0+$/, '')
      continue
    }
    const effectiveType = typeFlag === '0' || typeFlag === '\0' || typeFlag === '7' ? '0' : typeFlag
    if (linkName || effectiveType === '1' || effectiveType === '2' || effectiveType === '3') {
      throw new Error(`tar 条目不允许链接或符号链接：${name.slice(0, 120)}`)
    }
    if (effectiveType !== '0' && effectiveType !== '5') {
      throw new Error(`tar 条目类型不支持：${effectiveType}`)
    }

    const normalized = normalizeEntryName(name)
    pax = null
    nextLongName = null
    if (!normalized) continue
    if (entries.length >= MAX_ENTRIES) throw new Error(`tar 条目数量超过上限（${MAX_ENTRIES}）`)

    if (effectiveType === '5' || name.endsWith('/')) {
      entries.push({ name: normalized, type: 'directory', mode: 0o755, data: Buffer.alloc(0) })
      continue
    }
    totalBytes += data.length
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error('tar 解压后超过 50 MB 限制')
    const mode = readOctal(header, 100, 8) || 0o644
    entries.push({
      name: normalized,
      type: 'file',
      mode: mode & 0o777,
      data: Buffer.from(data)
    })
  }

  return entries
}