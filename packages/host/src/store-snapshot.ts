// App built-in snapshot used when every registry source fails.
// Kept in sync with the published registry; the release workflow rewrites
// BUILTIN_SNAPSHOT_REGISTRY from registry.json when a community plugin is
// published. Both sections start empty until the first publish.

import type { ParsedStoreIndex } from './store-index'

export const BUILTIN_SNAPSHOT_REGISTRY: ParsedStoreIndex = {
  plugins: [],
  generatedAt: null
}

export const BUILTIN_SNAPSHOT_COMMUNITY: ParsedStoreIndex = {
  plugins: [],
  generatedAt: null
}