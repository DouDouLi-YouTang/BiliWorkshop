import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clipboard, contextBridge, ipcRenderer, webFrame } from 'electron'
import {
  mountHostUi,
  type HostUiController,
  type HostUiDialogAction,
  type HostUiDialogHandle,
  type HostUiDialogOptions,
  type HostUiDialogPosition,
  type HostUiNode,
  type HostUiNodeChild,
  type HostUiNotifyAction,
  type HostUiNotifyOptions,
  type HostUiNotifyPlacement,
  type HostUiNotifyType,
  type HostUiToastOptions,
  type ManagerPluginSettings,
  type ManagerSettingsSchema
} from '@biliworkshop/manager'
import { installEmbeddedManager } from './embedded-manager'
import { resolvePluginEntry } from './path-policy'
import {
  buildPlayerExecCode,
  createPlayerEventHub,
  isPlayerEventName,
  PLAYER_BRIDGE_INSTALL_CODE
} from './player-policy'

const HOST_VERSION: string =
  typeof __BILIWORKSHOP_VERSION__ === 'string' ? __BILIWORKSHOP_VERSION__ : '0.0.0'
const APP_NAME = 'BiliWorkshop'
const WORLD_BASE = 1001
const MANAGER_WORLD = 2000

interface PermissionSet {
  dom: boolean
  player: boolean
  storage: boolean
  ui: boolean
  clipboard: boolean
  network: string[]
  antd?: boolean
}

interface PluginInfo {
  id: string
  name: string
  version: string
  description?: string
  author?: { name?: string; homepage?: string } | string
  license?: string
  entry: string
  pages: string[]
  permissions: PermissionSet
  dir: string
  source: 'dev' | 'installed'
  enabled: boolean
  rev?: string
  settings?: ManagerSettingsSchema
}

type SettingsListener = (values: Record<string, unknown>) => void
type SettingActionHandler = (input?: string) => unknown | Promise<unknown>

interface PluginLifecycle {
  disposed: boolean
  hasDisposeHandler: boolean
  disposeCallbacks: Array<() => void>
  cleanups: Array<() => void>
}

const settingsListeners = new Map<string, Set<SettingsListener>>()
const settingsActions = new Map<string, Map<string, SettingActionHandler>>()

function cloneValue<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return value
  }
}

ipcRenderer.on(
  'biliworkshop:settings:changed',
  (_event, payload: { pluginId?: unknown; values?: unknown }) => {
    const pluginId = typeof payload?.pluginId === 'string' ? payload.pluginId : ''
    if (!pluginId || !payload?.values || typeof payload.values !== 'object') return
    const listeners = settingsListeners.get(pluginId)
    if (!listeners) return
    for (const listener of [...listeners]) {
      try {
        listener(cloneValue(payload.values as Record<string, unknown>))
      } catch (error) {
        log(`settings listener error for ${pluginId}: ${(error as Error)?.message ?? String(error)}`)
      }
    }
  }
)

function appDataDir(): string {
  const appData = process.env.APPDATA
  if (appData) return path.join(appData, APP_NAME)
  return path.join(os.homedir(), '.biliworkshop')
}

const dataDir = appDataDir()
const logsDir = path.join(dataDir, 'logs')

function ensureLogs(): void {
  try {
    fs.mkdirSync(logsDir, { recursive: true })
  } catch {
    // Ignore.
  }
}

function pageName(): string | undefined {
  const name = (location.pathname.split('/').pop() || '').toLowerCase()
  if (name === 'index.html' || name === 'index') return 'index.html'
  if (name === 'player.html' || name === 'player') return 'player.html'
  return undefined
}

function log(message: string): void {
  try {
    ensureLogs()
    const href = typeof location !== 'undefined' ? location.href : '?'
    fs.appendFileSync(path.join(logsDir, 'preload.log'), `[${new Date().toISOString()}] ${href} ${message}\n`)
  } catch {
    // Never break the client.
  }
}

function clientVersion(): string | undefined {
  const appData = process.env.APPDATA
  if (!appData) return undefined
  for (const name of ['bilibili', 'BiliBili']) {
    try {
      const value = fs.readFileSync(path.join(appData, name, 'resource', '.version'), 'utf8').trim()
      if (value) return value
    } catch {
      // Try next.
    }
  }
  return undefined
}

function runMain<T>(code: string): Promise<T> {
  return webFrame.executeJavaScript(code) as Promise<T>
}

function playerExec<T>(body: string): Promise<T> {
  return runMain<T>(buildPlayerExecCode(body))
}

const playerEvents = createPlayerEventHub({
  exec: <T>(body: string) => playerExec<T>(body),
  installBridge: () => runMain<boolean>(PLAYER_BRIDGE_INSTALL_CODE),
  log: (message) => log(`player event hub ${message}`)
})

async function waitForPlayer(timeoutMs = 6000, requireBridge = false): Promise<boolean> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const ready = await playerExec<boolean>(
        requireBridge ? 'return !!(p)' : 'return !!(p||v)'
      )
      if (ready === true) return true
    } catch {
      // Retry.
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return false
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.stack || error.message
  return String(error)
}

function cloneDialogAction(raw: unknown): HostUiDialogAction | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const id =
    typeof item.id === 'string' ? item.id : item.id === undefined || item.id === null ? '' : String(item.id)
  if (!id) return null
  const label =
    typeof item.label === 'string'
      ? item.label
      : item.label === undefined || item.label === null
        ? ''
        : String(item.label)
  const action: HostUiDialogAction = { id, label }
  if (typeof item.type === 'string') action.type = item.type as HostUiDialogAction['type']
  if (item.danger === true) action.danger = true
  if (item.disabled === true) action.disabled = true
  if (item.loading === true) action.loading = true
  if (typeof item.icon === 'string' && item.icon) action.icon = item.icon
  if (typeof item.title === 'string' && item.title) action.title = item.title
  return action
}

function cloneDialogActions(raw: unknown): HostUiDialogAction[] {
  if (!Array.isArray(raw)) return []
  const result: HostUiDialogAction[] = []
  for (const item of raw) {
    const next = cloneDialogAction(item)
    if (next) result.push(next)
  }
  return result
}

function cloneDialogPosition(raw: unknown): HostUiDialogPosition | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const item = raw as Record<string, unknown>
  const result: HostUiDialogPosition = {}
  for (const key of ['left', 'top', 'right', 'bottom'] as const) {
    const value = item[key]
    if (typeof value === 'number' && Number.isFinite(value)) result[key] = value
  }
  return Object.keys(result).length > 0 ? result : undefined
}

function wrapPluginCallback(
  pluginId: string,
  name: string,
  value: unknown
): ((...args: unknown[]) => void) | undefined {
  if (typeof value !== 'function') return undefined
  const fn = value as (...args: unknown[]) => unknown
  return (...args: unknown[]) => {
    try {
      const result = Reflect.apply(fn, undefined, args)
      if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
        Promise.resolve(result).catch((error) => {
          log(`plugin ${pluginId} ui ${name} callback error: ${describeError(error)}`)
        })
      }
    } catch (error) {
      log(`plugin ${pluginId} ui ${name} callback error: ${describeError(error)}`)
    }
  }
}

/** Same safety/logging as wrapPluginCallback, but preserves synchronous return values (e.g. tooltip formatter). */
function wrapPluginValueCallback(
  pluginId: string,
  name: string,
  value: unknown
): ((...args: unknown[]) => unknown) | undefined {
  if (typeof value !== 'function') return undefined
  const fn = value as (...args: unknown[]) => unknown
  return (...args: unknown[]) => {
    try {
      const result = Reflect.apply(fn, undefined, args)
      if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
        Promise.resolve(result).catch((error) => {
          log(`plugin ${pluginId} ui ${name} callback error: ${describeError(error)}`)
        })
      }
      return result
    } catch (error) {
      log(`plugin ${pluginId} ui ${name} callback error: ${describeError(error)}`)
      return undefined
    }
  }
}

const CONTENT_MAX_DEPTH = 64
const CONTENT_MAX_NODES = 2000

interface ContentSanitizeContext {
  pluginId: string
  nodes: number
  warnedDepth: boolean
  warnedNodes: boolean
  seen: WeakSet<object>
}

function createContentContext(pluginId: string): ContentSanitizeContext {
  return {
    pluginId,
    nodes: 0,
    warnedDepth: false,
    warnedNodes: false,
    seen: new WeakSet<object>()
  }
}

function sanitizeContentNestedValue(
  value: unknown,
  ctx: ContentSanitizeContext,
  depth: number
): unknown {
  if (value === null || value === undefined) return value
  const type = typeof value
  if (type === 'string' || type === 'number' || type === 'boolean') return value
  if (type === 'function') {
    return wrapPluginValueCallback(ctx.pluginId, 'content.fn', value)
  }
  if (type !== 'object') return undefined
  if (depth > CONTENT_MAX_DEPTH) {
    if (!ctx.warnedDepth) {
      ctx.warnedDepth = true
      log(`plugin ${ctx.pluginId} ui content exceeds max depth ${CONTENT_MAX_DEPTH}; truncated`)
    }
    return undefined
  }
  const obj = value as object
  if (ctx.seen.has(obj)) return undefined
  ctx.seen.add(obj)
  try {
    if (Array.isArray(obj)) {
      const out: unknown[] = []
      for (const item of obj) {
        out.push(sanitizeContentNestedValue(item, ctx, depth + 1))
      }
      return out
    }
    const proto = Object.getPrototypeOf(obj)
    if (proto !== Object.prototype && proto !== null) return obj
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(obj as Record<string, unknown>)) {
      const item = (obj as Record<string, unknown>)[key]
      if (typeof item === 'function') {
        out[key] = /^on/i.test(key)
          ? wrapPluginCallback(ctx.pluginId, `content.${key}`, item)
          : wrapPluginValueCallback(ctx.pluginId, `content.${key}`, item)
      } else {
        const sanitized = sanitizeContentNestedValue(item, ctx, depth + 1)
        if (sanitized !== undefined) out[key] = sanitized
      }
    }
    return out
  } finally {
    ctx.seen.delete(obj)
  }
}

function sanitizeContentProps(
  raw: Record<string, unknown>,
  ctx: ContentSanitizeContext,
  depth: number
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(raw)) {
    const value = raw[key]
    if (typeof value === 'function') {
      out[key] = /^on/i.test(key)
        ? wrapPluginCallback(ctx.pluginId, `content.${key}`, value)
        : wrapPluginValueCallback(ctx.pluginId, `content.${key}`, value)
      continue
    }
    const sanitized = sanitizeContentNestedValue(value, ctx, depth + 1)
    if (sanitized !== undefined) out[key] = sanitized
  }
  return out
}

function sanitizeHostUiNode(
  raw: Record<string, unknown>,
  ctx: ContentSanitizeContext,
  depth: number
): HostUiNode | undefined {
  if (depth > CONTENT_MAX_DEPTH) {
    if (!ctx.warnedDepth) {
      ctx.warnedDepth = true
      log(`plugin ${ctx.pluginId} ui content exceeds max depth ${CONTENT_MAX_DEPTH}; truncated`)
    }
    return undefined
  }
  if (ctx.nodes >= CONTENT_MAX_NODES) {
    if (!ctx.warnedNodes) {
      ctx.warnedNodes = true
      log(`plugin ${ctx.pluginId} ui content exceeds max nodes ${CONTENT_MAX_NODES}; truncated`)
    }
    return undefined
  }
  const type = raw.type
  if (typeof type !== 'string' || !type) return undefined
  ctx.nodes += 1
  const node: HostUiNode = { type }
  const rawKey = raw.key
  if (typeof rawKey === 'string' || (typeof rawKey === 'number' && Number.isFinite(rawKey))) {
    node.key = rawKey
  }
  const rawProps = raw.props
  if (rawProps && typeof rawProps === 'object' && !Array.isArray(rawProps)) {
    const props = sanitizeContentProps(rawProps as Record<string, unknown>, ctx, depth)
    if (Object.keys(props).length > 0) node.props = props
  }
  if (Object.prototype.hasOwnProperty.call(raw, 'children') && raw.children !== undefined) {
    node.children = sanitizeHostUiNodeChild(raw.children, ctx, depth + 1)
  }
  return node
}

function sanitizeHostUiNodeChild(
  raw: unknown,
  ctx: ContentSanitizeContext,
  depth: number
): HostUiNodeChild | HostUiNodeChild[] {
  if (raw === null || raw === undefined) return raw
  if (depth > CONTENT_MAX_DEPTH) {
    if (!ctx.warnedDepth) {
      ctx.warnedDepth = true
      log(`plugin ${ctx.pluginId} ui content exceeds max depth ${CONTENT_MAX_DEPTH}; truncated`)
    }
    return undefined
  }
  const type = typeof raw
  if (type === 'string' || type === 'number' || type === 'boolean') {
    return raw as HostUiNodeChild
  }
  if (Array.isArray(raw)) {
    const out: HostUiNodeChild[] = []
    for (const item of raw) {
      if (ctx.nodes >= CONTENT_MAX_NODES) {
        if (!ctx.warnedNodes) {
          ctx.warnedNodes = true
          log(`plugin ${ctx.pluginId} ui content exceeds max nodes ${CONTENT_MAX_NODES}; truncated`)
        }
        break
      }
      const child = sanitizeHostUiNodeChild(item, ctx, depth + 1)
      if (Array.isArray(child)) out.push(...child)
      else if (child !== undefined) out.push(child)
    }
    return out
  }
  if (type === 'object') {
    const node = sanitizeHostUiNode(raw as Record<string, unknown>, ctx, depth)
    return node === undefined ? undefined : node
  }
  return undefined
}

function sanitizeHostUiContent(
  raw: unknown,
  pluginId: string
): HostUiNode | HostUiNode[] | undefined {
  if (raw === null || raw === undefined) return undefined
  const ctx = createContentContext(pluginId)
  const result = sanitizeHostUiNodeChild(raw, ctx, 0)
  if (result === null || result === undefined) return undefined
  if (Array.isArray(result)) {
    return result.filter(
      (item): item is HostUiNode =>
        Boolean(item) &&
        typeof item === 'object' &&
        !Array.isArray(item) &&
        typeof (item as HostUiNode).type === 'string'
    )
  }
  if (typeof result === 'object') return result as HostUiNode
  return undefined
}

function sanitizeDialogFields(
  input: Record<string, unknown>,
  pluginId: string
): HostUiDialogOptions {
  const next: HostUiDialogOptions = {}
  if (typeof input.id === 'string' && input.id.trim()) next.id = input.id.trim()
  if (input.variant === 'panel' || input.variant === 'dialog') next.variant = input.variant
  if (typeof input.title === 'string') next.title = input.title
  if (typeof input.subtitle === 'string') next.subtitle = input.subtitle
  if (typeof input.icon === 'string') next.icon = input.icon
  if (typeof input.width === 'number' && Number.isFinite(input.width) && input.width > 0) {
    next.width = input.width
  }
  if (typeof input.mask === 'boolean') next.mask = input.mask
  if (typeof input.maskClosable === 'boolean') next.maskClosable = input.maskClosable
  if (typeof input.closable === 'boolean') next.closable = input.closable
  if (typeof input.draggable === 'boolean') next.draggable = input.draggable
  if (typeof input.keyboard === 'boolean') next.keyboard = input.keyboard
  if (typeof input.scrollLock === 'boolean') next.scrollLock = input.scrollLock
  if (typeof input.centered === 'boolean') next.centered = input.centered
  if (
    input.footerAlign === 'start' ||
    input.footerAlign === 'center' ||
    input.footerAlign === 'end' ||
    input.footerAlign === 'between'
  ) {
    next.footerAlign = input.footerAlign
  }
  if (Array.isArray(input.actions)) next.actions = cloneDialogActions(input.actions)
  if (Array.isArray(input.headerActions)) {
    next.headerActions = cloneDialogActions(input.headerActions)
  }
  const position = cloneDialogPosition(input.position)
  if (position) next.position = position
  if (typeof input.storageKey === 'string' && input.storageKey) next.storageKey = input.storageKey
  if (typeof input.zIndex === 'number' && Number.isFinite(input.zIndex)) {
    next.zIndex = input.zIndex
  }
  if (Object.prototype.hasOwnProperty.call(input, 'content')) {
    next.content = sanitizeHostUiContent(input.content, pluginId)
  }
  const onReady = wrapPluginCallback(pluginId, 'onReady', input.onReady)
  if (onReady) next.onReady = onReady as () => void
  const onAction = wrapPluginCallback(pluginId, 'onAction', input.onAction)
  if (onAction) next.onAction = onAction as (actionId: string) => void
  const onClose = wrapPluginCallback(pluginId, 'onClose', input.onClose)
  if (onClose) next.onClose = onClose as () => void
  const onOpenChange = wrapPluginCallback(pluginId, 'onOpenChange', input.onOpenChange)
  if (onOpenChange) next.onOpenChange = onOpenChange as (open: boolean) => void
  return next
}

function sanitizeDialogOptions(raw: unknown, pluginId: string): HostUiDialogOptions {
  if (!raw || typeof raw !== 'object') {
    throw new Error('bili.ui.dialog 需要传入 options 对象')
  }
  return sanitizeDialogFields(raw as Record<string, unknown>, pluginId)
}

function sanitizeDialogPatch(raw: unknown, pluginId: string): Partial<HostUiDialogOptions> {
  if (!raw || typeof raw !== 'object') return {}
  return sanitizeDialogFields(raw as Record<string, unknown>, pluginId)
}

const NOTIFY_TYPES = new Set<HostUiNotifyType>(['info', 'success', 'warning', 'error'])
const NOTIFY_PLACEMENTS = new Set<HostUiNotifyPlacement>([
  'top',
  'topLeft',
  'topRight',
  'bottom',
  'bottomLeft',
  'bottomRight'
])

function sanitizeNotifyAction(raw: unknown): HostUiNotifyAction | null {
  const action = cloneDialogAction(raw)
  if (!action) return null
  const next: HostUiNotifyAction = { id: action.id, label: action.label }
  if (action.type) next.type = action.type
  if (action.danger) next.danger = true
  if (action.icon) next.icon = action.icon
  if (action.title) next.title = action.title
  return next
}

function sanitizeNotifyOptions(raw: unknown, pluginId: string): HostUiNotifyOptions {
  if (!raw || typeof raw !== 'object') return {}
  const input = raw as Record<string, unknown>
  const next: HostUiNotifyOptions = {}
  if (typeof input.id === 'string' && input.id.trim()) next.id = input.id.trim()
  if (typeof input.title === 'string') next.title = input.title
  if (typeof input.description === 'string') next.description = input.description
  if (typeof input.icon === 'string' && input.icon) next.icon = input.icon
  if (typeof input.type === 'string' && NOTIFY_TYPES.has(input.type as HostUiNotifyType)) {
    next.type = input.type as HostUiNotifyType
  }
  if (
    typeof input.placement === 'string' &&
    NOTIFY_PLACEMENTS.has(input.placement as HostUiNotifyPlacement)
  ) {
    next.placement = input.placement as HostUiNotifyPlacement
  }
  if (typeof input.duration === 'number' && Number.isFinite(input.duration) && input.duration >= 0) {
    next.duration = input.duration
  }
  if (typeof input.showProgress === 'boolean') next.showProgress = input.showProgress
  if (typeof input.pauseOnHover === 'boolean') next.pauseOnHover = input.pauseOnHover
  if (typeof input.closable === 'boolean') next.closable = input.closable
  if (Array.isArray(input.actions)) {
    const actions: HostUiNotifyAction[] = []
    for (const item of input.actions) {
      const action = sanitizeNotifyAction(item)
      if (action) actions.push(action)
    }
    if (actions.length > 0) next.actions = actions
  }
  const onAction = wrapPluginCallback(pluginId, 'notify.onAction', input.onAction)
  if (onAction) next.onAction = onAction as (actionId: string) => void
  const onClose = wrapPluginCallback(pluginId, 'notify.onClose', input.onClose)
  if (onClose) next.onClose = onClose as () => void
  return next
}

function sanitizeToastOptions(raw: unknown, pluginId: string): HostUiToastOptions {
  if (!raw || typeof raw !== 'object') return {}
  const input = raw as Record<string, unknown>
  const next: HostUiToastOptions = {}
  if (typeof input.duration === 'number' && Number.isFinite(input.duration)) {
    next.duration = input.duration
  }
  const rawAction = input.action
  if (rawAction && typeof rawAction === 'object') {
    const item = rawAction as Record<string, unknown>
    if (typeof item.onClick === 'function') {
      const onClick = wrapPluginCallback(pluginId, 'toast.action.onClick', item.onClick)
      const label =
        typeof item.label === 'string'
          ? item.label
          : item.label === undefined || item.label === null
            ? '操作'
            : String(item.label)
      if (onClick) next.action = { label: label || '操作', onClick: onClick as () => void }
    }
  }
  return next
}

function createApi(plugin: PluginInfo, lifecycle: PluginLifecycle): Record<string, any> {
  const permissions = plugin.permissions || ({} as PermissionSet)
  const api: Record<string, any> = {
    host: {
      version: HOST_VERSION,
      clientVersion: clientVersion(),
      plugin: { id: plugin.id, name: plugin.name, version: plugin.version },
      log: (message: unknown): void => {
        ipcRenderer.send('biliworkshop:log', {
          pluginId: plugin.id,
          message: typeof message === 'string' ? message : JSON.stringify(message)
        })
      },
      onDispose: (callback: () => void): (() => void) => {
        if (typeof callback !== 'function') return () => {}
        lifecycle.hasDisposeHandler = true
        lifecycle.disposeCallbacks.push(callback)
        return () => {
          const index = lifecycle.disposeCallbacks.indexOf(callback)
          if (index >= 0) lifecycle.disposeCallbacks.splice(index, 1)
        }
      }
    }
  }

  if (permissions.player) {
    const player = {
      getManifest: async (): Promise<unknown> => {
        await waitForPlayer(6000, true)
        return playerExec('return p&&typeof p.getManifest==="function"?p.getManifest():null')
      },
      getCurrentTime: async (): Promise<number | null> => {
        await waitForPlayer(3000)
        return playerExec(
          'if(v)return v.currentTime;if(p&&typeof p.getCurrentTime==="function")return p.getCurrentTime();return null'
        )
      },
      getDuration: async (): Promise<number | null> => {
        await waitForPlayer(3000)
        return playerExec(
          'if(v&&v.duration>0)return v.duration;if(p&&typeof p.getDuration==="function")return p.getDuration();return null'
        )
      },
      seek: (seconds: number): Promise<boolean> =>
        playerExec(
          `if(v){v.currentTime=Number(${Number(seconds)});return true}if(p&&typeof p.seek==="function"){p.seek(Number(${Number(seconds)}));return true}return false`
        ),
      play: (): Promise<boolean> =>
        playerExec('if(v){v.play();return true}return false'),
      pause: (): Promise<boolean> =>
        playerExec('if(v){v.pause();return true}return false'),
      getRate: (): Promise<number | null> =>
        playerExec('if(v)return Number(v.playbackRate)||1;return null'),
      setRate: (rate: number): Promise<boolean> =>
        playerExec(
          `if(v){v.playbackRate=Number(${Number(rate)});return true}return false`
        ),
      getMuted: (): Promise<boolean | null> =>
        playerExec('if(v)return !!v.muted;return null'),
      setMuted: (muted: boolean): Promise<boolean> =>
        playerExec(
          `if(v){v.muted=${muted ? 'true' : 'false'};return true}return false`
        ),
      setVolume: (volume: number): Promise<boolean> =>
        playerExec(
          `if(v){v.volume=Math.max(0,Math.min(1,Number(${Number(volume)})));return true}return false`
        ),
      on: (event: string, callback: (payload?: unknown) => void): (() => void) => {
        const name = String(event)
        if (!isPlayerEventName(name)) return () => {}
        const unsubscribe = playerEvents.on(name, callback)
        lifecycle.cleanups.push(unsubscribe)
        let active = true
        return () => {
          if (!active) return
          active = false
          unsubscribe()
          const index = lifecycle.cleanups.indexOf(unsubscribe)
          if (index >= 0) lifecycle.cleanups.splice(index, 1)
        }
      }
    }
    api.player = player
  }

  if (permissions.dom) {
    let mountCounter = 0
    api.dom = {
      mount: (options?: { id?: string; parent?: string }): string => {
        const id =
          options?.id ||
          `bw-mount-${plugin.id.replace(/[^a-zA-Z0-9_-]/g, '-')}-${++mountCounter}`
        let host = document.getElementById(id)
        if (!host) {
          host = document.createElement('div')
          host.id = id
          const parent = options?.parent ? document.querySelector(options.parent) : null
          const target = parent || document.body || document.documentElement
          target.appendChild(host)
          const created = host
          lifecycle.cleanups.push(() => created.remove())
        }
        if (!host.shadowRoot) {
          try {
            host.attachShadow({ mode: 'open' })
          } catch {
            // Already attached.
          }
        }
        return id
      }
    }
  }

  if (permissions.ui) {
    let hostUi: HostUiController | null = null
    const notificationKeys = new Set<string>()

    const getHostUi = (): HostUiController => {
      if (hostUi) return hostUi
      const controller = mountHostUi({
        onError: (error, info) => {
          log(`host ui error (${info}): ${describeError(error)}`)
        }
      })
      hostUi = controller
      return controller
    }

    const safeHostCall = (label: string, fn: () => void): void => {
      try {
        fn()
      } catch (error) {
        log(`plugin ${plugin.id} ui.${label} error: ${describeError(error)}`)
      }
    }

    lifecycle.cleanups.push(() => {
      const controller = hostUi
      if (controller) {
        for (const key of [...notificationKeys]) {
          try {
            controller.closeNotify(key)
          } catch (error) {
            log(`plugin ${plugin.id} ui.notify cleanup error: ${describeError(error)}`)
          }
        }
      }
      notificationKeys.clear()
    })

    api.ui = {
      dialog: (rawOptions: unknown): Record<string, unknown> => {
        let options: HostUiDialogOptions
        try {
          options = sanitizeDialogOptions(rawOptions, plugin.id)
        } catch (error) {
          const detail = describeError(error)
          log(`plugin ${plugin.id} ui.dialog sanitize error: ${detail}`)
          throw new Error(`无法打开宿主对话框：${detail}`)
        }
        let hostHandle: HostUiDialogHandle
        try {
          hostHandle = getHostUi().openDialog(options)
        } catch (error) {
          const detail = describeError(error)
          log(`plugin ${plugin.id} ui.dialog open error: ${detail}`)
          throw new Error(`无法打开宿主对话框：${detail}`)
        }

        let destroyed = false
        const cleanup = (): void => {
          if (destroyed) return
          destroyed = true
          try {
            hostHandle.destroy()
          } catch (error) {
            log(`plugin ${plugin.id} ui.dialog destroy error: ${describeError(error)}`)
          }
        }
        lifecycle.cleanups.push(cleanup)
        const removeCleanup = (): void => {
          const index = lifecycle.cleanups.indexOf(cleanup)
          if (index >= 0) lifecycle.cleanups.splice(index, 1)
        }

        return {
          id: hostHandle.id,
          show: (): void => {
            if (destroyed) return
            safeHostCall('dialog.show', () => hostHandle.show())
          },
          hide: (): void => {
            if (destroyed) return
            safeHostCall('dialog.hide', () => hostHandle.hide())
          },
          close: (): void => {
            if (destroyed) return
            safeHostCall('dialog.close', () => hostHandle.close())
          },
          destroy: (): void => {
            cleanup()
            removeCleanup()
          },
          update: (patch: unknown): void => {
            if (destroyed) return
            let sanitized: Partial<HostUiDialogOptions>
            try {
              sanitized = sanitizeDialogPatch(patch, plugin.id)
            } catch (error) {
              log(`plugin ${plugin.id} ui.dialog.update sanitize error: ${describeError(error)}`)
              return
            }
            safeHostCall('dialog.update', () => hostHandle.update(sanitized))
          },
          setActions: (actions: unknown): void => {
            if (destroyed) return
            const sanitized = cloneDialogActions(actions)
            safeHostCall('dialog.setActions', () => hostHandle.setActions(sanitized))
          },
          setHeaderActions: (actions: unknown): void => {
            if (destroyed) return
            const sanitized = cloneDialogActions(actions)
            safeHostCall('dialog.setHeaderActions', () => hostHandle.setHeaderActions(sanitized))
          },
          setContent: (content: unknown): void => {
            if (destroyed) return
            let sanitized: HostUiNode | HostUiNode[] | undefined
            try {
              sanitized = sanitizeHostUiContent(content, plugin.id)
            } catch (error) {
              log(`plugin ${plugin.id} ui.dialog.setContent sanitize error: ${describeError(error)}`)
              return
            }
            safeHostCall('dialog.setContent', () => hostHandle.setContent(sanitized))
          }
        }
      },
      notify: (rawOptions: unknown): string => {
        const options = sanitizeNotifyOptions(rawOptions, plugin.id)
        let resolvedKey = ''
        const pluginOnClose = options.onClose
        options.onClose = () => {
          if (resolvedKey) notificationKeys.delete(resolvedKey)
          if (pluginOnClose) {
            try {
              pluginOnClose()
            } catch (error) {
              log(`plugin ${plugin.id} ui.notify.onClose error: ${describeError(error)}`)
            }
          }
        }
        try {
          const key = getHostUi().notify(options)
          resolvedKey = typeof key === 'string' ? key : ''
          if (resolvedKey) notificationKeys.add(resolvedKey)
          return resolvedKey
        } catch (error) {
          log(`plugin ${plugin.id} ui.notify error: ${describeError(error)}`)
          return ''
        }
      },
      closeNotify: (id: unknown): void => {
        const key = typeof id === 'string' ? id : id === undefined || id === null ? '' : String(id)
        if (!key) return
        notificationKeys.delete(key)
        if (!hostUi) return
        safeHostCall('notify.close', () => hostUi?.closeNotify(key))
      },
      toast: (message: unknown, options?: unknown): void => {
        const sanitized = sanitizeToastOptions(options, plugin.id)
        const text =
          typeof message === 'string'
            ? message
            : message === undefined || message === null
              ? ''
              : String(message)
        try {
          getHostUi().toast(text, sanitized)
        } catch (error) {
          log(`plugin ${plugin.id} ui.toast error: ${describeError(error)}`)
        }
      }
    }
  }

  if (permissions.storage) {
    api.storage = {
      get: (key: string, fallback?: unknown): Promise<unknown> =>
        ipcRenderer.invoke('biliworkshop:storage:get', { pluginId: plugin.id, key, fallback }),
      set: (key: string, value: unknown): Promise<boolean> =>
        ipcRenderer.invoke('biliworkshop:storage:set', { pluginId: plugin.id, key, value }),
      remove: (key: string): Promise<boolean> =>
        ipcRenderer.invoke('biliworkshop:storage:remove', { pluginId: plugin.id, key }),
      keys: (): Promise<string[]> =>
        ipcRenderer.invoke('biliworkshop:storage:keys', plugin.id)
    }
  }

  if (plugin.settings) {
    api.settings = {
      get: async (): Promise<Record<string, unknown>> => {
        const snapshot = (await ipcRenderer.invoke('biliworkshop:settings:get', {
          pluginId: plugin.id
        })) as ManagerPluginSettings
        return cloneValue(snapshot?.values || {})
      },
      update: async (patch: Record<string, unknown>): Promise<Record<string, unknown>> => {
        const snapshot = (await ipcRenderer.invoke('biliworkshop:settings:update', {
          pluginId: plugin.id,
          patch
        })) as ManagerPluginSettings
        return cloneValue(snapshot?.values || {})
      },
      onChange: (callback: SettingsListener): (() => void) => {
        let listeners = settingsListeners.get(plugin.id)
        if (!listeners) {
          listeners = new Set()
          settingsListeners.set(plugin.id, listeners)
        }
        listeners.add(callback)
        const remove = (): void => {
          listeners?.delete(callback)
          if (listeners && listeners.size === 0) settingsListeners.delete(plugin.id)
        }
        lifecycle.cleanups.push(remove)
        return remove
      },
      registerAction: (actionId: string, handler: SettingActionHandler): (() => void) => {
        const id = String(actionId || '').trim()
        if (!id || typeof handler !== 'function') return () => {}
        let actions = settingsActions.get(plugin.id)
        if (!actions) {
          actions = new Map()
          settingsActions.set(plugin.id, actions)
        }
        actions.set(id, handler)
        const remove = (): void => {
          if (actions?.get(id) === handler) actions.delete(id)
          if (actions && actions.size === 0) settingsActions.delete(plugin.id)
        }
        lifecycle.cleanups.push(remove)
        return remove
      }
    }
  }

  if (Array.isArray(permissions.network) && permissions.network.length > 0) {
    api.http = {
      fetch: async (
        url: string,
        init?: {
          method?: string
          headers?: Record<string, string>
          body?: string
          timeoutMs?: number
        }
      ): Promise<{
        ok: boolean
        status: number
        headers: Record<string, string | string[]>
        text: () => Promise<string>
        json: () => Promise<unknown>
        arrayBuffer: () => Promise<ArrayBuffer>
      }> => {
        const result = (await ipcRenderer.invoke('biliworkshop:http:fetch', {
          pluginId: plugin.id,
          url,
          init
        })) as {
          ok: boolean
          status: number
          headers: Record<string, string | string[]>
          body: string
          bodyBase64: string
        }
        return {
          ok: result.ok,
          status: result.status,
          headers: result.headers,
          text: async () => result.body,
          json: async () => JSON.parse(result.body),
          arrayBuffer: async () => {
            const binary = atob(result.bodyBase64)
            const bytes = new Uint8Array(binary.length)
            for (let index = 0; index < binary.length; index += 1) {
              bytes[index] = binary.charCodeAt(index)
            }
            return bytes.buffer
          }
        }
      }
    }
  }

  api.events = {
    on: (event: string, callback: (payload?: unknown) => void): (() => void) => {
      if (String(event) !== 'navigate') return () => {}
      let last = location.href
      const timer = setInterval(() => {
        if (location.href !== last) {
          last = location.href
          callback(last)
        }
      }, 500)
      lifecycle.cleanups.push(() => clearInterval(timer))
      return () => clearInterval(timer)
    }
  }

  if (permissions.clipboard) {
    api.clipboard = {
      writeText: async (text: unknown): Promise<boolean> => {
        clipboard.writeText(String(text ?? ''))
        return true
      }
    }
  }

  return api
}

let worldOffset = 0
let worldReloadRequested = false
// Isolated worlds cannot be destroyed, so a world id is only ever reused for the same
// plugin id: leftover code from an old copy of that plugin may still live in the world,
// and handing a fresh `bili` API to another plugin's leftover code would let it act
// under the new plugin's identity.
const pluginWorldIds = new Map<string, number>()

interface LoadedPlugin {
  plugin: PluginInfo
  worldId: number
  lifecycle: PluginLifecycle
}

const loadedPlugins = new Map<string, LoadedPlugin>()
let syncChain: Promise<void> = Promise.resolve()

function pluginRevKey(plugin: PluginInfo): string {
  return [plugin.version || '', plugin.rev || '', plugin.dir || ''].join('|')
}

function disposeLoadedPlugin(record: LoadedPlugin): boolean {
  const { lifecycle, plugin } = record
  if (lifecycle.disposed) return true
  lifecycle.disposed = true
  let ok = true
  for (const callback of [...lifecycle.disposeCallbacks].reverse()) {
    try {
      callback()
    } catch (error) {
      ok = false
      log(`plugin ${plugin.id} dispose error: ${(error as Error)?.message ?? String(error)}`)
    }
  }
  for (const cleanup of [...lifecycle.cleanups].reverse()) {
    try {
      cleanup()
    } catch (error) {
      ok = false
      log(`plugin ${plugin.id} cleanup error: ${(error as Error)?.message ?? String(error)}`)
    }
  }
  if (!lifecycle.hasDisposeHandler) {
    log(`plugin ${plugin.id} has no onDispose cleanup; page reload required`)
    return false
  }
  return ok
}

let uiRuntimeSource: string | null | undefined

function loadUiRuntimeSource(): string | null {
  if (uiRuntimeSource !== undefined) return uiRuntimeSource
  const candidates: string[] = []
  const addCandidate = (candidate: string): void => {
    if (!candidates.includes(candidate)) candidates.push(candidate)
  }
  addCandidate(path.join(__dirname, 'ui-runtime.js'))
  addCandidate(path.join(dataDir, 'preload', 'ui-runtime.js'))
  for (const candidate of candidates) {
    try {
      const code = fs.readFileSync(candidate, 'utf8')
      if (code) {
        uiRuntimeSource = code
        log(`ui runtime loaded from ${candidate} (${code.length} chars)`)
        return code
      }
    } catch {
      // Try next candidate.
    }
  }
  uiRuntimeSource = null
  log(`ui runtime missing (checked ${candidates.join(', ')})`)
  return null
}

function allocateWorldId(): number | null {
  if (worldOffset >= MANAGER_WORLD - WORLD_BASE) return null
  return WORLD_BASE + worldOffset++
}

function reloadForWorldReset(): void {
  if (worldReloadRequested) return
  worldReloadRequested = true
  log('isolated world ids exhausted; reloading page to reset')
  location.reload()
}

function releasePluginWorld(pluginId: string, worldId: number): void {
  if (pluginWorldIds.get(pluginId) === worldId) pluginWorldIds.delete(pluginId)
}

async function injectPlugin(plugin: PluginInfo): Promise<boolean> {
  const entry = resolvePluginEntry(plugin.dir, plugin.entry)
  if (!entry.ok) {
    log(`plugin ${plugin.id} entry rejected (${entry.reason}): ${String(plugin.entry)}`)
    return false
  }
  let code: string
  try {
    code = fs.readFileSync(entry.resolved, 'utf8')
  } catch (error) {
    log(`plugin ${plugin.id} entry read error: ${(error as Error)?.message ?? String(error)}`)
    return false
  }

  const lifecycle: PluginLifecycle = {
    disposed: false,
    hasDisposeHandler: false,
    disposeCallbacks: [],
    cleanups: []
  }
  const api = createApi(plugin, lifecycle)
  const reusedWorldId = pluginWorldIds.get(plugin.id)
  let worldId: number | undefined
  let exposed = false
  if (reusedWorldId !== undefined) {
    try {
      contextBridge.exposeInIsolatedWorld(reusedWorldId, 'bili', api)
      worldId = reusedWorldId
      exposed = true
    } catch (error) {
      log(
        `plugin ${plugin.id} re-expose in world ${reusedWorldId} failed; allocating a fresh world: ${(error as Error)?.message ?? String(error)}`
      )
      pluginWorldIds.delete(plugin.id)
    }
  }
  if (!exposed) {
    const freshWorldId = allocateWorldId()
    if (freshWorldId === null) {
      log(`no isolated world left for plugin ${plugin.id}`)
      reloadForWorldReset()
      return false
    }
    worldId = freshWorldId
    pluginWorldIds.set(plugin.id, worldId)
    try {
      contextBridge.exposeInIsolatedWorld(worldId, 'bili', api)
      exposed = true
    } catch (error) {
      log(`plugin ${plugin.id} expose error: ${(error as Error)?.message ?? String(error)}`)
      releasePluginWorld(plugin.id, worldId)
      return false
    }
  }
  if (worldId === undefined) return false
  loadedPlugins.set(plugin.id, { plugin, worldId, lifecycle })

  const wrapped = `(function(){try{\n${code}\n}catch(e){try{console.error('[BiliWorkshop] plugin ${plugin.id} error',e)}catch(_){}try{if(window.bili&&window.bili.host&&typeof window.bili.host.log==='function'){window.bili.host.log('plugin error: '+(e&&e.stack||e))}}catch(_){}}})();`

  if (plugin.permissions?.antd === true) {
    try {
      const present = await webFrame.executeJavaScriptInIsolatedWorld(worldId, [
        { code: 'Boolean(globalThis.__BILIWORKSHOP_UI__)' }
      ])
      if (present === true) {
        log(`ui runtime already present for ${plugin.id} world ${worldId}`)
      } else {
        const runtimeCode = loadUiRuntimeSource()
        if (runtimeCode) {
          await webFrame.executeJavaScriptInIsolatedWorld(worldId, [{ code: runtimeCode }])
          log(`runtime injected for ${plugin.id} world ${worldId}`)
        } else {
          log(`ui runtime unavailable for ${plugin.id} world ${worldId}; injecting plugin entry anyway`)
        }
      }
    } catch (error) {
      log(
        `ui runtime inject error for ${plugin.id} world ${worldId}: ${(error as Error)?.message ?? String(error)}`
      )
    }
  }

  try {
    await webFrame.executeJavaScriptInIsolatedWorld(worldId, [{ code: wrapped }])
    log(`plugin ${plugin.id} injected into world ${worldId} (v${plugin.version})`)
  } catch (error) {
    log(`plugin ${plugin.id} inject error: ${(error as Error)?.message ?? String(error)}`)
    loadedPlugins.delete(plugin.id)
    releasePluginWorld(plugin.id, worldId)
    return false
  }
  return true
}

async function syncPlugins(): Promise<void> {
  const page = pageName()
  if (!page) return
  let list: PluginInfo[]
  try {
    const raw = await ipcRenderer.invoke('biliworkshop:plugins:list')
    list = Array.isArray(raw) ? (raw as PluginInfo[]) : []
  } catch (error) {
    log(`load plugins error: ${(error as Error)?.message ?? String(error)}`)
    return
  }
  const desired = new Map<string, PluginInfo>()
  for (const plugin of list) {
    if (!plugin.enabled) continue
    if (!Array.isArray(plugin.pages) || !plugin.pages.includes(page)) continue
    desired.set(plugin.id, plugin)
  }

  const toInject: PluginInfo[] = []
  let needReload = false
  let changed = false

  for (const [id, record] of [...loadedPlugins.entries()]) {
    const next = desired.get(id)
    if (!next) {
      const clean = disposeLoadedPlugin(record)
      loadedPlugins.delete(id)
      changed = true
      log(`plugin ${id} removed (${clean ? 'disposed' : 'reload required'})`)
      if (!clean) needReload = true
      continue
    }
    if (pluginRevKey(next) !== pluginRevKey(record.plugin)) {
      const clean = disposeLoadedPlugin(record)
      loadedPlugins.delete(id)
      changed = true
      if (clean) {
        log(`plugin ${id} updated; re-injecting`)
        toInject.push(next)
      } else {
        log(`plugin ${id} updated; reload required`)
        needReload = true
      }
    }
  }
  for (const plugin of desired.values()) {
    if (loadedPlugins.has(plugin.id)) continue
    if (toInject.some((item) => item.id === plugin.id)) continue
    toInject.push(plugin)
  }

  if (needReload) {
    log('plugin changes require page reload; reloading page')
    location.reload()
    return
  }
  for (const plugin of toInject) {
    if (await injectPlugin(plugin)) changed = true
  }
  if (changed) {
    log(`plugins synced on ${page}: ${[...loadedPlugins.keys()].join(', ') || 'none'}`)
  }
}

function loadPlugins(): void {
  syncChain = syncChain
    .then(() => syncPlugins())
    .catch((error) => log(`sync plugins error: ${(error as Error)?.message ?? String(error)}`))
}

/* ------------------------------------------------------------------ */
/* Embedded plugin market (Vue 3 + Antdv Next, mounted in shadow root) */
/* ------------------------------------------------------------------ */

function whenDomReady(callback: () => void): void {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', callback, { once: true })
  } else {
    callback()
  }
}

ipcRenderer.on('biliworkshop:plugins:changed', (_event, payload: { reason?: unknown; pluginId?: unknown } | undefined) => {
  const reason = typeof payload?.reason === 'string' ? payload.reason : 'changed'
  const pluginId = typeof payload?.pluginId === 'string' ? `:${payload.pluginId}` : ''
  log(`plugins changed (${reason}${pluginId}); syncing`)
  loadPlugins()
})

log('preload start')
loadPlugins()
whenDomReady(() => {
  try {
    if (pageName() === 'index.html') {
      installEmbeddedManager({ dataDir, logsDir, log, settingActions: settingsActions })
    }
  } catch (error) {
    log(`manager install error: ${(error as Error)?.message ?? String(error)}`)
  }
})
