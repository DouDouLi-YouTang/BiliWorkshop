// Pure manifest API-version helpers shared by the host and tests.
// The host only supports a fixed list of plugin API versions; a manifest with
// an unsupported apiVersion must not be loaded (and the store greys it out).

/** The plugin API version this host implements. */
export const SUPPORTED_API_VERSIONS: readonly number[] = [1]

/**
 * Parses a manifest (or registry index entry) `apiVersion` value.
 * Accepts a positive integer or a numeric string such as `"1"`.
 * Returns `undefined` when the value is missing or malformed.
 */
export function parseApiVersion(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 1 ? raw : undefined
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!/^\d+$/.test(trimmed)) return undefined
    const value = Number(trimmed)
    return Number.isInteger(value) && value >= 1 ? value : undefined
  }
  return undefined
}

/** True when the host supports the given (already parsed) API version. */
export function isApiVersionSupported(version: number | undefined): boolean {
  return typeof version === 'number' && SUPPORTED_API_VERSIONS.includes(version)
}

/** Human-readable incompatibility reason, or `undefined` when compatible. */
export function apiVersionReason(raw: unknown): string | undefined {
  const version = parseApiVersion(raw)
  if (version === undefined) {
    return raw === undefined || raw === null || raw === ''
      ? '插件未声明 apiVersion，无法确认兼容性'
      : `插件声明的 apiVersion 无效：${String(raw).slice(0, 40)}`
  }
  if (!isApiVersionSupported(version)) {
    return `插件要求 apiVersion ${version}，当前 Host 仅支持 apiVersion ${SUPPORTED_API_VERSIONS.join('、')}`
  }
  return undefined
}