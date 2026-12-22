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
}

export interface ManagerController {
  refresh(): void
  destroy(): void
}

export type ManagerTab = 'installed' | 'store' | 'settings' | 'about'
