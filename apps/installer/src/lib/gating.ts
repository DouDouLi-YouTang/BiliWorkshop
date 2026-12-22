/**
 * Restore is only offered when the client is fully patched with a matching install record.
 * Status 'unknown' means a patch is detected but no state record matches, which the backend
 * `restore_client` refuses; the user must restore manually or reinstall on a clean client.
 */
export function canRestoreStatus(status: string | undefined | null): boolean {
  return status === 'patched'
}
