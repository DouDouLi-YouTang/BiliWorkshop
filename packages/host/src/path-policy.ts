// Pure filesystem/plugin-identity policy helpers for the host. Kept free of
// Electron imports so they can be unit-tested and shared with other policies.

import path from 'node:path'

export const PLUGIN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9][A-Za-z0-9_-]*)*$/
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i
const DANGEROUS_SEGMENT_NAMES = new Set(['__proto__', 'prototype', 'constructor'])
const SCRIPT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs'])

export function isValidPluginId(value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (!value || value.length > 128) return false
  if (value !== value.trim()) return false
  if (value.endsWith('.') || value.endsWith(' ')) return false
  if (!PLUGIN_ID_PATTERN.test(value)) return false
  const segments = value.split('.')
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') return false
    if (DANGEROUS_SEGMENT_NAMES.has(segment.toLowerCase())) return false
    if (WINDOWS_RESERVED_NAME.test(segment)) return false
  }
  return true
}

/**
 * Validates a plugin-relative path. Rejects empty paths, absolute paths,
 * drive letters, UNC prefixes, ADS colons, `.`/`..` segments, empty segments,
 * trailing dots/spaces and Windows reserved device names. Returns the path
 * normalized to forward slashes, or undefined when invalid.
 */
export function normalizePluginRelativePath(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined
  if (!input || input.length > 4096) return undefined
  if (input.includes('\0') || input.includes(':')) return undefined
  if (input.startsWith('/') || input.startsWith('\\')) return undefined
  if (/^[A-Za-z]:/.test(input)) return undefined
  const rawSegments = input.split(/[\\/]/)
  const segments: string[] = []
  for (const segment of rawSegments) {
    if (!segment || segment === '.' || segment === '..') return undefined
    if (segment !== segment.trim()) return undefined
    if (segment.endsWith('.') || segment.endsWith(' ')) return undefined
    if (WINDOWS_RESERVED_NAME.test(segment)) return undefined
    segments.push(segment)
  }
  if (segments.length === 0) return undefined
  return segments.join('/')
}

export function normalizePluginEntryPath(entry: unknown): string | undefined {
  const normalized = normalizePluginRelativePath(entry)
  if (!normalized) return undefined
  const ext = path.posix.extname(normalized).toLowerCase()
  if (!SCRIPT_EXTENSIONS.has(ext)) return undefined
  return normalized
}

export function isPathWithin(baseDir: string, target: string): boolean {
  const base = path.resolve(baseDir)
  const resolved = path.resolve(target)
  if (base === resolved) return false
  const rel = path.relative(base, resolved)
  if (!rel || rel === '..' || path.isAbsolute(rel)) return false
  if (rel.startsWith(`..${path.sep}`) || rel.startsWith('../')) return false
  return true
}

/**
 * Resolves a plugin-relative path and verifies the result stays inside
 * `baseDir`. Returns the absolute path, or undefined when invalid/escaping.
 */
export function resolveWithin(baseDir: string, relativePath: unknown): string | undefined {
  const normalized = normalizePluginRelativePath(relativePath)
  if (!normalized) return undefined
  const base = path.resolve(baseDir)
  const target = path.resolve(base, ...normalized.split('/'))
  if (!isPathWithin(base, target)) return undefined
  return target
}

export function resolvePluginEntry(dir: string, entry: unknown): string | undefined {
  const normalized = normalizePluginEntryPath(entry)
  if (!normalized) return undefined
  return resolveWithin(dir, normalized)
}

export function resolvePluginAsset(dir: string, relativePath: unknown): string | undefined {
  return resolveWithin(dir, relativePath)
}

/** Validates every path segment of a zip entry before extraction. */
export function isSafeZipEntryName(entryName: unknown): boolean {
  if (typeof entryName !== 'string') return false
  if (!entryName || entryName.length > 4096) return false
  if (entryName.includes('\0') || entryName.includes(':')) return false
  if (entryName.startsWith('/') || entryName.startsWith('\\')) return false
  if (/^[A-Za-z]:/.test(entryName)) return false
  let name = entryName.replace(/\\/g, '/')
  // Directory entries may end with a single slash.
  if (name.endsWith('/')) name = name.slice(0, -1)
  if (!name) return false
  const segments = name.split('/')
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') return false
    if (segment !== segment.trim()) return false
    if (segment.endsWith('.') || segment.endsWith(' ')) return false
    if (WINDOWS_RESERVED_NAME.test(segment)) return false
  }
  return true
}
