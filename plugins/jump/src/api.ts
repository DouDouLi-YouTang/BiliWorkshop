// SPDX-License-Identifier: GPL-3.0-only
/// <reference types="@biliworkshop/sdk" />

import {
  CATEGORIES,
  categoryAction,
  normalizeConfig,
  runtimeFromConfig,
  settingsFromConfig,
  type JumpConfig
} from './catalog'
import { fetchJson, sha256Hex, type Segment } from './sources'

const COMMUNITY_CACHE_PREFIX = 'jump:community:v2:'
const COMMUNITY_CACHE_TTL = 12 * 60 * 60 * 1000
const WRITE_TIMEOUT_MS = 15000
const ALL_CATEGORIES = CATEGORIES.map((category) => category.id)
const ALL_ACTIONS = ['skip', 'mute', 'full', 'poi']
let preferredWriteServer = ''

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), timeoutMs)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        window.clearTimeout(timer)
        reject(error)
      }
    )
  })
}

function serverLabel(server: string): string {
  try {
    return new URL(server).host
  } catch {
    return server
  }
}

function summarizeText(text: string): string {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160)
}

function logVoteFailure(
  server: string,
  status: number | string,
  text: string,
  message: string
): void {
  const bili = window.bili as any
  try {
    bili?.host?.log?.(
      `jump vote failed server=${serverLabel(server)} status=${status} message=${message} body=${summarizeText(text)}`
    )
  } catch {
    // Logging must never hide the vote error.
  }
}

function selectWriteServer(config: JumpConfig): string {
  const servers = serversFor(config)
  if (!servers.includes(preferredWriteServer)) preferredWriteServer = servers[0] || ''
  return preferredWriteServer
}

function advanceWriteServer(config: JumpConfig, failedServer: string): void {
  const servers = serversFor(config)
  if (servers.length === 0) {
    preferredWriteServer = ''
    return
  }
  const index = servers.indexOf(failedServer)
  preferredWriteServer = servers[(index + 1) % servers.length] || servers[0] || ''
}

export interface CommunityResult {
  segments: Segment[]
  server?: string
  cached?: boolean
}

export function serversFor(config: JumpConfig): string[] {
  const list = [config.serverUrl, ...config.mirrorUrls]
    .map((item) => String(item || '').trim().replace(/\/+$/, ''))
    .filter((item) => /^https?:\/\//i.test(item))
  return [...new Set(list)]
}

function parseCommunityList(json: any, bvid: string, cid?: number): Segment[] {
  const list = Array.isArray(json) ? json : Array.isArray(json?.segments) ? json.segments : []
  const entries: any[] = []
  for (const item of list) {
    if (!item) continue
    if (item.videoID && item.videoID !== bvid) continue
    if (Array.isArray(item.segments)) entries.push(...item.segments)
    else if (Array.isArray(item.segment)) entries.push(item)
  }
  return entries
    .filter((item) => !item.cid || !cid || String(item.cid) === String(cid))
    .map((item) => {
      const category = typeof item.category === 'string' ? item.category : 'sponsor'
      const start = Number(item.segment?.[0] ?? item.start ?? 0)
      const end = Number(item.segment?.[1] ?? item.end ?? 0)
      return {
        uuid: typeof item.UUID === 'string' ? item.UUID : typeof item.uuid === 'string' ? item.uuid : undefined,
        start,
        end,
        category,
        action: typeof item.actionType === 'string' ? item.actionType : categoryAction(category),
        votes: Number(item.votes ?? 0),
        locked: Number(item.locked ?? 0),
        cid: item.cid !== undefined ? String(item.cid) : undefined,
        videoID: bvid,
        source: 'community'
      } as Segment
    })
    .filter((item) => Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start + 0.5)
    .sort((a, b) => a.start - b.start)
}

export async function queryCommunity(
  bvid: string,
  cid: number | undefined,
  config: JumpConfig,
  force = false,
  shouldContinue?: () => boolean
): Promise<CommunityResult> {
  const isActive = (): boolean => !shouldContinue || shouldContinue()
  const bili = window.bili as any
  const cacheKey = `${COMMUNITY_CACHE_PREFIX}${bvid}:${cid || 'all'}`
  if (!isActive()) return { segments: [] }
  if (!force) {
    try {
      const cached = await bili?.storage?.get<{ ts: number; segments: Segment[]; server?: string }>(cacheKey)
      if (!isActive()) return { segments: [] }
      if (cached && Date.now() - cached.ts < COMMUNITY_CACHE_TTL) {
        return { segments: cached.segments || [], server: cached.server, cached: true }
      }
    } catch {
      // Ignore cache errors.
    }
  }
  const prefix = (await sha256Hex(bvid)).slice(0, 4)
  if (!isActive()) return { segments: [] }
  const categories = encodeURIComponent(JSON.stringify(ALL_CATEGORIES))
  const actionTypes = encodeURIComponent(JSON.stringify(ALL_ACTIONS))
  for (const server of serversFor(config)) {
    if (!isActive()) return { segments: [] }
    try {
      const url = `${server}/api/skipSegments/${prefix}?categories=${categories}&actionTypes=${actionTypes}`
      const json = await fetchJson(url)
      if (!isActive()) return { segments: [] }
      const segments = parseCommunityList(json, bvid, cid)
      if (segments.length > 0) {
        if (!isActive()) return { segments: [] }
        try {
          await bili?.storage?.set(cacheKey, { ts: Date.now(), segments, server })
        } catch {
          // Ignore cache errors.
        }
        if (!isActive()) return { segments: [] }
        return { segments, server }
      }
    } catch {
      if (!isActive()) return { segments: [] }
      // Try the next mirror.
    }
  }
  return { segments: [] }
}

async function postJson(config: JumpConfig, path: string, body: Record<string, unknown>): Promise<any> {
  const bili = window.bili as any
  if (!bili?.http?.fetch) throw new Error('http 权限未开启')
  let lastError: unknown
  let firstHttpError: unknown
  for (const server of serversFor(config)) {
    let response: any
    try {
      response = await withTimeout(
        bili.http.fetch(`${server}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        }),
        WRITE_TIMEOUT_MS,
        `请求超时（${serverLabel(server)}）`
      )
    } catch (error) {
      lastError = error
      continue
    }
    const text =
      typeof response.text === 'function'
        ? await Promise.resolve(response.text()).catch(() => '')
        : ''
    if (!response.ok) {
      const detail = summarizeText(text)
      const message =
        response.status === 409
          ? '该片段已经提交过'
          : response.status === 400
            ? `请求无效或参数不完整${detail ? `：${detail}` : ''}`
            : `服务器返回 HTTP ${response.status}${detail ? `：${detail}` : ''}`
      const error = new Error(message)
      if (response.status >= 400 && response.status < 500 && response.status !== 404) throw error
      if (!firstHttpError) firstHttpError = error
      lastError = error
      continue
    }
    try {
      return text ? JSON.parse(text) : {}
    } catch {
      return text
    }
  }
  if (firstHttpError instanceof Error) throw firstHttpError
  throw lastError instanceof Error ? lastError : new Error(String(lastError || '服务器不可用'))
}

export async function voteSegment(
  config: JumpConfig,
  uuid: string,
  type: 0 | 1
): Promise<any> {
  if (!uuid) throw new Error('该片段没有可投票的 UUID')
  const bili = window.bili as any
  if (!bili?.http?.fetch) throw new Error('http 权限未开启')
  const server = selectWriteServer(config)
  if (!server) throw new Error('没有可用的投票服务器')

  const host = serverLabel(server)
  const query = new URLSearchParams({
    UUID: uuid,
    userID: config.userID,
    type: String(type)
  })
  const url = `${server}/api/voteOnSponsorTime?${query.toString()}`
  let response: any
  let text = ''
  try {
    response = await withTimeout(
      bili.http.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      }),
      WRITE_TIMEOUT_MS,
      '请求超时'
    )
    text =
      typeof response.text === 'function'
        ? await withTimeout(Promise.resolve(response.text()), 5000, '读取响应超时').catch(() => '')
        : ''
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error || '')
    const message = `网络错误：无法连接 ${host}${cause ? `（${cause}）` : ''}`
    logVoteFailure(server, 'network', cause, message)
    advanceWriteServer(config, server)
    throw new Error(message)
  }

  if (response.ok) {
    preferredWriteServer = server
    if (!text) return {}
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }

  const detail = summarizeText(text)
  let message = `投票失败（HTTP ${response.status}）`
  if (response.status === 400) {
    message = `请求参数无效（HTTP 400）${detail ? `：${detail}` : ''}`
  } else if (response.status === 404) {
    message = '该片段不存在或已被删除（HTTP 404）'
  } else if (response.status === 405 || response.status === 409) {
    message = '你已经对该片段投过票'
  } else if (response.status === 429) {
    message = '投票过于频繁，请稍后再试（HTTP 429）'
  } else if (response.status === 403) {
    message = '当前节点不允许投票（HTTP 403）'
  } else if (response.status >= 500) {
    message = `投票服务器暂时不可用（HTTP ${response.status}）`
  }
  logVoteFailure(server, response.status, text, message)
  throw new Error(message)
}

export async function invalidateCommunityCache(bvid: string, cid?: number): Promise<void> {
  const bili = window.bili as any
  if (!bvid || !bili?.storage?.remove) return
  const keys = [
    `${COMMUNITY_CACHE_PREFIX}${bvid}:${cid || 'all'}`,
    `${COMMUNITY_CACHE_PREFIX}${bvid}:all`,
    `jump:label:${bvid}`
  ]
  for (const key of [...new Set(keys)]) {
    try {
      await bili.storage.remove(key)
    } catch {
      // Cache cleanup is best-effort.
    }
  }
}

export interface SubmissionSegment {
  segment: [number, number]
  category: string
  actionType: string
  description?: string
}

export async function submitSegments(
  config: JumpConfig,
  bvid: string,
  segments: SubmissionSegment[]
): Promise<any> {
  if (!bvid) throw new Error('缺少视频 BVID')
  if (segments.length === 0) throw new Error('至少需要一个片段')
  return postJson(config, '/api/skipSegments', {
    videoID: bvid,
    userID: config.userID,
    userAgent: 'BiliWorkshop-Jump/0.4.1',
    service: 'bilibili',
    segments
  })
}

function collectUrls(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) out.push(value.replace(/\/+$/, ''))
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectUrls(item, out))
    return
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (/url|address|server|host|mirror/i.test(key)) collectUrls(item, out)
      else if (Array.isArray(item)) collectUrls(item, out)
    }
  }
}

const OFFICIAL_SERVER_HOST_SUFFIXES = ['nkbe.top', 'prts.cc', 'mugendaimewtype.com']
const MAX_OFFICIAL_SERVERS = 8

function isAllowedOfficialServerHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return OFFICIAL_SERVER_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  )
}

/**
 * Filters the community-maintained server list before it is used as mirrors:
 * HTTPS only, hostname restricted to the official domains and their subdomains,
 * no embedded credentials, deduplicated, and capped at 8 entries.
 */
export function sanitizeOfficialServerUrls(
  input: unknown,
  onReject?: (reason: string, raw: string) => void
): string[] {
  const candidates: string[] = []
  collectUrls(input, candidates)
  const result: string[] = []
  const seen = new Set<string>()
  for (const raw of candidates) {
    let url: URL
    try {
      url = new URL(raw)
    } catch {
      onReject?.('invalid-url', raw)
      continue
    }
    if (url.protocol !== 'https:') {
      onReject?.('non-https', raw)
      continue
    }
    if (url.username || url.password) {
      onReject?.('credentials-not-allowed', raw)
      continue
    }
    if (!isAllowedOfficialServerHost(url.hostname)) {
      onReject?.(`host-not-allowed:${url.hostname.toLowerCase()}`, raw)
      continue
    }
    const normalized = url.toString().replace(/\/+$/, '')
    if (seen.has(normalized)) continue
    if (result.length >= MAX_OFFICIAL_SERVERS) {
      onReject?.('too-many-servers', raw)
      continue
    }
    seen.add(normalized)
    result.push(normalized)
  }
  return result
}

export async function fetchOfficialServers(): Promise<string[]> {
  const json = await fetchJson('https://nkbe.top/bilisponsorblock/servers.v4.json')
  const bili = typeof window !== 'undefined' ? (window.bili as any) : undefined
  return sanitizeOfficialServerUrls(json, (reason) => {
    try {
      bili?.host?.log?.(`jump servers: ignored invalid node (${reason})`)
    } catch {
      // Logging must never break server refresh.
    }
  })
}

export async function webdavRequest(
  config: JumpConfig,
  method: string,
  body?: string
): Promise<Response> {
  const bili = window.bili as any
  const url = config.webdav.url.trim()
  if (!url) throw new Error('请先填写 WebDAV 地址')
  const headers: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8' }
  if (config.webdav.username || config.webdav.password) {
    const token = btoa(unescape(encodeURIComponent(`${config.webdav.username}:${config.webdav.password}`)))
    headers.Authorization = `Basic ${token}`
  }
  const response = await bili.http.fetch(url, { method, headers, body })
  if (!response.ok) throw new Error(`WebDAV HTTP ${response.status}`)
  return response
}

export function exportConfig(config: JumpConfig): string {
  return JSON.stringify(
    {
      schema: 1,
      exportedAt: new Date().toISOString(),
      config: { ...settingsFromConfig(config), userID: config.userID }
    },
    null,
    2
  )
}

export function importConfig(raw: string, current: JumpConfig): JumpConfig {
  const parsed = JSON.parse(raw)
  const data = parsed?.config || parsed
  if (!data || typeof data !== 'object') throw new Error('备份文件格式无效')
  const runtime = runtimeFromConfig(current)
  return normalizeConfig({
    ...settingsFromConfig(current),
    ...data,
    categoryModes: { ...current.categoryModes, ...(data.categoryModes || {}) },
    webdav: { ...current.webdav, ...(data.webdav || {}) },
    userID: runtime.userID,
    contributionSkipped: runtime.contributionSkipped,
    contributionSavedSeconds: runtime.contributionSavedSeconds,
    lastServerRefresh: runtime.lastServerRefresh
  })
}
