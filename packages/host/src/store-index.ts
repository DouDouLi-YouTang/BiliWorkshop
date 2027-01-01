// Pure parser / validator / helpers for static store indexes
// (registry.json = biliworkshop社区, community.json = 未审核).

import { parseApiVersion } from './api-version'
import { isValidPluginId } from './path-policy'
import { REPORT_ISSUE_BASE_URL } from './store-config'

export type StoreZone = 'community' | 'unreviewed'

export interface StoreIndexPlugin {
  id: string
  name: string
  description: string
  author: string
  repository: string
  npmPackage: string
  version: string
  apiVersion: number | null
  permissions: string[]
  keywords: string[]
  sha256: string
  updatedAt: string | null
  zone: StoreZone
}

export interface ParsedStoreIndex {
  plugins: StoreIndexPlugin[]
  generatedAt: string | null
}

export function storeZoneLabel(zone: StoreZone): string {
  return zone === 'community' ? 'biliworkshop社区' : '未审核'
}

const NPM_PACKAGE_PATTERN = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/
const STORE_VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,127}$/
const SHA256_PATTERN = /^[a-f0-9]{64}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function isSha256(value: unknown): value is string {
  return typeof value === 'string' && SHA256_PATTERN.test(value)
}

export function isNpmPackageName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 214 && NPM_PACKAGE_PATTERN.test(value)
}

export function isStoreVersion(value: unknown): value is string {
  return typeof value === 'string' && STORE_VERSION_PATTERN.test(value) && value !== '.' && value !== '..'
}

/** Normalizes index `permissions` (string list, or a manifest permission object). */
export function normalizeIndexPermissions(raw: unknown): string[] {
  const result: string[] = []
  const push = (value: string): void => {
    const item = value.trim()
    if (item && !result.includes(item)) result.push(item)
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') push(item)
    }
    return result
  }
  if (isRecord(raw)) {
    for (const key of ['dom', 'player', 'storage', 'ui', 'antd', 'clipboard']) {
      if (raw[key] === true) push(key)
    }
    if (Array.isArray(raw.network)) {
      for (const host of raw.network) {
        if (typeof host !== 'string' || !host.trim()) continue
        push(`network:${host.trim().toLowerCase()}`)
      }
    }
  }
  return result
}

function normalizeKeywords(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const result: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const keyword = item.trim()
    if (!keyword || keyword.length > 64) continue
    if (!result.includes(keyword)) result.push(keyword)
    if (result.length >= 50) break
  }
  return result
}

function normalizeAuthor(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim()
  if (isRecord(raw) && typeof raw.name === 'string') return raw.name.trim()
  return ''
}

function normalizeString(raw: unknown, maxLength = 4096): string {
  if (typeof raw !== 'string') return ''
  const value = raw.trim()
  return value.length > maxLength ? value.slice(0, maxLength) : value
}

/** Returns a normalized plugin entry, or undefined when it must be dropped. */
export function normalizeStorePluginEntry(raw: unknown, zone: StoreZone): StoreIndexPlugin | undefined {
  if (!isRecord(raw)) return undefined
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (!id || raw.id !== id || !isValidPluginId(id)) return undefined
  // biliworkshop.* is reserved for community plugins; drop conflicting ids.
  if (zone === 'community' && !id.startsWith('biliworkshop.')) return undefined
  if (zone === 'unreviewed' && id.startsWith('biliworkshop.')) return undefined

  const name = normalizeString(raw.name, 200)
  if (!name) return undefined
  const npmPackage = typeof raw.npmPackage === 'string' ? raw.npmPackage.trim() : ''
  if (!isNpmPackageName(npmPackage)) return undefined
  const version = typeof raw.version === 'string' ? raw.version.trim() : ''
  if (!isStoreVersion(version)) return undefined
  const sha256 = typeof raw.sha256 === 'string' ? raw.sha256.trim().toLowerCase() : ''
  if (!isSha256(sha256)) return undefined

  return {
    id,
    name,
    description: normalizeString(raw.description, 2000),
    author: normalizeAuthor(raw.author),
    repository: normalizeString(raw.repository, 500),
    npmPackage,
    version,
    apiVersion: parseApiVersion(raw.apiVersion) ?? null,
    permissions: normalizeIndexPermissions(raw.permissions),
    keywords: normalizeKeywords(raw.keywords),
    sha256,
    updatedAt: normalizeString(raw.updatedAt, 64) || null,
    zone
  }
}

/** Parses a static index document (`registry.json` / `community.json`). */
export function normalizeStoreIndexDocument(parsed: unknown, zone: StoreZone): ParsedStoreIndex {
  if (!isRecord(parsed)) throw new Error('索引必须是 JSON 对象')
  if (parsed.schemaVersion !== 1) throw new Error(`不支持的索引 schemaVersion：${String(parsed.schemaVersion)}`)
  if (!Array.isArray(parsed.plugins)) throw new Error('索引缺少 plugins 数组')
  const plugins: StoreIndexPlugin[] = []
  const seen = new Set<string>()
  for (const raw of parsed.plugins) {
    const plugin = normalizeStorePluginEntry(raw, zone)
    if (!plugin || seen.has(plugin.id)) continue
    seen.add(plugin.id)
    plugins.push(plugin)
  }
  const generatedAt = typeof parsed.generatedAt === 'string' && parsed.generatedAt.trim()
    ? parsed.generatedAt.trim()
    : null
  return { plugins, generatedAt }
}

export function parseStoreIndexText(text: string, zone: StoreZone): ParsedStoreIndex {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`索引不是合法 JSON：${(error as Error)?.message ?? String(error)}`)
  }
  return normalizeStoreIndexDocument(parsed, zone)
}

/** Merges both index sections; community wins on id conflicts (unreviewed dropped). */
export function mergeStoreCatalog(sections: {
  registry: readonly StoreIndexPlugin[]
  community: readonly StoreIndexPlugin[]
}): StoreIndexPlugin[] {
  const result: StoreIndexPlugin[] = []
  const seen = new Set<string>()
  for (const plugin of sections.registry) {
    if (plugin.zone !== 'community' || seen.has(plugin.id)) continue
    seen.add(plugin.id)
    result.push(plugin)
  }
  for (const plugin of sections.community) {
    if (plugin.zone !== 'unreviewed' || seen.has(plugin.id)) continue
    // Defensive: never let an unreviewed entry impersonate the reserved namespace.
    if (plugin.id.startsWith('biliworkshop.')) continue
    seen.add(plugin.id)
    result.push(plugin)
  }
  return result
}

function parseComparableVersion(value: string): { core: number[]; pre: string[] } {
  const trimmed = String(value).trim().replace(/^[v=\s]+/i, '')
  const noBuild = trimmed.split('+')[0] ?? ''
  const dash = noBuild.indexOf('-')
  const corePart = dash >= 0 ? noBuild.slice(0, dash) : noBuild
  const prePart = dash >= 0 ? noBuild.slice(dash + 1) : ''
  const core = corePart.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : 0))
  while (core.length < 3) core.push(0)
  return { core: core.slice(0, 3), pre: prePart ? prePart.split('.') : [] }
}

/** Semver-like comparison (numeric core, prerelease < release). */
export function compareVersions(a: string, b: string): number {
  const left = parseComparableVersion(a)
  const right = parseComparableVersion(b)
  for (let index = 0; index < 3; index += 1) {
    const diff = (left.core[index] ?? 0) - (right.core[index] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  if (left.pre.length === 0 && right.pre.length === 0) return 0
  if (left.pre.length === 0) return 1
  if (right.pre.length === 0) return -1
  const length = Math.max(left.pre.length, right.pre.length)
  for (let index = 0; index < length; index += 1) {
    const l = left.pre[index]
    const r = right.pre[index]
    if (l === undefined) return -1
    if (r === undefined) return 1
    const lNum = /^\d+$/.test(l)
    const rNum = /^\d+$/.test(r)
    if (lNum && rNum) {
      const diff = Number(l) - Number(r)
      if (diff !== 0) return diff > 0 ? 1 : -1
    } else if (lNum !== rNum) {
      return lNum ? -1 : 1
    } else if (l !== r) {
      return l > r ? 1 : -1
    }
  }
  return 0
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0
}

/** Builds the prefilled GitHub new-issue URL for reporting a plugin. */
export function buildStoreReportUrl(plugin: Pick<StoreIndexPlugin, 'id' | 'name' | 'version' | 'repository' | 'npmPackage' | 'zone'>): string {
  const title = `[插件举报] ${plugin.id}@${plugin.version}`
  const lines = [
    `插件 ID：${plugin.id}`,
    `插件名称：${plugin.name}`,
    `版本：${plugin.version}`,
    `区域：${storeZoneLabel(plugin.zone)}`,
    `npm 包：${plugin.npmPackage}`,
    `来源仓库：${plugin.repository || '未提供'}`,
    '',
    '举报原因：（请填写：恶意行为、权限滥用、远程加载代码、混淆或遥测等）',
    '',
    '说明：该插件来自商店静态索引，未经人工审核。管理员核实后会加入 Host 内置的本地黑名单。'
  ]
  return `${REPORT_ISSUE_BASE_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(lines.join('\n'))}`
}