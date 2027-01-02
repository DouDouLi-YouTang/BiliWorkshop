import type { ManagerPluginSettings, ManagerSettingsSchema } from './settings-types'

export type {
  ManagerPluginSettings,
  ManagerSettingAction,
  ManagerSettingActionInput,
  ManagerSettingDisabledWhen,
  ManagerSettingField,
  ManagerSettingFieldBase,
  ManagerSettingGroup,
  ManagerSettingInfo,
  ManagerSettingMapField,
  ManagerSettingOption,
  ManagerSettingOptionsField,
  ManagerSettingOptionsItem,
  ManagerSettingRecordColumn,
  ManagerSettingRecordsField,
  ManagerSettingSection,
  ManagerSettingsSchema,
  ManagerSettingTagsField
} from './settings-types'

export interface ManagerPermissionSet {
  dom: boolean
  player: boolean
  storage: boolean
  ui: boolean
  clipboard: boolean
  network: string[]
  antd?: boolean
}

export interface ManagerPlugin {
  id: string
  name: string
  version: string
  description?: string
  author?: { name?: string; homepage?: string } | string
  license?: string
  entry: string
  pages: string[]
  permissions: ManagerPermissionSet
  dir: string
  source: 'dev' | 'installed'
  enabled: boolean
  apiVersion?: number
  minHost?: string
  icon?: string
  settings?: ManagerSettingsSchema
  [key: string]: unknown
}

export interface ManagerVersions {
  host: string
  client?: string
  electron?: string
}

export interface ManagerPaths {
  dataDir: string
  devPluginsDir: string
  logsDir: string
}

export interface ManagerThemeGate {
  isHeld(): boolean
  subscribe(listener: () => void): () => void
}

export type ManagerStoreZone = 'community' | 'unreviewed'

export type ManagerStoreSourceKind =
  | 'official-pages'
  | 'official-raw'
  | 'builtin-mirror'
  | 'custom-mirror'
  | 'snapshot'

export interface ManagerStoreFetchAttempt {
  kind: ManagerStoreSourceKind
  id: string
  url: string
  ok: boolean
  error?: string
  plugins?: number
}

export interface ManagerStoreSectionMeta {
  sourceKind: ManagerStoreSourceKind
  sourceLabel: string
  sourceId: string
  sourceUrl: string
  generatedAt: string | null
  pluginCount: number
  attempts: ManagerStoreFetchAttempt[]
}

export interface ManagerStorePlugin {
  id: string
  name: string
  description: string
  author: string
  repository: string
  npmPackage: string
  version: string
  apiVersion: number | null
  permissions: string[]
  keywords: string[]
  sha256: string
  updatedAt: string | null
  zone: ManagerStoreZone
  blacklisted: boolean
  blacklistReason?: string
  compatible: boolean
  incompatibleReason?: string
  installedVersion?: string
  installedSource?: 'dev' | 'installed'
  storeInstalled: boolean
  updateAvailable: boolean
  rollbackVersion?: string
  devConflict: boolean
}

export interface ManagerStoreCatalog {
  fetchedAt: string
  hostVersion: string
  supportedApiVersions: number[]
  customMirrors: string[]
  sections: {
    registry: ManagerStoreSectionMeta
    community: ManagerStoreSectionMeta
  }
  plugins: ManagerStorePlugin[]
  autoUpdated?: string[]
  autoUpdateErrors?: Array<{ id: string; error: string }>
}

export interface ManagerStoreInstallRequest {
  zone: ManagerStoreZone
  id: string
  npmPackage: string
  version: string
  sha256: string
  repository: string
  apiVersion: number | null
  mode: 'install' | 'update'
}

export interface ManagerStoreInstallPreview {
  token: string
  mode: 'install' | 'update'
  zone: ManagerStoreZone
  zoneLabel: string
  id: string
  name: string
  version: string
  apiVersion: number
  description: string
  author: ManagerPlugin['author']
  license: string
  permissions: ManagerPermissionSet
  permissionKeys: string[]
  npmPackage: string
  repository: string
  sha256: string
  sourceUrl: string
  previousVersion?: string
  previousSha256?: string
}

export interface ManagerStoreCommitRequest {
  token: string
  confirmed: boolean
  confirmedPermissionKeys?: string[]
}

export interface ManagerUpdateLatestRuntime {
  url: string
  sha256: string
  size: number
  minBootstrapVersion?: string
}

export interface ManagerUpdateLatest {
  version: string
  tag: string
  publishedAt: string
  notes: string
  downloadUrl: string
  sha256: string
  size: number
  runtime?: ManagerUpdateLatestRuntime
  requiresInstaller?: boolean
}

export interface ManagerUpdateCheckResult {
  status: 'update-available' | 'up-to-date' | 'error'
  currentVersion: string
  checkedAt: string | null
  latest: ManagerUpdateLatest | null
  installMode?: 'runtime' | 'installer'
  installSize?: number
  installReason?: string
  error?: string
  cached?: boolean
}

export interface ManagerMirrorsConfig {
  registryMirrors: string[]
  githubMirrors: string[]
}

export interface ManagerUpdateProgress {
  stage:
    | 'checking'
    | 'downloading'
    | 'verifying'
    | 'applying'
    | 'ready-restart'
    | 'launching-installer'
    | 'cancelled'
    | 'error'
  version?: string
  mode?: 'runtime' | 'installer'
  sourceLabel?: string
  sourceUrl?: string
  loaded?: number
  total?: number
  percent?: number
  message?: string
}

export interface ManagerUpdateInstallAttempt {
  kind: 'custom-mirror' | 'builtin-mirror' | 'official-github'
  id: string
  label: string
  url: string
  ok: boolean
  error?: string
  sha256Mismatch?: boolean
}

export interface ManagerUpdateInstallResult {
  ok: boolean
  stage: 'ready-restart' | 'launching-installer' | 'cancelled' | 'error'
  mode?: 'runtime' | 'installer'
  version?: string
  aMode?: boolean
  installerPath?: string
  sourceLabel?: string
  fallbackUrl?: string
  sha256Mismatch?: boolean
  error?: string
  attempts?: ManagerUpdateInstallAttempt[]
}

export interface ManagerUpdateRollbackNotice {
  failedVersion: string
  restoredVersion: string
  reason: string
  rolledBackAt: string
}

export interface ManagerUpdateInstallState {
  pendingRestart: { version: string; mode: 'runtime'; aMode: boolean } | null
  rollback: ManagerUpdateRollbackNotice | null
}

export interface ManagerRestartResult {
  ok: boolean
  aMode?: boolean
  error?: string
}

export interface ManagerStoreReportRequest {
  id: string
  name: string
  version: string
  repository: string
  npmPackage: string
  zone: ManagerStoreZone
}

export interface ManagerBridge {
  listPlugins(): Promise<ManagerPlugin[]>
  setEnabled(id: string, enabled: boolean): Promise<ManagerPlugin[]>
  uninstall(id: string): Promise<ManagerPlugin[]>
  pickInstall(): Promise<ManagerPlugin[]>
  versions(): Promise<ManagerVersions>
  pluginLog(id: string): Promise<string>
  openDataDir(): Promise<unknown>
  openLogsDir(): Promise<unknown>
  copyText(text: string): Promise<unknown>
  getPluginSettings(id: string): Promise<ManagerPluginSettings>
  updatePluginSettings(id: string, patch: Record<string, unknown>): Promise<ManagerPluginSettings>
  runPluginSettingAction(id: string, actionId: string, input?: string): Promise<string | void>
  paths(): ManagerPaths
  close(): void
  storeCatalog?(options?: { customMirrors?: string[] }): Promise<ManagerStoreCatalog>
  storePrepareInstall?(request: ManagerStoreInstallRequest): Promise<ManagerStoreInstallPreview>
  storeCommitInstall?(request: ManagerStoreCommitRequest): Promise<ManagerPlugin[]>
  storeRollback?(id: string): Promise<ManagerPlugin[]>
  storeOpenReport?(request: ManagerStoreReportRequest): Promise<string>
  storeOpenExternal?(url: string): Promise<boolean>
  getMirrors?(): Promise<ManagerMirrorsConfig>
  saveMirrors?(config: Partial<ManagerMirrorsConfig>): Promise<ManagerMirrorsConfig>
  checkUpdate?(options?: { force?: boolean; customMirrors?: string[] }): Promise<ManagerUpdateCheckResult>
  getUpdateInstallState?(): Promise<ManagerUpdateInstallState>
  dismissUpdateRollback?(): Promise<boolean>
  installUpdate?(options?: {
    refresh?: boolean
    customRegistryMirrors?: string[]
    customGithubMirrors?: string[]
  }): Promise<ManagerUpdateInstallResult>
  cancelUpdate?(): Promise<boolean>
  restartClient?(): Promise<ManagerRestartResult>
  onUpdateProgress?(listener: (progress: ManagerUpdateProgress) => void): () => void
}

export interface ManagerController {
  refresh(): void
  destroy(): void
}

export type ManagerTab = 'installed' | 'store' | 'settings' | 'about'
