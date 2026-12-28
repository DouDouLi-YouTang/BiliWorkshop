// App built-in snapshot used when every registry source fails.
// Kept in sync manually with the published registry; the independent registry
// repository is not published yet (docs/plugin-store.md §9), so both sections
// start empty. Update this file when the registry goes live.

import type { ParsedStoreIndex } from './store-index'

export const BUILTIN_SNAPSHOT_REGISTRY: ParsedStoreIndex = {
  plugins: [],
  generatedAt: null
}

export const BUILTIN_SNAPSHOT_COMMUNITY: ParsedStoreIndex = {
  plugins: [],
  generatedAt: null
}