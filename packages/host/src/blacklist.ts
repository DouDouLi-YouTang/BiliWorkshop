// Host built-in local blacklist of confirmed malicious plugins.
// Shipped with the app (updated by releases only); no remote blacklist.

export interface BlacklistEntry {
  id: string
  reason: string
}

/**
 * Known malicious plugin ids. Keep this list short, concrete and updated only
 * through app releases. Matching is case-insensitive on the plugin id.
 */
export const BUILTIN_BLACKLIST: readonly BlacklistEntry[] = []

/** Pure matcher used by the built-in list and by tests. */
export function findBlacklistEntry(
  entries: readonly BlacklistEntry[],
  id: string
): BlacklistEntry | undefined {
  if (typeof id !== 'string') return undefined
  const key = id.trim().toLowerCase()
  if (!key) return undefined
  return entries.find((entry) => entry.id.trim().toLowerCase() === key)
}

/** Returns a user-facing rejection message for a blacklisted id, if any. */
export function blacklistReasonFor(
  entries: readonly BlacklistEntry[],
  id: string
): string | undefined {
  const entry = findBlacklistEntry(entries, id)
  if (!entry) return undefined
  const detail = entry.reason.trim()
  return detail
    ? `插件 ${id} 已被列入本地黑名单：${detail}`
    : `插件 ${id} 已被列入本地黑名单，禁止安装与更新`
}

/** Returns the blacklist entry for the plugin id, if any. */
export function findBlacklistedPlugin(id: string): BlacklistEntry | undefined {
  return findBlacklistEntry(BUILTIN_BLACKLIST, id)
}

/** True when the plugin id is on the built-in blacklist. */
export function isBlacklistedPlugin(id: string): boolean {
  return findBlacklistedPlugin(id) !== undefined
}

/** User-facing rejection message for a blacklisted plugin id. */
export function blacklistReason(id: string): string | undefined {
  return blacklistReasonFor(BUILTIN_BLACKLIST, id)
}