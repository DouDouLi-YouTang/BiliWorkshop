// Pure multi-source fallback for static registry files:
// GitHub official source (Pages / raw) → built-in public mirrors →
// user custom mirrors → app built-in snapshot (store indexes only).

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

export interface FetchFallbackOptions<T> {
  file: IndexFileName
  candidates: readonly RegistrySourceCandidate[]
  fetchText: (url: string) => Promise<string>
  parse: (text: string) => T
  attemptMeta?: (value: T) => Pick<StoreFetchAttempt, 'plugins'>
}

export type FetchFallbackOutcome<T> =
  | {
      ok: true
      value: T
      sourceKind: RegistrySourceKind
      sourceId: string
      sourceUrl: string
      attempts: StoreFetchAttempt[]
    }
  | { ok: false; attempts: StoreFetchAttempt[] }

/**
 * Tries each candidate in order. The first fetch that parses successfully wins;
 * every attempt (including failures) is recorded for diagnostics.
 */
export async function fetchFirstValidWithFallback<T>(
  options: FetchFallbackOptions<T>
): Promise<FetchFallbackOutcome<T>> {
  const attempts: StoreFetchAttempt[] = []
  for (const candidate of options.candidates) {
    const url = indexFileUrl(candidate, options.file)
    try {
      const text = await options.fetchText(url)
      const value = options.parse(text)
      attempts.push({
        kind: candidate.kind,
        id: candidate.id,
        url,
        ok: true,
        ...options.attemptMeta?.(value)
      })
      return {
        ok: true,
        value,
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
  return { ok: false, attempts }
}

/**
 * Tries each candidate in order. Any successful fetch that parses as a valid
 * index is used immediately; otherwise the built-in snapshot is returned.
 */
export async function fetchStoreIndexWithFallback(
  options: FetchStoreIndexOptions
): Promise<StoreIndexResult> {
  const outcome = await fetchFirstValidWithFallback({
    file: options.file,
    candidates: options.candidates,
    fetchText: options.fetchText,
    parse: (text) => parseStoreIndexText(text, options.zone),
    attemptMeta: (index) => ({ plugins: index.plugins.length })
  })
  if (outcome.ok) {
    return {
      zone: options.zone,
      index: outcome.value,
      sourceKind: outcome.sourceKind,
      sourceId: outcome.sourceId,
      sourceUrl: outcome.sourceUrl,
      attempts: outcome.attempts
    }
  }
  const attempts: StoreFetchAttempt[] = [
    ...outcome.attempts,
    {
      kind: 'snapshot',
      id: 'snapshot',
      url: '',
      ok: true,
      plugins: options.snapshot.plugins.length
    }
  ]
  return {
    zone: options.zone,
    index: options.snapshot,
    sourceKind: 'snapshot',
    sourceId: 'snapshot',
    sourceUrl: '',
    attempts
  }
}
