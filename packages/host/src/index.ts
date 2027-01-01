import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Readable } from 'node:stream'
import zlib from 'node:zlib'
import * as yauzl from 'yauzl'
import { dialog, ipcMain, net, session, shell, webContents } from 'electron'
import { apiVersionReason, SUPPORTED_API_VERSIONS } from './api-version'
import { blacklistReason, findBlacklistedPlugin } from './blacklist'
import {
  checkRedirectTarget,
  filterResponseHeaders,
  hostAllowed,
  normalizeRedirectUrl,
  sanitizeRequestHeaders
} from './http-policy'
import { inspectManifestObject } from './manifest'
import {
  isPathWithin,
  isValidPluginId,
  isSafeZipEntryName,
  normalizePluginRelativePath,
  resolvePluginAsset,
  resolvePluginEntry,
  resolveWithin
} from './path-policy'
import {
  cloneJson,
  collectSettingBindings,
  defineDataProperty,
  isPlainObject,
  mergeSettingValues,
  normalizeSettingsSchema,
  type SettingsSchemaLike
} from './settings-policy'
import {
  normalizeCustomMirrors,
  registrySourceCandidates,
  sourceKindLabel
} from './store-config'
import { fetchStoreIndexWithFallback, type StoreFetchAttempt } from './store-fallback'
import { downloadBuffer, downloadText, type HostDownloadRequestFactory } from './store-http'
import {
  buildStoreReportUrl,
  isNewerVersion,
  isNpmPackageName,
  isStoreVersion,
  mergeStoreCatalog,
  type StoreIndexPlugin,
  type StoreZone
} from './store-index'
import {
  assertSha256,
  decodeNpmTarball,
  sha256Hex,
  tarballUrlsFor
} from './store-npm'
import {
  BUILTIN_SNAPSHOT_COMMUNITY,
  BUILTIN_SNAPSHOT_REGISTRY
} from './store-snapshot'
import {
  appendBackup,
  normalizeStoreState,
  removeInstalledRecord,
  type StoreBackupRecord,
  type StoreInstalledRecord,
  type StoreState
} from './store-state'
import {
  buildUpdateResult,
  fetchLatestWithFallback,
  isUpdateCacheFresh,
  parseUpdateCache,
  type UpdateCacheFile,
  type UpdateCheckResult
} from './update-check'

const HOST_VERSION: string =
  typeof __BILIWORKSHOP_VERSION__ === 'string' ? __BILIWORKSHOP_VERSION__ : '0.0.0'
const APP_NAME = 'BiliWorkshop'
const MAX_HTTP_BODY = 8 * 1024 * 1024
const HTTP_BODY_TOO_LARGE_MESSAGE = '响应体超过 8 MB 限制'
const DEFAULT_HTTP_TIMEOUT_MS = 30_000
const MIN_HTTP_TIMEOUT_MS = 1_000
const MAX_HTTP_TIMEOUT_MS = 120_000
const MAX_ZIP_TOTAL_BYTES = 50 * 1024 * 1024
const MAX_ZIP_ENTRIES = 10_000
const MAX_STORE_INDEX_BYTES = 2 * 1024 * 1024
const MAX_TARBALL_BYTES = 50 * 1024 * 1024
const STORE_INDEX_TIMEOUT_MS = 15_000
const STORE_TARBALL_TIMEOUT_MS = 60_000
const STORE_INSTALL_ERROR_PREFIX = 'STORE_INSTALL:'

function resolveHttpTimeoutMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_HTTP_TIMEOUT_MS
  return Math.min(MAX_HTTP_TIMEOUT_MS, Math.max(MIN_HTTP_TIMEOUT_MS, value))
}

function isBufferTooLargeError(error: unknown): boolean {
  if (error instanceof RangeError) return true
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'ERR_BUFFER_TOO_LARGE'
  )
}

interface PermissionSet {
  dom: boolean
  player: boolean
  storage: boolean
  ui: boolean
  clipboard: boolean
  network: string[]
  antd?: boolean
}

interface Manifest {
  id: string
  name: string
  version: string
  apiVersion: number
  description?: string
  author?: { name?: string; homepage?: string } | string
  license?: string
  entry: string
  pages: string[]
  permissions: PermissionSet
  settings?: SettingsSchemaLike
  [key: string]: unknown
}

interface PluginRecord extends Manifest {
  dir: string
  source: 'dev' | 'installed'
  enabled: boolean
  rev?: string
}

interface PluginState {
  version: 1
  enabled: Record<string, boolean>
}

function appDataDir(): string {
  const appData = process.env.APPDATA
  if (appData) return path.join(appData, APP_NAME)
  return path.join(os.homedir(), '.biliworkshop')
}

const dataDir = appDataDir()
const pluginsDir = path.join(dataDir, 'plugins')
const pluginsDevDir = path.join(dataDir, 'plugins-dev')
const stateDir = path.join(dataDir, 'data')
const logsDir = path.join(dataDir, 'logs')
const pluginLogsDir = path.join(logsDir, 'plugins')
const stateFile = path.join(dataDir, 'plugins-state.json')
const cacheDir = path.join(dataDir, 'cache')
const storeStateFile = path.join(cacheDir, 'store-state.json')
const storeBackupsDir = path.join(cacheDir, 'backups')
const updateCacheFile = path.join(cacheDir, 'update.json')
const MAX_UPDATE_JSON_BYTES = 256 * 1024

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
}

function ensureDirs(): void {
  for (const dir of [
    dataDir,
    pluginsDir,
    pluginsDevDir,
    stateDir,
    logsDir,
    pluginLogsDir,
    cacheDir,
    storeBackupsDir
  ]) {
    ensureDir(dir)
  }
}

function appendHostLog(message: string): void {
  try {
    ensureDir(logsDir)
    fs.appendFileSync(path.join(logsDir, 'host.log'), `[${new Date().toISOString()}] [host] ${message}\n`)
  } catch {
    // Never break the client.
  }
}

function broadcastPluginsChanged(reason: string, pluginId?: string): void {
  for (const wc of webContents.getAllWebContents()) {
    try {
      wc.send('biliworkshop:plugins:changed', { reason, pluginId })
    } catch {
      // Ignore destroyed webContents.
    }
  }
}

function pluginRev(dir: string, entry: string): string {
  const parts: string[] = []
  const manifestPath = resolveWithin(dir, 'manifest.json')
  for (const [name, file] of [
    ['manifest.json', manifestPath],
    [entry, resolvePluginEntry(dir, entry)]
  ] as Array<[string, string | undefined]>) {
    if (!file) {
      parts.push(`${name}:invalid`)
      continue
    }
    try {
      const stat = fs.statSync(file)
      parts.push(`${name}:${Math.round(stat.mtimeMs)}:${stat.size}`)
    } catch {
      parts.push(`${name}:0:0`)
    }
  }
  return parts.join('|')
}

function sanitizeId(id: unknown): string {
  const value = typeof id === 'string' ? id : ''
  if (!isValidPluginId(value)) throw new Error(`非法插件 ID：${String(id ?? '').slice(0, 80)}`)
  return value
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

function loadState(): PluginState {
  const parsed = readJson<Partial<PluginState>>(stateFile, {})
  const enabled: Record<string, boolean> = {}
  if (parsed && parsed.enabled && typeof parsed.enabled === 'object' && !Array.isArray(parsed.enabled)) {
    for (const [key, value] of Object.entries(parsed.enabled)) {
      if (value !== true && value !== false) continue
      if (!isValidPluginId(key)) continue
      defineDataProperty(enabled, key, value)
    }
  }
  return { version: 1, enabled }
}

function saveState(state: PluginState): void {
  ensureDirs()
  const json = JSON.stringify(state, null, 2)
  const temp = `${stateFile}.tmp`
  fs.writeFileSync(temp, json, 'utf8')
  try {
    fs.renameSync(temp, stateFile)
  } catch {
    fs.writeFileSync(stateFile, json, 'utf8')
    try {
      fs.rmSync(temp, { force: true })
    } catch {
      // Ignore cleanup failures.
    }
  }
}

function normalizePermissions(input: unknown): PermissionSet {
  const value = (input ?? {}) as Record<string, unknown>
  const network = Array.isArray(value.network)
    ? value.network
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().toLowerCase())
    : []
  return {
    dom: value.dom === true,
    player: value.player === true,
    storage: value.storage === true,
    ui: value.ui === true,
    clipboard: value.clipboard === true,
    network,
    antd: value.antd === true
  }
}

function readManifest(dir: string, source: 'dev' | 'installed'): Manifest | undefined {
  const manifestPath = path.join(dir, 'manifest.json')
  if (!fs.existsSync(manifestPath)) return undefined
  const raw = readJson<Record<string, unknown> | undefined>(manifestPath, undefined)
  const inspected = inspectManifestObject(raw)
  if (!inspected.ok) {
    appendHostLog(`${inspected.message.slice(0, 200)}，已跳过（${source}）`)
    return undefined
  }
  const normalized = inspected.manifest
  const id = normalized.id
  const entry = normalized.entry
  const entryPath = resolvePluginEntry(dir, entry)
  if (!entryPath) {
    appendHostLog(`插件 ${id} 入口路径非法或越界，已跳过（${source}）：${entry.slice(0, 120)}`)
    return undefined
  }
  let entryStat: fs.Stats
  try {
    entryStat = fs.statSync(entryPath)
  } catch {
    appendHostLog(`插件 ${id} 缺少入口文件 ${entry}，已跳过（${source}）`)
    return undefined
  }
  if (!entryStat.isFile()) {
    appendHostLog(`插件 ${id} 入口不是文件 ${entry}，已跳过（${source}）`)
    return undefined
  }
  try {
    const realDir = fs.realpathSync(dir)
    const realEntry = fs.realpathSync(entryPath)
    if (!isPathWithin(realDir, realEntry)) {
      appendHostLog(`插件 ${id} 入口越出插件目录，已跳过（${source}）：${entry}`)
      return undefined
    }
  } catch {
    appendHostLog(`插件 ${id} 入口无法解析，已跳过（${source}）`)
    return undefined
  }
  const manifest: Manifest = {
    ...normalized.raw,
    id,
    name: normalized.name,
    version: normalized.version,
    apiVersion: normalized.apiVersion,
    description: normalized.description,
    author: normalized.author,
    license: normalized.license,
    entry,
    pages: normalized.pages,
    permissions: normalized.permissions,
    settings: normalizeSettingsSchema(normalized.settingsRaw, (message) =>
      appendHostLog(`插件 ${id} 设置 schema 警告：${message}`)
    )
  }
  return manifest
}

function scanDir(dir: string, source: 'dev' | 'installed'): PluginRecord[] {
  if (!fs.existsSync(dir)) return []
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const state = loadState()
  const result: PluginRecord[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const pluginDir = path.join(dir, entry.name)
    const manifest = readManifest(pluginDir, source)
    if (!manifest) continue
    result.push({
      ...manifest,
      dir: pluginDir,
      source,
      enabled: state.enabled[manifest.id] !== false,
      rev: pluginRev(pluginDir, manifest.entry)
    })
  }
  return result
}

function scanPlugins(): PluginRecord[] {
  const byId = new Map<string, PluginRecord>()
  for (const plugin of scanDir(pluginsDir, 'installed')) byId.set(plugin.id, plugin)
  // Dev plugins win over installed ones with the same id.
  for (const plugin of scanDir(pluginsDevDir, 'dev')) byId.set(plugin.id, plugin)
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

const ICON_MIME: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
}

function resolvePluginIcon(plugin: PluginRecord): string | undefined {
  const icon = plugin.icon
  if (typeof icon !== 'string' || !icon.trim()) return undefined
  if (/^data:image\//i.test(icon)) return icon
  const file = resolvePluginAsset(plugin.dir, icon.trim())
  if (!file) return undefined
  try {
    const stat = fs.statSync(file)
    if (!stat.isFile() || stat.size > 512 * 1024) return undefined
    if (!isPathWithin(fs.realpathSync(plugin.dir), fs.realpathSync(file))) return undefined
    const mime = ICON_MIME[path.extname(file).toLowerCase()]
    if (!mime) return undefined
    return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`
  } catch {
    return undefined
  }
}

function publicPlugin(plugin: PluginRecord): PluginRecord {
  const icon = resolvePluginIcon(plugin)
  return {
    ...plugin,
    ...(icon ? { icon } : {}),
    dir: plugin.dir
  }
}

function listPlugins(): PluginRecord[] {
  return scanPlugins().map(publicPlugin)
}

function pluginById(id: string): PluginRecord | undefined {
  return scanPlugins().find((plugin) => plugin.id === id)
}

function setEnabled(id: string, enabled: boolean): PluginRecord[] {
  const pluginId = sanitizeId(id)
  if (!pluginById(pluginId)) throw new Error(`插件不存在：${pluginId}`)
  const state = loadState()
  defineDataProperty(state.enabled, pluginId, enabled)
  saveState(state)
  appendHostLog(`插件 ${pluginId} ${enabled ? '启用' : '禁用'}`)
  broadcastPluginsChanged(enabled ? 'enable' : 'disable', pluginId)
  return listPlugins()
}

function findPluginRoot(dir: string): string | undefined {
  if (fs.existsSync(path.join(dir, 'manifest.json'))) return dir
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return undefined
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const candidate = path.join(dir, entry.name)
    if (fs.existsSync(path.join(candidate, 'manifest.json'))) return candidate
  }
  return undefined
}

function normalizeZipError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error)
  const fileNamePattern = /^(?:invalid relative path|absolute path|invalid characters in fileName): (.*)$/
  const match = fileNamePattern.exec(message)
  if (match) return new Error(`插件包包含非法路径：${match[1]}`)
  return error instanceof Error ? error : new Error(message)
}

function extractZip(zipPath: string, destDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (openError, zipfile) => {
      if (openError || !zipfile) {
        reject(openError ? normalizeZipError(openError) : new Error('无法打开插件包'))
        return
      }
      let settled = false
      let totalBytes = 0
      let currentRead: Readable | undefined
      let currentWrite: fs.WriteStream | undefined

      const fail = (error: unknown): void => {
        if (settled) return
        settled = true
        const read = currentRead
        const write = currentWrite
        currentRead = undefined
        currentWrite = undefined
        try {
          read?.unpipe()
        } catch {
          // Ignore.
        }
        try {
          read?.destroy()
        } catch {
          // Ignore.
        }
        try {
          write?.destroy()
        } catch {
          // Ignore.
        }
        try {
          zipfile.close()
        } catch {
          // Ignore.
        }
        reject(normalizeZipError(error))
      }

      if (zipfile.entryCount > MAX_ZIP_ENTRIES) {
        fail(new Error(`插件包条目数量超过上限（${MAX_ZIP_ENTRIES}）`))
        return
      }

      zipfile.on('error', (error: Error) => fail(error))
      zipfile.once('end', () => {
        if (settled) return
        settled = true
        resolve()
      })
      zipfile.on('entry', (entry: yauzl.Entry) => {
        if (settled) return
        try {
          const entryName = entry.fileName
          if (!isSafeZipEntryName(entryName)) {
            throw new Error(`插件包包含非法路径：${entryName}`)
          }
          const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000
          if (unixMode === 0o120000) {
            throw new Error(`插件包包含符号链接：${entryName}`)
          }
          const segments = entryName.split('/').filter((segment) => segment.length > 0)
          if (entryName.endsWith('/')) {
            const dirTarget = path.resolve(destDir, ...segments)
            if (dirTarget !== path.resolve(destDir) && !isPathWithin(destDir, dirTarget)) {
              throw new Error(`插件包包含非法路径：${entryName}`)
            }
            fs.mkdirSync(dirTarget, { recursive: true })
            zipfile.readEntry()
            return
          }
          const target = path.resolve(destDir, ...segments)
          if (!isPathWithin(destDir, target)) {
            throw new Error(`插件包包含非法路径：${entryName}`)
          }
          fs.mkdirSync(path.dirname(target), { recursive: true })
          zipfile.openReadStream(entry, (streamError, readStream) => {
            if (settled) {
              try {
                readStream?.destroy()
              } catch {
                // Ignore.
              }
              return
            }
            if (streamError || !readStream) {
              fail(streamError ?? new Error(`无法读取插件条目：${entryName}`))
              return
            }
            let writeStream: fs.WriteStream
            try {
              writeStream = fs.createWriteStream(target)
            } catch (createError) {
              try {
                readStream.destroy()
              } catch {
                // Ignore.
              }
              fail(createError)
              return
            }
            currentRead = readStream
            currentWrite = writeStream
            let entrySettled = false
            const finishEntry = (error?: unknown): void => {
              if (entrySettled) return
              entrySettled = true
              currentRead = undefined
              currentWrite = undefined
              if (error !== undefined) {
                try {
                  readStream.unpipe()
                } catch {
                  // Ignore.
                }
                try {
                  readStream.destroy()
                } catch {
                  // Ignore.
                }
                try {
                  writeStream.destroy()
                } catch {
                  // Ignore.
                }
                fail(error)
                return
              }
              if (settled) return
              zipfile.readEntry()
            }
            readStream.on('data', (chunk: Buffer) => {
              if (entrySettled) return
              totalBytes += chunk.length
              if (totalBytes > MAX_ZIP_TOTAL_BYTES) {
                finishEntry(new Error('插件包解压后超过 50 MB 限制'))
                return
              }
              if (!writeStream.write(chunk)) readStream.pause()
            })
            writeStream.on('drain', () => {
              if (!entrySettled) readStream.resume()
            })
            readStream.on('error', (error: Error) => finishEntry(error))
            writeStream.on('error', (error: Error) => finishEntry(error))
            readStream.on('end', () => {
              if (entrySettled) return
              writeStream.end()
            })
            writeStream.on('finish', () => finishEntry())
          })
        } catch (error) {
          fail(error)
        }
      })
      zipfile.readEntry()
    })
  })
}

async function installFromZip(zipPath: string): Promise<PluginRecord[]> {
  if (!zipPath || !zipPath.toLowerCase().endsWith('.zip')) {
    throw new Error('请选择 .zip 插件包')
  }

  const temp = path.join(dataDir, 'cache', `install-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  try {
    ensureDir(temp)
    await extractZip(zipPath, temp)
    const root = findPluginRoot(temp)
    if (!root) throw new Error('插件包中没有 manifest.json')
    const resolvedTemp = path.resolve(temp)
    const resolvedRoot = path.resolve(root)
    if (resolvedRoot !== resolvedTemp && !isPathWithin(resolvedTemp, resolvedRoot)) {
      throw new Error('插件包根目录越界')
    }
    const rawManifest = readJson<unknown>(path.join(root, 'manifest.json'), undefined)
    const inspected = inspectManifestObject(rawManifest)
    if (!inspected.ok) {
      throw new Error(`manifest.json 校验失败：${inspected.message}`)
    }
    const manifest = readManifest(root, 'installed')
    if (!manifest) throw new Error('manifest.json 校验失败（检查 id/name/entry）')
    const dest = resolveWithin(pluginsDir, manifest.id)
    if (!dest || path.dirname(dest) !== path.resolve(pluginsDir)) {
      throw new Error(`插件 ID 对应路径越界：${manifest.id}`)
    }
    ensureDir(pluginsDir)
    let existing: fs.Stats | undefined
    try {
      existing = fs.lstatSync(dest)
    } catch {
      existing = undefined
    }
    if (existing) {
      if (existing.isSymbolicLink()) fs.unlinkSync(dest)
      else fs.rmSync(dest, { recursive: true, force: true })
    }
    fs.cpSync(root, dest, { recursive: true })
    const state = loadState()
    defineDataProperty(state.enabled, manifest.id, true)
    saveState(state)
    // A local zip replaces any store-installed copy of the same id.
    forgetStoreRecord(manifest.id)
    appendHostLog(`安装插件 ${manifest.id} v${manifest.version}`)
    broadcastPluginsChanged('install', manifest.id)
    return listPlugins()
  } finally {
    try {
      fs.rmSync(temp, { recursive: true, force: true })
    } catch {
      // Best effort.
    }
  }
}

function uninstallPlugin(id: string): PluginRecord[] {
  const pluginId = sanitizeId(id)
  const dest = resolveWithin(pluginsDir, pluginId)
  if (!dest || path.dirname(dest) !== path.resolve(pluginsDir)) {
    throw new Error(`非法插件路径：${pluginId}`)
  }
  let stat: fs.Stats | undefined
  try {
    stat = fs.lstatSync(dest)
  } catch {
    stat = undefined
  }
  if (!stat) throw new Error(`未安装该插件：${pluginId}`)
  if (stat.isSymbolicLink()) fs.unlinkSync(dest)
  else fs.rmSync(dest, { recursive: true, force: true })
  const state = loadState()
  delete state.enabled[pluginId]
  saveState(state)
  forgetStoreRecord(pluginId)
  appendHostLog(`卸载插件 ${pluginId}`)
  broadcastPluginsChanged('uninstall', pluginId)
  return listPlugins()
}

/* ------------------------------------------------------------------ */
/* Plugin store (M2): registry fallback, npm tarball install, updates  */
/* ------------------------------------------------------------------ */

interface PendingStoreInstall {
  token: string
  mode: 'install' | 'update'
  zone: StoreZone
  dir: string
  manifest: Manifest
  npmPackage: string
  repository: string
  sha256: string
  sourceUrl: string
  permissionKeys: string[]
  createdAt: number
}

const pendingStoreInstalls = new Map<string, PendingStoreInstall>()
const PENDING_STORE_TTL_MS = 10 * 60 * 1000

function loadStoreState(): StoreState {
  return normalizeStoreState(readJson<unknown>(storeStateFile, undefined))
}

function saveStoreState(state: StoreState): void {
  ensureDir(cacheDir)
  const json = JSON.stringify(state, null, 2)
  const temp = `${storeStateFile}.tmp`
  fs.writeFileSync(temp, json, 'utf8')
  try {
    fs.renameSync(temp, storeStateFile)
  } catch {
    fs.writeFileSync(storeStateFile, json, 'utf8')
    try {
      fs.rmSync(temp, { force: true })
    } catch {
      // Ignore cleanup failures.
    }
  }
}

function forgetStoreRecord(id: string): void {
  const state = loadStoreState()
  const backups = state.backups[id]
  if (backups) {
    for (const backup of backups) {
      try {
        fs.rmSync(path.join(storeBackupsDir, backup.dir), { recursive: true, force: true })
      } catch {
        // Best effort.
      }
    }
  }
  if (!state.installed[id] && !backups) return
  saveStoreState(removeInstalledRecord(state, id))
}

function removeDirSafe(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch {
    // Best effort.
  }
}

function prunePendingStoreInstalls(): void {
  const now = Date.now()
  for (const [token, pending] of pendingStoreInstalls) {
    if (now - pending.createdAt <= PENDING_STORE_TTL_MS) continue
    pendingStoreInstalls.delete(token)
    removeDirSafe(pending.dir)
  }
}

function storeSession(): unknown {
  const anySession = session as unknown as { fromPartition?: (partition: string) => unknown }
  if (typeof anySession.fromPartition === 'function') {
    return anySession.fromPartition('biliworkshop-store')
  }
  return session.defaultSession
}

const storeRequestFactory: HostDownloadRequestFactory = (options) =>
  net.request({
    url: options.url,
    method: options.method,
    session: storeSession(),
    useSessionCookies: false,
    headers: options.headers,
    redirect: options.redirect
  })

function storeZoneLabel(zone: StoreZone): string {
  return zone === 'community' ? 'biliworkshop社区' : '未审核'
}

/** Permission keys derived from a normalized manifest, matching the manager UI. */
function manifestPermissionKeys(permissions: PermissionSet): string[] {
  const keys: string[] = []
  if (permissions.dom) keys.push('dom')
  if (permissions.player) keys.push('player')
  if (permissions.storage) keys.push('storage')
  if (permissions.ui) keys.push('ui')
  if (permissions.antd) keys.push('antd')
  if (permissions.clipboard) keys.push('clipboard')
  if (Array.isArray(permissions.network) && permissions.network.length > 0) keys.push('network')
  return keys
}

function validateStoreTarget(payload: any): {
  zone: StoreZone
  id: string
  npmPackage: string
  version: string
  sha256: string
  repository: string
  apiVersion: unknown
  mode: 'install' | 'update'
} {
  if (!payload || typeof payload !== 'object') throw new Error('无效的商店安装请求')
  let zone: StoreZone
  if (payload.zone === 'community') zone = 'community'
  else if (payload.zone === 'unreviewed') zone = 'unreviewed'
  else throw new Error('无效的商店区域')
  const id = typeof payload.id === 'string' ? payload.id.trim() : ''
  if (!id || !isValidPluginId(id)) throw new Error(`非法插件 ID：${id.slice(0, 80)}`)
  if (zone === 'community' && !id.startsWith('biliworkshop.')) {
    throw new Error(`社区插件 ID 必须以 biliworkshop. 开头：${id}`)
  }
  if (zone === 'unreviewed' && id.startsWith('biliworkshop.')) {
    throw new Error(`未审核插件不得使用保留命名空间 biliworkshop.*：${id}`)
  }
  const blocked = blacklistReason(id)
  if (blocked) throw new Error(blocked)
  const npmPackage = typeof payload.npmPackage === 'string' ? payload.npmPackage.trim() : ''
  if (!isNpmPackageName(npmPackage)) throw new Error(`npm 包名非法：${npmPackage.slice(0, 80)}`)
  const version = typeof payload.version === 'string' ? payload.version.trim() : ''
  if (!isStoreVersion(version)) throw new Error(`版本号非法：${version.slice(0, 80)}`)
  const sha256 = typeof payload.sha256 === 'string' ? payload.sha256.trim().toLowerCase() : ''
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error('索引缺少合法的 sha256，无法校验插件包')
  const apiReason = apiVersionReason(payload.apiVersion)
  if (apiReason) throw new Error(apiReason)
  const mode: 'install' | 'update' = payload.mode === 'update' ? 'update' : 'install'
  const repository = typeof payload.repository === 'string' ? payload.repository.trim().slice(0, 500) : ''
  return { zone, id, npmPackage, version, sha256, repository, apiVersion: payload.apiVersion, mode }
}

async function downloadTarballWithFallback(
  npmPackage: string,
  version: string,
  sha256: string
): Promise<{ buffer: Buffer; url: string; attempts: Array<{ url: string; error?: string }> }> {
  const urls = tarballUrlsFor(npmPackage, version)
  const attempts: Array<{ url: string; error?: string }> = []
  let lastError: Error | undefined
  for (const url of urls) {
    try {
      const result = await downloadBuffer(storeRequestFactory, url, {
        maxBytes: MAX_TARBALL_BYTES,
        timeoutMs: STORE_TARBALL_TIMEOUT_MS,
        validateRedirect: (target) => {
          const host = new URL(target).hostname.toLowerCase()
          if (!/^(?:[a-z0-9-]+\.)*(?:npmmirror\.com|npmjs\.org|npmjs\.com|taobao\.org|alicdn\.com)$/.test(host)) {
            throw new Error(`拒绝跳转到未知下载源：${host}`)
          }
        }
      })
      assertSha256(sha256Hex(result.body), sha256)
      attempts.push({ url })
      return { buffer: result.body, url, attempts }
    } catch (error) {
      const message = (error as Error)?.message ?? String(error)
      attempts.push({ url, error: message })
      lastError = error instanceof Error ? error : new Error(message)
    }
  }
  const details = attempts.map((item) => `${item.url}: ${item.error}`).join('；')
  throw new Error(`插件包下载或校验失败：${lastError?.message ?? '未知错误'}${details ? `（${details}）` : ''}`)
}

async function prepareStoreInstall(payload: any): Promise<Record<string, unknown>> {
  prunePendingStoreInstalls()
  const target = validateStoreTarget(payload)
  const installed = pluginById(target.id)
  const storeState = loadStoreState()
  const record = storeState.installed[target.id]

  if (target.mode === 'install') {
    if (installed) {
      throw new Error(
        installed.source === 'dev'
          ? `插件 ID 与开发插件冲突：${target.id}`
          : `插件 ${target.id} 已安装，请使用更新`
      )
    }
  } else {
    if (!installed) throw new Error(`插件未安装：${target.id}`)
    if (installed.source === 'dev') throw new Error(`开发插件不能从商店更新：${target.id}`)
    if (record && record.zone !== target.zone) {
      throw new Error(`插件 ${target.id} 的商店区域不一致`)
    }
  }

  const download = await downloadTarballWithFallback(target.npmPackage, target.version, target.sha256)
  const files = decodeNpmTarball(download.buffer)

  const temp = path.join(cacheDir, `store-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  try {
    ensureDir(temp)
    for (const file of files) {
      const normalized = normalizePluginEntryPathSafe(file.name)
      if (!normalized) throw new Error(`插件包含非法文件路径：${file.name.slice(0, 120)}`)
      const destFile = resolveWithin(temp, normalized)
      if (!destFile) throw new Error(`插件包含非法文件路径：${file.name.slice(0, 120)}`)
      ensureDir(path.dirname(destFile))
      fs.writeFileSync(destFile, file.data)
    }
    const rawManifest = readJson<unknown>(path.join(temp, 'manifest.json'), undefined)
    const inspected = inspectManifestObject(rawManifest)
    if (!inspected.ok) throw new Error(inspected.message)
    const manifest = readManifest(temp, 'installed')
    if (!manifest) throw new Error('插件包 manifest.json 校验失败（检查入口文件）')
    if (manifest.id !== target.id) {
      throw new Error(`插件包 manifest.id（${manifest.id}）与索引 id（${target.id}）不一致`)
    }
    if (manifest.version !== target.version) {
      throw new Error(`插件包版本（${manifest.version}）与索引版本（${target.version}）不一致`)
    }
    const permissionKeys = manifestPermissionKeys(manifest.permissions)
    const token = crypto.randomBytes(16).toString('hex')
    pendingStoreInstalls.set(token, {
      token,
      mode: target.mode,
      zone: target.zone,
      dir: temp,
      manifest,
      npmPackage: target.npmPackage,
      repository: target.repository,
      sha256: target.sha256,
      sourceUrl: download.url,
      permissionKeys,
      createdAt: Date.now()
    })
    return {
      token,
      mode: target.mode,
      zone: target.zone,
      zoneLabel: storeZoneLabel(target.zone),
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      apiVersion: manifest.apiVersion,
      description: manifest.description,
      author: manifest.author,
      license: manifest.license,
      permissions: manifest.permissions,
      permissionKeys,
      npmPackage: target.npmPackage,
      repository: target.repository,
      sha256: target.sha256,
      sourceUrl: download.url,
      previousVersion: record?.version,
      previousSha256: record?.sha256
    }
  } catch (error) {
    removeDirSafe(temp)
    throw error
  }
}

function normalizePluginEntryPathSafe(name: string): string | undefined {
  // Reuse the plugin relative-path policy (rejects traversal, drive letters,
  // ADS colons, reserved names) for extracted tarball files.
  return normalizePluginRelativePath(name)
}

function commitStoreInstall(payload: any): PluginRecord[] {
  const token = typeof payload?.token === 'string' ? payload.token : ''
  const pending = pendingStoreInstalls.get(token)
  if (!pending) throw new Error('安装会话已失效，请重新准备安装')
  pendingStoreInstalls.delete(token)
  try {
    if (payload?.confirmed !== true) throw new Error('需要用户确认后才能安装插件')
    if (pending.zone === 'unreviewed') {
      const confirmedKeys = Array.isArray(payload?.confirmedPermissionKeys)
        ? payload.confirmedPermissionKeys.filter((item: unknown): item is string => typeof item === 'string')
        : []
      const missing = pending.permissionKeys.filter((key) => !confirmedKeys.includes(key))
      if (missing.length > 0) {
        throw new Error(`未审核插件需要逐条确认全部权限（未确认：${missing.join('、')}）`)
      }
    }
    const manifest = pending.manifest
    const dest = resolveWithin(pluginsDir, manifest.id)
    if (!dest || path.dirname(dest) !== path.resolve(pluginsDir)) {
      throw new Error(`插件 ID 对应路径越界：${manifest.id}`)
    }
    ensureDir(pluginsDir)
    const storeState = loadStoreState()
    const previous = storeState.installed[manifest.id]
    let backup: StoreBackupRecord | undefined
    if (pending.mode === 'update') {
      let existing: fs.Stats | undefined
      try {
        existing = fs.lstatSync(dest)
      } catch {
        existing = undefined
      }
      if (existing && !existing.isSymbolicLink()) {
        const backupDirName = `${manifest.id}__${Date.now().toString(36)}`
        const backupPath = path.join(storeBackupsDir, backupDirName)
        ensureDir(storeBackupsDir)
        fs.cpSync(dest, backupPath, { recursive: true })
        const currentManifest = readManifest(dest, 'installed')
        backup = {
          version: previous?.version ?? currentManifest?.version ?? '0.0.0',
          sha256: previous?.sha256 ?? '',
          zone: previous?.zone ?? pending.zone,
          npmPackage: previous?.npmPackage ?? pending.npmPackage,
          repository: previous?.repository ?? pending.repository,
          backedUpAt: new Date().toISOString(),
          dir: backupDirName
        }
      }
    }
    if (fs.existsSync(dest)) {
      const stat = fs.lstatSync(dest)
      if (stat.isSymbolicLink()) fs.unlinkSync(dest)
      else fs.rmSync(dest, { recursive: true, force: true })
    }
    fs.cpSync(pending.dir, dest, { recursive: true })
    const state = loadState()
    if (pending.mode === 'install') defineDataProperty(state.enabled, manifest.id, true)
    saveState(state)

    const record: StoreInstalledRecord = {
      id: manifest.id,
      zone: pending.zone,
      version: manifest.version,
      npmPackage: pending.npmPackage,
      repository: pending.repository,
      sha256: pending.sha256,
      apiVersion: manifest.apiVersion,
      installedAt: new Date().toISOString(),
      sourceUrl: pending.sourceUrl
    }
    storeState.installed[manifest.id] = record
    if (backup) {
      storeState.backups[manifest.id] = appendBackup(storeState.backups[manifest.id], backup)
    }
    saveStoreState(storeState)
    appendHostLog(
      `${pending.mode === 'update' ? '更新' : '安装'}商店插件 ${manifest.id} v${manifest.version}（${storeZoneLabel(pending.zone)}，sha256=${pending.sha256.slice(0, 12)}…）`
    )
    broadcastPluginsChanged(pending.mode === 'update' ? 'update' : 'install', manifest.id)
    return listPlugins()
  } finally {
    removeDirSafe(pending.dir)
  }
}

function rollbackStorePlugin(id: string): PluginRecord[] {
  const pluginId = sanitizeId(id)
  const blocked = blacklistReason(pluginId)
  if (blocked) throw new Error(blocked)
  const storeState = loadStoreState()
  const list = storeState.backups[pluginId] ?? []
  const backup = list[list.length - 1]
  if (!backup) throw new Error(`插件 ${pluginId} 没有可回滚的备份版本`)
  const backupPath = resolveWithin(storeBackupsDir, backup.dir)
  if (!backupPath || !fs.existsSync(backupPath)) {
    storeState.backups[pluginId] = list.slice(0, -1)
    saveStoreState(storeState)
    throw new Error(`插件 ${pluginId} 的回滚备份已丢失`)
  }
  const dest = resolveWithin(pluginsDir, pluginId)
  if (!dest || path.dirname(dest) !== path.resolve(pluginsDir)) {
    throw new Error(`非法插件路径：${pluginId}`)
  }
  const restoredManifest = readManifest(backupPath, 'installed')
  if (!restoredManifest || restoredManifest.id !== pluginId) {
    throw new Error(`插件 ${pluginId} 的回滚备份无效`)
  }
  if (fs.existsSync(dest)) {
    const stat = fs.lstatSync(dest)
    if (stat.isSymbolicLink()) fs.unlinkSync(dest)
    else fs.rmSync(dest, { recursive: true, force: true })
  }
  fs.cpSync(backupPath, dest, { recursive: true })
  removeDirSafe(backupPath)
  storeState.backups[pluginId] = list.slice(0, -1)
  const previous = storeState.installed[pluginId]
  storeState.installed[pluginId] = {
    id: pluginId,
    zone: backup.zone,
    version: restoredManifest.version,
    npmPackage: backup.npmPackage || previous?.npmPackage || '',
    repository: backup.repository || previous?.repository || '',
    sha256: backup.sha256 || previous?.sha256 || '',
    apiVersion: restoredManifest.apiVersion,
    installedAt: new Date().toISOString(),
    sourceUrl: previous?.sourceUrl || ''
  }
  if (storeState.backups[pluginId].length === 0) delete storeState.backups[pluginId]
  saveStoreState(storeState)
  appendHostLog(`回滚商店插件 ${pluginId} 到 v${restoredManifest.version}`)
  broadcastPluginsChanged('update', pluginId)
  return listPlugins()
}

interface StoreCatalogPlugin extends StoreIndexPlugin {
  blacklisted: boolean
  blacklistReason?: string
  compatible: boolean
  incompatibleReason?: string
  installedVersion?: string
  installedSource?: 'dev' | 'installed'
  storeInstalled: boolean
  updateAvailable: boolean
  rollbackVersion?: string
  devConflict: boolean
}

async function refreshStoreCatalog(payload: any): Promise<Record<string, unknown>> {
  const customMirrors = normalizeCustomMirrors(payload?.customMirrors)
  const candidates = registrySourceCandidates(customMirrors)
  const fetchText = (url: string) =>
    downloadText(storeRequestFactory, url, {
      maxBytes: MAX_STORE_INDEX_BYTES,
      timeoutMs: STORE_INDEX_TIMEOUT_MS
    })
  const [registryResult, communityResult] = await Promise.all([
    fetchStoreIndexWithFallback({
      zone: 'community',
      file: 'registry.json',
      candidates,
      fetchText,
      snapshot: BUILTIN_SNAPSHOT_REGISTRY
    }),
    fetchStoreIndexWithFallback({
      zone: 'unreviewed',
      file: 'community.json',
      candidates,
      fetchText,
      snapshot: BUILTIN_SNAPSHOT_COMMUNITY
    })
  ])
  const merged = mergeStoreCatalog({
    registry: registryResult.index.plugins,
    community: communityResult.index.plugins
  })
  const installedPlugins = scanPlugins()
  const installedById = new Map(installedPlugins.map((plugin) => [plugin.id, plugin]))
  const storeState = loadStoreState()
  const plugins: StoreCatalogPlugin[] = merged.map((plugin) => {
    const installed = installedById.get(plugin.id)
    const record = storeState.installed[plugin.id]
    const incompatibleReason = apiVersionReason(plugin.apiVersion)
    const blocked = findBlacklistedPlugin(plugin.id)
    const backups = storeState.backups[plugin.id]
    return {
      ...plugin,
      blacklisted: Boolean(blocked),
      ...(blocked ? { blacklistReason: blacklistReason(plugin.id) } : {}),
      compatible: !incompatibleReason,
      ...(incompatibleReason ? { incompatibleReason } : {}),
      ...(installed ? { installedVersion: installed.version, installedSource: installed.source } : {}),
      storeInstalled: Boolean(record),
      updateAvailable: Boolean(
        installed &&
          installed.source === 'installed' &&
          isNewerVersion(plugin.version, installed.version)
      ),
      ...(backups && backups.length > 0 ? { rollbackVersion: backups[backups.length - 1]!.version } : {}),
      devConflict: Boolean(installed && installed.source === 'dev')
    }
  })
  const sectionMeta = (result: typeof registryResult) => ({
    sourceKind: result.sourceKind,
    sourceLabel: sourceKindLabel(result.sourceKind),
    sourceId: result.sourceId,
    sourceUrl: result.sourceUrl,
    generatedAt: result.index.generatedAt,
    pluginCount: result.index.plugins.length,
    attempts: result.attempts as StoreFetchAttempt[]
  })
  // 社区区插件更新方式为「自动更新」：商店刷新时对通过商店安装的社区插件
  // 静默更新到索引版本（仍校验 sha256 与 manifest）；未审核区保持手动更新。
  const autoUpdated: string[] = []
  const autoUpdateErrors: Array<{ id: string; error: string }> = []
  for (const plugin of plugins) {
    if (plugin.zone !== 'community' || !plugin.updateAvailable || !plugin.storeInstalled) continue
    if (!plugin.compatible || plugin.blacklisted) continue
    try {
      const previousVersion = plugin.installedVersion
      const preview = await prepareStoreInstall({
        zone: plugin.zone,
        id: plugin.id,
        npmPackage: plugin.npmPackage,
        version: plugin.version,
        sha256: plugin.sha256,
        repository: plugin.repository,
        apiVersion: plugin.apiVersion,
        mode: 'update'
      })
      commitStoreInstall({ token: preview.token, confirmed: true })
      plugin.installedVersion = plugin.version
      plugin.updateAvailable = false
      plugin.storeInstalled = true
      if (previousVersion) plugin.rollbackVersion = previousVersion
      autoUpdated.push(plugin.id)
    } catch (error) {
      autoUpdateErrors.push({ id: plugin.id, error: (error as Error)?.message ?? String(error) })
      appendHostLog(`社区插件自动更新失败 ${plugin.id}: ${(error as Error)?.message ?? String(error)}`)
    }
  }
  return {
    fetchedAt: new Date().toISOString(),
    hostVersion: HOST_VERSION,
    supportedApiVersions: [...SUPPORTED_API_VERSIONS],
    customMirrors,
    sections: {
      registry: sectionMeta(registryResult),
      community: sectionMeta(communityResult)
    },
    plugins,
    autoUpdated,
    autoUpdateErrors
  }
}

function readUpdateCache(): UpdateCacheFile | undefined {
  try {
    if (!fs.existsSync(updateCacheFile)) return undefined
    return parseUpdateCache(fs.readFileSync(updateCacheFile, 'utf8'))
  } catch {
    return undefined
  }
}

function writeUpdateCache(value: UpdateCacheFile): void {
  try {
    ensureDir(cacheDir)
    const temp = `${updateCacheFile}.tmp`
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), 'utf8')
    fs.renameSync(temp, updateCacheFile)
  } catch (error) {
    appendHostLog(`写入更新缓存失败：${(error as Error)?.message ?? String(error)}`)
  }
}

async function checkForUpdate(payload: any): Promise<UpdateCheckResult> {
  const force = payload?.force === true
  const customMirrors = normalizeCustomMirrors(payload?.customMirrors)
  const cached = readUpdateCache()
  if (!force && cached && isUpdateCacheFresh(cached, Date.now())) {
    return buildUpdateResult(HOST_VERSION, cached.latest, cached.checkedAt, { cached: true })
  }
  try {
    const candidates = registrySourceCandidates(customMirrors)
    const fetchText = (url: string) =>
      downloadText(storeRequestFactory, url, {
        maxBytes: MAX_UPDATE_JSON_BYTES,
        timeoutMs: STORE_INDEX_TIMEOUT_MS
      })
    const fetched = await fetchLatestWithFallback(candidates, fetchText)
    const checkedAt = new Date().toISOString()
    writeUpdateCache({ checkedAt, latest: fetched.latest })
    return buildUpdateResult(HOST_VERSION, fetched.latest, checkedAt, { sourceKind: fetched.sourceKind })
  } catch (error) {
    const message = (error as Error)?.message ?? String(error)
    appendHostLog(`检查更新失败：${message}`)
    if (cached) {
      return { ...buildUpdateResult(HOST_VERSION, cached.latest, cached.checkedAt, { cached: true }), error: message }
    }
    return { status: 'error', currentVersion: HOST_VERSION, checkedAt: null, latest: null, error: message }
  }
}

async function openStoreReport(payload: any): Promise<string> {
  const plugin = {
    id: typeof payload?.id === 'string' ? payload.id : '',
    name: typeof payload?.name === 'string' ? payload.name : '',
    version: typeof payload?.version === 'string' ? payload.version : '',
    repository: typeof payload?.repository === 'string' ? payload.repository : '',
    npmPackage: typeof payload?.npmPackage === 'string' ? payload.npmPackage : '',
    zone: payload?.zone === 'community' ? ('community' as const) : ('unreviewed' as const)
  }
  if (!plugin.id) throw new Error('举报缺少插件 ID')
  const url = buildStoreReportUrl(plugin)
  if (typeof shell.openExternal === 'function') {
    await shell.openExternal(url)
  }
  return url
}

const STORE_EXTERNAL_HOSTS = new Set(['github.com', 'www.npmjs.com', 'registry.npmmirror.com'])

async function openStoreExternal(payload: any): Promise<boolean> {
  const raw = typeof payload?.url === 'string' ? payload.url.trim() : ''
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('无效的链接')
  }
  if (url.protocol !== 'https:') throw new Error('只允许打开 https 链接')
  if (!STORE_EXTERNAL_HOSTS.has(url.hostname.toLowerCase())) {
    throw new Error(`不允许打开该站点：${url.hostname}`)
  }
  if (typeof shell.openExternal === 'function') {
    await shell.openExternal(url.toString())
  }
  return true
}

let devWatcherStarted = false
function startDevWatcher(): void {
  if (devWatcherStarted) return
  devWatcherStarted = true
  ensureDir(pluginsDevDir)
  let timer: NodeJS.Timeout | undefined
  const notify = (): void => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      appendHostLog('dev plugins changed')
      broadcastPluginsChanged('dev')
    }, 500)
  }
  try {
    fs.watch(pluginsDevDir, { recursive: true }, () => notify())
  } catch (error) {
    appendHostLog(`dev watch error: ${(error as Error)?.message ?? String(error)}`)
  }
}

function pluginStateDir(pluginId: string): string {
  const id = sanitizeId(pluginId)
  const dir = resolveWithin(stateDir, id)
  if (!dir || path.dirname(dir) !== path.resolve(stateDir)) {
    throw new Error(`非法插件状态路径：${id}`)
  }
  ensureDir(dir)
  return dir
}

function storageFile(pluginId: string): string {
  return path.join(pluginStateDir(pluginId), 'storage.json')
}

function readStorage(pluginId: string): Record<string, unknown> {
  return readJson<Record<string, unknown>>(storageFile(pluginId), {})
}

function getStorage(pluginId: string, key: string, fallback: unknown): unknown {
  const data = readStorage(pluginId)
  return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : fallback
}

function setStorage(pluginId: string, key: string, value: unknown): void {
  const data = readStorage(pluginId)
  defineDataProperty(data, key, value)
  fs.writeFileSync(storageFile(pluginId), JSON.stringify(data, null, 2), 'utf8')
}

function removeStorage(pluginId: string, key: string): void {
  const data = readStorage(pluginId)
  delete data[key]
  fs.writeFileSync(storageFile(pluginId), JSON.stringify(data, null, 2), 'utf8')
}

function listStorageKeys(pluginId: string): string[] {
  return Object.keys(readStorage(pluginId))
}

function pluginSettingsFile(pluginId: string): string {
  return path.join(pluginStateDir(pluginId), 'settings.json')
}

function readManagedSettings(pluginId: string): Record<string, unknown> | undefined {
  const file = pluginSettingsFile(pluginId)
  if (!fs.existsSync(file)) return undefined
  const parsed = readJson<unknown>(file, undefined)
  return isPlainObject(parsed) ? parsed : undefined
}

function writeManagedSettings(pluginId: string, values: Record<string, unknown>): void {
  const file = pluginSettingsFile(pluginId)
  const temp = `${file}.tmp`
  fs.writeFileSync(temp, JSON.stringify(values, null, 2), 'utf8')
  try {
    fs.renameSync(temp, file)
  } catch {
    fs.writeFileSync(file, JSON.stringify(values, null, 2), 'utf8')
    try {
      fs.rmSync(temp, { force: true })
    } catch {
      // Ignore cleanup failures.
    }
  }
}

function settingsValuesFor(plugin: PluginRecord): Record<string, unknown> {
  if (!plugin.settings) return {}
  const bindings = collectSettingBindings(plugin.settings, (message) =>
    appendHostLog(`插件 ${plugin.id} 设置 schema 警告：${message}`)
  )
  let stored = readManagedSettings(plugin.id)
  if (!stored && plugin.settings.sourceStorageKey) {
    const legacy = readStorage(plugin.id)
    const legacyValue = legacy[plugin.settings.sourceStorageKey]
    if (isPlainObject(legacyValue)) {
      const migrated: Record<string, unknown> = {}
      for (const root of bindings.roots) {
        if (Object.prototype.hasOwnProperty.call(legacyValue, root)) {
          defineDataProperty(migrated, root, cloneJson(legacyValue[root]))
        }
      }
      stored = migrated
      writeManagedSettings(
        plugin.id,
        mergeSettingValues(bindings.defaults, migrated) as Record<string, unknown>
      )
    }
  }
  const merged = mergeSettingValues(bindings.defaults, stored)
  const result: Record<string, unknown> = {}
  if (isPlainObject(merged)) {
    for (const root of bindings.roots) {
      if (Object.prototype.hasOwnProperty.call(merged, root)) {
        defineDataProperty(result, root, merged[root])
      }
    }
  }
  return result
}

function getPluginSettings(pluginId: string): {
  pluginId: string
  schema: SettingsSchemaLike
  values: Record<string, unknown>
  enabled: boolean
} {
  const id = sanitizeId(pluginId)
  const plugin = pluginById(id)
  if (!plugin) throw new Error(`插件不存在：${id}`)
  if (!plugin.settings) throw new Error(`插件未声明设置：${id}`)
  return {
    pluginId: id,
    schema: plugin.settings,
    values: settingsValuesFor(plugin),
    enabled: plugin.enabled
  }
}

function broadcastSettings(pluginId: string, values: Record<string, unknown>): void {
  for (const wc of webContents.getAllWebContents()) {
    try {
      wc.send('biliworkshop:settings:changed', { pluginId, values })
    } catch {
      // Ignore destroyed webContents.
    }
  }
}

function updatePluginSettings(pluginId: string, patch: Record<string, unknown>): {
  pluginId: string
  schema: SettingsSchemaLike
  values: Record<string, unknown>
  enabled: boolean
} {
  const id = sanitizeId(pluginId)
  const plugin = pluginById(id)
  if (!plugin) throw new Error(`插件不存在：${id}`)
  if (!plugin.settings) throw new Error(`插件未声明设置：${id}`)
  if (!isPlainObject(patch)) throw new Error('设置更新内容无效')
  const bindings = collectSettingBindings(plugin.settings, (message) =>
    appendHostLog(`插件 ${id} 设置 schema 警告：${message}`)
  )
  const current = settingsValuesFor(plugin)
  const next: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(current)) {
    defineDataProperty(next, key, value)
  }
  for (const root of bindings.roots) {
    if (Object.prototype.hasOwnProperty.call(patch, root)) {
      defineDataProperty(next, root, cloneJson(patch[root]))
    }
  }
  const normalized = mergeSettingValues(bindings.defaults, next) as Record<string, unknown>
  const outgoing: Record<string, unknown> = {}
  for (const root of bindings.roots) {
    if (Object.prototype.hasOwnProperty.call(normalized, root)) {
      defineDataProperty(outgoing, root, normalized[root])
    }
  }
  writeManagedSettings(id, outgoing)
  broadcastSettings(id, outgoing)
  appendHostLog(`更新插件设置 ${id}`)
  return {
    pluginId: id,
    schema: plugin.settings,
    values: outgoing,
    enabled: plugin.enabled
  }
}

function appendPluginLog(pluginId: string, message: unknown): void {
  try {
    const id = sanitizeId(pluginId)
    const file = resolveWithin(pluginLogsDir, `${id}.log`)
    if (!file) return
    ensureDir(pluginLogsDir)
    const text = typeof message === 'string' ? message : JSON.stringify(message)
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${text}\n`)
  } catch {
    // Never break the client.
  }
}

function httpFetch(
  pluginId: string,
  rawUrl: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } | undefined
): Promise<{
  ok: boolean
  status: number
  headers: Record<string, string | string[]>
  body: string
  bodyBase64: string
}> {
  const plugin = pluginById(pluginId)
  if (!plugin) return Promise.reject(new Error(`插件不存在：${pluginId}`))
  let url: URL
  try {
    url = hostAllowed(plugin, rawUrl, appendHostLog)
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)))
  }
  const method = typeof init?.method === 'string' ? init.method.toUpperCase() : 'GET'

  return new Promise((resolve, reject) => {
    let headers: Record<string, string> | undefined
    try {
      headers = sanitizeRequestHeaders(init?.headers, appendHostLog)
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }
    let request: Electron.ClientRequest
    try {
      request = net.request({
        url: url.toString(),
        method,
        session: session.defaultSession,
        useSessionCookies: true,
        headers,
        // Follow redirects manually so every hop is re-validated against the
        // plugin's host allowlist, HTTPS policy, same-origin rule and loop/hop limits.
        redirect: 'manual'
      })
    } catch (error) {
      reject(error)
      return
    }

    const chunks: Buffer[] = []
    let size = 0
    let settled = false
    let redirects = 0
    let currentUrl = url
    const visited = new Set<string>([normalizeRedirectUrl(url)])
    const timeoutMs = resolveHttpTimeoutMs(init?.timeoutMs)
    const timeoutTimer = setTimeout(() => {
      if (settled) return
      settled = true
      try {
        request.abort()
      } catch {
        // Ignore abort errors.
      }
      const timeoutSeconds = Number.isInteger(timeoutMs / 1000)
        ? timeoutMs / 1000
        : Number((timeoutMs / 1000).toFixed(1))
      appendHostLog(`bili.http timeout plugin=${plugin.id} timeoutMs=${timeoutMs}`)
      reject(new Error(`请求超时（${timeoutSeconds} 秒）`))
    }, timeoutMs)

    request.on('redirect', (statusCode: number, _method: string, redirectUrl: string) => {
      if (settled) return
      redirects += 1
      try {
        const target = checkRedirectTarget(
          plugin,
          redirectUrl,
          visited,
          redirects,
          appendHostLog,
          currentUrl
        )
        visited.add(normalizeRedirectUrl(target))
        currentUrl = target
        // Electron requires followRedirect() to be called synchronously inside
        // the 'redirect' event; otherwise the redirect is cancelled.
        request.followRedirect()
      } catch (error) {
        settled = true
        clearTimeout(timeoutTimer)
        try {
          request.abort()
        } catch {
          // Ignore abort errors.
        }
        appendHostLog(
          `bili.http redirect blocked plugin=${plugin.id} status=${statusCode} error=${
            error instanceof Error ? error.message : String(error)
          }`
        )
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })

    request.on('response', (response) => {
      response.on('data', (chunk: Buffer) => {
        if (settled) return
        size += chunk.length
        if (size > MAX_HTTP_BODY) {
          settled = true
          clearTimeout(timeoutTimer)
          try {
            request.abort()
          } catch {
            // Ignore.
          }
          reject(new Error(HTTP_BODY_TOO_LARGE_MESSAGE))
          return
        }
        chunks.push(chunk)
      })
      response.on('end', () => {
        if (settled) return
        settled = true
        clearTimeout(timeoutTimer)
        const status = response.statusCode
        let bodyBuffer = Buffer.concat(chunks)
        const rawHeaders = response.headers as Record<string, string | string[] | undefined>
        const encoding = String(rawHeaders['content-encoding'] ?? '').toLowerCase()
        try {
          const zlibOptions = { maxOutputLength: MAX_HTTP_BODY }
          if (encoding.includes('gzip')) {
            bodyBuffer = zlib.gunzipSync(bodyBuffer, zlibOptions)
          } else if (encoding.includes('br')) {
            bodyBuffer = zlib.brotliDecompressSync(bodyBuffer, zlibOptions)
          } else if (encoding.includes('deflate')) {
            try {
              bodyBuffer = zlib.inflateSync(bodyBuffer, zlibOptions)
            } catch (inflateError) {
              if (isBufferTooLargeError(inflateError)) throw inflateError
              bodyBuffer = zlib.inflateRawSync(bodyBuffer, zlibOptions)
            }
          }
        } catch (error) {
          if (isBufferTooLargeError(error)) {
            try {
              request.abort()
            } catch {
              // Ignore.
            }
            reject(new Error(HTTP_BODY_TOO_LARGE_MESSAGE))
            return
          }
          // The network stack may already have decompressed the body.
        }
        if (bodyBuffer.length > MAX_HTTP_BODY) {
          try {
            request.abort()
          } catch {
            // Ignore.
          }
          reject(new Error(HTTP_BODY_TOO_LARGE_MESSAGE))
          return
        }
        resolve({
          ok: status >= 200 && status < 300,
          status,
          headers: filterResponseHeaders(rawHeaders),
          body: bodyBuffer.toString('utf8'),
          bodyBase64: bodyBuffer.toString('base64')
        })
      })
      response.on('error', (error: Error) => {
        if (settled) return
        settled = true
        clearTimeout(timeoutTimer)
        reject(error)
      })
    })

    request.on('error', (error: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timeoutTimer)
      reject(error)
    })

    if (init?.body && method !== 'GET' && method !== 'HEAD') {
      request.write(init.body)
    }
    request.end()
  })
}

function clientVersion(): string | undefined {
  const appData = process.env.APPDATA
  if (!appData) return undefined
  for (const name of ['bilibili', 'BiliBili']) {
    try {
      const value = fs.readFileSync(path.join(appData, name, 'resource', '.version'), 'utf8').trim()
      if (value) return value
    } catch {
      // Try the next candidate.
    }
  }
  return undefined
}

function handle(channel: string, listener: (...args: any[]) => any): void {
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, listener)
}

function register(): void {
  ensureDirs()
  appendHostLog(`host ${HOST_VERSION} loaded; electron=${process.versions.electron}`)

  ipcMain.on('biliworkshop:log', (_event, payload: { pluginId?: string; message?: unknown }) => {
    if (payload && typeof payload.pluginId === 'string') {
      appendPluginLog(payload.pluginId, payload.message)
    }
  })

  handle('biliworkshop:plugins:list', () => listPlugins())
  handle('biliworkshop:plugins:refresh', () => listPlugins())
  handle('biliworkshop:plugins:set-enabled', (_event, payload: { id: string; enabled: boolean }) => {
    return setEnabled(payload?.id, payload?.enabled === true)
  })
  handle('biliworkshop:plugins:install-zip', (_event, zipPath: string) => installFromZip(zipPath))
  handle('biliworkshop:plugins:pick-install', async () => {
    const result = await dialog.showOpenDialog({
      title: '安装 BiliWorkshop 插件',
      properties: ['openFile'],
      filters: [{ name: 'BiliWorkshop 插件包', extensions: ['zip'] }]
    })
    if (result.canceled || !result.filePaths[0]) return listPlugins()
    return installFromZip(result.filePaths[0])
  })
  handle('biliworkshop:plugins:uninstall', (_event, id: string) => uninstallPlugin(id))

  handle('biliworkshop:storage:get', (_event, payload: { pluginId: string; key: string; fallback?: unknown }) => {
    return getStorage(payload.pluginId, String(payload.key), payload.fallback)
  })
  handle('biliworkshop:storage:set', (_event, payload: { pluginId: string; key: string; value: unknown }) => {
    setStorage(payload.pluginId, String(payload.key), payload.value)
    return true
  })
  handle('biliworkshop:storage:remove', (_event, payload: { pluginId: string; key: string }) => {
    removeStorage(payload.pluginId, String(payload.key))
    return true
  })
  handle('biliworkshop:storage:keys', (_event, pluginId: string) => {
    return listStorageKeys(String(pluginId))
  })

  handle('biliworkshop:settings:get', (_event, payload: { pluginId: string }) => {
    return getPluginSettings(String(payload?.pluginId || ''))
  })
  handle(
    'biliworkshop:settings:update',
    (_event, payload: { pluginId: string; patch: Record<string, unknown> }) => {
      return updatePluginSettings(String(payload?.pluginId || ''), payload?.patch || {})
    }
  )

  handle(
    'biliworkshop:http:fetch',
    async (
      _event,
      payload: {
        pluginId: string
        url: string
        init?: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }
      }
    ) => {
      if (!payload || typeof payload.pluginId !== 'string' || typeof payload.url !== 'string') {
        throw new Error('无效的 http 请求')
      }
      return httpFetch(payload.pluginId, payload.url, payload.init)
    }
  )

  handle('biliworkshop:manager:versions', () => ({
    host: HOST_VERSION,
    client: clientVersion(),
    electron: process.versions.electron
  }))

  handle('biliworkshop:manager:open-data', async () => {
    await shell.openPath(dataDir)
    return true
  })
  handle('biliworkshop:manager:open-logs', async () => {
    await shell.openPath(logsDir)
    return true
  })
  handle('biliworkshop:manager:plugin-log', (_event, pluginId: string) => {
    try {
      const id = sanitizeId(pluginId)
      const file = resolveWithin(pluginLogsDir, `${id}.log`)
      if (!file) return ''
      return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').slice(-20000) : ''
    } catch {
      return ''
    }
  })

  handle('biliworkshop:store:catalog', (_event, payload: unknown) => refreshStoreCatalog(payload))
  handle('biliworkshop:update:check', (_event, payload: unknown) => checkForUpdate(payload))
  handle('biliworkshop:store:prepare-install', (_event, payload: unknown) => prepareStoreInstall(payload))
  handle('biliworkshop:store:commit-install', (_event, payload: unknown) => commitStoreInstall(payload))
  handle('biliworkshop:store:rollback', (_event, id: string) => rollbackStorePlugin(id))
  handle('biliworkshop:store:open-report', (_event, payload: unknown) => openStoreReport(payload))
  handle('biliworkshop:store:open-external', (_event, payload: unknown) => openStoreExternal(payload))

  startDevWatcher()
}

const globalState = globalThis as typeof globalThis & { __biliworkshopHostRegistered?: boolean }
if (!globalState.__biliworkshopHostRegistered) {
  globalState.__biliworkshopHostRegistered = true
  try {
    register()
  } catch (error) {
    appendHostLog(`host register error: ${(error as Error)?.stack ?? String(error)}`)
  }
}

export {
  checkRedirectTarget,
  filterResponseHeaders,
  hostAllowed,
  normalizeRedirectUrl,
  sanitizeRequestHeaders,
  MAX_HTTP_REDIRECTS
} from './http-policy'
export * from './api-version'
export * from './blacklist'
export * from './manifest'
export * from './store-config'
export * from './store-fallback'
export * from './store-http'
export * from './store-index'
export * from './store-npm'
export * from './store-state'
export * from './tar'
export * from './update-check'
