// Pure npm tarball helpers for the plugin store: URL building, sha256 check
// and in-memory extraction into a normalized plugin directory tree.

import crypto from 'node:crypto'
import zlib from 'node:zlib'
import { buildNpmTarballUrls } from './store-config'
import { isNpmPackageName, isStoreVersion } from './store-index'
import { decodeTarBuffer, type TarEntry } from './tar'

export interface NpmTarballFile {
  /** Path relative to the plugin root (npm's leading `package/` stripped). */
  name: string
  data: Buffer
  mode: number
}

export function sha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

export function isValidSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value.toLowerCase())
}

export function assertSha256(actual: string, expected: string): void {
  const a = String(actual).toLowerCase()
  const b = String(expected).toLowerCase()
  if (!isValidSha256(a) || !isValidSha256(b) || a !== b) {
    throw new Error(
      `插件包 sha256 校验失败（期望 ${b.slice(0, 12)}…，实际 ${a.slice(0, 12)}…），可能下载损坏或被篡改`
    )
  }
}

export function tarballUrlsFor(npmPackage: string, version: string): string[] {
  if (!isNpmPackageName(npmPackage)) throw new Error(`npm 包名非法：${String(npmPackage).slice(0, 80)}`)
  if (!isStoreVersion(version)) throw new Error(`版本号非法：${String(version).slice(0, 80)}`)
  return buildNpmTarballUrls(npmPackage, version)
}

/**
 * Decodes an npm tarball buffer (gzip .tgz) and strips npm's leading
 * `package/` directory. Returns plugin-root-relative files.
 */
export function decodeNpmTarball(buffer: Buffer): NpmTarballFile[] {
  let tarBuffer: Buffer
  try {
    tarBuffer = zlib.gunzipSync(buffer, { maxOutputLength: 50 * 1024 * 1024 })
  } catch (error) {
    throw new Error(`插件包不是合法的 gzip 压缩：${(error as Error)?.message ?? String(error)}`)
  }
  const entries: TarEntry[] = decodeTarBuffer(tarBuffer)
  const files: NpmTarballFile[] = []
  let rootPrefix: string | undefined
  for (const entry of entries) {
    if (entry.type !== 'file') continue
    const parts = entry.name.split('/')
    if (rootPrefix === undefined) rootPrefix = parts[0]
    if (parts.length < 2 || parts[0] !== rootPrefix) continue
    const relative = parts.slice(1).join('/')
    if (!relative) continue
    files.push({ name: relative, data: entry.data, mode: entry.mode })
  }
  if (files.length === 0) throw new Error('插件包为空')
  return files
}