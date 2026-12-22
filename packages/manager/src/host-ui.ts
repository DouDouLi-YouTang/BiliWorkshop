import { createApp, h, reactive, type App, type ComponentPublicInstance } from 'vue'
import { Avatar, Button, Flex, Space } from 'antdv-next'
import HostUi from './components/HostUi.vue'
import { resolveHostIcon } from './components/HostNode'

export const HOST_UI_ELEMENT_ID = 'biliworkshop-host-ui'
export const HOST_UI_DEFAULT_Z_INDEX = 2147482900

export type HostUiDialogVariant = 'dialog' | 'panel'
export type HostUiDialogActionType = 'primary' | 'default' | 'dashed' | 'text' | 'link'
export type HostUiDialogFooterAlign = 'start' | 'center' | 'end' | 'between'
export type HostUiDialogIcon = 'reload' | 'close' | 'plus' | 'delete' | 'copy' | string

export interface HostUiDialogAction {
  id: string
  label: string
  type?: HostUiDialogActionType
  danger?: boolean
  disabled?: boolean
  loading?: boolean
  icon?: HostUiDialogIcon
  title?: string
}

export interface HostUiDialogPosition {
  left?: number
  top?: number
  right?: number
  bottom?: number
}

export type HostUiNodeChild = HostUiNode | string | number | boolean | null | undefined

export interface HostUiNode {
  type: string
  key?: string | number
  props?: Record<string, unknown>
  children?: HostUiNodeChild | HostUiNodeChild[]
}

export interface HostUiDialogOptions {
  id?: string
  variant?: HostUiDialogVariant
  title?: string
  subtitle?: string
  icon?: string
  width?: number
  mask?: boolean
  maskClosable?: boolean
  closable?: boolean
  draggable?: boolean
  keyboard?: boolean
  scrollLock?: boolean
  centered?: boolean
  footerAlign?: HostUiDialogFooterAlign
  actions?: HostUiDialogAction[]
  headerActions?: HostUiDialogAction[]
  position?: HostUiDialogPosition
  storageKey?: string
  zIndex?: number
  content?: HostUiNode | HostUiNode[] | undefined
  onReady?: () => void
  onAction?: (actionId: string) => void
  onClose?: () => void
  onOpenChange?: (open: boolean) => void
}

export interface HostUiDialogHandle {
  readonly id: string
  show(): void
  hide(): void
  close(): void
  destroy(): void
  update(patch: Partial<HostUiDialogOptions>): void
  setActions(actions: HostUiDialogAction[]): void
  setHeaderActions(actions: HostUiDialogAction[]): void
  setContent(content: HostUiNode | HostUiNode[] | undefined): void
}

export interface MountHostUiOptions {
  onError?: (error: unknown, info: string) => void
}

export type HostUiNotifyType = 'info' | 'success' | 'warning' | 'error'
export type HostUiNotifyPlacement =
  | 'top'
  | 'topLeft'
  | 'topRight'
  | 'bottom'
  | 'bottomLeft'
  | 'bottomRight'

export interface HostUiNotifyAction {
  id: string
  label: string
  type?: HostUiDialogActionType
  danger?: boolean
  icon?: HostUiDialogIcon
  title?: string
}

export interface HostUiNotifyOptions {
  id?: string
  title?: string
  description?: string
  icon?: string
  type?: HostUiNotifyType
  placement?: HostUiNotifyPlacement
  /** 毫秒；默认 4000，0 表示不自动关闭 */
  duration?: number
  showProgress?: boolean
  pauseOnHover?: boolean
  closable?: boolean
  actions?: HostUiNotifyAction[]
  onAction?: (actionId: string) => void
  onClose?: () => void
}

export interface HostUiToastOptions {
  /** 毫秒；默认 3200 */
  duration?: number
  action?: { label: string; onClick: () => void }
}

/** Ant notification/message instances registered by HostUi.vue (inside AntApp). */
export interface HostUiAntInstances {
  notification: {
    open(config: Record<string, unknown>): void
    destroy(key?: string | number): void
  }
  message: {
    open(config: Record<string, unknown>): unknown
    destroy(key?: string | number): void
  }
}

export interface HostUiController {
  openDialog(options: HostUiDialogOptions): HostUiDialogHandle
  notify(options: HostUiNotifyOptions): string
  closeNotify(id: string): void
  toast(message: string, options?: HostUiToastOptions): void
  destroy(): void
}

/** Reactive dialog state consumed by HostUi.vue / HostDialog.vue. */
export interface HostUiDialogState {
  id: string
  variant: HostUiDialogVariant
  title: string
  subtitle: string
  icon: string
  width: number
  mask: boolean
  maskClosable: boolean
  closable: boolean
  draggable: boolean
  keyboard: boolean
  scrollLock: boolean
  centered: boolean
  footerAlign: HostUiDialogFooterAlign
  actions: HostUiDialogAction[]
  headerActions: HostUiDialogAction[]
  position?: HostUiDialogPosition
  storageKey?: string
  zIndex?: number
  content?: HostUiNode | HostUiNode[]
  open: boolean
}

interface DialogCallbacks {
  onReady?: () => void
  onAction?: (actionId: string) => void
  onClose?: () => void
  onOpenChange?: (open: boolean) => void
  readyFired: boolean
}

const ACTION_TYPES = new Set<HostUiDialogActionType>([
  'primary',
  'default',
  'dashed',
  'text',
  'link'
])

const FOOTER_ALIGNS = new Set<HostUiDialogFooterAlign>(['start', 'center', 'end', 'between'])

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function normalizeActions(value: unknown): HostUiDialogAction[] {
  if (!Array.isArray(value)) return []
  const result: HostUiDialogAction[] = []
  for (const raw of value) {
    if (!isObject(raw)) continue
    const rawId = raw.id
    const id =
      typeof rawId === 'string' ? rawId : rawId === undefined || rawId === null ? '' : String(rawId)
    if (!id) continue
    const rawLabel = raw.label
    const action: HostUiDialogAction = {
      id,
      label:
        typeof rawLabel === 'string'
          ? rawLabel
          : rawLabel === undefined || rawLabel === null
            ? ''
            : String(rawLabel)
    }
    if (typeof raw.type === 'string' && ACTION_TYPES.has(raw.type as HostUiDialogActionType)) {
      action.type = raw.type as HostUiDialogActionType
    }
    if (raw.danger === true) action.danger = true
    if (raw.disabled === true) action.disabled = true
    if (raw.loading === true) action.loading = true
    if (typeof raw.icon === 'string' && raw.icon) action.icon = raw.icon
    if (typeof raw.title === 'string' && raw.title) action.title = raw.title
    result.push(action)
  }
  return result
}

function normalizePosition(value: unknown): HostUiDialogPosition | undefined {
  if (!isObject(value)) return undefined
  const result: HostUiDialogPosition = {}
  for (const key of ['left', 'top', 'right', 'bottom'] as const) {
    const number = asFiniteNumber(value[key])
    if (number !== undefined) result[key] = number
  }
  return Object.keys(result).length > 0 ? result : undefined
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

function isHostUiNode(value: unknown): value is HostUiNode {
  return isObject(value) && typeof value.type === 'string' && value.type.length > 0
}

function normalizeContent(value: unknown): HostUiNode | HostUiNode[] | undefined {
  if (Array.isArray(value)) return value as HostUiNode[]
  if (isHostUiNode(value)) return value
  return undefined
}

function normalizeNotifyOptions(raw: unknown): HostUiNotifyOptions {
  if (!isObject(raw)) return {}
  const input = raw as unknown as Record<string, unknown>
  const next: HostUiNotifyOptions = {}
  const id = asString(input.id)?.trim()
  if (id) next.id = id
  const title = asString(input.title)
  if (title !== undefined) next.title = title
  const description = asString(input.description)
  if (description !== undefined) next.description = description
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
  const duration = asFiniteNumber(input.duration)
  if (duration !== undefined && duration >= 0) next.duration = duration
  if (typeof input.showProgress === 'boolean') next.showProgress = input.showProgress
  if (typeof input.pauseOnHover === 'boolean') next.pauseOnHover = input.pauseOnHover
  if (typeof input.closable === 'boolean') next.closable = input.closable
  const actions = normalizeActions(input.actions)
  if (actions.length > 0) next.actions = actions
  if (typeof input.onAction === 'function') {
    next.onAction = input.onAction as HostUiNotifyOptions['onAction']
  }
  if (typeof input.onClose === 'function') {
    next.onClose = input.onClose as HostUiNotifyOptions['onClose']
  }
  return next
}

function createDialogState(id: string, options: HostUiDialogOptions): HostUiDialogState {
  const variant: HostUiDialogVariant = options.variant === 'panel' ? 'panel' : 'dialog'
  const panel = variant === 'panel'
  const width = asFiniteNumber(options.width)
  const state: HostUiDialogState = {
    id,
    variant,
    title: asString(options.title) ?? '',
    subtitle: asString(options.subtitle) ?? '',
    icon: asString(options.icon) ?? '',
    width: width !== undefined && width > 0 ? width : panel ? 384 : 520,
    mask: typeof options.mask === 'boolean' ? options.mask : !panel,
    maskClosable: typeof options.maskClosable === 'boolean' ? options.maskClosable : false,
    closable: typeof options.closable === 'boolean' ? options.closable : true,
    draggable: typeof options.draggable === 'boolean' ? options.draggable : panel,
    keyboard: typeof options.keyboard === 'boolean' ? options.keyboard : true,
    scrollLock: typeof options.scrollLock === 'boolean' ? options.scrollLock : !panel,
    centered: typeof options.centered === 'boolean' ? options.centered : !panel,
    footerAlign:
      typeof options.footerAlign === 'string' && FOOTER_ALIGNS.has(options.footerAlign)
        ? (options.footerAlign as HostUiDialogFooterAlign)
        : 'end',
    actions: normalizeActions(options.actions),
    headerActions: normalizeActions(options.headerActions),
    open: true
  }
  const position = normalizePosition(options.position)
  if (position) state.position = position
  const storageKey = asString(options.storageKey)
  if (storageKey) state.storageKey = storageKey
  const zIndex = asFiniteNumber(options.zIndex)
  if (zIndex !== undefined) state.zIndex = zIndex
  const content = normalizeContent(options.content)
  if (content) state.content = content
  return state
}

function applyPatch(state: HostUiDialogState, patch: Partial<HostUiDialogOptions>): boolean {
  if (!isObject(patch)) return false
  const has = (key: string): boolean => Object.prototype.hasOwnProperty.call(patch, key)
  let scrollLockChanged = false

  if (has('title')) state.title = asString(patch.title) ?? ''
  if (has('subtitle')) state.subtitle = asString(patch.subtitle) ?? ''
  if (has('icon')) state.icon = asString(patch.icon) ?? ''
  if (has('width')) {
    const width = asFiniteNumber(patch.width)
    if (width !== undefined && width > 0) state.width = width
  }
  if (has('mask') && typeof patch.mask === 'boolean') state.mask = patch.mask
  if (has('maskClosable') && typeof patch.maskClosable === 'boolean') {
    state.maskClosable = patch.maskClosable
  }
  if (has('closable') && typeof patch.closable === 'boolean') state.closable = patch.closable
  if (has('draggable') && typeof patch.draggable === 'boolean') state.draggable = patch.draggable
  if (has('keyboard') && typeof patch.keyboard === 'boolean') state.keyboard = patch.keyboard
  if (has('scrollLock') && typeof patch.scrollLock === 'boolean') {
    if (state.scrollLock !== patch.scrollLock) scrollLockChanged = true
    state.scrollLock = patch.scrollLock
  }
  if (has('centered') && typeof patch.centered === 'boolean') state.centered = patch.centered
  if (
    has('footerAlign') &&
    typeof patch.footerAlign === 'string' &&
    FOOTER_ALIGNS.has(patch.footerAlign as HostUiDialogFooterAlign)
  ) {
    state.footerAlign = patch.footerAlign as HostUiDialogFooterAlign
  }
  if (has('actions')) state.actions = normalizeActions(patch.actions)
  if (has('headerActions')) state.headerActions = normalizeActions(patch.headerActions)
  if (has('position')) {
    const position = normalizePosition(patch.position)
    if (position) state.position = position
    else delete state.position
  }
  if (has('storageKey')) {
    const storageKey = asString(patch.storageKey)
    if (storageKey) state.storageKey = storageKey
    else delete state.storageKey
  }
  if (has('zIndex')) {
    const zIndex = asFiniteNumber(patch.zIndex)
    if (zIndex !== undefined) state.zIndex = zIndex
    else delete state.zIndex
  }
  if (has('content')) {
    const content = normalizeContent(patch.content)
    if (content) state.content = content
    else delete state.content
  }
  return scrollLockChanged
}

function applyCallbacks(target: DialogCallbacks, patch: Partial<HostUiDialogOptions>): void {
  if (!isObject(patch)) return
  if (typeof patch.onReady === 'function') target.onReady = patch.onReady
  if (typeof patch.onAction === 'function') target.onAction = patch.onAction
  if (typeof patch.onClose === 'function') target.onClose = patch.onClose
  if (typeof patch.onOpenChange === 'function') target.onOpenChange = patch.onOpenChange
}

const HOST_UI_CSS = `
:host {
  all: initial;
  display: block;
  pointer-events: none;
}
.bw-host-ui-overlay,
.bw-host-ui-overlay *,
.bw-host-ui-overlay *::before,
.bw-host-ui-overlay *::after {
  box-sizing: border-box;
}
.bw-host-ui-overlay {
  color: var(--bw-text, #18191c);
  font-family: "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
  font-size: 14px;
  line-height: 1.5;
  text-align: left;
  -webkit-font-smoothing: antialiased;
}
.bw-host-dialog-root {
  pointer-events: none;
}
/* Host root is pointer-events:none (inherited), so floating Ant popups rendered
   into the shadow overlay need pointer-events re-enabled to be interactive. */
.bw-host-ui-overlay .ant-select-dropdown,
.bw-host-ui-overlay .ant-select-dropdown *,
.bw-host-ui-overlay .ant-dropdown,
.bw-host-ui-overlay .ant-dropdown *,
.bw-host-ui-overlay .ant-popover,
.bw-host-ui-overlay .ant-popover *,
.bw-host-ui-overlay .ant-picker-dropdown,
.bw-host-ui-overlay .ant-picker-dropdown *,
.bw-host-ui-overlay .ant-notification-notice,
.bw-host-ui-overlay .ant-notification-notice *,
.bw-host-ui-overlay .ant-message-notice,
.bw-host-ui-overlay .ant-message-notice * {
  pointer-events: auto;
}
.bw-host-dialog-root .ant-modal-wrap {
  pointer-events: auto;
}
.bw-host-dialog-root--panel .ant-modal-wrap {
  pointer-events: none !important;
  overflow: visible !important;
  background: transparent !important;
}
.bw-host-dialog-root .bw-host-dialog--positioned {
  position: fixed !important;
  margin: 0 !important;
  max-width: calc(100vw - 16px) !important;
  pointer-events: auto !important;
}
.bw-host-dialog-root--panel .ant-modal-container {
  padding: 0 !important;
  border-radius: 16px !important;
  overflow: hidden !important;
  border: 1px solid var(--bw-line, rgba(0, 0, 0, 0.09));
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 16px);
}
.bw-host-dialog-root--panel .ant-modal-header {
  padding: 10px 46px 10px 14px !important;
  margin-bottom: 0 !important;
  border-bottom: 1px solid var(--bw-line-soft, rgba(0, 0, 0, 0.06)) !important;
  background: transparent !important;
  flex: none;
}
.bw-host-dialog-root--panel .ant-modal-title {
  font-size: 14px !important;
  line-height: 1.4 !important;
}
.bw-host-dialog-root--panel .ant-modal-close {
  top: 10px !important;
  inset-inline-end: 10px !important;
  width: 26px !important;
  height: 26px !important;
}
.bw-host-dialog-root--panel .ant-modal-close-x {
  font-size: 13px !important;
  line-height: 26px !important;
}
.bw-host-dialog-root--panel .ant-modal-body {
  padding: 12px 14px !important;
  overflow: auto;
  flex: 1 1 auto;
  min-height: 0;
}
.bw-host-dialog-root--panel .ant-modal-footer {
  padding: 10px 14px !important;
  margin-top: 0 !important;
  border-top: 1px solid var(--bw-line-soft, rgba(0, 0, 0, 0.06)) !important;
  text-align: left !important;
  flex: none;
}
.bw-host-dialog-root--dialog .ant-modal-header {
  padding-inline-end: 48px !important;
}
.bw-host-dialog-root--dialog .ant-modal-close {
  top: 16px !important;
  inset-inline-end: 14px !important;
}
.bw-host-dialog-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  width: 100%;
  user-select: none;
  -webkit-user-select: none;
}
.bw-host-dialog-head--draggable {
  cursor: grab;
  touch-action: none;
}
.bw-host-dialog-head--dragging,
.bw-host-dialog-head--dragging * {
  cursor: grabbing !important;
}
.bw-host-dialog-icon {
  width: 28px;
  height: 28px;
  flex: none;
  object-fit: contain;
  pointer-events: none;
  -webkit-user-drag: none;
}
.bw-host-dialog-root--panel .bw-host-dialog-icon {
  width: 24px;
  height: 24px;
}
.bw-host-dialog-title {
  flex: none;
  font-weight: 700;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bw-host-dialog-subtitle {
  flex: 0 1 auto;
  font-size: 12px;
  font-weight: 400;
  color: var(--bw-text-3, #9499a0);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bw-host-dialog-root--panel .bw-host-dialog-title {
  font-size: 14px;
  line-height: 1.35;
}
.bw-host-dialog-root--panel .bw-host-dialog-subtitle {
  font-size: 11px;
  line-height: 1.35;
}
.bw-host-dialog-spacer {
  flex: 1 1 auto;
  min-width: 4px;
}
.bw-host-dialog-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}
.bw-host-dialog-head-action {
  display: inline-flex;
}
.bw-host-dialog-root--panel .bw-host-dialog-head-actions .ant-btn {
  width: 26px;
  min-width: 26px;
  height: 26px;
}
.bw-host-dialog-footer {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  width: 100%;
}
.bw-host-dialog-slot {
  min-width: 0;
}
.bw-host-dialog-content {
  min-width: 0;
  width: 100%;
}
.bw-host-dialog-content + .bw-host-dialog-slot {
  margin-top: 0;
}
.bw-host-dragging,
.bw-host-dragging * {
  user-select: none !important;
  -webkit-user-select: none !important;
}
`

let hostUiNotifySeq = 0
let hostUiToastSeq = 0

export function mountHostUi(options: MountHostUiOptions = {}): HostUiController {
  const dialogs = reactive<HostUiDialogState[]>([])
  const callbacks = new Map<string, DialogCallbacks>()

  let hostEl: HTMLDivElement | null = null
  let shadowRoot: ShadowRoot | null = null
  let overlayRoot: HTMLDivElement | null = null
  let app: App<Element> | null = null
  let seq = 0
  let scrollLocked = false
  let previousHtmlOverflow = ''
  let previousBodyOverflow = ''
  let destroyed = false
  let antInstances: HostUiAntInstances | null = null
  const pendingAntCalls: Array<(instances: HostUiAntInstances) => void> = []
  const cancelledNotifyKeys = new Set<string>()

  function handleAntInstances(instances: HostUiAntInstances | null): void {
    if (!instances) {
      antInstances = null
      return
    }
    antInstances = instances
    const calls = pendingAntCalls.splice(0)
    for (const call of calls) {
      try {
        call(instances)
      } catch (error) {
        reportError(error, 'ant-instances')
      }
    }
    cancelledNotifyKeys.clear()
  }

  function withAntInstances(fn: (instances: HostUiAntInstances) => void): void {
    const instances = antInstances
    if (instances) {
      try {
        fn(instances)
      } catch (error) {
        reportError(error, 'ant-call')
      }
      return
    }
    pendingAntCalls.push(fn)
  }

  function reportError(error: unknown, info: string): void {
    try {
      options.onError?.(error, info)
    } catch {
      // Never let error reporting break the host or the client page.
    }
    try {
      console.error(`[BiliWorkshop host-ui] ${info}`, error)
    } catch {
      // Ignore.
    }
  }

  function invoke(fn: unknown, args: unknown[], info: string): void {
    if (typeof fn !== 'function') return
    try {
      Reflect.apply(fn, undefined, args)
    } catch (error) {
      reportError(error, info)
    }
  }

  function findDialog(id: string): HostUiDialogState | undefined {
    return dialogs.find((item) => item.id === id)
  }

  function syncHostZIndex(): void {
    if (!hostEl) return
    let zIndex = HOST_UI_DEFAULT_Z_INDEX
    for (const entry of dialogs) {
      if (
        typeof entry.zIndex === 'number' &&
        Number.isFinite(entry.zIndex) &&
        entry.zIndex > zIndex
      ) {
        zIndex = entry.zIndex
      }
    }
    hostEl.style.zIndex = String(zIndex)
  }

  function syncScrollLock(): void {
    const needLock = dialogs.some((item) => item.open && item.scrollLock)
    if (needLock === scrollLocked) return
    if (needLock) {
      const html = document.documentElement
      previousHtmlOverflow = html?.style.overflow ?? ''
      previousBodyOverflow = document.body?.style.overflow ?? ''
      if (html) html.style.overflow = 'hidden'
      if (document.body) document.body.style.overflow = 'hidden'
      scrollLocked = true
    } else {
      const html = document.documentElement
      if (html) html.style.overflow = previousHtmlOverflow
      if (document.body) document.body.style.overflow = previousBodyOverflow
      scrollLocked = false
    }
  }

  function ensureHost(): void {
    if (
      hostEl &&
      hostEl.isConnected &&
      shadowRoot &&
      overlayRoot &&
      overlayRoot.isConnected &&
      app
    ) {
      return
    }
    if (typeof document === 'undefined' || !document.documentElement) {
      throw new Error('宿主页面 DOM 尚未就绪')
    }

    let host = document.getElementById(HOST_UI_ELEMENT_ID) as HTMLDivElement | null
    if (!host) {
      host = document.createElement('div')
      host.id = HOST_UI_ELEMENT_ID
      document.documentElement.appendChild(host)
    }
    host.id = HOST_UI_ELEMENT_ID
    host.style.cssText = `position:fixed;inset:0;display:block;pointer-events:none;z-index:${HOST_UI_DEFAULT_Z_INDEX};`

    let shadow = host.shadowRoot
    if (!shadow) {
      try {
        shadow = host.attachShadow({ mode: 'open' })
      } catch {
        shadow = host.shadowRoot
      }
    }
    if (!shadow) throw new Error('无法为宿主 UI 创建 ShadowRoot')

    let style = shadow.querySelector<HTMLStyleElement>('style[data-bw-host-ui-style]')
    if (!style) {
      style = document.createElement('style')
      style.setAttribute('data-bw-host-ui-style', '')
      shadow.appendChild(style)
    }
    style.textContent = HOST_UI_CSS

    let overlay = shadow.querySelector<HTMLDivElement>('.bw-host-ui-overlay')
    if (!overlay) {
      overlay = document.createElement('div')
      overlay.className = 'bw-host-ui-overlay'
      shadow.appendChild(overlay)
    }

    hostEl = host
    shadowRoot = shadow
    overlayRoot = overlay
    syncHostZIndex()

    const nextApp = createApp(HostUi, {
      dialogs,
      overlayRoot: overlay,
      shadowRoot: shadow,
      handleAction: (id: string, actionId: string) => {
        const cbs = callbacks.get(id)
        invoke(cbs?.onAction, [actionId], 'onAction')
      },
      handleUserClose: (id: string) => {
        const entry = findDialog(id)
        if (!entry || !entry.open) return
        const cbs = callbacks.get(id)
        entry.open = false
        syncScrollLock()
        invoke(cbs?.onClose, [], 'onClose')
        invoke(cbs?.onOpenChange, [false], 'onOpenChange')
      },
      handleReady: (id: string) => {
        const cbs = callbacks.get(id)
        if (!cbs || cbs.readyFired) return
        cbs.readyFired = true
        invoke(cbs.onReady, [], 'onReady')
      },
      registerAnt: (instances: HostUiAntInstances | null) => {
        handleAntInstances(instances)
      }
    })
    nextApp.config.errorHandler = (
      error: unknown,
      _instance: ComponentPublicInstance | null,
      info: string
    ) => {
      reportError(error, `vue:${info}`)
    }
    nextApp.config.warnHandler = (message: string) => {
      try {
        console.warn(`[BiliWorkshop host-ui] ${message}`)
      } catch {
        // Ignore.
      }
    }
    app = nextApp
    nextApp.mount(overlay)
  }

  function teardownHost(): void {
    const currentApp = app
    app = null
    antInstances = null
    pendingAntCalls.length = 0
    if (currentApp) {
      try {
        currentApp.unmount()
      } catch (error) {
        reportError(error, 'unmount')
      }
    }
    overlayRoot?.remove()
    overlayRoot = null
    shadowRoot = null
    const host = hostEl
    hostEl = null
    host?.remove()
  }

  function destroyEntry(id: string): boolean {
    const index = dialogs.findIndex((item) => item.id === id)
    if (index < 0) return false
    dialogs.splice(index, 1)
    callbacks.delete(id)
    syncScrollLock()
    syncHostZIndex()
    // Keep the pointer-events:none host mounted after the last dialog closes so
    // live notifications/toasts survive; only an explicit destroy() unmounts it.
    return true
  }

  function openDialog(rawOptions: HostUiDialogOptions): HostUiDialogHandle {
    const input = isObject(rawOptions) ? (rawOptions as HostUiDialogOptions) : {}
    const explicitId = asString(input.id)?.trim()
    const id = explicitId || `bw-host-dialog-${++seq}`

    // Replace an existing dialog with the same explicit id.
    if (findDialog(id)) destroyEntry(id)

    ensureHost()
    if (destroyed) destroyed = false

    const state = reactive(createDialogState(id, input)) as HostUiDialogState
    const cbs: DialogCallbacks = {
      onReady: typeof input.onReady === 'function' ? input.onReady : undefined,
      onAction: typeof input.onAction === 'function' ? input.onAction : undefined,
      onClose: typeof input.onClose === 'function' ? input.onClose : undefined,
      onOpenChange: typeof input.onOpenChange === 'function' ? input.onOpenChange : undefined,
      readyFired: false
    }
    callbacks.set(id, cbs)
    dialogs.push(state)
    syncScrollLock()
    syncHostZIndex()

    let handleDestroyed = false
    const isActive = (): boolean => !handleDestroyed && dialogs.includes(state)

    const handle: HostUiDialogHandle = {
      id,
      show: () => {
        if (!isActive() || state.open) return
        state.open = true
        syncScrollLock()
        invoke(callbacks.get(id)?.onOpenChange, [true], 'onOpenChange')
      },
      hide: () => {
        if (!isActive() || !state.open) return
        state.open = false
        syncScrollLock()
        invoke(callbacks.get(id)?.onOpenChange, [false], 'onOpenChange')
      },
      close: () => {
        if (!isActive() || !state.open) return
        const active = callbacks.get(id)
        state.open = false
        syncScrollLock()
        invoke(active?.onClose, [], 'onClose')
        invoke(active?.onOpenChange, [false], 'onOpenChange')
      },
      destroy: () => {
        if (handleDestroyed) return
        handleDestroyed = true
        if (dialogs.includes(state)) destroyEntry(id)
      },
      update: (patch: Partial<HostUiDialogOptions>) => {
        if (!isActive()) return
        const scrollLockChanged = applyPatch(state, patch || {})
        const active = callbacks.get(id)
        if (active) applyCallbacks(active, patch || {})
        if (scrollLockChanged) syncScrollLock()
        syncHostZIndex()
      },
      setActions: (actions: HostUiDialogAction[]) => {
        if (!isActive()) return
        state.actions = normalizeActions(actions)
      },
      setHeaderActions: (actions: HostUiDialogAction[]) => {
        if (!isActive()) return
        state.headerActions = normalizeActions(actions)
      },
      setContent: (content: HostUiNode | HostUiNode[] | undefined) => {
        if (!isActive()) return
        const normalized = normalizeContent(content)
        if (normalized) state.content = normalized
        else delete state.content
      }
    }
    return handle
  }

  function notify(rawOptions: HostUiNotifyOptions): string {
    const opts = normalizeNotifyOptions(rawOptions)
    const key = opts.id || `bw-host-notify-${++hostUiNotifySeq}`
    // A new notify with an explicit key supersedes an earlier cancel for that key.
    cancelledNotifyKeys.delete(key)
    try {
      ensureHost()
    } catch (error) {
      reportError(error, 'notify:ensureHost')
      return key
    }
    if (destroyed) destroyed = false

    withAntInstances((instances) => {
      if (cancelledNotifyKeys.has(key)) return
      const durationMs =
        typeof opts.duration === 'number' && Number.isFinite(opts.duration)
          ? Math.max(0, opts.duration)
          : 4000
      const noAutoClose = durationMs === 0
      const actions = Array.isArray(opts.actions) ? opts.actions : []
      const iconNode = opts.icon
        ? h(Avatar, { src: opts.icon, size: 20, shape: 'circle' })
        : undefined
      const config: Record<string, unknown> = {
        key,
        title: opts.title,
        description: opts.description,
        icon: iconNode,
        type: opts.type,
        placement: opts.placement || 'bottomLeft',
        duration: noAutoClose ? false : durationMs / 1000,
        showProgress:
          typeof opts.showProgress === 'boolean' ? opts.showProgress : !noAutoClose,
        pauseOnHover: opts.pauseOnHover !== false,
        closable: opts.closable !== false,
        onClose: () => {
          invoke(opts.onClose, [], 'notify.onClose')
        }
      }
      if (actions.length > 0) {
        config.actions = h(Flex, { gap: 8, wrap: true }, () =>
          actions.map((act) => {
            const iconComp = resolveHostIcon(act.icon)
            return h(
              Button,
              {
                key: act.id,
                size: 'small',
                type: act.type || 'default',
                danger: act.danger,
                title: act.title,
                icon: iconComp ? h(iconComp) : undefined,
                onClick: () => {
                  invoke(opts.onAction, [act.id], 'notify.onAction')
                }
              },
              () => act.label || undefined
            )
          })
        )
      }
      instances.notification.open(config)
    })
    return key
  }

  function closeNotify(id: string): void {
    const key = typeof id === 'string' ? id : id === undefined || id === null ? '' : String(id)
    if (!key) return
    const instances = antInstances
    if (!instances) {
      // AntBridge is not registered yet, so the notification is still queued in
      // pendingAntCalls; mark it cancelled so the queued callback skips it.
      cancelledNotifyKeys.add(key)
      return
    }
    cancelledNotifyKeys.delete(key)
    try {
      instances.notification.destroy(key)
    } catch (error) {
      reportError(error, 'closeNotify')
    }
  }

  function toast(message: string, rawOptions?: HostUiToastOptions): void {
    const text = message === undefined || message === null ? '' : String(message)
    const input = isObject(rawOptions) ? (rawOptions as HostUiToastOptions) : {}
    const durationMs =
      typeof input.duration === 'number' && Number.isFinite(input.duration)
        ? Math.max(0, input.duration)
        : 3200
    const action =
      isObject(input.action) && typeof input.action.label === 'string'
        ? (input.action as HostUiToastOptions['action'])
        : undefined
    try {
      ensureHost()
    } catch (error) {
      reportError(error, 'toast:ensureHost')
      return
    }
    if (destroyed) destroyed = false
    const key = `bw-host-toast-${++hostUiToastSeq}`
    withAntInstances((instances) => {
      let content: unknown = text
      if (action) {
        const act = action
        content = h(
          Space,
          { size: 8, align: 'center' },
          () => [
            text,
            h(
              Button,
              {
                size: 'small',
                type: 'link',
                onClick: () => {
                  invoke(act.onClick, [], 'toast.action.onClick')
                  try {
                    instances.message.destroy(key)
                  } catch {
                    // Ignore.
                  }
                }
              },
              () => act.label || '操作'
            )
          ]
        )
      }
      instances.message.open({
        key,
        content,
        duration: durationMs / 1000,
        pauseOnHover: true
      })
    })
  }

  function destroy(): void {
    dialogs.splice(0, dialogs.length)
    callbacks.clear()
    pendingAntCalls.length = 0
    cancelledNotifyKeys.clear()
    const instances = antInstances
    if (instances) {
      try {
        instances.notification.destroy()
      } catch {
        // Ignore.
      }
      try {
        instances.message.destroy()
      } catch {
        // Ignore.
      }
    }
    syncScrollLock()
    teardownHost()
    destroyed = true
  }

  return { openDialog, notify, closeNotify, toast, destroy }
}
