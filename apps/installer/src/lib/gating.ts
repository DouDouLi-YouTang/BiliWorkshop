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

/**
 * Runtime files can be refreshed only for a patched client whose recorded runtime version
 * differs from the installer's embedded runtime. Older state records without `runtimeVersion`
 * are treated as outdated.
 */
export function isRuntimeOutdated(status: RuntimeVersionStatus | null | undefined): boolean {
  if (!status || status.status !== 'patched') return false
  const embedded = status.embeddedVersion
  if (!embedded) return false
  return status.runtimeVersion !== embedded
}
