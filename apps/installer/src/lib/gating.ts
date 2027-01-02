/**
 * Restore is only offered when the client is fully patched with a matching install record.
 * Status 'unknown' means a patch is detected but no state record matches, which the backend
 * `restore_client` refuses; the user must restore manually or reinstall on a clean client.
 */
export function canRestoreStatus(status: string | undefined | null): boolean {
  return status === 'patched'
}

export interface RuntimeVersionStatus {
  status?: string | null
  runtimeVersion?: string | null
  embeddedVersion?: string | null
}

const STRICT_VERSION_PATTERN = /^\d+(?:\.\d+)*(?:-[0-9A-Za-z.-]+)?$/

function parseComparableVersion(value: string): { core: number[]; pre: string[] } | null {
  const trimmed = String(value).trim().replace(/^[v=\s]+/i, '')
  if (!trimmed) return null
  const noBuild = trimmed.split('+')[0] ?? ''
  if (!STRICT_VERSION_PATTERN.test(noBuild)) return null
  const dash = noBuild.indexOf('-')
  const corePart = dash >= 0 ? noBuild.slice(0, dash) : noBuild
  const prePart = dash >= 0 ? noBuild.slice(dash + 1) : ''
  const core = corePart.split('.').map((part) => Number(part))
  while (core.length < 3) core.push(0)
  return { core: core.slice(0, 3), pre: prePart ? prePart.split('.') : [] }
}

/** Semver comparison (`1` if a > b, `-1` if a < b, `0` if equal, `null` if invalid). */
export function compareVersions(a: string, b: string): number | null {
  const left = parseComparableVersion(a)
  const right = parseComparableVersion(b)
  if (!left || !right) return null
  for (let index = 0; index < 3; index += 1) {
    const diff = (left.core[index] ?? 0) - (right.core[index] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  if (left.pre.length === 0 && right.pre.length === 0) return 0
  if (left.pre.length === 0) return 1
  if (right.pre.length === 0) return -1
  const length = Math.max(left.pre.length, right.pre.length)
  for (let index = 0; index < length; index += 1) {
    const l = left.pre[index]
    const r = right.pre[index]
    if (l === undefined) return -1
    if (r === undefined) return 1
    const lNum = /^\d+$/.test(l)
    const rNum = /^\d+$/.test(r)
    if (lNum && rNum) {
      const diff = Number(l) - Number(r)
      if (diff !== 0) return diff > 0 ? 1 : -1
    } else if (lNum !== rNum) {
      return lNum ? -1 : 1
    } else if (l !== r) {
      return l > r ? 1 : -1
    }
  }
  return 0
}

/**
 * Runtime files can be refreshed only for a patched client whose recorded runtime version
 * is older than (or missing compared to) the installer's embedded runtime. Newer in-app
 * updated runtimes are never flagged as outdated.
 */
export function isRuntimeOutdated(status: RuntimeVersionStatus | null | undefined): boolean {
  if (!status || status.status !== 'patched') return false
  const embedded = status.embeddedVersion
  if (!embedded) return false
  const recorded = status.runtimeVersion
  if (!recorded || !recorded.trim()) return true
  const cmp = compareVersions(embedded, recorded)
  if (cmp === null) return true
  return cmp > 0
}

/** True when the on-disk runtime is strictly newer than the installer's embedded bundle. */
export function isRuntimeNewer(status: RuntimeVersionStatus | null | undefined): boolean {
  if (!status || status.status !== 'patched') return false
  const embedded = status.embeddedVersion
  const recorded = status.runtimeVersion
  if (!embedded || !recorded) return false
  const cmp = compareVersions(recorded, embedded)
  return cmp !== null && cmp > 0
}
