// Pure manifest parsing / normalization shared by local loading, zip install
// and store install. Kept free of Electron imports so it can be unit-tested.

import { apiVersionReason, parseApiVersion } from './api-version'
import { blacklistReasonFor, BUILTIN_BLACKLIST } from './blacklist'
import { isValidPluginId, normalizePluginEntryPath } from './path-policy'

export interface ManifestPermissionSet {
  dom: boolean
  player: boolean
  storage: boolean
  ui: boolean
  clipboard: boolean
  network: string[]
  antd?: boolean
}

export interface ManifestAuthor {
  name?: string
  homepage?: string
}

export interface NormalizedManifest {
  id: string
  name: string
  version: string
  apiVersion: number
  description: string
  author?: ManifestAuthor | string
  license: string
  entry: string
  pages: string[]
  permissions: ManifestPermissionSet
  settingsRaw: unknown
  raw: Record<string, unknown>
}

export type ManifestIssueCode = 'invalid' | 'id' | 'name' | 'entry' | 'api-version' | 'blacklist'

export type InspectManifestResult =
  | { ok: true; manifest: NormalizedManifest }
  | { ok: false; code: ManifestIssueCode; message: string }

export function normalizeManifestPermissions(input: unknown): ManifestPermissionSet {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Validates a parsed manifest.json object. Checks id, name, entry, apiVersion
 * compatibility and the host built-in blacklist.
 */
export function inspectManifestObject(
  raw: unknown,
  blacklist: readonly { id: string; reason: string }[] = BUILTIN_BLACKLIST
): InspectManifestResult {
  if (!isRecord(raw)) return { ok: false, code: 'invalid', message: 'manifest.json 必须是对象' }
  const rawId = typeof raw.id === 'string' ? raw.id : ''
  const id = rawId.trim()
  if (!id || rawId !== id || !isValidPluginId(id)) {
    return { ok: false, code: 'id', message: `插件 ID 非法：${rawId.slice(0, 80)}` }
  }
  const blocked = blacklistReasonFor(blacklist, id)
  if (blocked) return { ok: false, code: 'blacklist', message: blocked }
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (!name) return { ok: false, code: 'name', message: `插件 ${id} 缺少 name` }
  const rawEntry = typeof raw.entry === 'string' && raw.entry.trim() ? raw.entry.trim() : 'renderer.js'
  const entry = normalizePluginEntryPath(rawEntry)
  if (!entry) {
    return { ok: false, code: 'entry', message: `插件 ${id} 入口路径非法或越界：${rawEntry.slice(0, 120)}` }
  }
  const apiReason = apiVersionReason(raw.apiVersion)
  if (apiReason) {
    return { ok: false, code: 'api-version', message: `插件 ${id} ${apiReason}` }
  }
  const apiVersion = parseApiVersion(raw.apiVersion)!
  const pages = Array.isArray(raw.pages)
    ? raw.pages.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : ['index.html', 'player.html']
  return {
    ok: true,
    manifest: {
      id,
      name,
      version: typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '0.0.0',
      apiVersion,
      description: typeof raw.description === 'string' ? raw.description : '',
      author: (raw.author as NormalizedManifest['author']) ?? undefined,
      license: typeof raw.license === 'string' ? raw.license : 'UNKNOWN',
      entry,
      pages: pages.length > 0 ? pages : ['index.html', 'player.html'],
      permissions: normalizeManifestPermissions(raw.permissions),
      settingsRaw: raw.settings,
      raw
    }
  }
}