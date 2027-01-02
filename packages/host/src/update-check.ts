// Pure app update-check & mirrored update download helpers (latest.json parsing,
// cache freshness, multi-source fallback, update plan resolution, mirrored binary
// download with SHA-256 verification). Kept free of Electron imports for unit tests.

import crypto from 'node:crypto'
import type {
  GithubDownloadCandidate,
  GithubDownloadSourceKind,
  RegistrySourceCandidate,
  RegistrySourceKind
} from './store-config'
import { fetchFirstValidWithFallback, type StoreFetchAttempt } from './store-fallback'
import {
  downloadBuffer,
  type DownloadCancelSignal,
  type HostDownloadRequestFactory
} from './store-http'
import { compareVersions, isNewerVersion, isSha256 } from './store-index'
import { isPlainObject } from './settings-policy'

export interface LatestRuntimeInfo {
  url: string
  sha256: string
  size: number
  minBootstrapVersion?: string
}

export interface LatestJson {
  schemaVersion: 1
  version: string
  tag: string
  publishedAt: string
  notes: string
  downloadUrl: string
  sha256: string
  size: number
  runtime?: LatestRuntimeInfo
  requiresInstaller?: boolean
}

export interface UpdateCacheFile {
  checkedAt: string
  latest: LatestJson
}

export type UpdateCheckStatus = 'update-available' | 'up-to-date' | 'error'
export type UpdateInstallMode = 'runtime' | 'installer'

export interface UpdateInstallPlan {
  mode: UpdateInstallMode
  url: string
  sha256: string
  size: number
  reason?: string
}

export interface UpdateCheckResult {
  status: UpdateCheckStatus
  currentVersion: string
  checkedAt: string | null
  latest: LatestJson | null
  installMode?: UpdateInstallMode
  installSize?: number
  installReason?: string
  error?: string
  cached?: boolean
  sourceKind?: RegistrySourceKind
}

export interface GithubDownloadAttempt {
  kind: GithubDownloadSourceKind
  id: string
  label: string
  url: string
  ok: boolean
  error?: string
  sha256Mismatch?: boolean
}

export interface GithubMirrorDownloadSuccess {
  ok: true
  buffer: Buffer
  sha256: string
  candidate: GithubDownloadCandidate
  finalUrl: string
  attempts: GithubDownloadAttempt[]
}

export interface GithubMirrorDownloadFailure {
  ok: false
  error: string
  cancelled: boolean
  sha256Mismatch: boolean
  attempts: GithubDownloadAttempt[]
}

export type GithubMirrorDownloadOutcome =
  | GithubMirrorDownloadSuccess
  | GithubMirrorDownloadFailure

export const UPDATE_CHECK_TTL_MS = 24 * 60 * 60 * 1000
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

function parseGithubHttpsUrl(raw: unknown, label: string): URL {
  let url: URL
  try {
    url = new URL(String(raw))
  } catch {
    throw new Error(`${label} 非法`)
  }
  if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'github.com') {
    throw new Error(`${label} 必须是 https://github.com 链接`)
  }
  return url
}

function validateRuntimeInfo(raw: unknown): LatestRuntimeInfo {
  if (!isPlainObject(raw)) throw new Error('latest.json runtime 必须是对象')
  const url = parseGithubHttpsUrl(raw.url, 'latest.json runtime.url')
  const sha256 = typeof raw.sha256 === 'string' ? raw.sha256.trim().toLowerCase() : ''
  if (!isSha256(sha256)) throw new Error('latest.json runtime.sha256 非法')
  const size =
    typeof raw.size === 'number' && Number.isInteger(raw.size) && raw.size > 0 ? raw.size : NaN
  if (Number.isNaN(size)) throw new Error('latest.json runtime.size 非法')
  const result: LatestRuntimeInfo = {
    url: url.href,
    sha256,
    size
  }
  if (raw.minBootstrapVersion !== undefined) {
    const minBoot = typeof raw.minBootstrapVersion === 'string' ? raw.minBootstrapVersion.trim() : ''
    if (!VERSION_PATTERN.test(minBoot)) {
      throw new Error(`latest.json runtime.minBootstrapVersion 非法：${minBoot.slice(0, 40)}`)
    }
    result.minBootstrapVersion = minBoot
  }
  return result
}

/** Validates an already-parsed latest.json value; throws on malformed input. */
export function validateLatestJson(parsed: unknown): LatestJson {
  if (!isPlainObject(parsed)) throw new Error('latest.json 必须是 JSON 对象')
  if (parsed.schemaVersion !== 1) {
    throw new Error(`不支持的 latest.json schemaVersion：${String(parsed.schemaVersion)}`)
  }
  const version = typeof parsed.version === 'string' ? parsed.version.trim() : ''
  if (!VERSION_PATTERN.test(version)) throw new Error(`latest.json version 非法：${version.slice(0, 40)}`)
  const tag = typeof parsed.tag === 'string' ? parsed.tag.trim() : ''
  if (tag !== `v${version}`) throw new Error(`latest.json tag 与 version 不一致：${tag.slice(0, 40)}`)
  const sha256 = typeof parsed.sha256 === 'string' ? parsed.sha256.trim().toLowerCase() : ''
  if (!isSha256(sha256)) throw new Error('latest.json sha256 非法')
  const size = typeof parsed.size === 'number' && Number.isInteger(parsed.size) && parsed.size > 0 ? parsed.size : NaN
  if (Number.isNaN(size)) throw new Error('latest.json size 非法')
  const downloadUrl = parseGithubHttpsUrl(parsed.downloadUrl, 'latest.json downloadUrl')
  const publishedAt = typeof parsed.publishedAt === 'string' ? parsed.publishedAt.trim() : ''
  if (!publishedAt || Number.isNaN(Date.parse(publishedAt))) {
    throw new Error('latest.json publishedAt 非法')
  }
  if (parsed.requiresInstaller !== undefined && typeof parsed.requiresInstaller !== 'boolean') {
    throw new Error('latest.json requiresInstaller 必须是布尔值')
  }
  const doc: LatestJson = {
    schemaVersion: 1,
    version,
    tag,
    publishedAt,
    notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    downloadUrl: downloadUrl.href,
    sha256,
    size
  }
  if (parsed.runtime !== undefined) {
    doc.runtime = validateRuntimeInfo(parsed.runtime)
  }
  if (parsed.requiresInstaller === true) {
    doc.requiresInstaller = true
  }
  return doc
}

/** Parses and validates the latest.json document; throws on malformed input. */
export function parseLatestJson(text: string): LatestJson {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`latest.json 不是合法 JSON：${(error as Error)?.message ?? String(error)}`)
  }
  return validateLatestJson(parsed)
}

/**
 * Decides whether the client can hot-apply a lightweight runtime archive in-app
 * or must download and launch the full NSIS installer `.exe`.
 */
export function resolveUpdatePlan(
  latest: LatestJson,
  currentBootstrapVersion?: string
): UpdateInstallPlan {
  if (latest.requiresInstaller === true) {
    return {
      mode: 'installer',
      url: latest.downloadUrl,
      sha256: latest.sha256,
      size: latest.size,
      reason: '此版本调整了底层引导程序，需要通过完整安装包完成更新'
    }
  }
  if (!latest.runtime) {
    return {
      mode: 'installer',
      url: latest.downloadUrl,
      sha256: latest.sha256,
      size: latest.size,
      reason: '此版本未提供轻量运行时包，将下载完整安装包'
    }
  }
  const minBoot = latest.runtime.minBootstrapVersion
  if (
    minBoot &&
    currentBootstrapVersion &&
    VERSION_PATTERN.test(currentBootstrapVersion) &&
    compareVersions(currentBootstrapVersion, minBoot) < 0
  ) {
    return {
      mode: 'installer',
      url: latest.downloadUrl,
      sha256: latest.sha256,
      size: latest.size,
      reason: `当前引导入口（v${currentBootstrapVersion}）低于所需版本 v${minBoot}，需要运行完整安装包升级`
    }
  }
  return {
    mode: 'runtime',
    url: latest.runtime.url,
    sha256: latest.runtime.sha256,
    size: latest.runtime.size
  }
}

/** True when a cached check is still within the 24h throttle window. */
export function isUpdateCacheFresh(cache: UpdateCacheFile | null | undefined, nowMs: number): boolean {
  const checkedAt = typeof cache?.checkedAt === 'string' ? Date.parse(cache.checkedAt) : NaN
  if (Number.isNaN(checkedAt)) return false
  const age = nowMs - checkedAt
  return age >= 0 && age < UPDATE_CHECK_TTL_MS
}

/** Parses the on-disk update cache; returns undefined when absent or invalid. */
export function parseUpdateCache(text: string): UpdateCacheFile | undefined {
  try {
    const parsed = JSON.parse(text)
    if (!isPlainObject(parsed)) return undefined
    const checkedAt = typeof parsed.checkedAt === 'string' ? parsed.checkedAt : ''
    if (!checkedAt || Number.isNaN(Date.parse(checkedAt))) return undefined
    return { checkedAt, latest: validateLatestJson(parsed.latest) }
  } catch {
    return undefined
  }
}

export function buildUpdateResult(
  currentVersion: string,
  latest: LatestJson,
  checkedAt: string,
  extra: {
    cached?: boolean
    sourceKind?: RegistrySourceKind
    currentBootstrapVersion?: string
  } = {}
): UpdateCheckResult {
  const { currentBootstrapVersion, ...rest } = extra
  const plan = resolveUpdatePlan(latest, currentBootstrapVersion ?? currentVersion)
  return {
    status: isNewerVersion(latest.version, currentVersion) ? 'update-available' : 'up-to-date',
    currentVersion,
    checkedAt,
    latest,
    installMode: plan.mode,
    installSize: plan.size,
    ...(plan.reason ? { installReason: plan.reason } : {}),
    ...rest
  }
}

export interface LatestFetchResult {
  latest: LatestJson
  sourceKind: RegistrySourceKind
  sourceId: string
  sourceUrl: string
  attempts: StoreFetchAttempt[]
}

/** Tries each registry candidate in order; the first valid latest.json wins. */
export async function fetchLatestWithFallback(
  candidates: readonly RegistrySourceCandidate[],
  fetchText: (url: string) => Promise<string>
): Promise<LatestFetchResult> {
  const outcome = await fetchFirstValidWithFallback({
    file: 'latest.json',
    candidates,
    fetchText,
    parse: parseLatestJson
  })
  if (outcome.ok) {
    return {
      latest: outcome.value,
      sourceKind: outcome.sourceKind,
      sourceId: outcome.sourceId,
      sourceUrl: outcome.sourceUrl,
      attempts: outcome.attempts
    }
  }
  const lastError = outcome.attempts[outcome.attempts.length - 1]?.error ?? '无可用源'
  throw new Error(`无法获取 latest.json（尝试 ${outcome.attempts.length} 个源）：${lastError}`)
}

export interface DownloadWithMirrorsOptions {
  expectedSha256: string
  maxBytes: number
  connectTimeoutMs?: number
  timeoutMs?: number
  signal?: DownloadCancelSignal
  onAttempt?: (candidate: GithubDownloadCandidate, index: number, total: number) => void
  onProgress?: (info: {
    candidate: GithubDownloadCandidate
    loaded: number
    total?: number
  }) => void
}

/**
 * Tries each GitHub download candidate in mirror-first order. Any candidate whose
 * downloaded payload fails SHA-256 verification is rejected and the next mirror
 * is tried; if every candidate fails and at least one failed SHA-256, the error
 * is flagged as `sha256Mismatch: true` so the caller never bypasses verification.
 */
export async function downloadWithGithubMirrors(
  createRequest: HostDownloadRequestFactory,
  candidates: readonly GithubDownloadCandidate[],
  options: DownloadWithMirrorsOptions
): Promise<GithubMirrorDownloadOutcome> {
  const expected = options.expectedSha256.trim().toLowerCase()
  if (!isSha256(expected)) {
    return {
      ok: false,
      error: '更新清单缺少合法的 sha256，无法校验文件完整性',
      cancelled: false,
      sha256Mismatch: true,
      attempts: []
    }
  }
  const attempts: GithubDownloadAttempt[] = []
  let hadMismatch = false

  for (let index = 0; index < candidates.length; index += 1) {
    if (options.signal?.aborted) {
      return {
        ok: false,
        error: '下载已取消',
        cancelled: true,
        sha256Mismatch: false,
        attempts
      }
    }
    const candidate = candidates[index]!
    options.onAttempt?.(candidate, index, candidates.length)
    try {
      const result = await downloadBuffer(createRequest, candidate.url, {
        maxBytes: options.maxBytes,
        connectTimeoutMs: options.connectTimeoutMs,
        timeoutMs: options.timeoutMs,
        allowLoopbackHttp: true,
        signal: options.signal,
        onProgress: (progress) => {
          options.onProgress?.({
            candidate,
            loaded: progress.loaded,
            total: progress.total
          })
        }
      })
      const actualSha = crypto.createHash('sha256').update(result.body).digest('hex')
      if (actualSha !== expected) {
        hadMismatch = true
        const msg = `sha256 校验不匹配（期望 ${expected.slice(0, 12)}…，实际 ${actualSha.slice(0, 12)}…）`
        attempts.push({
          kind: candidate.kind,
          id: candidate.id,
          label: candidate.label,
          url: candidate.url,
          ok: false,
          error: msg,
          sha256Mismatch: true
        })
        continue
      }
      attempts.push({
        kind: candidate.kind,
        id: candidate.id,
        label: candidate.label,
        url: candidate.url,
        ok: true
      })
      return {
        ok: true,
        buffer: result.body,
        sha256: actualSha,
        candidate,
        finalUrl: result.url,
        attempts
      }
    } catch (error) {
      const message = (error as Error)?.message ?? String(error)
      const cancelled = Boolean(options.signal?.aborted) || message === '下载已取消'
      attempts.push({
        kind: candidate.kind,
        id: candidate.id,
        label: candidate.label,
        url: candidate.url,
        ok: false,
        error: message
      })
      if (cancelled) {
        return {
          ok: false,
          error: '下载已取消',
          cancelled: true,
          sha256Mismatch: false,
          attempts
        }
      }
    }
  }

  const lastError = attempts[attempts.length - 1]?.error ?? '无可用下载源'
  return {
    ok: false,
    error: hadMismatch
      ? `更新包 SHA-256 校验失败，可能下载损坏或镜像返回异常文件，已中止更新（尝试 ${attempts.length} 个源：${lastError}）`
      : `更新包下载失败（已尝试 ${attempts.length} 个源）：${lastError}`,
    cancelled: false,
    sha256Mismatch: hadMismatch,
    attempts
  }
}
