// Pure app update-check helpers (latest.json parsing, cache freshness,
// multi-source fallback). Kept free of Electron imports for unit tests.

import type { RegistrySourceCandidate, RegistrySourceKind } from './store-config'
import { indexFileUrl } from './store-config'
import { isNewerVersion } from './store-index'

export interface LatestJson {
  schemaVersion: 1
  version: string
  tag: string
  publishedAt: string
  notes: string
  downloadUrl: string
  sha256: string
  size: number
}

export interface UpdateCacheFile {
  checkedAt: string
  latest: LatestJson
}

export type UpdateCheckStatus = 'update-available' | 'up-to-date' | 'error'

export interface UpdateCheckResult {
  status: UpdateCheckStatus
  currentVersion: string
  checkedAt: string | null
  latest: LatestJson | null
  error?: string
  cached?: boolean
  sourceKind?: RegistrySourceKind
}

export const UPDATE_CHECK_TTL_MS = 24 * 60 * 60 * 1000
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const SHA256_PATTERN = /^[a-f0-9]{64}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Parses and validates the latest.json document; throws on malformed input. */
export function parseLatestJson(text: string): LatestJson {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`latest.json 不是合法 JSON：${(error as Error)?.message ?? String(error)}`)
  }
  if (!isRecord(parsed)) throw new Error('latest.json 必须是 JSON 对象')
  if (parsed.schemaVersion !== 1) {
    throw new Error(`不支持的 latest.json schemaVersion：${String(parsed.schemaVersion)}`)
  }
  const version = typeof parsed.version === 'string' ? parsed.version.trim() : ''
  if (!VERSION_PATTERN.test(version)) throw new Error(`latest.json version 非法：${version.slice(0, 40)}`)
  const tag = typeof parsed.tag === 'string' ? parsed.tag.trim() : ''
  if (tag !== `v${version}`) throw new Error(`latest.json tag 与 version 不一致：${tag.slice(0, 40)}`)
  const sha256 = typeof parsed.sha256 === 'string' ? parsed.sha256.trim().toLowerCase() : ''
  if (!SHA256_PATTERN.test(sha256)) throw new Error('latest.json sha256 非法')
  const size = typeof parsed.size === 'number' && Number.isInteger(parsed.size) && parsed.size > 0 ? parsed.size : NaN
  if (Number.isNaN(size)) throw new Error('latest.json size 非法')
  let downloadUrl: URL
  try {
    downloadUrl = new URL(String(parsed.downloadUrl))
  } catch {
    throw new Error('latest.json downloadUrl 非法')
  }
  if (downloadUrl.protocol !== 'https:' || downloadUrl.hostname.toLowerCase() !== 'github.com') {
    throw new Error('latest.json downloadUrl 必须是 https://github.com 链接')
  }
  const publishedAt = typeof parsed.publishedAt === 'string' ? parsed.publishedAt.trim() : ''
  if (!publishedAt || Number.isNaN(Date.parse(publishedAt))) {
    throw new Error('latest.json publishedAt 非法')
  }
  return {
    schemaVersion: 1,
    version,
    tag,
    publishedAt,
    notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    downloadUrl: downloadUrl.href,
    sha256,
    size
  }
}

/** True when a cached check is still within the 24h throttle window. */
export function isUpdateCacheFresh(cache: unknown, nowMs: number, ttlMs = UPDATE_CHECK_TTL_MS): boolean {
  if (!isRecord(cache)) return false
  const checkedAt = typeof cache.checkedAt === 'string' ? Date.parse(cache.checkedAt) : NaN
  if (Number.isNaN(checkedAt)) return false
  const age = nowMs - checkedAt
  return age >= 0 && age < ttlMs
}

/** Parses the on-disk update cache; returns undefined when absent or invalid. */
export function parseUpdateCache(text: string): UpdateCacheFile | undefined {
  try {
    const parsed = JSON.parse(text)
    if (!isRecord(parsed)) return undefined
    const checkedAt = typeof parsed.checkedAt === 'string' ? parsed.checkedAt : ''
    if (!checkedAt || Number.isNaN(Date.parse(checkedAt))) return undefined
    const latest = parseLatestJson(JSON.stringify(parsed.latest))
    return { checkedAt, latest }
  } catch {
    return undefined
  }
}

export function buildUpdateResult(
  currentVersion: string,
  latest: LatestJson,
  checkedAt: string,
  extra: { cached?: boolean; sourceKind?: RegistrySourceKind } = {}
): UpdateCheckResult {
  return {
    status: isNewerVersion(latest.version, currentVersion) ? 'update-available' : 'up-to-date',
    currentVersion,
    checkedAt,
    latest,
    ...extra
  }
}

export interface LatestFetchAttempt {
  kind: RegistrySourceKind
  id: string
  url: string
  ok: boolean
  error?: string
}

export interface LatestFetchResult {
  latest: LatestJson
  sourceKind: RegistrySourceKind
  sourceId: string
  sourceUrl: string
  attempts: LatestFetchAttempt[]
}

/** Tries each registry candidate in order; the first valid latest.json wins. */
export async function fetchLatestWithFallback(
  candidates: readonly RegistrySourceCandidate[],
  fetchText: (url: string) => Promise<string>
): Promise<LatestFetchResult> {
  const attempts: LatestFetchAttempt[] = []
  for (const candidate of candidates) {
    const url = indexFileUrl(candidate, 'latest.json')
    try {
      const text = await fetchText(url)
      const latest = parseLatestJson(text)
      attempts.push({ kind: candidate.kind, id: candidate.id, url, ok: true })
      return { latest, sourceKind: candidate.kind, sourceId: candidate.id, sourceUrl: url, attempts }
    } catch (error) {
      attempts.push({
        kind: candidate.kind,
        id: candidate.id,
        url,
        ok: false,
        error: (error as Error)?.message ?? String(error)
      })
    }
  }
  throw new Error(
    `无法获取 latest.json（尝试 ${attempts.length} 个源）：${attempts[attempts.length - 1]?.error ?? '无可用源'}`
  )
}
