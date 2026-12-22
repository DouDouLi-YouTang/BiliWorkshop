export interface InstallDiffPlugin {
  id: string
  name: string
  version: string
  rev?: unknown
}

export interface InstalledPluginSnapshotEntry {
  readonly version: string
  readonly rev?: string
}

export interface InstallDiff<T extends InstallDiffPlugin> {
  added: T[]
  updated: T[]
}

export function snapshotInstalledPlugins(
  plugins: readonly InstallDiffPlugin[]
): Map<string, InstalledPluginSnapshotEntry> {
  const snapshot = new Map<string, InstalledPluginSnapshotEntry>()
  for (const plugin of plugins) {
    const entry: InstalledPluginSnapshotEntry =
      typeof plugin.rev === 'string'
        ? { version: plugin.version, rev: plugin.rev }
        : { version: plugin.version }
    snapshot.set(plugin.id, entry)
  }
  return snapshot
}

export function diffInstalledPlugins<T extends InstallDiffPlugin>(
  before: ReadonlyMap<string, InstalledPluginSnapshotEntry>,
  after: readonly T[]
): InstallDiff<T> {
  const added: T[] = []
  const updated: T[] = []
  for (const plugin of after) {
    const previous = before.get(plugin.id)
    if (!previous) {
      added.push(plugin)
      continue
    }
    const previousRev = previous.rev
    const nextRev = typeof plugin.rev === 'string' ? plugin.rev : undefined
    const revChanged =
      typeof previousRev === 'string' &&
      typeof nextRev === 'string' &&
      previousRev !== nextRev
    if (previous.version !== plugin.version || revChanged) {
      updated.push(plugin)
    }
  }
  return { added, updated }
}
