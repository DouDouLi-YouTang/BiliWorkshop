import type { ManagerUpdateCheckResult, ManagerUpdateLatest } from '../bridge'

export const UPDATE_IGNORED_KEY = 'biliworkshop.manager.update.ignoredVersion'

export interface UpdateStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function defaultStorage(): UpdateStorage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

export function readIgnoredUpdateVersion(
  storage: UpdateStorage | null = defaultStorage()
): string | null {
  if (!storage) return null
  try {
    const value = storage.getItem(UPDATE_IGNORED_KEY)
    return value && value.trim() ? value.trim() : null
  } catch {
    return null
  }
}

export function writeIgnoredUpdateVersion(
  version: string,
  storage: UpdateStorage | null = defaultStorage()
): void {
  if (!storage) return
  try {
    storage.setItem(UPDATE_IGNORED_KEY, version)
  } catch {
    // Storage may be unavailable.
  }
}

/**
 * Whether an update should surface the top banner.
 * An ignored version stays hidden until a newer version shows up.
 */
export function shouldPromptUpdate(
  latest: ManagerUpdateLatest | null | undefined,
  ignoredVersion: string | null | undefined
): boolean {
  if (!latest || !latest.version) return false
  return latest.version !== ignoredVersion
}

export function normalizeUpdateNotes(notes: string | null | undefined): string {
  return (notes || '').replace(/\r\n?/g, '\n').trim()
}

export function formatUpdateSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

export interface AboutUpdateState {
  tone: 'info' | 'success' | 'warning' | 'error'
  text: string
  canView: boolean
}

/**
 * Text shown under the "检查更新" button on the About tab.
 * Automatic check failures stay silent; only a manual check reports errors.
 */
export function describeUpdateState(
  result: ManagerUpdateCheckResult | null | undefined,
  checking: boolean,
  showError: boolean
): AboutUpdateState | null {
  if (checking) return { tone: 'info', text: '正在检查更新…', canView: false }
  if (!result) return null
  if (result.status === 'update-available' && result.latest) {
    return {
      tone: 'warning',
      text: `发现新版本 v${result.latest.version}`,
      canView: true
    }
  }
  if (result.status === 'up-to-date') {
    return { tone: 'success', text: '当前已是最新版本', canView: false }
  }
  if (showError) {
    const detail = result.error ? `：${result.error}` : ''
    return { tone: 'error', text: `检查更新失败${detail}`, canView: false }
  }
  return null
}

export function updateLatestOrNull(
  result: ManagerUpdateCheckResult | null | undefined
): ManagerUpdateLatest | null {
  if (!result || result.status !== 'update-available') return null
  return result.latest || null
}

export function updateErrorResult(currentVersion: string, error: string): ManagerUpdateCheckResult {
  return {
    status: 'error',
    currentVersion,
    checkedAt: null,
    latest: null,
    error
  }
}
