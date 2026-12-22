import path from 'node:path'

export type PluginEntryResolution =
  | { ok: true; resolved: string }
  | { ok: false; reason: string }

const SCRIPT_EXTENSION = /\.(?:js|mjs|cjs)$/i
const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i

function fail(reason: string): PluginEntryResolution {
  return { ok: false, reason }
}

/**
 * Validates that a plugin `manifest.entry` is a relative script path whose
 * resolved location stays inside the plugin directory.
 *
 * Rejects absolute paths, drive prefixes, UNC paths, Windows ADS (`:`),
 * parent traversal (`..`), reserved device names and non-script extensions.
 */
export function resolvePluginEntry(pluginDir: unknown, entry: unknown): PluginEntryResolution {
  if (typeof pluginDir !== 'string' || !pluginDir.trim()) return fail('plugin-dir-empty')
  if (typeof entry !== 'string' || !entry.trim()) return fail('entry-empty')
  if (entry.includes('\0') || /[\u0000-\u001f]/.test(entry)) return fail('control-char')
  if (entry.includes(':')) return fail('ads-or-drive-prefix')
  if (/^[\\/]/.test(entry)) return fail('absolute')
  if (path.isAbsolute(entry) || path.win32.isAbsolute(entry) || path.posix.isAbsolute(entry)) {
    return fail('absolute')
  }

  const segments = entry.split(/[\\/]/)
  if (segments.some((segment) => segment.length === 0)) return fail('empty-segment')
  let base = ''
  for (const segment of segments) {
    if (segment === '..') return fail('parent-traversal')
    if (segment === '.') continue
    if (/[. ]$/.test(segment)) return fail('trailing-dot-or-space')
    if (WINDOWS_RESERVED_NAME.test(segment)) return fail('reserved-name')
    base = segment
  }
  if (!base || base === '.') return fail('entry-empty')
  if (!SCRIPT_EXTENSION.test(base) || base === '.js' || base === '.mjs' || base === '.cjs') {
    return fail('extension-not-allowed')
  }

  const root = path.resolve(pluginDir)
  const resolved = path.resolve(root, entry)
  const relative = path.relative(root, resolved)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return fail('outside-plugin-dir')
  }
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || relative.includes(`..${path.sep}`)) {
    return fail('outside-plugin-dir')
  }
  return { ok: true, resolved }
}
