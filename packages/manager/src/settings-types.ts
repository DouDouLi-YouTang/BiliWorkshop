export interface ManagerSettingOption {
  label: string
  value: string | number
}

export interface ManagerSettingDisabledWhen {
  key: string
  equals?: unknown
  truthy?: boolean
}

export interface ManagerSettingFieldBase {
  key: string
  label: string
  description?: string
  placeholder?: string
  disabledWhen?: ManagerSettingDisabledWhen
}

export interface ManagerSettingBooleanField extends ManagerSettingFieldBase {
  type: 'boolean'
  default?: boolean
}

export interface ManagerSettingNumberField extends ManagerSettingFieldBase {
  type: 'number'
  default?: number
  min?: number
  max?: number
  step?: number
}

export interface ManagerSettingTextField extends ManagerSettingFieldBase {
  type: 'text' | 'password' | 'textarea'
  default?: string
}

export interface ManagerSettingSelectField extends ManagerSettingFieldBase {
  type: 'select'
  default?: string
  options: ManagerSettingOption[]
}

export interface ManagerSettingOptionsItem {
  key: string
  label: string
  description?: string
  color?: string
  options: ManagerSettingOption[]
}

export interface ManagerSettingOptionsField extends ManagerSettingFieldBase {
  type: 'options'
  default?: Record<string, string>
  items: ManagerSettingOptionsItem[]
}

export interface ManagerSettingTagsField extends ManagerSettingFieldBase {
  type: 'tags'
  default?: string[]
  pattern?: string
  patternMessage?: string
  addLabel?: string
}

export interface ManagerSettingMapField extends ManagerSettingFieldBase {
  type: 'map'
  default?: Record<string, string>
  keyLabel: string
  valueLabel: string
  keyPattern?: string
  keyPatternMessage?: string
  keyPlaceholder?: string
  valuePlaceholder?: string
}

export interface ManagerSettingRecordColumn {
  key: string
  label: string
  type: 'text' | 'number' | 'boolean' | 'select'
  width?: number
  placeholder?: string
  min?: number
  max?: number
  step?: number
  options?: ManagerSettingOption[]
}

export interface ManagerSettingRecordsField extends ManagerSettingFieldBase {
  type: 'records'
  default?: Array<Record<string, unknown>>
  columns: ManagerSettingRecordColumn[]
  defaultItem?: Record<string, unknown>
  addLabel?: string
  rowKey?: string
}

export interface ManagerSettingInfo {
  type: 'info'
  title?: string
  content: string
  tone?: 'info' | 'success' | 'warning' | 'error'
}

export type ManagerSettingField =
  | ManagerSettingBooleanField
  | ManagerSettingNumberField
  | ManagerSettingTextField
  | ManagerSettingSelectField
  | ManagerSettingOptionsField
  | ManagerSettingTagsField
  | ManagerSettingMapField
  | ManagerSettingRecordsField

export interface ManagerSettingActionInput {
  type?: 'text' | 'textarea'
  label?: string
  placeholder?: string
  defaultValue?: string
  required?: boolean
}

export interface ManagerSettingAction {
  id: string
  label: string
  description?: string
  variant?: 'default' | 'primary' | 'dashed' | 'text' | 'link'
  danger?: boolean
  confirm?: string
  input?: ManagerSettingActionInput
  autoRun?: boolean
  copyable?: boolean
}

export interface ManagerSettingSection {
  title?: string
  description?: string
  fields?: Array<ManagerSettingField | ManagerSettingInfo>
  actions?: ManagerSettingAction[]
}

export interface ManagerSettingGroup {
  id: string
  label: string
  sections: ManagerSettingSection[]
}

export interface ManagerSettingsSchema {
  version?: number
  sourceStorageKey?: string
  groups: ManagerSettingGroup[]
}

export interface ManagerPluginSettings {
  pluginId: string
  schema: ManagerSettingsSchema
  values: Record<string, unknown>
  availableActions: string[]
  enabled: boolean
}
