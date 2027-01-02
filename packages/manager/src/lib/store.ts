// Pure store view helpers (search, sort, permission labels, mirror settings).

import type {
  ManagerPermissionSet,
  ManagerStorePlugin,
  ManagerStoreZone
} from '../bridge'
import { permissionList, type PermissionInfo } from './permissions'

export type StoreFilter = 'all' | ManagerStoreZone

export function storeZoneLabel(zone: ManagerStoreZone): string {
  return zone === 'community' ? 'biliworkshop社区' : '未审核'
}

/** Search matches name, description, npm package name and keywords. */
export function matchesStoreSearch(plugin: ManagerStorePlugin, keyword: string): boolean {
  const query = keyword.trim().toLowerCase()
  if (!query) return true
  const haystack = [plugin.name, plugin.description, plugin.npmPackage, ...(plugin.keywords || [])]
    .join(' ')
    .toLowerCase()
  return haystack.includes(query)
}

/** Sort: community first, then updatedAt descending, then id. */
export function sortStorePlugins(plugins: readonly ManagerStorePlugin[]): ManagerStorePlugin[] {
  return [...plugins].sort((left, right) => {
    const zoneDiff = (left.zone === 'community' ? 0 : 1) - (right.zone === 'community' ? 0 : 1)
    if (zoneDiff !== 0) return zoneDiff
    const timeDiff = timeValue(right.updatedAt) - timeValue(left.updatedAt)
    if (timeDiff !== 0) return timeDiff
    return left.id.localeCompare(right.id)
  })
}

function timeValue(value: string | null | undefined): number {
  if (!value) return 0
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export function filterStorePlugins(
  plugins: readonly ManagerStorePlugin[],
  options: { filter: StoreFilter; search: string }
): ManagerStorePlugin[] {
  return sortStorePlugins(
    plugins.filter((plugin) => {
      if (options.filter !== 'all' && plugin.zone !== options.filter) return false
      return matchesStoreSearch(plugin, options.search)
    })
  )
}

/**
 * Converts an index permission summary (e.g. `dom`, `network:example.com`)
 * into the manager's permission set for the confirmation dialog.
 */
export function permissionSetFromIndex(list: readonly string[]): ManagerPermissionSet {
  const set: ManagerPermissionSet = {
    dom: false,
    player: false,
    storage: false,
    ui: false,
    clipboard: false,
    network: []
  }
  for (const raw of list) {
    const item = raw.trim().toLowerCase()
    if (!item) continue
    if (item === 'dom') set.dom = true
    else if (item === 'player') set.player = true
    else if (item === 'storage') set.storage = true
    else if (item === 'ui') set.ui = true
    else if (item === 'antd') set.antd = true
    else if (item === 'clipboard') set.clipboard = true
    else if (item === 'network') {
      if (!set.network.includes('*')) set.network = [...set.network, '*']
    } else if (item.startsWith('network:')) {
      const domain = item.slice('network:'.length).trim()
      if (domain && !set.network.includes(domain)) set.network = [...set.network, domain]
    }
  }
  return set
}

/** Permission info list for a store plugin (same labels as installed plugins). */
export function storePermissionList(plugin: Pick<ManagerStorePlugin, 'permissions'>): PermissionInfo[] {
  return permissionList(permissionSetFromIndex(plugin.permissions))
}

/** Permission keys used for the per-item confirmation (matches host ordering). */
export function permissionKeysFor(perms: ManagerPermissionSet): string[] {
  const keys: string[] = []
  if (perms.dom) keys.push('dom')
  if (perms.player) keys.push('player')
  if (perms.storage) keys.push('storage')
  if (perms.ui) keys.push('ui')
  if (perms.antd) keys.push('antd')
  if (perms.clipboard) keys.push('clipboard')
  if (Array.isArray(perms.network) && perms.network.length > 0) keys.push('network')
  return keys
}

/** Formats an ISO timestamp for the store cards. */
export { formatDate as formatStoreDate } from './format'

export const STORE_MIRRORS_STORAGE_KEY = 'biliworkshop.manager.storeMirrors'
const STORE_MIRRORS_MIGRATED_KEY = 'biliworkshop.manager.storeMirrors.migrated'

export function readCustomMirrors(): string[] {
  try {
    const raw = window.localStorage.getItem(STORE_MIRRORS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export function writeCustomMirrors(mirrors: readonly string[]): void {
  try {
    window.localStorage.setItem(STORE_MIRRORS_STORAGE_KEY, JSON.stringify([...mirrors]))
  } catch {
    // Storage may be unavailable.
  }
}

export function isLegacyMirrorsMigrated(): boolean {
  try {
    return window.localStorage.getItem(STORE_MIRRORS_MIGRATED_KEY) === '1'
  } catch {
    return false
  }
}

export function markLegacyMirrorsMigrated(): void {
  try {
    window.localStorage.setItem(STORE_MIRRORS_MIGRATED_KEY, '1')
  } catch {
    // Storage may be unavailable.
  }
}

export function parseMirrorLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]' || lower === '::1'
}

export function isValidRegistryMirrorInput(raw: string): boolean {
  try {
    const cleaned = raw.trim().replace(/\/(?:registry|community|latest)\.json$/i, '')
    const url = new URL(cleaned)
    if (url.username || url.password || url.search || url.hash) return false
    return url.protocol === 'https:' || (url.protocol === 'http:' && isLoopbackHost(url.hostname))
  } catch {
    return false
  }
}

export function isValidGithubMirrorInput(raw: string): boolean {
  try {
    const trimmed = raw.trim()
    const hasTemplate = trimmed.includes('{url}') || trimmed.includes('{rawUrl}')
    const probe = hasTemplate
      ? trimmed.replace(/\{(?:url|rawUrl)\}/g, 'https://github.com/example/repo')
      : trimmed
    const url = new URL(probe)
    if (url.username || url.password) return false
    if (!hasTemplate && (url.search || url.hash)) return false
    return url.protocol === 'https:' || (url.protocol === 'http:' && isLoopbackHost(url.hostname))
  } catch {
    return false
  }
}