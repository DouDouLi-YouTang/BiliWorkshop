// Persisted store bookkeeping: which plugins came from the store, their
// zone/version/sha256, and local backups kept for rollback.

import { parseApiVersion } from './api-version'
import { defineDataProperty } from './settings-policy'
import { isStoreVersion } from './store-index'

export type StorePluginZone = 'community' | 'unreviewed'

export interface StoreInstalledRecord {
  id: string
  zone: StorePluginZone
  version: string
  npmPackage: string
  repository: string
  sha256: string
  apiVersion: number | null
  installedAt: string
  sourceUrl: string
}

export interface StoreBackupRecord {
  version: string
  sha256: string
  zone: StorePluginZone
  npmPackage: string
  repository: string
  backedUpAt: string
  dir: string
}

export interface StoreState {
  version: 1
  installed: Record<string, StoreInstalledRecord>
  backups: Record<string, StoreBackupRecord[]>
}

export const MAX_BACKUPS_PER_PLUGIN = 3

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function zone(value: unknown): StorePluginZone {
  return value === 'community' ? 'community' : 'unreviewed'
}

export function emptyStoreState(): StoreState {
  return { version: 1, installed: {}, backups: {} }
}

export function normalizeStoreInstalledRecord(
  id: string,
  raw: unknown
): StoreInstalledRecord | undefined {
  if (!isRecord(raw)) return undefined
  const version = text(raw.version)
  if (!isStoreVersion(version)) return undefined
  return {
    id,
    zone: zone(raw.zone),
    version,
    npmPackage: text(raw.npmPackage),
    repository: text(raw.repository),
    sha256: text(raw.sha256).toLowerCase(),
    apiVersion: parseApiVersion(raw.apiVersion) ?? null,
    installedAt: text(raw.installedAt),
    sourceUrl: text(raw.sourceUrl)
  }
}

export function normalizeStoreBackupRecord(raw: unknown): StoreBackupRecord | undefined {
  if (!isRecord(raw)) return undefined
  const version = text(raw.version)
  if (!isStoreVersion(version)) return undefined
  const dir = text(raw.dir)
  // Backup dirs are plain relative directory names (no separators).
  if (!dir || dir.includes('/') || dir.includes('\\') || dir.includes('..')) return undefined
  return {
    version,
    sha256: text(raw.sha256).toLowerCase(),
    zone: zone(raw.zone),
    npmPackage: text(raw.npmPackage),
    repository: text(raw.repository),
    backedUpAt: text(raw.backedUpAt),
    dir
  }
}

export function normalizeStoreState(parsed: unknown): StoreState {
  const state = emptyStoreState()
  if (!isRecord(parsed)) return state
  if (isRecord(parsed.installed)) {
    for (const [id, value] of Object.entries(parsed.installed)) {
      const record = normalizeStoreInstalledRecord(id, value)
      if (!record) continue
      defineDataProperty(state.installed, id, record)
    }
  }
  if (isRecord(parsed.backups)) {
    for (const [id, list] of Object.entries(parsed.backups)) {
      if (!Array.isArray(list)) continue
      const records: StoreBackupRecord[] = []
      for (const item of list) {
        const record = normalizeStoreBackupRecord(item)
        if (record) records.push(record)
      }
      if (records.length > 0) defineDataProperty(state.backups, id, records.slice(-MAX_BACKUPS_PER_PLUGIN))
    }
  }
  return state
}

export function appendBackup(
  existing: readonly StoreBackupRecord[] | undefined,
  entry: StoreBackupRecord
): StoreBackupRecord[] {
  const list = [...(existing ?? []), entry]
  return list.slice(-MAX_BACKUPS_PER_PLUGIN)
}

export function removeInstalledRecord(state: StoreState, id: string): StoreState {
  const next: StoreState = {
    version: 1,
    installed: { ...state.installed },
    backups: { ...state.backups }
  }
  delete next.installed[id]
  delete next.backups[id]
  return next
}