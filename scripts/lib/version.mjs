// Release version and hash formats shared by the maintenance scripts.
export const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
export const SHA256_PATTERN = /^[a-f0-9]{64}$/

export function isReleaseVersion(value) {
  return typeof value === 'string' && VERSION_PATTERN.test(value)
}

export function isSha256(value) {
  return typeof value === 'string' && SHA256_PATTERN.test(value)
}
