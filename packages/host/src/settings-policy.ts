// Pure settings-path schema helpers for the host. Kept free of Electron imports
// so prototype-pollution defenses can be unit-tested directly.

export interface SettingsSchemaLike {
  version?: number
  sourceStorageKey?: string
  groups: Array<{
    id: string
    label: string
    sections: Array<{
      title?: string
      description?: string
      fields?: Array<Record<string, unknown>>
      actions?: Array<Record<string, unknown>>
    }>
  }>
  [key: string]: unknown
}

export const DANGEROUS_SETTING_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'prototype',
  'constructor'
])

export function isDangerousSettingKey(key: string): boolean {
  return DANGEROUS_SETTING_KEYS.has(key)
}

export function splitSettingPath(path: unknown): string[] | undefined {
  if (typeof path !== 'string') return undefined
  const parts = path.split('.').filter((part) => part.length > 0)
  if (parts.length === 0) return undefined
  if (parts.some((part) => isDangerousSettingKey(part))) return undefined
  return parts
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function cloneJson<T>(value: T): T {
  if (value === undefined) return value
  return JSON.parse(JSON.stringify(value)) as T
}

export function defineDataProperty(
  target: Record<string, unknown>,
  key: string,
  value: unknown
): void {
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  })
}

export function setByPath(target: Record<string, unknown>, path: string, value: unknown): boolean {
  const parts = splitSettingPath(path)
  if (!parts) return false
  let cursor = target
  for (let index = 0; index < parts.length - 1; index += 1) {
    const key = parts[index]!
    let next: unknown
    if (Object.prototype.hasOwnProperty.call(cursor, key)) {
      next = cursor[key]
    }
    if (!isPlainObject(next)) {
      next = {}
      defineDataProperty(cursor, key, next)
    }
    cursor = next as Record<string, unknown>
  }
  defineDataProperty(cursor, parts[parts.length - 1]!, cloneJson(value))
  return true
}

export function getByPath(source: Record<string, unknown>, path: string): unknown {
  const parts = splitSettingPath(path)
  if (!parts) return undefined
  let cursor: unknown = source
  for (const part of parts) {
    if (!isPlainObject(cursor) || !Object.prototype.hasOwnProperty.call(cursor, part)) {
      return undefined
    }
    cursor = cursor[part]
  }
  return cursor
}

export function hasByPath(source: Record<string, unknown>, path: string): boolean {
  const parts = splitSettingPath(path)
  if (!parts) return false
  let cursor: unknown = source
  for (const part of parts) {
    if (!isPlainObject(cursor) || !Object.prototype.hasOwnProperty.call(cursor, part)) {
      return false
    }
    cursor = cursor[part]
  }
  return true
}

function isSafeField(field: Record<string, unknown>, log?: (message: string) => void): boolean {
  if (field.type === 'info') return true
  const rawKey = typeof field.key === 'string' ? field.key.trim() : ''
  if (!rawKey) return false
  const parts = splitSettingPath(rawKey)
  if (!parts) {
    log?.(`已忽略非法设置字段 key：${rawKey.slice(0, 120)}`)
    return false
  }
  return true
}

export function normalizeSettingsSchema(
  input: unknown,
  log?: (message: string) => void
): SettingsSchemaLike | undefined {
  if (!isPlainObject(input) || !Array.isArray(input.groups)) return undefined
  const groups: SettingsSchemaLike['groups'] = []
  for (const rawGroup of input.groups) {
    if (!isPlainObject(rawGroup)) continue
    const id = typeof rawGroup.id === 'string' ? rawGroup.id.trim() : ''
    const label = typeof rawGroup.label === 'string' ? rawGroup.label.trim() : ''
    if (!id || !label || !Array.isArray(rawGroup.sections)) continue
    const sections: SettingsSchemaLike['groups'][number]['sections'] = []
    for (const rawSection of rawGroup.sections) {
      if (!isPlainObject(rawSection)) continue
      const section: SettingsSchemaLike['groups'][number]['sections'][number] = {
        ...cloneJson(rawSection),
        fields: Array.isArray(rawSection.fields)
          ? rawSection.fields.filter(
              (item): item is Record<string, unknown> => isPlainObject(item) && isSafeField(item, log)
            )
          : [],
        actions: Array.isArray(rawSection.actions)
          ? rawSection.actions.filter((item): item is Record<string, unknown> => isPlainObject(item))
          : []
      }
      sections.push(section)
    }
    groups.push({ id, label, sections })
  }
  if (groups.length === 0) return undefined
  return {
    ...cloneJson(input),
    version: 1,
    ...(typeof input.sourceStorageKey === 'string' && input.sourceStorageKey.trim()
      ? { sourceStorageKey: input.sourceStorageKey.trim() }
      : {}),
    groups
  }
}

export function collectSettingBindings(
  schema: SettingsSchemaLike,
  log?: (message: string) => void
): {
  defaults: Record<string, unknown>
  roots: string[]
  paths: Array<{ path: string; defaultValue?: unknown }>
} {
  const defaults: Record<string, unknown> = {}
  const roots = new Set<string>()
  const paths: Array<{ path: string; defaultValue?: unknown }> = []
  for (const group of schema.groups) {
    for (const section of group.sections) {
      for (const field of section.fields || []) {
        if (!field || field.type === 'info') continue
        const rawKey = typeof field.key === 'string' ? field.key.trim() : ''
        if (!rawKey) continue
        const parts = splitSettingPath(rawKey)
        if (!parts) {
          log?.(`已忽略非法设置字段 key：${rawKey.slice(0, 120)}`)
          continue
        }
        const key = parts.join('.')
        roots.add(parts[0]!)
        paths.push({ path: key, defaultValue: field.default })
        if (Object.prototype.hasOwnProperty.call(field, 'default')) {
          setByPath(defaults, key, field.default)
        }
      }
    }
  }
  return { defaults, roots: [...roots], paths }
}

export function mergeSettingValues(defaults: unknown, stored: unknown): unknown {
  if (stored === undefined) return cloneJson(defaults)
  if (Array.isArray(defaults)) return Array.isArray(stored) ? cloneJson(stored) : cloneJson(defaults)
  if (isPlainObject(defaults)) {
    if (!isPlainObject(stored)) return cloneJson(defaults)
    const result: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(defaults)) {
      if (isDangerousSettingKey(key)) continue
      defineDataProperty(
        result,
        key,
        Object.prototype.hasOwnProperty.call(stored, key)
          ? mergeSettingValues(value, stored[key])
          : cloneJson(value)
      )
    }
    for (const [key, value] of Object.entries(stored)) {
      if (isDangerousSettingKey(key)) continue
      if (!Object.prototype.hasOwnProperty.call(result, key)) {
        defineDataProperty(result, key, cloneJson(value))
      }
    }
    return result
  }
  return cloneJson(stored)
}
