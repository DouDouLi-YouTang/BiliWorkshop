import type { ManagerSettingField } from '../settings-types'

const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor'])

function splitSettingPath(path: unknown): string[] | undefined {
  if (typeof path !== 'string') return undefined
  const parts = path.split('.').filter((part) => part.length > 0)
  if (parts.length === 0) return undefined
  if (parts.some((part) => DANGEROUS_KEYS.has(part))) return undefined
  return parts
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function defineDataProperty(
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

export function getSettingValue(values: Record<string, unknown>, path: string): unknown {
  const parts = splitSettingPath(path)
  if (!parts) return undefined
  let cursor: unknown = values
  for (const part of parts) {
    if (!isPlainObject(cursor) || !Object.prototype.hasOwnProperty.call(cursor, part)) {
      return undefined
    }
    cursor = cursor[part]
  }
  return cursor
}

export function setSettingValue(
  values: Record<string, unknown>,
  path: string,
  value: unknown
): Record<string, unknown> {
  const next = JSON.parse(JSON.stringify(values || {})) as Record<string, unknown>
  const parts = splitSettingPath(path)
  if (!parts) return next
  let cursor = next
  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index]!
    let current: unknown
    if (Object.prototype.hasOwnProperty.call(cursor, part)) {
      current = cursor[part]
    }
    if (!isPlainObject(current)) {
      current = {}
      defineDataProperty(cursor, part, current)
    }
    cursor = current as Record<string, unknown>
  }
  defineDataProperty(cursor, parts[parts.length - 1]!, value)
  return next
}

export function settingRootKey(path: string): string {
  const parts = splitSettingPath(path)
  return parts ? parts[0]! : ''
}

export function isSettingDisabled(
  field: Pick<ManagerSettingField, 'disabledWhen'>,
  values: Record<string, unknown>
): boolean {
  const rule = field.disabledWhen
  if (!rule) return false
  const current = getSettingValue(values, rule.key)
  if (rule.truthy !== undefined) return rule.truthy ? !current : Boolean(current)
  if (Object.prototype.hasOwnProperty.call(rule, 'equals')) {
    return JSON.stringify(current) === JSON.stringify(rule.equals)
  }
  return false
}

export function formatSavedSeconds(seconds: number): string {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  if (hours > 0) return `${hours} 小时 ${minutes} 分`
  if (minutes > 0) return `${minutes} 分 ${rest} 秒`
  return `${rest} 秒`
}
