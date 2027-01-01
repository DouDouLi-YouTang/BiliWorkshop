export type ClientStatus =
  | 'not-installed'
  | 'patched'
  | 'needs-repair'
  | 'running'
  | 'unknown'

export interface ClientInfo {
  clientDir: string
  exePath: string
  asarPath: string
  baseVersion?: string
  effectiveVersion?: string
  exeVersion?: string
}

export interface ClientStatusResult {
  client: ClientInfo
  status: ClientStatus
  running: boolean
  currentHash: string
  originalHash?: string
  patchedHash?: string
  backupPath?: string
  installedAt?: string
  runtimeVersion?: string
  embeddedVersion: string
  message: string
}

export interface ClientActionResult {
  ok: boolean
  status?: ClientStatusResult
  message: string
}

export type LogLevel = 'info' | 'warn' | 'error'

export interface LogEvent {
  level: LogLevel
  message: string
  time: string
}

export interface InstallerApi {
  autoDetect(): Promise<ClientInfo[]>
  browseClient(): Promise<string | null>
  status(clientPath: string): Promise<ClientStatusResult>
  patch(clientPath: string): Promise<ClientActionResult>
  restore(clientPath: string): Promise<ClientActionResult>
  refreshRuntime(clientPath: string): Promise<ClientActionResult>
  launchA(clientPath: string): Promise<ClientActionResult>
  openDataDir(): Promise<void>
  openLogs(): Promise<void>
  onLog(callback: (event: LogEvent) => void): () => void
}
