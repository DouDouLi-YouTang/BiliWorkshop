// Pure multi-source fallback for static store indexes:
// GitHub official source (Pages / raw) → built-in public mirrors →
// user custom mirrors → app built-in snapshot.

import type { IndexFileName, RegistrySourceCandidate, RegistrySourceKind } from './store-config'
import { indexFileUrl } from './store-config'
import {
  parseStoreIndexText,
  type ParsedStoreIndex,
  type StoreZone
} from './store-index'

export interface StoreFetchAttempt {
  kind: RegistrySourceKind
  id: string
  url: string
  ok: boolean
  error?: string
  plugins?: number
}

export interface StoreIndexResult {
  zone: StoreZone
  index: ParsedStoreIndex
  sourceKind: RegistrySourceKind
  sourceId: string
  sourceUrl: string
  attempts: StoreFetchAttempt[]
}

export interface FetchStoreIndexOptions {
  zone: StoreZone
  file: IndexFileName
  candidates: readonly RegistrySourceCandidate[]
  fetchText: (url: string) => Promise<string>
  snapshot: ParsedStoreIndex
}

/**
 * Tries each candidate in order. Any successful fetch that parses as a valid
 * index is used immediately; otherwise the built-in snapshot is returned.
 */
export async function fetchStoreIndexWithFallback(
  options: FetchStoreIndexOptions
): Promise<StoreIndexResult> {
  const attempts: StoreFetchAttempt[] = []
  for (const candidate of options.candidates) {
    const url = indexFileUrl(candidate, options.file)
    try {
      const text = await options.fetchText(url)
      const index = parseStoreIndexText(text, options.zone)
      attempts.push({ kind: candidate.kind, id: candidate.id, url, ok: true, plugins: index.plugins.length })
      return {
        zone: options.zone,
        index,
        sourceKind: candidate.kind,
        sourceId: candidate.id,
        sourceUrl: url,
        attempts
      }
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
  attempts.push({
    kind: 'snapshot',
    id: 'snapshot',
    url: '',
    ok: true,
    plugins: options.snapshot.plugins.length
  })
  return {
    zone: options.zone,
    index: options.snapshot,
    sourceKind: 'snapshot',
    sourceId: 'snapshot',
    sourceUrl: '',
    attempts
  }
}