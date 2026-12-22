// SPDX-License-Identifier: GPL-3.0-only
/// <reference types="@biliworkshop/sdk" />

import * as sources from './sources'
import {
  CATEGORY_MAP,
  applyRuntimeSnapshot,
  applySettings,
  categoryAction,
  categoryColor,
  categoryLabel,
  createSerialTaskQueue,
  loadConfig,
  matchRegexRules,
  modeFor,
  readRuntimeStorage,
  resetRuntimeStats,
  runSkipSequence,
  runtimeFromConfig,
  saveConfig,
  settingsFromConfig,
  type ActionType,
  type JumpConfig,
  type JumpSettings
} from './catalog'
import * as api from './api'
import { JUMP_LOGO_DATA_URL } from './icon'
import { createAntApp, type AntAppHandle } from '@biliworkshop/ui'
import { h, nextTick, reactive } from 'vue'
import {
  CtrlButton,
  FallbackLaunchButton,
  FixedLaunchButton,
  INDEX_PANEL_STORAGE_KEY,
  IndexUiRoot,
  PANEL_STORAGE_KEY,
  PlayerUiRoot,
  fmt,
  openNoticeCard,
  showToast,
  type CtrlButtonState,
  type IndexUiActions,
  type IndexUiState,
  type LaunchButtonState,
  type MousePoint,
  type NoticeCardAction,
  type PanelRow,
  type PanelTag,
  type PlayerUiActions,
  type PlayerUiState
} from './ui'

const bili = window.bili as any
const VERSION = '0.4.0'
const LOGO = JUMP_LOGO_DATA_URL
const PAGE = (() => {
  const name = (location.pathname.split('/').pop() || '').toLowerCase()
  if (name === 'player.html' || name === 'player') return 'player'
  if (name === 'index.html' || name === 'index') return 'index'
  return 'other'
})()

type SourceKind = 'community' | 'subtitle' | 'danmaku' | 'none'

interface VideoMeta {
  bvid?: string
  aid?: number
  cid?: number
  duration?: number
  title?: string
  desc?: string
  ownerMid?: number
  ownerName?: string
}

interface LocalState {
  bvid: string
  aid: number
  cid: number
  duration: number
  time: number
  source: SourceKind
  sourceDetail: string
  segments: sources.Segment[]
  jumpPoint?: number
  jumpVotes: number
  regexHits: string[]
  fullLabels: string[]
  meta: VideoMeta
}

function waitNextPaint(): Promise<void> {
  return nextTick().then(
    () =>
      new Promise<void>((resolve) => {
        let settled = false
        const finish = (): void => {
          if (settled) return
          settled = true
          resolve()
        }
        window.requestAnimationFrame(finish)
        window.setTimeout(finish, 50)
      })
  )
}

function normalizeMousePoint(point?: MousePoint | null): MousePoint | null {
  if (!point) return null
  const x = Number(point.x)
  const y = Number(point.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y }
}

function mousePointFromEvent(event?: MouseEvent | null): MousePoint | null {
  if (!event) return null
  const x = Number(event.pageX)
  const y = Number(event.pageY)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y }
}

function hostCenterPoint(el: HTMLElement | null): MousePoint | null {
  if (!el || !el.isConnected) return null
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return {
    x: rect.left + rect.width / 2 + window.scrollX,
    y: rect.top + rect.height / 2 + window.scrollY
  }
}

function disposeAntApp(handle: AntAppHandle | null | undefined): void {
  if (!handle) return
  try {
    handle.notification?.destroy?.()
  } catch {
    // Ignore notification cleanup failures.
  }
  try {
    handle.message?.destroy?.()
  } catch {
    // Ignore message cleanup failures.
  }
  try {
    handle.unmount()
  } catch {
    // Ignore unmount failures during teardown.
  }
}

const JUMP_HOST_STYLE_ID = 'biliworkshop-jump-host-style'
const JUMP_HOST_STYLE = `
.bw-jump-ctrl-host{box-sizing:border-box;position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none;align-self:center;width:24px;height:24px;margin:0 12px 0 0!important;z-index:2}
.bw-jump-ctrl-host + .bpx-player-dm-switch{margin-left:0!important}
`

// The native PC-app danmaku switch is a 24x24 hit box whose SVG artwork only
// covers ~86% of the 24x24 viewBox (measured content bbox 20.78x20.80 for the
// on state and 19.92x20.24 for the off state). The jump logo artwork fills its
// 1024x1024 viewBox edge to edge, so matching the outer container rect would
// render the logo visibly larger than the neighbouring native icons.
const NATIVE_ICON_CONTENT_FALLBACK = 0.85
const JUMP_LOGO_CONTENT_RATIO = 1

/* ------------------------------------------------------------------ */
/* Settings actions exposed to the manager                             */
/* ------------------------------------------------------------------ */

function registerSettingsActions(
  getConfig: () => JumpConfig,
  refresh: () => void
): () => void {
  if (!bili?.settings?.registerAction) return () => {}

  const latestConfig = async (): Promise<JumpConfig> => {
    try {
      const settings = await bili.settings.get<Partial<JumpSettings>>()
      return applySettings(getConfig(), settings || {})
    } catch {
      return getConfig()
    }
  }

  const updateSettings = async (patch: Partial<JumpSettings>): Promise<void> => {
    await bili.settings.update(patch)
  }

  const disposers: Array<() => void> = []
  const register = (id: string, handler: (input?: string) => unknown | Promise<unknown>): void => {
    const dispose = bili.settings.registerAction(id, handler)
    if (typeof dispose === 'function') disposers.push(dispose)
  }

  register('refresh-servers', async () => {
    const current = await latestConfig()
    const urls = await api.fetchOfficialServers()
    if (urls.length === 0) throw new Error('官方节点列表为空')
    const mirrors = urls.filter((url) => url !== current.serverUrl)
    await updateSettings({ mirrorUrls: mirrors })
    current.mirrorUrls = mirrors
    current.lastServerRefresh = Date.now()
    await saveConfig(current)
    return `已更新 ${urls.length} 个节点，镜像服务器已立即生效。`
  })

  register('clear-cache', async () => {
    const keys = typeof bili.storage?.keys === 'function' ? await bili.storage.keys() : []
    const cacheKeys = keys.filter(
      (key: unknown) =>
        typeof key === 'string' &&
        (key.startsWith('jump:community:') ||
          key.startsWith('jump:cache:') ||
          key.startsWith('jump:label:'))
    )
    for (const key of cacheKeys) {
      await bili.storage?.remove?.(key)
    }
    refresh()
    return `已清除 ${cacheKeys.length} 项社区、标签与本地缓存。`
  })

  register('stats-summary', async () => {
    const stored = (await readRuntimeStorage()) || runtimeFromConfig(getConfig())
    const skipped = Math.max(0, Number(stored?.contributionSkipped) || 0)
    const saved = Math.max(0, Number(stored?.contributionSavedSeconds) || 0)
    return `已跳过 ${skipped} 个片段，累计节省约 ${fmt(saved)}。`
  })

  register('reset-stats', async () => {
    const current = await latestConfig()
    resetRuntimeStats(current)
    await saveConfig(current)
    // Keep the live config in this context in sync as well.
    resetRuntimeStats(getConfig())
    // Notify other pages (e.g. the active player session) so they re-read
    // RUNTIME_KEY instead of resurrecting stale counters on the next skip.
    try {
      await bili.settings?.update?.({})
    } catch {
      // Settings broadcast is best-effort; storage is already cleared.
    }
    return '已清零贡献统计。'
  })

  register('webdav-backup', async () => {
    const current = await latestConfig()
    const exported = JSON.stringify(
      {
        schema: 1,
        exportedAt: new Date().toISOString(),
        config: { ...settingsFromConfig(current), userID: current.userID }
      },
      null,
      2
    )
    await api.webdavRequest(current, 'PUT', exported)
    return '已备份到 WebDAV。'
  })

  register('webdav-restore', async () => {
    const current = await latestConfig()
    const response = await api.webdavRequest(current, 'GET')
    const text = await response.text()
    const imported = api.importConfig(text, current)
    await updateSettings(settingsFromConfig(imported))
    return '已从 WebDAV 恢复设置，立即生效。'
  })

  register('export-config', async () => {
    const current = await latestConfig()
    return api.exportConfig(current)
  })

  register('import-config', async (raw?: string) => {
    const current = await latestConfig()
    const imported = api.importConfig(String(raw || ''), current)
    await updateSettings(settingsFromConfig(imported))
    return '导入成功，设置已立即生效。'
  })

  return () => {
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        // Ignore action cleanup failures.
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Player page                                                         */
/* ------------------------------------------------------------------ */

interface PlayerSessionOptions {
  hostId: string
  getContainer: () => HTMLElement | null
}

function isVisibleElement(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false
  const rect = element.getBoundingClientRect()
  if (rect.width < 4 || rect.height < 4) return false
  if (
    rect.bottom <= 0 ||
    rect.right <= 0 ||
    rect.top >= window.innerHeight ||
    rect.left >= window.innerWidth
  ) {
    return false
  }
  let current: HTMLElement | null = element
  while (current && current !== document.documentElement) {
    const style = window.getComputedStyle(current)
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false
    }
    current = current.parentElement
  }
  return true
}

function findVisibleContainer(selector: string): HTMLElement | null {
  const candidates = Array.from(document.querySelectorAll<HTMLElement>(selector))
  return (
    candidates.find(
      (element) =>
        isVisibleElement(element) &&
        !element.closest('.v-recommend-inline-player') &&
        Boolean(
          element.querySelector('video') ||
            element.querySelector('.bpx-player-sending-bar') ||
            element.querySelector('.bpx-player-control-bottom')
        )
    ) || null
  )
}

function findSelectedPlayerContainer(): HTMLElement | null {
  const selectors = [
    '.app_selected--active .app_selected--item-active .bpx-player-container',
    '.app_selected--active .app_selected--item.app_selected--item-active .bpx-player-container',
    '.app_selected--active .app_selected--shown .bpx-player-container',
    '.app_selected--active .app_selected--player.app_selected--shown .bpx-player-container',
    '.app_selected .app_selected--item-active .bpx-player-container',
    '.app_selected .app_selected--shown .bpx-player-container',
    '.app_selected .bpx-player-container'
  ]
  for (const selector of selectors) {
    const container = findVisibleContainer(selector)
    if (container) return container
  }
  return null
}

function findStandalonePlayerContainer(): HTMLElement | null {
  return (
    findVisibleContainer('.app_player--player .bpx-player-container') ||
    findVisibleContainer('.bpx-player-container')
  )
}

function isSelectedRoute(): boolean {
  return /^#\/?page\/selected(?:\/|\?|$)/.test(location.hash || '')
}

async function mountPlayerSession(options: PlayerSessionOptions): Promise<() => void> {
  const noop = (): void => {}
  if (!bili?.player) return noop
  let config = await loadConfig()

  const uiState = reactive<PlayerUiState>({
    panelOpen: false,
    panelMouse: null,
    panelView: {
      subtitle: '',
      statusText: '等待空降数据',
      sourceDetail: '等待视频…',
      tags: [],
      timeline: null,
      rows: [],
      emptyText: '',
      skipDisabled: true,
      submitDisabled: true
    },
    submitOpen: false,
    submitMouse: null,
    resetKey: '',
    submitView: {
      category: 'sponsor',
      startSeconds: 0,
      endSeconds: 0,
      description: '',
      previewMsg: '',
      errorMsg: '',
      submitting: false,
      actionText: '跳过'
    }
  })
  const ctrlState = reactive<CtrlButtonState>({
    width: 24,
    height: 24,
    iconSize: 20.8,
    dot: '',
    active: false
  })
  let panelOpening = false
  let panelOpenToken = 0
  let submitOpening = false
  let submitOpenToken = 0
  let ui: AntAppHandle | null = null
  let uiHost: HTMLElement | null = null
  let ctrlHost: HTMLDivElement | null = null
  let ctrlUi: AntAppHandle | null = null
  let hostStyleEl: HTMLStyleElement | null = null

  const syncLlm = (): void => {
    sources.setLlmConfig({
      enabled: config.llmEnabled,
      endpoint: config.llmEndpoint || sources.DEFAULT_LLM.endpoint,
      model: config.llmModel || sources.DEFAULT_LLM.model,
      apiKey: config.llmApiKey
    })
  }
  syncLlm()
  const syncRuntimeFromStorage = async (): Promise<void> => {
    const token = sessionToken
    const stored = await readRuntimeStorage()
    if (destroyed || token !== sessionToken) return
    const changed = applyRuntimeSnapshot(config, stored)
    if (changed && (uiState.panelOpen || panelOpening)) renderPanel()
  }
  const applyRuntimeSettings = (next: Partial<JumpSettings>): void => {
    if (destroyed) return
    const previousSettings = settingsFromConfig(config)
    config = applySettings(config, next || {})
    const settingsChanged =
      JSON.stringify(settingsFromConfig(config)) !== JSON.stringify(previousSettings)
    syncLlm()
    if (uiState.panelOpen || panelOpening) renderPanel()
    if (settingsChanged && data.bvid) void refreshVideo(true)
    void syncRuntimeFromStorage()
  }

  let saveChain: Promise<void> = Promise.resolve()
  const save = (): Promise<void> => {
    saveChain = saveChain.then(() => saveConfig(config)).catch(() => {})
    return saveChain
  }

  interface SubmitState {
    category: string
    startSeconds: number
    endSeconds: number
    description: string
    previewMsg: string
    errorMsg: string
    submitting: boolean
  }

  let meta: VideoMeta = {}
  let data: LocalState = {
    bvid: '',
    aid: 0,
    cid: 0,
    duration: 0,
    time: 0,
    source: 'none',
    sourceDetail: '等待视频…',
    segments: [],
    jumpVotes: 0,
    regexHits: [],
    fullLabels: [],
    meta
  }
  let currentKey = ''
  let autoRetryKey = ''
  let autoRetryCount = 0
  const MAX_AUTO_RETRIES = 2
  let loading = false
  let manualShown = new Set<string>()
  let skipped = new Set<string>()
  let manualSkipKeys = new Set<string>()
  let activeKeys: string[] = []
  let lastUndo: { key: string; from: number; target: number; label: string } | null = null
  let speedKey = ''
  let speedOriginalRate = 1
  let speedStarting = false
  let speedStartSeq = 0
  let muteKeys = new Set<string>()
  let muteOriginalMuted = false
  let didMute = false
  const activeNoticeKeys = new Map<string, string>()
  let currentTime = 0
  let duration = 0
  let manifestPolling = 0
  let internalSeekUntil = 0
  let internalSeekPending = 0
  let destroyed = false
  let sessionToken = 0
  let playbackEpoch = 0
  const skipQueue = createSerialTaskQueue()
  const pendingDelays = new Set<{ id: number; resolve: () => void }>()
  const viewCache = new Map<string, any>()
  let submitState: SubmitState | null = null
  let sliderDragging = false
  let sliderValue = 0
  let sliderHold: { value: number; until: number } | null = null
  let panelRenderTimer = 0

  function delay(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const entry = { id: 0, resolve }
      entry.id = window.setTimeout(() => {
        pendingDelays.delete(entry)
        resolve()
      }, ms)
      pendingDelays.add(entry)
    })
  }

  function cancelPendingDelays(): void {
    for (const entry of pendingDelays) {
      window.clearTimeout(entry.id)
      entry.resolve()
    }
    pendingDelays.clear()
  }

  function markInternalSeek(): void {
    internalSeekUntil = Date.now() + 2600
    internalSeekPending += 1
  }

  function consumeInternalSeek(): boolean {
    if (Date.now() > internalSeekUntil) {
      internalSeekPending = 0
      internalSeekUntil = 0
      return false
    }
    if (internalSeekPending > 0) {
      internalSeekPending -= 1
      if (internalSeekPending === 0) internalSeekUntil = 0
    }
    return true
  }

  // ---------- Native control-bar host ----------
  let nativeObserver: MutationObserver | null = null
  let nativeSyncFrame = 0
  let nativeDiagTimer = 0

  function setDotState(state: string): void {
    if (ctrlState.dot !== state) ctrlState.dot = state
  }

  function syncLauncherUi(): void {
    const active = uiState.panelOpen || panelOpening
    if (ctrlState.active !== active) ctrlState.active = active
  }

  function ensureHostStyle(): void {
    if (hostStyleEl && hostStyleEl.isConnected) return
    let existing = document.getElementById(JUMP_HOST_STYLE_ID) as HTMLStyleElement | null
    if (!existing) {
      existing = document.createElement('style')
      existing.id = JUMP_HOST_STYLE_ID
      existing.textContent = JUMP_HOST_STYLE
      ;(document.head || document.documentElement).appendChild(existing)
    }
    hostStyleEl = existing
  }

  function ctrlButtonCenter(): MousePoint {
    const center = hostCenterPoint(ctrlHost)
    if (center) return center
    return {
      x: window.scrollX + window.innerWidth - 40,
      y: window.scrollY + window.innerHeight - 120
    }
  }

  function handleCtrlClick(_event: MouseEvent): void {
    togglePanel(undefined, ctrlButtonCenter())
  }

  function ensureNativeHost(): HTMLDivElement {
    if (ctrlHost) return ctrlHost
    ensureHostStyle()
    const hostEl = document.createElement('div')
    hostEl.className = 'bw-jump-ctrl-host'
    hostEl.setAttribute('data-biliworkshop-jump', 'ctrl')
    hostEl.style.width = `${ctrlState.width}px`
    hostEl.style.height = `${ctrlState.height}px`
    hostEl.style.setProperty('margin-right', '12px', 'important')
    hostEl.addEventListener('mousedown', (event) => event.stopPropagation())
    hostEl.addEventListener('click', (event) => event.stopPropagation())
    try {
      const shadow = hostEl.attachShadow({ mode: 'open' })
      ctrlUi = createAntApp(shadow, () =>
        h(CtrlButton, {
          state: ctrlState,
          onClick: (event: MouseEvent) => handleCtrlClick(event)
        })
      )
    } catch (error) {
      bili?.host?.log?.(
        `jump ctrl button create error: ${(error as Error)?.message || String(error)}`
      )
    }
    ctrlHost = hostEl
    return hostEl
  }

  function cssPixelSize(value: string): number {
    const size = Number.parseFloat(value)
    return Number.isFinite(size) && size >= 8 && size <= 64 ? Math.round(size) : 0
  }

  function measureNativeIconVisual(switchEl: HTMLElement): number {
    const svgs = Array.from(switchEl.querySelectorAll<SVGSVGElement>('svg'))
    for (const svg of svgs) {
      const rect = svg.getBoundingClientRect()
      if (rect.width < 8 || rect.height < 8) continue
      const viewBox = svg.viewBox?.baseVal
      if (viewBox && viewBox.width > 0 && viewBox.height > 0) {
        try {
          const bbox = svg.getBBox()
          if (bbox.width > 0 && bbox.height > 0) {
            // SVG content is fitted into the viewport with the default
            // preserveAspectRatio="xMidYMid meet", so use the uniform scale.
            const scale = Math.min(rect.width / viewBox.width, rect.height / viewBox.height)
            const visual = Math.min(bbox.width, bbox.height) * scale
            if (visual >= 8) return visual
          }
        } catch {
          // Fall through to the rendered box estimate below.
        }
      }
      return Math.min(rect.width, rect.height) * NATIVE_ICON_CONTENT_FALLBACK
    }
    const visualBox = Array.from(
      switchEl.querySelectorAll<HTMLElement>(
        '.bui-danmaku-switch-on, .bui-danmaku-switch-middle, .bui-danmaku-switch-off, .bpx-common-svg-icon'
      )
    ).find((element) => {
      const rect = element.getBoundingClientRect()
      return rect.width >= 8 && rect.height >= 8
    })
    if (visualBox) {
      const rect = visualBox.getBoundingClientRect()
      return Math.min(rect.width, rect.height) * NATIVE_ICON_CONTENT_FALLBACK
    }
    const switchRect = switchEl.getBoundingClientRect()
    return Math.min(switchRect.width, switchRect.height) * NATIVE_ICON_CONTENT_FALLBACK
  }

  function syncNativeMetrics(hostEl: HTMLDivElement, switchEl: HTMLElement | null): void {
    if (!switchEl) return
    const switchStyle = window.getComputedStyle(switchEl)
    const switchRect = switchEl.getBoundingClientRect()
    const width = Math.round(switchRect.width) || cssPixelSize(switchStyle.width) || 24
    const height = Math.round(switchRect.height) || cssPixelSize(switchStyle.height) || 24
    hostEl.style.width = `${width}px`
    hostEl.style.height = `${height}px`
    hostEl.style.setProperty('margin-right', switchStyle.marginRight || '12px', 'important')
    // Match the native icon's visual (content bbox) size, not its outer box.
    // Our logo fills its viewBox, so no extra scaling is needed.
    const iconVisual = measureNativeIconVisual(switchEl) / JUMP_LOGO_CONTENT_RATIO
    const iconSize = Math.min(
      Math.max(12, Math.round(iconVisual * 10) / 10 || 12),
      Math.min(width, height)
    )
    if (ctrlState.width !== width) ctrlState.width = width
    if (ctrlState.height !== height) ctrlState.height = height
    if (ctrlState.iconSize !== iconSize) ctrlState.iconSize = iconSize
  }

  function findDmAnchor(): { parent: HTMLElement; before: HTMLElement | null } | null {
    const container = options.getContainer()
    if (!isVisibleElement(container)) return null
    const selectors = [
      '.bpx-player-sending-bar .bpx-player-dm-root .bpx-player-dm-switch',
      '.bpx-player-control-bottom-center .bpx-player-dm-root .bpx-player-dm-switch',
      '.bpx-player-sending-bar .bpx-player-dm-root .bui-danmaku-switch',
      '.bpx-player-control-bottom-center .bpx-player-dm-root .bui-danmaku-switch',
      '.bpx-player-dm-root [class*="dm-switch"]'
    ]
    const isPresent = (element: HTMLElement): boolean => {
      if (!element.isConnected) return false
      const rect = element.getBoundingClientRect()
      if (rect.width < 4 || rect.height < 4) return false
      const style = window.getComputedStyle(element)
      return style.display !== 'none' && style.visibility !== 'hidden'
    }
    for (const selector of selectors) {
      const candidates = Array.from(container.querySelectorAll<HTMLElement>(selector))
      const switchEl = candidates.find(
        (element) =>
          isPresent(element) &&
          element.parentElement &&
          Boolean(element.closest('.bpx-player-dm-root'))
      )
      if (switchEl?.parentElement) return { parent: switchEl.parentElement, before: switchEl }
    }
    const directSwitch = Array.from(
      container.querySelectorAll<HTMLElement>(
        '.bpx-player-dm-switch, .bui-danmaku-switch, [class*="dm-switch"]'
      )
    ).find(
      (element) =>
        isPresent(element) &&
        element.parentElement &&
        Boolean(
          element.closest('.bpx-player-sending-bar, .bpx-player-control-bottom-center') ||
            element.parentElement.querySelector('.bpx-player-video-inputbar')
        )
    )
    if (directSwitch?.parentElement) {
      return { parent: directSwitch.parentElement, before: directSwitch }
    }
    return null
  }

  function tryInjectNative(): boolean {
    if (destroyed) return false
    const anchor = findDmAnchor()
    if (!anchor) {
      if (ctrlHost?.isConnected) ctrlHost.remove()
      return false
    }
    const hostEl = ensureNativeHost()
    if (hostEl.parentElement !== anchor.parent || hostEl.nextElementSibling !== anchor.before) {
      anchor.parent.insertBefore(hostEl, anchor.before)
    }
    syncNativeMetrics(hostEl, anchor.before)
    syncLauncherUi()
    return true
  }

  function scheduleNativeInject(): void {
    if (destroyed || nativeSyncFrame) return
    nativeSyncFrame = window.requestAnimationFrame(() => {
      nativeSyncFrame = 0
      tryInjectNative()
    })
  }

  function startNativeLauncher(): void {
    tryInjectNative()
    nativeObserver = new MutationObserver(scheduleNativeInject)
    nativeObserver.observe(document.documentElement, { childList: true, subtree: true })
    nativeDiagTimer = window.setTimeout(() => {
      if (destroyed || ctrlHost?.isConnected) return
      const container = options.getContainer()
      const dmRoot = container?.querySelector('.bpx-player-dm-root') || null
      const dmSwitch = container?.querySelector('.bpx-player-dm-switch, .bui-danmaku-switch') || null
      bili?.host?.log?.(
        `jump native entry missing host=${options.hostId} container=${container ? container.className : 'null'} visible=${container ? isVisibleElement(container) : false} dmRoot=${Boolean(dmRoot)} dmSwitch=${Boolean(dmSwitch)}`
      )
    }, 4000)
  }

  function stopNativeLauncher(): void {
    if (nativeSyncFrame) window.cancelAnimationFrame(nativeSyncFrame)
    nativeSyncFrame = 0
    window.clearTimeout(nativeDiagTimer)
    nativeDiagTimer = 0
    nativeObserver?.disconnect()
    nativeObserver = null
    if (ctrlUi) {
      disposeAntApp(ctrlUi)
      ctrlUi = null
    }
    ctrlHost?.remove()
    ctrlHost = null
    if (hostStyleEl) {
      hostStyleEl.remove()
      hostStyleEl = null
    } else {
      document.getElementById(JUMP_HOST_STYLE_ID)?.remove()
    }
  }

  function toast(kind: 'success' | 'info' | 'error', message: string): void {
    if (destroyed) return
    showToast(ui, kind, message)
  }

  function hostSubtitleText(): string {
    return data.meta.title ? data.meta.title.slice(0, 40) : data.bvid || `v${VERSION}`
  }

  function computeSkipDisabled(): boolean {
    return (
      data.source === 'none' ||
      (data.segments.filter((s) => s.action !== 'full').length === 0 &&
        typeof data.jumpPoint !== 'number')
    )
  }

  function computeSubmitDisabled(): boolean {
    return !(data.bvid || data.aid)
  }

  function panelStatusText(): string {
    if (data.source === 'community') {
      return data.fullLabels.length > 0
        ? `社区数据 · 含 ${data.fullLabels.length} 个整片标签`
        : '社区数据已就绪'
    }
    if (data.source === 'subtitle') return 'AI 字幕本地分析'
    if (data.source === 'danmaku') return '本地弹幕坐标'
    return '等待空降数据'
  }

  function displayPanelTime(): number {
    if (sliderDragging) return sliderValue
    if (sliderHold && Date.now() < sliderHold.until) return sliderHold.value
    return currentTime
  }

  function buildPanelTags(): PanelTag[] {
    const tags: PanelTag[] = []
    for (const label of data.fullLabels) {
      tags.push({ key: `full-${label}`, color: 'magenta', label: `整片 · ${label}` })
    }
    for (const hit of data.regexHits) {
      tags.push({ key: `regex-${hit}`, color: 'gold', label: `正则 · ${hit}` })
    }
    if (
      data.meta.ownerMid &&
      config.uploaderRules.some(
        (rule) => rule.enabled && String(rule.uid) === String(data.meta.ownerMid)
      )
    ) {
      tags.push({ key: 'uploader-rule', color: 'blue', label: 'UP 主片头规则' })
    }
    if (isWhitelisted()) {
      tags.push({ key: 'whitelist', color: 'default', label: '白名单中，自动跳过已停用' })
    }
    return tags
  }

  function modeLabel(mode: string): string {
    if (mode === 'auto') return '自动'
    if (mode === 'manual') return '手动'
    if (mode === 'mark') return '仅标记'
    return '关闭'
  }

  function cancelPanelRenderTimer(): void {
    if (panelRenderTimer) window.clearTimeout(panelRenderTimer)
    panelRenderTimer = 0
  }

  function schedulePanelRender(delay = 250): void {
    if (destroyed || !uiState.panelOpen || panelRenderTimer) return
    panelRenderTimer = window.setTimeout(() => {
      panelRenderTimer = 0
      if (destroyed || !uiState.panelOpen || sliderDragging) return
      renderPanel()
    }, Math.max(0, delay))
  }

  function closePanel(): void {
    panelOpenToken += 1
    panelOpening = false
    uiState.panelOpen = false
    cancelPanelRenderTimer()
    syncLauncherUi()
  }

  function openPanelAt(origin?: MousePoint | null): void {
    if (destroyed) return
    const point = normalizeMousePoint(origin) || ctrlButtonCenter()
    panelOpenToken += 1
    const token = panelOpenToken
    panelOpening = true
    uiState.panelMouse = point
    renderPanel()
    syncLauncherUi()
    void waitNextPaint().then(() => {
      if (destroyed || token !== panelOpenToken) return
      panelOpening = false
      uiState.panelOpen = true
      syncLauncherUi()
    })
  }

  function togglePanel(force?: boolean, origin?: MousePoint | null): void {
    const isOpen = uiState.panelOpen || panelOpening
    const next = force === undefined ? !isOpen : force
    if (!next) {
      closePanel()
      return
    }
    if (isOpen) {
      renderPanel()
      return
    }
    openPanelAt(origin)
  }

  function sliderNumber(raw: unknown): number {
    return Array.isArray(raw) ? Number(raw[0]) : Number(raw)
  }

  function onTimelineChange(raw: unknown): void {
    const next = sliderNumber(raw)
    if (!Number.isFinite(next)) return
    sliderDragging = true
    sliderValue = next
    const timeline = uiState.panelView.timeline
    if (timeline) timeline.value = Math.max(0, Math.min(timeline.max, next))
  }

  function onTimelineComplete(raw: unknown): void {
    if (destroyed) return
    const next = sliderNumber(raw)
    sliderDragging = false
    if (!Number.isFinite(next)) return
    const target = Math.max(0, Math.min(duration > 0 ? duration : next, next))
    sliderValue = target
    sliderHold = { value: target, until: Date.now() + 900 }
    const timeline = uiState.panelView.timeline
    if (timeline) timeline.value = target
    if (bili.player) void bili.player.seek(target).catch(() => {})
    schedulePanelRender(60)
  }

  function onPanelVote(segment: sources.Segment, type: 0 | 1): void {
    void vote(segment, type)
  }

  function onPanelJump(point: number): void {
    if (destroyed) return
    void bili.player?.seek(point)
  }

  function onPanelSkip(): void {
    skipCurrent()
  }

  function onPanelRefresh(): void {
    try {
      void refreshVideo(true).catch((error) =>
        bili?.host?.log?.(`jump panel refresh error: ${(error as Error)?.message || String(error)}`)
      )
    } catch (error) {
      bili?.host?.log?.(
        `jump panel refresh error: ${(error as Error)?.message || String(error)}`
      )
    }
  }

  function onPanelRowAction(segment: sources.Segment): void {
    const key = keyId(segment)
    const category = segment.category || 'sponsor'
    const action = (segment.action || categoryAction(category)) as ActionType
    if (action === 'mute') {
      manualSkipKeys.add(key)
      void applyMute(segment, key, true)
      showNotice({
        id: `muted-${key}`,
        heading: '手动静音',
        title: `${categoryLabel(category)} ${fmt(segment.start)}–${fmt(segment.end)}`,
        duration: config.noticeDuration,
        segment
      })
    } else if (action === 'poi') {
      void bili.player?.seek(segment.start)
      lastUndo = {
        key,
        from: currentTime,
        target: segment.start,
        label: categoryLabel(category)
      }
    } else {
      manualSkipKeys.add(key)
      void skipTo(segment.end, segment, key, true)
    }
    schedulePanelRender(60)
  }

  function submitActionText(category: string): string {
    const def = CATEGORY_MAP[category] || CATEGORY_MAP.sponsor
    const action = def.support.length === 1 ? def.support[0] : categoryAction(category)
    return action === 'full'
      ? '整片标签（不参与跳过）'
      : action === 'poi'
        ? '高能时刻（点击空降）'
        : action === 'mute'
          ? '静音'
          : '跳过'
  }

  function syncSubmitView(): void {
    const state = submitState
    if (!state) return
    const view = uiState.submitView
    view.category = state.category
    view.startSeconds = state.startSeconds
    view.endSeconds = state.endSeconds
    view.description = state.description
    view.previewMsg = state.previewMsg
    view.errorMsg = state.errorMsg
    view.submitting = state.submitting
    view.actionText = submitActionText(state.category)
  }

  function submitOrigin(): MousePoint {
    if (uiState.panelOpen || panelOpening) {
      const trigger = uiHost?.shadowRoot?.querySelector('.bw-jump-submit-trigger') as HTMLElement | null
      const center = hostCenterPoint(trigger)
      if (center) return center
    }
    return ctrlButtonCenter()
  }

  function setSubmitCategory(value: string): void {
    const state = submitState
    if (!state) return
    const next = String(value ?? 'sponsor')
    state.category = next
    const nextDef = CATEGORY_MAP[next]
    if (
      nextDef &&
      (nextDef.fullOnly || (nextDef.support.length === 1 && nextDef.support[0] === 'full'))
    ) {
      state.startSeconds = 0
      state.endSeconds = Math.max(1, Math.round(duration || 1))
    }
    syncSubmitView()
  }

  function setSubmitStart(seconds: number): void {
    const state = submitState
    if (!state || !Number.isFinite(seconds)) return
    state.startSeconds = Math.max(0, Math.floor(seconds))
    syncSubmitView()
  }

  function setSubmitEnd(seconds: number): void {
    const state = submitState
    if (!state || !Number.isFinite(seconds)) return
    state.endSeconds = Math.max(0, Math.floor(seconds))
    syncSubmitView()
  }

  function setSubmitDescription(value: string): void {
    const state = submitState
    if (!state) return
    state.description = String(value ?? '')
    syncSubmitView()
  }

  function setSubmitStartNow(): void {
    const state = submitState
    if (!state) return
    state.startSeconds = Math.max(0, Math.floor(currentTime))
    syncSubmitView()
  }

  function setSubmitEndNow(): void {
    const state = submitState
    if (!state) return
    state.endSeconds = Math.max(0, Math.floor(currentTime))
    syncSubmitView()
  }

  function previewSubmit(): void {
    const state = submitState
    if (!state || destroyed) return
    if (!bili.player) return
    const start = state.startSeconds
    if (!Number.isFinite(start)) {
      state.previewMsg = '无法解析起点时间。'
      syncSubmitView()
      return
    }
    const token = sessionToken
    const keyAtCall = currentKey
    void bili.player
      .seek(Math.max(0, start))
      .then(() => {
        if (destroyed || token !== sessionToken || keyAtCall !== currentKey) return
        return bili.player?.play?.()
      })
      .catch(() => {})
    state.previewMsg = `已跳到起点 ${fmt(start)} 并开始播放。`
    state.errorMsg = ''
    syncSubmitView()
  }

  function closeSubmitDialog(): void {
    submitOpenToken += 1
    submitOpening = false
    submitState = null
    uiState.submitOpen = false
  }

  function clearStoredPanelPosition(): void {
    try {
      window.localStorage.removeItem(PANEL_STORAGE_KEY)
    } catch {
      // Ignore storage failures.
    }
  }

  function resetPlayerUiForVideo(key: string): void {
    closePanel()
    closeSubmitDialog()
    clearNotices()
    uiState.panelMouse = null
    uiState.submitMouse = null
    uiState.resetKey = key
    clearStoredPanelPosition()
  }

  async function submitSegmentFromDialog(): Promise<void> {
    const state = submitState
    if (!state || state.submitting) return
    state.errorMsg = ''
    const start = state.startSeconds
    const end = state.endSeconds
    if (!data.bvid) {
      state.errorMsg = '当前视频还没有解析到 BVID。'
      syncSubmitView()
      return
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      state.errorMsg = '终点必须大于起点。'
      syncSubmitView()
      return
    }
    if (end - start < 0.5) {
      state.errorMsg = '片段至少需要 0.5 秒。'
      syncSubmitView()
      return
    }
    const def = CATEGORY_MAP[state.category] || CATEGORY_MAP.sponsor
    const actionType =
      def.support.length === 1 ? def.support[0] : def.id === 'poi_highlight' ? 'poi' : 'skip'
    const token = sessionToken
    const keyAtCall = currentKey
    const bvid = data.bvid
    const isActive = (): boolean =>
      !destroyed && token === sessionToken && keyAtCall === currentKey
    state.submitting = true
    syncSubmitView()
    try {
      await api.submitSegments(config, bvid, [
        {
          segment: [start, end],
          category: state.category,
          actionType,
          description: state.description.trim() || undefined
        }
      ])
      if (!isActive()) return
      state.submitting = false
      toast('success', '提交成功，感谢为空降指挥部添砖加瓦')
      closeSubmitDialog()
      void refreshVideo(true)
    } catch (error) {
      if (!isActive()) return
      state.submitting = false
      state.errorMsg = `提交失败：${(error as Error)?.message || String(error)}`
      syncSubmitView()
    }
  }

  function openSubmit(
    prefill?: { start?: number; end?: number; category?: string },
    origin?: MousePoint | null
  ): void {
    if (destroyed) return
    const start = prefill?.start ?? Math.max(0, Math.floor(currentTime))
    const end =
      prefill?.end ?? Math.min(duration || Math.floor(currentTime) + 5, Math.floor(currentTime) + 5)
    submitState = {
      category: prefill?.category || 'sponsor',
      startSeconds: Math.max(0, Math.floor(start)),
      endSeconds: Math.max(0, Math.floor(end)),
      description: '',
      previewMsg: '',
      errorMsg: '',
      submitting: false
    }
    syncSubmitView()
    const point = normalizeMousePoint(origin) || submitOrigin()
    if (uiState.submitOpen || submitOpening) {
      uiState.submitMouse = point
      return
    }
    submitOpenToken += 1
    const token = submitOpenToken
    submitOpening = true
    uiState.submitMouse = point
    uiState.submitOpen = false
    void waitNextPaint().then(() => {
      if (destroyed || token !== submitOpenToken) return
      submitOpening = false
      uiState.submitOpen = true
    })
  }

  const playerActions: PlayerUiActions = {
    onPanelClose: () => closePanel(),
    onPanelRefresh: () => onPanelRefresh(),
    onPanelSkip: () => onPanelSkip(),
    onPanelSubmit: (event?: MouseEvent) => openSubmit(undefined, mousePointFromEvent(event)),
    onTimelineChange: (raw: unknown) => onTimelineChange(raw),
    onTimelineComplete: (raw: unknown) => onTimelineComplete(raw),
    onPanelVote: (segment, type) => onPanelVote(segment, type),
    onPanelJump: (point) => onPanelJump(point),
    onPanelRowAction: (segment) => onPanelRowAction(segment),
    onSubmitClose: () => closeSubmitDialog(),
    onSubmitConfirm: () => {
      void submitSegmentFromDialog()
    },
    onSubmitCategory: (value: string) => setSubmitCategory(value),
    onSubmitStart: (seconds: number) => setSubmitStart(seconds),
    onSubmitEnd: (seconds: number) => setSubmitEnd(seconds),
    onSubmitDescription: (value: string) => setSubmitDescription(value),
    onSubmitStartNow: () => setSubmitStartNow(),
    onSubmitEndNow: () => setSubmitEndNow(),
    onSubmitPreview: () => previewSubmit()
  }

  function createPlayerUi(): void {
    if (ui || !bili?.dom?.mount) return
    try {
      const mountId = bili.dom.mount({ id: options.hostId })
      const el = document.getElementById(mountId)
      const shadow = el?.shadowRoot
      if (!el || !shadow) {
        bili?.host?.log?.('jump player shadow host unavailable; panel skipped')
        return
      }
      uiHost = el
      ui = createAntApp(shadow, () => h(PlayerUiRoot, { state: uiState, actions: playerActions }))
    } catch (error) {
      bili?.host?.log?.(`jump player ui create error: ${(error as Error)?.stack || String(error)}`)
      ui = null
      uiHost = null
    }
  }

  function keyId(seg: sources.Segment): string {
    return `${seg.uuid || ''}:${seg.start.toFixed(1)}-${seg.end.toFixed(1)}:${seg.category || ''}`
  }

  function isWhitelisted(): boolean {
    return Boolean(data.bvid && config.whitelist.includes(data.bvid))
  }

  function restorePlayback(force = false): void {
    const hadSpeed = Boolean(speedKey)
    const targetRate = speedOriginalRate || 1
    speedKey = ''
    speedStarting = false
    speedStartSeq += 1
    const hadMute = didMute
    const targetMuted = muteOriginalMuted
    didMute = false
    muteKeys.clear()
    const player = bili.player
    if (!player) return
    const epoch = playbackEpoch
    const stillActive = (): boolean => force || (!destroyed && epoch === playbackEpoch)
    if (hadSpeed) {
      try {
        void Promise.resolve(player.setRate(targetRate)).catch(() => {})
      } catch {
        // Ignore.
      }
    }
    if (hadMute) {
      try {
        void Promise.resolve(player.getMuted())
          .then((muted) => {
            if (!stillActive()) return
            if (muted !== true) return
            return player.setMuted(targetMuted)
          })
          .catch(() => {})
      } catch {
        // Ignore.
      }
    }
  }

  function clearNotices(): void {
    const notification = ui?.notification
    for (const key of Array.from(activeNoticeKeys.values())) {
      try {
        if (typeof notification?.destroy === 'function') notification.destroy(key)
      } catch {
        // Ignore notification close failures.
      }
    }
    activeNoticeKeys.clear()
  }

  function dismissNotice(id: string): void {
    const key = activeNoticeKeys.get(id)
    if (!key) return
    activeNoticeKeys.delete(id)
    try {
      const notification = ui?.notification
      if (typeof notification?.destroy === 'function') notification.destroy(key)
    } catch (error) {
      bili?.host?.log?.(`jump notification error: ${(error as Error)?.message || String(error)}`)
    }
  }

  interface NoticeOptions {
    id?: string
    tone?: 'pink' | 'done' | 'warn'
    heading: string
    title: string
    duration?: number
    actions?: Array<{ label: string; className?: string; onClick: () => void }>
    votes?: boolean
    segment?: sources.Segment
    showBar?: boolean
  }

  function showNotice(options: NoticeOptions): string {
    const id = options.id || 'n' + Math.random().toString(36).slice(2)
    if (destroyed) return id
    dismissNotice(id)
    if (!config.showNotice) return id
    const rawDuration =
      typeof options.duration === 'number' && options.duration > 0 ? options.duration : 0
    const durationSeconds = options.showBar === false ? rawDuration : rawDuration || 4
    const showProgress = options.showBar !== false && Boolean(rawDuration)
    const type: 'success' | 'info' | 'warning' =
      options.tone === 'done' ? 'success' : options.tone === 'warn' ? 'warning' : 'info'
    const actions: NoticeCardAction[] = []
    let actionIndex = 0
    for (const action of options.actions || []) {
      const actionId = `a${actionIndex++}`
      actions.push({
        key: actionId,
        label: action.label,
        type: action.className && action.className.includes('primary') ? 'primary' : 'default',
        onClick: action.onClick
      })
    }
    if (options.votes && options.segment?.uuid) {
      const segment = options.segment
      actions.push({
        key: 'vote-up',
        label: '顶',
        type: 'default',
        onClick: () => void vote(segment, 1)
      })
      actions.push({
        key: 'vote-down',
        label: '踩',
        type: 'default',
        onClick: () => void vote(segment, 0)
      })
    }
    const hostKey = `jump-notice-${id}`
    const opened = openNoticeCard(ui, {
      key: hostKey,
      heading: options.heading,
      title: options.title,
      type,
      durationSeconds: durationSeconds > 0 ? durationSeconds : false,
      showProgress,
      actions,
      onClose: () => {
        if (activeNoticeKeys.get(id) === hostKey) activeNoticeKeys.delete(id)
      }
    })
    if (opened) activeNoticeKeys.set(id, hostKey)
    return id
  }

  async function vote(segment: sources.Segment, type: 0 | 1): Promise<void> {
    if (destroyed) return
    if (!segment.uuid) {
      toast('info', '该片段来自本地分析，没有可投票的 UUID')
      return
    }
    const token = sessionToken
    const keyAtCall = currentKey
    const isActive = (): boolean =>
      !destroyed && token === sessionToken && keyAtCall === currentKey
    const bvid = data.bvid
    const cid = data.cid
    try {
      await api.voteSegment(config, segment.uuid, type)
      if (!isActive()) return
      toast('success', type === 1 ? '已点赞' : '已点踩')
      if (bvid) {
        await api.invalidateCommunityCache(bvid, cid || undefined)
        if (!isActive()) return
        void refreshVideo(true)
      }
    } catch (error) {
      if (!isActive()) return
      toast('error', `投票失败：${(error as Error)?.message || String(error)}`)
    }
  }

  async function fetchVideoMeta(bvid: string): Promise<any> {
    if (viewCache.has(bvid)) return viewCache.get(bvid)
    try {
      const json = await sources.fetchJson(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`)
      const info = json?.data
      if (info) {
        viewCache.set(bvid, info)
        return info
      }
    } catch {
      // Ignore metadata failures.
    }
    return undefined
  }

  function applyUploaderRules(sourceSegs: sources.Segment[]): sources.Segment[] {
    const ownerMid = Number(meta.ownerMid || 0)
    if (!ownerMid) return sourceSegs
    const rule = config.uploaderRules.find((item) => item.enabled && String(item.uid) === String(ownerMid))
    if (!rule || !(rule.seconds > 0)) return sourceSegs
    const seconds = Math.min(rule.seconds, Math.max(0, duration - 1))
    if (seconds < 1) return sourceSegs
    const filtered = sourceSegs.filter((seg) => seg.category !== 'intro' || seg.start > seconds + 1)
    filtered.push({
      uuid: `uploader:${ownerMid}`,
      start: 0,
      end: seconds,
      category: 'intro',
      action: 'skip',
      votes: 999,
      source: 'uploader'
    })
    return filtered
  }

  function applyRegexRules(): string[] {
    // Regex hits are whole-video labels/markers only; never skip/mute ranges.
    const result = matchRegexRules(config.regexRules, {
      title: meta.title,
      desc: meta.desc
    })
    for (const hit of result.hits) data.regexHits.push(hit)
    return result.labels
  }

  async function fetchLocalFallback(info: VideoMeta, token: number): Promise<void> {
    const isActive = (): boolean => !destroyed && token === sessionToken
    if (!info.aid || !info.cid) return
    try {
      const cues = await sources.fetchSubtitleCues(info.aid, info.cid)
      if (!isActive()) return
      if (cues.length > 0 && config.llmEnabled) {
        const llm = await sources.fetchLlmSegments(cues, info.duration || duration)
        if (!isActive()) return
        bili.host.log(`jump llm cues=${llm.cues} chars=${llm.chars} segments=${llm.segments.length} error=${llm.error ?? ''}`)
        if (llm.segments.length > 0) {
          data.source = 'subtitle'
          data.sourceDetail = `AI 字幕 LLM 语义（${llm.segments.length} 段）`
          data.segments = llm.segments.map((seg: any) => ({ ...seg, votes: Math.max(2, seg.votes || 0), source: 'subtitle' }))
          return
        }
      }
      const subtitleSegments = sources.detectSubtitleSegments(cues, info.duration || duration)
      if (subtitleSegments.length > 0) {
        data.source = 'subtitle'
        data.sourceDetail = `AI 字幕规则匹配（${subtitleSegments.length} 段）`
        data.segments = subtitleSegments.map((seg: any) => ({ ...seg, votes: 1, source: 'subtitle' }))
        return
      }
    } catch {
      if (!isActive()) return
      // Fall through to danmaku.
    }
    const local = await sources.fetchLocal(info as any)
    if (!isActive()) return
    if (local) {
      data.source = 'danmaku'
      data.sourceDetail = `本地弹幕分析（${local.votes} 票）`
      data.jumpPoint = local.point
      data.jumpVotes = local.votes
    } else {
      data.source = 'none'
      data.sourceDetail = '暂无数据'
    }
  }

  let refreshing = false
  async function refreshVideo(force = false): Promise<void> {
    if (refreshing) return
    refreshing = true
    try {
      await runRefreshVideo(force)
    } finally {
      refreshing = false
    }
  }

  async function runRefreshVideo(force = false): Promise<void> {
    if (!bili.player || loading || destroyed) return
    const manifest = (await bili.player.getManifest()) as Record<string, unknown> | null
    if (destroyed) return
    if (!manifest || typeof manifest.cid !== 'number') {
      sessionToken += 1
      playbackEpoch += 1
      internalSeekUntil = 0
      internalSeekPending = 0
      currentKey = ''
      if (uiState.panelOpen || panelOpening || uiState.submitOpen || submitOpening) {
        resetPlayerUiForVideo('')
      }
      data.sourceDetail = '等待视频…'
      renderPanel()
      return
    }
    const info0 = await sources.resolveInfo(manifest)
    if (destroyed) return
    if (!info0.cid) return
    const key = `${info0.bvid || info0.aid || '?'}:${info0.cid}`
    if (key !== currentKey) resetPlayerUiForVideo(key)
    if (!force && key === currentKey) {
      if (data.source !== 'none') return
      if (autoRetryKey === key && autoRetryCount >= MAX_AUTO_RETRIES) return
      if (autoRetryKey !== key) {
        autoRetryKey = key
        autoRetryCount = 0
      }
      autoRetryCount += 1
    } else {
      autoRetryKey = key
      autoRetryCount = 0
    }
    loading = true
    const token = ++sessionToken
    playbackEpoch += 1
    internalSeekUntil = 0
    internalSeekPending = 0
    const isActive = (): boolean => !destroyed && token === sessionToken
    try {
      restorePlayback()
      manualShown = new Set()
      skipped = new Set()
      manualSkipKeys = new Set()
      activeKeys = []
      lastUndo = null
      data.regexHits = []
      data.fullLabels = []
      data.jumpPoint = undefined
      data.jumpVotes = 0
      currentKey = key
      const info: VideoMeta = { ...info0 }
      if (info.bvid) {
        const view = await fetchVideoMeta(info.bvid)
        if (!isActive()) return
        if (view) {
          info.title = view.title
          info.desc = view.desc
          info.ownerMid = view.owner?.mid
          info.ownerName = view.owner?.name
          if (!info.duration && typeof view.duration === 'number') info.duration = view.duration
        }
      }
      if (!isActive()) return
      meta = info
      duration = info.duration || (await bili.player.getDuration().catch(() => 0)) || 0
      if (!isActive()) return
      data.bvid = info.bvid || ''
      data.aid = info.aid || 0
      data.cid = info.cid || 0
      data.duration = duration
      data.meta = info
      data.segments = []
      data.source = 'none'
      data.sourceDetail = '正在查询社区数据…'
      renderPanel()

      let communitySegments: sources.Segment[] = []
      if (info.bvid) {
        const sourceBv = config.portMap[info.bvid] || info.bvid
        try {
          const result = await api.queryCommunity(sourceBv, info.cid, config, force, isActive)
          if (!isActive()) return
          communitySegments = result.segments
          if (result.server) data.sourceDetail = `社区数据 · ${result.server.replace(/^https?:\/\//, '')}`
        } catch {
          if (!isActive()) return
          communitySegments = []
        }
      }
      if (communitySegments.length > 0) {
        data.source = 'community'
        data.segments = communitySegments
        data.sourceDetail = data.sourceDetail.startsWith('社区数据') ? data.sourceDetail : `社区数据（${communitySegments.length} 段）`
      } else {
        await fetchLocalFallback({ ...info, duration }, token)
        if (!isActive()) return
      }
      // Uploader intro rules
      data.segments = applyUploaderRules(data.segments)
      // Full video labels from source segments
      const full = data.segments.filter((seg) => categoryAction(seg.category || '') === 'full' || CATEGORY_MAP[seg.category || '']?.fullOnly)
      data.fullLabels = full.map((seg) => categoryLabel(seg.category || 'sponsor'))
      // Regex rules: whole-video labels/markers only, no skip/mute segments.
      for (const label of applyRegexRules()) {
        if (!data.fullLabels.includes(label)) data.fullLabels.push(label)
      }
      // Deduplicate and filter
      const seen = new Set<string>()
      data.segments = data.segments
        .filter((seg) => seg.end > seg.start + 0.3)
        .filter((seg) => {
          const id = keyId(seg)
          if (seen.has(id)) return false
          seen.add(id)
          return true
        })
        .sort((a, b) => a.start - b.start)
        .filter((seg) => {
          const action = seg.action || categoryAction(seg.category || 'sponsor')
          if (action === 'full' || action === 'poi' || seg.source === 'uploader') return true
          return seg.end - seg.start >= Math.max(0.5, config.minDuration ?? 0)
        })
      data.sourceDetail += ` · ${data.segments.filter((s) => s.action !== 'full').length} 个区间`
      bili.host.log(`jump refresh source=${data.source} segments=${data.segments.length} full=${data.fullLabels.length} key=${key}`)
    } catch (error) {
      if (!isActive()) return
      data.source = 'none'
      data.sourceDetail = `加载失败：${(error as Error)?.message || String(error)}`
    } finally {
      if (token === sessionToken) loading = false
      if (!destroyed && token === sessionToken) {
        renderPanel()
        renderNativeMarkers()
        // Immediately evaluate current position with the new dataset.
        const now = await bili.player.getCurrentTime().catch(() => currentTime)
        if (!destroyed && token === sessionToken && typeof now === 'number') handleTime(now)
      }
    }
  }

  function getActiveSegments(time: number): sources.Segment[] {
    return data.segments.filter((seg) => {
      const action = seg.action || categoryAction(seg.category || 'sponsor')
      if (action === 'full' || action === 'poi') return false
      return time >= seg.start - 0.35 && time < seg.end - 0.25
    })
  }

  function segmentMutedByMode(segment: sources.Segment): boolean {
    const mode = modeFor(config, segment.category || 'sponsor')
    return mode === 'auto' || mode === 'manual'
  }

  function skipTo(target: number, segment: sources.Segment, key: string, manual = false): Promise<void> {
    if (!bili.player || destroyed) return Promise.resolve()
    const token = sessionToken
    const keyAtCall = currentKey
    const isActive = (): boolean =>
      !destroyed && token === sessionToken && keyAtCall === currentKey
    return skipQueue.enqueue(async () => {
      if (!isActive() || !bili.player) return
      if (!manual && (currentTime < segment.start - 1 || currentTime >= segment.end - 0.25)) {
        return
      }
      const from = currentTime
      const label = categoryLabel(segment.category || 'sponsor')
      if (!manual) skipped.add(key)
      await runSkipSequence({
        target,
        isActive,
        seek: (value) => bili.player!.seek(value),
        getCurrentTime: () => bili.player!.getCurrentTime(),
        delay: (ms) => delay(ms),
        onBeforeSeek: () => markInternalSeek(),
        retryDelays: [500, 1100],
        tolerance: 2,
        onCompleted: () => {
          if (!isActive()) return
          if (!manual) {
            const saved = Math.max(0, Math.min(segment.end, target) - Math.max(segment.start, from))
            config.contributionSkipped = (config.contributionSkipped || 0) + 1
            config.contributionSavedSeconds = Math.round(((config.contributionSavedSeconds || 0) + saved) * 10) / 10
            void save()
          }
          lastUndo = { key, from, target, label }
          const savedLabel = `${label} ${fmt(segment.start)}–${fmt(segment.end)}`
          showNotice({
            id: `skip-${key}`,
            tone: 'done',
            heading: manual ? '手动跳过' : '已自动跳过',
            title: savedLabel,
            duration: config.noticeDuration,
            segment,
            votes: segment.uuid ? true : false,
            actions: [
              {
                label: '撤销',
                className: 'small',
                onClick: () => {
                  void undoSkip()
                }
              }
            ]
          })
        },
        onFailed: (error) => {
          if (!isActive()) return
          showNotice({
            id: `skip-${key}`,
            tone: 'warn',
            heading: '跳过失败',
            title: `${label}：${(error as Error)?.message || String(error)}`,
            duration: 4,
            showBar: true
          })
        }
      })
    })
  }

  async function undoSkip(): Promise<void> {
    if (!lastUndo || !bili.player || destroyed) return
    const target = lastUndo
    lastUndo = null
    skipped.add(target.key)
    const token = sessionToken
    const keyAtCall = currentKey
    markInternalSeek()
    try {
      await bili.player.seek(target.from)
      if (destroyed || token !== sessionToken || keyAtCall !== currentKey) return
      toast('success', '已撤销跳过')
    } catch {
      // Ignore.
    }
  }

  function skipCurrent(): void {
    if (destroyed) return
    const time = currentTime
    const candidate =
      data.segments.find((seg) => {
        const action = seg.action || categoryAction(seg.category || 'sponsor')
        if (action === 'full' || action === 'poi') return false
        return time >= seg.start - 0.5 && time < seg.end - 0.25
      }) || data.segments.find((seg) => seg.end > time + 1 && seg.action !== 'full')
    if (candidate) {
      manualSkipKeys.add(keyId(candidate))
      void skipTo(candidate.end, candidate, keyId(candidate), true)
    } else if (typeof data.jumpPoint === 'number') {
      void bili.player?.seek(data.jumpPoint)
    }
  }

  async function startSpeedUp(segment: sources.Segment, key: string): Promise<void> {
    if (!bili.player || destroyed || speedKey || speedStarting) return
    speedStarting = true
    const seq = ++speedStartSeq
    const epoch = playbackEpoch
    let current: number | null = null
    try {
      current = await bili.player.getRate()
    } catch {
      current = null
    }
    if (seq === speedStartSeq) speedStarting = false
    if (seq !== speedStartSeq || destroyed || epoch !== playbackEpoch) return
    if (speedKey || !activeKeys.includes(key)) return
    speedOriginalRate = typeof current === 'number' && current > 0 ? current : 1
    speedKey = key
    activeKeys = [key]
    const targetRate = Math.max(1.1, Math.min(16, config.speedUpMax || 3))
    showNotice({
      id: `speed-${key}`,
      tone: 'pink',
      heading: '倍速跳过中',
      title: `${categoryLabel(segment.category || 'sponsor')} ${fmt(segment.start)}–${fmt(segment.end)} · ${config.speedUpMax}x`,
      duration: Math.max(2, segment.end - currentTime + 1),
      segment,
      actions: [
        {
          label: '取消',
          className: 'small',
          onClick: () => cancelSpeedUp()
        },
        {
          label: '直接跳过',
          className: 'small primary',
          onClick: () => {
            stopSpeedUp()
            void skipTo(segment.end, segment, key, true)
          }
        }
      ]
    })
    try {
      await bili.player.setRate(targetRate)
    } catch {
      // Ignore.
    }
  }

  function stopSpeedUp(): void {
    speedStartSeq += 1
    speedStarting = false
    if (!speedKey) return
    const key = speedKey
    const targetRate = speedOriginalRate || 1
    speedKey = ''
    dismissNotice(`speed-${key}`)
    const player = bili.player
    if (!player || destroyed) return
    try {
      void Promise.resolve(player.setRate(targetRate)).catch(() => {})
    } catch {
      // Ignore.
    }
  }

  function cancelSpeedUp(): void {
    if (speedKey) {
      skipped.add(speedKey)
      manualShown.add(speedKey)
    }
    stopSpeedUp()
  }

  async function applyMute(_segment: sources.Segment, key: string, manual = false): Promise<void> {
    if (!config.muteEnabled || !bili.player || destroyed) return
    if (didMute && muteKeys.has(key)) return
    const epoch = playbackEpoch
    let muted: boolean | null = null
    try {
      muted = await bili.player.getMuted()
    } catch {
      muted = null
    }
    if (destroyed || epoch !== playbackEpoch || muted === null) return
    if (!manual && !activeKeys.includes(key)) return
    if (!didMute) {
      muteOriginalMuted = muted === true
      didMute = true
    }
    muteKeys.add(key)
    if (muted !== true) {
      try {
        await bili.player.setMuted(true)
      } catch {
        // Ignore.
      }
    }
  }

  function releaseMutes(): void {
    if (!didMute) return
    const targetMuted = muteOriginalMuted
    didMute = false
    muteKeys.clear()
    const player = bili.player
    if (!player || destroyed) return
    const epoch = playbackEpoch
    try {
      void Promise.resolve(player.getMuted())
        .then((muted) => {
          if (destroyed || epoch !== playbackEpoch) return
          if (muted !== true) return
          return player.setMuted(targetMuted)
        })
        .catch(() => {})
    } catch {
      // Ignore.
    }
  }

  function leaveSegment(key: string): void {
    dismissNotice(`manual-${key}`)
    if (muteKeys.has(key)) muteKeys.delete(key)
    manualShown.delete(key)
  }

  function handleTime(time: number): void {
    if (destroyed) return
    currentTime = time
    if (sliderHold && Math.abs(time - sliderHold.value) <= 1.5) sliderHold = null
    if (!data.bvid && !data.aid && !data.cid) return
    if (uiState.panelOpen) schedulePanelRender(250)
    const active = getActiveSegments(time)
    const nextKeys = active.map(keyId)
    for (const old of activeKeys) {
      if (!nextKeys.includes(old)) {
        if (speedKey === old) stopSpeedUp()
        if (muteKeys.has(old)) {
          muteKeys.delete(old)
          if (muteKeys.size === 0) releaseMutes()
        }
        leaveSegment(old)
      }
    }
    activeKeys = nextKeys
    if (speedKey && data.duration > 0) {
      const speedSeg = data.segments.find((seg) => keyId(seg) === speedKey)
      if (speedSeg && time >= speedSeg.end - 0.15) {
        const saved = Math.max(0, speedSeg.end - speedSeg.start)
        config.contributionSkipped = (config.contributionSkipped || 0) + 1
        config.contributionSavedSeconds = Math.round(((config.contributionSavedSeconds || 0) + saved) * 10) / 10
        void save()
        skipped.add(speedKey)
        stopSpeedUp()
      } else if (speedSeg && time < speedSeg.start - 1) {
        // Playhead moved back before the segment: stop speed-up without counting a contribution.
        stopSpeedUp()
      }
    }
    for (const seg of active) {
      const key = keyId(seg)
      const mode = modeFor(config, seg.category || 'sponsor')
      const action = (seg.action || categoryAction(seg.category || 'sponsor')) as ActionType
      if (mode === 'disabled' || mode === 'mark') continue
      const whitelisted = isWhitelisted()
      if (action === 'mute') {
        if (!config.muteEnabled) continue
        if (!whitelisted && mode === 'auto' && config.autoSkip && !manualSkipKeys.has(key)) {
          void applyMute(seg, key)
        }
        if (!whitelisted && !manualShown.has(key)) {
          manualShown.add(key)
          if (mode !== 'auto' || !config.autoSkip) {
            showNotice({
              id: `manual-${key}`,
              heading: '发现可静音片段',
              title: `${categoryLabel(seg.category || 'jumpscare')} ${fmt(seg.start)}–${fmt(seg.end)}`,
              duration: config.noticeDuration,
              segment: seg,
              actions: [
                {
                  label: '静音播放',
                  className: 'small primary',
                  onClick: () => {
                    manualSkipKeys.add(key)
                    void applyMute(seg, key, true)
                  }
                },
                { label: '忽略', className: 'small ghost', onClick: () => dismissNotice(`manual-${key}`) }
              ]
            })
          }
        }
        continue
      }
      if (action !== 'skip') continue
      if (whitelisted) continue
      if (manualSkipKeys.has(key)) continue
      if (mode === 'auto' && config.autoSkip) {
        if (skipped.has(key)) continue
        const canAuto = seg.source === 'community' || (seg.votes ?? 0) >= 2 || seg.source === 'uploader'
        if (!canAuto) {
          // Weak local signal: downgrade to manual prompt.
        } else {
          if (speedKey === key) continue
          if (config.speedUpEnabled && seg.end - time > 0.8 && seg.end - seg.start >= 0.5) {
            if (speedKey !== key) {
              void startSpeedUp(seg, key)
            }
            continue
          }
          if (speedKey) stopSpeedUp()
          void skipTo(seg.end, seg, key, false)
          continue
        }
      }
      if (!manualShown.has(key)) {
        manualShown.add(key)
        showNotice({
          id: `manual-${key}`,
          heading: '发现可跳过片段',
          title: `${categoryLabel(seg.category || 'sponsor')} ${fmt(seg.start)}–${fmt(seg.end)} · ${seg.votes ?? 0} 票`,
          duration: config.noticeDuration,
          segment: seg,
          votes: Boolean(seg.uuid),
          actions: [
            {
              label: '跳过',
              className: 'small primary',
              onClick: () => {
                manualSkipKeys.add(key)
                dismissNotice(`manual-${key}`)
                void skipTo(seg.end, seg, key, true)
              }
            },
            { label: '忽略', className: 'small ghost', onClick: () => dismissNotice(`manual-${key}`) }
          ]
        })
      }
    }
    if (!skipped.has('local-jump') && !isWhitelisted() && typeof data.jumpPoint === 'number') {
      if ((data.jumpVotes || 0) >= 2 && config.autoSkip && time > 1 && time < data.jumpPoint - 5) {
        skipped.add('local-jump')
        const from = time
        markInternalSeek()
        void bili.player?.seek(data.jumpPoint).catch(() => {})
        lastUndo = { key: 'local-jump', from, target: data.jumpPoint, label: '弹幕坐标' }
        showNotice({
          id: 'local-jump',
          tone: 'done',
          heading: '弹幕空降',
          title: `已跳转到 ${fmt(data.jumpPoint)}`,
          duration: config.noticeDuration,
          actions: [{ label: '撤销', className: 'small', onClick: () => void undoSkip() }]
        })
      }
    }
  }

  function renderNativeMarkers(): void {
    if (destroyed) return
    document
      .querySelectorAll(`.biliworkshop-jump-marker[data-biliworkshop-session="${options.hostId}"]`)
      .forEach((element) => element.remove())
    if (!duration || data.source === 'none') return
    const activeContainer = options.getContainer()
    const bar =
      (activeContainer?.querySelector('.bpx-player-progress-point-wrap') as HTMLElement | null) ||
      (document.querySelector('.bpx-player-progress-point-wrap') as HTMLElement | null)
    if (!bar) return
    const addMarker = (start: number, end: number, color: string, opacity = 0.92): void => {
      const marker = document.createElement('div')
      marker.className = 'biliworkshop-jump-marker'
      marker.dataset.biliworkshopSession = options.hostId
      const left = Math.max(0, Math.min(100, (start / duration) * 100))
      const width = Math.max(0.25, Math.min(100 - left, ((end - start) / duration) * 100))
      marker.style.cssText =
        `position:absolute;left:${left}%;width:${width}%;top:0;bottom:0;background:${color};` +
        `opacity:${opacity};pointer-events:none;z-index:6;border-radius:1px;`
      bar.appendChild(marker)
    }
    for (const seg of data.segments) {
      const action = seg.action || categoryAction(seg.category || 'sponsor')
      if (action === 'full') continue
      addMarker(seg.start, action === 'poi' ? seg.start + 1 : seg.end, categoryColor(seg.category || 'sponsor'), action === 'poi' ? 1 : 0.92)
    }
    if (typeof data.jumpPoint === 'number') addMarker(data.jumpPoint, data.jumpPoint + 2, '#3ea7ff')
  }

  function renderPanel(): void {
    if (destroyed) return
    const active = activeKeys.length > 0
    setDotState(data.source === 'none' ? '' : active ? 'brand' : 'ok')
    const view = uiState.panelView
    view.subtitle = hostSubtitleText()
    view.skipDisabled = computeSkipDisabled()
    view.submitDisabled = computeSubmitDisabled()
    view.statusText = panelStatusText()
    view.sourceDetail = data.sourceDetail || '等待视频…'
    view.tags = buildPanelTags()
    if (duration > 0) {
      const value = Math.max(0, Math.min(duration, displayPanelTime()))
      view.timeline = { max: duration, value, disabled: !bili.player }
    } else {
      view.timeline = null
    }
    const rows: PanelRow[] = []
    if (typeof data.jumpPoint === 'number') {
      const isCurrent = Math.abs(currentTime - data.jumpPoint) < 2
      rows.push({
        key: 'seg-jump',
        kind: 'jump',
        color: '#3ea7ff',
        name: '弹幕坐标',
        meta: `${fmt(data.jumpPoint)} · ${data.jumpVotes} 票`,
        current: isCurrent,
        done: false,
        actionLabel: '跳转',
        jumpPoint: data.jumpPoint,
        canVote: false
      })
    }
    const sorted = [...data.segments].sort((a, b) => a.start - b.start)
    const actionable = sorted.filter((seg) => seg.action !== 'full')
    for (const seg of actionable) {
      const key = keyId(seg)
      const category = seg.category || 'sponsor'
      const action = (seg.action || categoryAction(category)) as ActionType
      const isCurrent = currentTime >= seg.start - 0.35 && currentTime < seg.end - 0.25
      const isDone = skipped.has(key)
      const mode = modeFor(config, category)
      const name = `${categoryLabel(category)}${action === 'mute' ? ' · 静音' : action === 'poi' ? ' · 高能' : ''}`
      const metaText = `${fmt(seg.start)}–${fmt(seg.end)} · ${seg.votes ?? 0} 票 · ${modeLabel(mode)}`
      rows.push({
        key: `seg-${key}`,
        kind: 'segment',
        color: categoryColor(category),
        name,
        meta: metaText,
        current: isCurrent,
        done: isDone,
        actionLabel: action === 'mute' ? '静音' : action === 'poi' ? '空降' : '跳过',
        segment: seg,
        canVote: Boolean(seg.uuid)
      })
    }
    view.rows = rows
    view.emptyText =
      rows.length === 0
        ? data.source === 'none'
          ? '这个视频暂时没有空降数据。可以手动提交一个片段，或在上方安装规则。'
          : '没有可处理的片段。'
        : ''
  }

  // ---------- Hotkeys ----------
  function matchHotkey(event: KeyboardEvent, expression: string): boolean {
    const parts = String(expression || '').split('+').map((p) => p.trim().toLowerCase()).filter(Boolean)
    if (parts.length === 0) return false
    const key = parts[parts.length - 1]
    const needAlt = parts.includes('alt')
    const needCtrl = parts.includes('ctrl') || parts.includes('control')
    const needShift = parts.includes('shift')
    const actual = event.key.toLowerCase()
    if (event.altKey !== needAlt || event.ctrlKey !== needCtrl || event.shiftKey !== needShift) return false
    return actual === key || (key === 'space' && event.code === 'Space')
  }

  function isEditableEventTarget(event: KeyboardEvent): boolean {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : []
    const nodes = path.length > 0 ? path : [event.target]
    for (const node of nodes) {
      if (!node || typeof node !== 'object' || !('tagName' in (node as any))) continue
      const el = node as HTMLElement
      const tag = String(el.tagName || '').toUpperCase()
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
      if (el.isContentEditable) return true
    }
    return false
  }

  function onKeydown(event: KeyboardEvent): void {
    if (isEditableEventTarget(event)) return
    // While the submit dialog is open, let Ant Modal handle Esc and block panel hotkeys.
    if (uiState.submitOpen || submitOpening) return
    if (matchHotkey(event, config.hotkeys.toggle || 'Alt+J')) {
      event.preventDefault()
      togglePanel()
    } else if (matchHotkey(event, config.hotkeys.skip || 'Alt+S')) {
      event.preventDefault()
      skipCurrent()
    } else if (matchHotkey(event, config.hotkeys.undo || 'Alt+Z')) {
      event.preventDefault()
      void undoSkip()
    } else if (matchHotkey(event, config.hotkeys.submit || 'Alt+U')) {
      event.preventDefault()
      openSubmit()
    } else if (matchHotkey(event, config.hotkeys.highlight || 'Alt+H')) {
      event.preventDefault()
      const nextPoi = data.segments.find((seg) => (seg.category === 'poi_highlight' || seg.action === 'poi') && seg.start > currentTime + 1)
      if (nextPoi) {
        lastUndo = { key: keyId(nextPoi), from: currentTime, target: nextPoi.start, label: '高能时刻' }
        void bili.player?.seek(nextPoi.start)
      }
    } else if (event.key === 'Escape' && (uiState.panelOpen || panelOpening)) {
      togglePanel(false)
    }
  }

  // ---------- Boot ----------
  createPlayerUi()
  renderPanel()
  startNativeLauncher()
  window.addEventListener('keydown', onKeydown, true)

  const onTime = (value: unknown): void => {
    if (typeof value === 'number' && Number.isFinite(value)) handleTime(value)
  }
  const playerDisposers: Array<() => void> = []
  const trackPlayerEvent = (eventName: string, callback: (payload?: unknown) => void): void => {
    const dispose = bili.player.on(eventName, callback)
    if (typeof dispose === 'function') playerDisposers.push(dispose)
  }
  try {
    trackPlayerEvent('timeupdate', onTime)
    trackPlayerEvent('seeked', (payload?: unknown) => {
      if (destroyed) return
      const token = sessionToken
      const keyAtCall = currentKey
      const payloadTime =
        typeof payload === 'number' && Number.isFinite(payload) ? payload : null
      const applySeeked = (v: number): void => {
        if (destroyed || token !== sessionToken || keyAtCall !== currentKey) return
        if (typeof v !== 'number' || !Number.isFinite(v)) return
        const internal = consumeInternalSeek()
        if (!internal && !config.skipOnSeek) {
          for (const seg of getActiveSegments(v)) {
            const key = keyId(seg)
            manualShown.add(key)
            manualSkipKeys.add(key)
          }
        }
        handleTime(v)
      }
      if (payloadTime !== null) {
        // Handle synchronously so a following timeupdate callback in the same
        // shared sampler tick cannot auto-process a user seek first.
        applySeeked(payloadTime)
        return
      }
      void bili.player
        ?.getCurrentTime()
        .then((value: unknown) => {
          const v = typeof value === 'number' && Number.isFinite(value) ? value : payloadTime
          if (v !== null) applySeeked(v)
        })
        .catch(() => {})
    })
    trackPlayerEvent('pause', () => {
      if (speedKey) cancelSpeedUp()
    })
  } catch {
    // Player events are optional when the native bridge is still initializing.
  }

  const poll = window.setInterval(async () => {
    if (destroyed || !bili.player) return
    const token = sessionToken
    tryInjectNative()
    try {
      const manifest = (await bili.player.getManifest()) as Record<string, unknown> | null
      if (destroyed || token !== sessionToken) return
      if (manifest && typeof manifest.cid === 'number') {
        const cid = manifest.cid
        const bv = typeof manifest.bvid === 'string' ? manifest.bvid : ''
        const key = `${bv || manifest.aid || '?'}:${cid}`
        if (key !== currentKey) void refreshVideo()
      }
    } catch {
      // Ignore.
    }
  }, 1200)
  manifestPolling = poll
  const unsubscribeSettings =
    typeof bili.settings?.onChange === 'function'
      ? bili.settings.onChange((next: Partial<JumpSettings>) => applyRuntimeSettings(next))
      : () => {}

  const cleanup = (): void => {
    if (destroyed) return
    destroyed = true
    sessionToken += 1
    playbackEpoch += 1
    internalSeekUntil = 0
    internalSeekPending = 0
    skipQueue.reset()
    cancelPendingDelays()
    window.clearInterval(manifestPolling)
    window.clearInterval(poll)
    cancelPanelRenderTimer()
    panelOpenToken += 1
    submitOpenToken += 1
    panelOpening = false
    submitOpening = false
    uiState.panelOpen = false
    uiState.submitOpen = false
    uiState.panelMouse = null
    uiState.submitMouse = null
    submitState = null
    clearStoredPanelPosition()
    stopNativeLauncher()
    for (const dispose of playerDisposers) {
      try {
        dispose()
      } catch {
        // Ignore player listener cleanup failures.
      }
    }
    playerDisposers.length = 0
    window.removeEventListener('keydown', onKeydown, true)
    clearNotices()
    restorePlayback(true)
    if (ui) {
      disposeAntApp(ui)
      ui = null
    }
    uiHost?.remove()
    uiHost = null
    loading = false
    manualShown.clear()
    skipped.clear()
    manualSkipKeys.clear()
    muteKeys.clear()
    activeKeys = []
    activeNoticeKeys.clear()
    document
      .querySelectorAll(`.biliworkshop-jump-marker[data-biliworkshop-session="${options.hostId}"]`)
      .forEach((element) => element.remove())
    unsubscribeSettings()
  }

  // Initial load
  const initial = await bili.player.getCurrentTime().catch(() => 0)
  if (!destroyed && typeof initial === 'number') currentTime = initial
  void bili.player.getDuration().then((d: number) => {
    if (!destroyed && typeof d === 'number' && d > 0) duration = d
  }).catch(() => {})
  void refreshVideo(true)

  return cleanup
}

/* ------------------------------------------------------------------ */
/* Index page: thumbnail labels + port pill + launcher                 */
/* ------------------------------------------------------------------ */

function bvFromText(text: string): string[] {
  return [...new Set(String(text || '').match(/BV[0-9A-Za-z]{10}/g) || [])]
}

function currentPageBv(): string {
  const hash = location.hash || ''
  const match = hash.match(/BV[0-9A-Za-z]{10}/)
  return match ? match[0] : ''
}

async function startIndexPage(): Promise<void> {
  if (!bili?.dom) return
  let config = await loadConfig()
  let destroyed = false
  const syncRuntimeFromStorage = async (): Promise<void> => {
    const stored = await readRuntimeStorage()
    if (destroyed) return
    applyRuntimeSnapshot(config, stored)
  }
  const applyRuntimeSettings = (next: Partial<JumpSettings>): void => {
    if (destroyed) return
    config = applySettings(config, next || {})
    scanThumbnails(true)
    scanPortPill()
    void syncRuntimeFromStorage()
  }
  const mountId = bili.dom.mount({ id: 'biliworkshop-jump-index' })
  const host = document.getElementById(mountId)
  const root = host?.shadowRoot
  if (!host || !root) return

  const indexState = reactive<IndexUiState>({
    panelOpen: false,
    panelMouse: null,
    stat: '',
    resetKey: location.hash || ''
  })
  let lastIndexRoute = location.hash || ''
  try {
    window.localStorage.removeItem(INDEX_PANEL_STORAGE_KEY)
  } catch {
    // Ignore storage failures.
  }
  let indexPanelOpening = false
  let indexOpenToken = 0
  let rootUi: AntAppHandle | null = null
  let fixedHost: HTMLDivElement | null = null
  let fixedUi: AntAppHandle | null = null
  let fallbackHost: HTMLDivElement | null = null
  let fallbackUi: AntAppHandle | null = null
  let indexLauncherDesired = true
  let fixedSyncFrame = 0
  let fixedObserver: MutationObserver | null = null
  let queueEpoch = 0

  const fallbackState: LaunchButtonState = {
    width: '46px',
    height: '46px',
    minHeight: '46px',
    marginTop: '0',
    padding: '0',
    iconSize: 26,
    borderRadius: '12px',
    background: 'var(--bg1, #fff)',
    color: 'var(--text1, #18191c)',
    border: '1px solid var(--line_regular, rgba(0, 0, 0, 0.08))',
    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.06)'
  }

  const indexActions: IndexUiActions = {
    onPanelClose: () => closeIndexPanel(),
    onRescan: () => {
      scanThumbnails(true)
      scanPortPill()
    },
    onRefreshCache: () => {
      if (destroyed) return
      queueEpoch += 1
      thumbQueue.length = 0
      queued.clear()
      activeFetches = 0
      badgeCache.clear()
      scanThumbnails(true)
    }
  }
  try {
    rootUi = createAntApp(root, () =>
      h(IndexUiRoot, { state: indexState, actions: indexActions })
    )
  } catch (error) {
    bili?.host?.log?.(`jump index ui create error: ${(error as Error)?.stack || String(error)}`)
  }

  function closeIndexPanel(): void {
    indexOpenToken += 1
    indexPanelOpening = false
    indexState.panelOpen = false
  }

  function resetIndexUiForRoute(): void {
    const next = location.hash || ''
    if (next === lastIndexRoute) return
    lastIndexRoute = next
    closeIndexPanel()
    indexState.panelMouse = null
    indexState.resetKey = next
    try {
      window.localStorage.removeItem(INDEX_PANEL_STORAGE_KEY)
    } catch {
      // Ignore storage failures.
    }
  }

  function launchFallbackPoint(): MousePoint {
    return (
      hostCenterPoint(fixedHost) ||
      hostCenterPoint(fallbackHost) || {
        x: window.scrollX + window.innerWidth - 45,
        y: window.scrollY + window.innerHeight - 165
      }
    )
  }

  function openIndexPanel(origin?: MousePoint | null): void {
    if (destroyed) return
    const point = normalizeMousePoint(origin) || launchFallbackPoint()
    indexOpenToken += 1
    const token = indexOpenToken
    indexPanelOpening = true
    indexState.panelMouse = point
    void waitNextPaint().then(() => {
      if (destroyed || token !== indexOpenToken) return
      indexPanelOpening = false
      indexState.panelOpen = true
    })
  }

  function toggleIndexPanel(force?: boolean, origin?: MousePoint | null): void {
    const isOpen = indexState.panelOpen || indexPanelOpening
    const next = force === undefined ? !isOpen : force
    if (!next) {
      closeIndexPanel()
      return
    }
    if (isOpen) return
    openIndexPanel(origin)
  }

  function measureFixedState(template: HTMLButtonElement | null): LaunchButtonState {
    const computed = template ? window.getComputedStyle(template) : null
    const boxSize = computed?.width && computed.width !== 'auto' ? computed.width : '44px'
    const boxHeight = computed?.height && computed.height !== 'auto' ? computed.height : '44px'
    const templateBackground = computed?.backgroundColor
    const backgroundColor =
      templateBackground &&
      templateBackground !== 'transparent' &&
      templateBackground !== 'rgba(0, 0, 0, 0)'
        ? templateBackground
        : 'var(--bg1, #fff)'
    const templateIcon = template?.querySelector<HTMLElement>(
      'svg, [class*="icon-"], .bpx-common-svg-icon'
    )
    const templateIconRect = templateIcon?.getBoundingClientRect()
    const iconSize =
      templateIconRect && templateIconRect.width >= 8 && templateIconRect.height >= 8
        ? Math.round(Math.min(templateIconRect.width, templateIconRect.height))
        : 24
    return {
      width: boxSize,
      height: boxHeight,
      minHeight: computed?.minHeight && computed.minHeight !== '0px' ? computed.minHeight : boxHeight,
      marginTop: computed?.marginTop || '6px',
      padding: computed?.padding || '4px 0',
      iconSize,
      borderRadius: computed?.borderRadius || '8px',
      background: backgroundColor,
      color: computed?.color || 'var(--text1, #18191c)',
      border: computed?.border || '1px solid var(--line_regular, rgba(0, 0, 0, 0.08))',
      boxShadow: computed?.boxShadow || '0 0 30px #0000001a'
    }
  }

  function applyFixedHostStyle(el: HTMLDivElement, state: LaunchButtonState): void {
    el.style.boxSizing = 'border-box'
    el.style.position = 'relative'
    el.style.display = 'inline-flex'
    el.style.alignItems = 'center'
    el.style.justifyContent = 'center'
    el.style.flex = 'none'
    el.style.width = state.width
    el.style.height = state.height
    el.style.minHeight = state.minHeight
    el.style.marginTop = state.marginTop
    el.style.padding = '0'
  }

  function createFixedHost(template: HTMLButtonElement | null): void {
    if (fixedHost) return
    const el = document.createElement('div')
    el.className = 'bw-jump-fixed-host'
    el.setAttribute('data-biliworkshop-jump', 'fixed')
    const state = reactive<LaunchButtonState>(measureFixedState(template))
    applyFixedHostStyle(el, state)
    try {
      const shadow = el.attachShadow({ mode: 'open' })
      fixedUi = createAntApp(shadow, () =>
        h(FixedLaunchButton, {
          state,
          onClick: (event: MouseEvent) => {
            toggleIndexPanel(undefined, mousePointFromEvent(event) || hostCenterPoint(el))
          }
        })
      )
    } catch (error) {
      bili?.host?.log?.(
        `jump fixed button ui create error: ${(error as Error)?.stack || String(error)}`
      )
    }
    fixedHost = el
  }

  function createFallbackHost(): void {
    if (fallbackHost) return
    const el = document.createElement('div')
    el.className = 'bw-jump-fallback-host'
    el.setAttribute('data-biliworkshop-jump', 'fallback')
    el.style.position = 'fixed'
    el.style.right = '22px'
    el.style.bottom = '142px'
    el.style.width = fallbackState.width
    el.style.height = fallbackState.height
    el.style.zIndex = '2147482999'
    el.style.display = 'none'
    const state = reactive<LaunchButtonState>({ ...fallbackState })
    try {
      const shadow = el.attachShadow({ mode: 'open' })
      fallbackUi = createAntApp(shadow, () =>
        h(FallbackLaunchButton, {
          state,
          onClick: (event: MouseEvent) => {
            toggleIndexPanel(undefined, mousePointFromEvent(event) || hostCenterPoint(el))
          }
        })
      )
    } catch (error) {
      bili?.host?.log?.(
        `jump fallback button ui create error: ${(error as Error)?.stack || String(error)}`
      )
    }
    fallbackHost = el
    ;(document.body || document.documentElement).appendChild(el)
  }

  const syncIndexLauncher = (): void => {
    if (!indexLauncherDesired) {
      if (fallbackHost) fallbackHost.style.display = 'none'
      fixedHost?.remove()
      if (indexState.panelOpen || indexPanelOpening) closeIndexPanel()
      return
    }
    const wrapper = document.querySelector<HTMLElement>('.fixed_buttons--wrapper-btns')
    if (!wrapper) {
      fixedHost?.remove()
      if (!fallbackHost) createFallbackHost()
      fallbackHost.style.display = 'block'
      return
    }
    if (fallbackHost) fallbackHost.style.display = 'none'
    if (!fixedHost) {
      const template = wrapper.querySelector<HTMLButtonElement>(':scope > button')
      createFixedHost(template)
    }
    if (
      fixedHost &&
      (fixedHost.parentElement !== wrapper || wrapper.firstElementChild !== fixedHost)
    ) {
      wrapper.insertBefore(fixedHost, wrapper.firstChild)
    }
  }

  const scheduleFixedSync = (): void => {
    if (destroyed || fixedSyncFrame) return
    fixedSyncFrame = window.requestAnimationFrame(() => {
      fixedSyncFrame = 0
      if (destroyed) return
      syncIndexLauncher()
    })
  }

  let selectedCleanup: (() => void) | null = null
  let selectedContainer: HTMLElement | null = null
  let selectedTarget: HTMLElement | null = null
  let selectedMounting = false
  let selectedToken = 0
  let selectedMissingLogged = ''

  const setIndexLauncherVisible = (show: boolean): void => {
    indexLauncherDesired = show
    syncIndexLauncher()
  }

  const teardownSelectedSession = (): void => {
    selectedToken += 1
    selectedMounting = false
    selectedTarget = null
    selectedContainer = null
    const cleanup = selectedCleanup
    selectedCleanup = null
    if (cleanup) {
      try {
        cleanup()
      } catch {
        // Ignore session cleanup errors during SPA navigation.
      }
    }
  }

  const syncSelectedSession = (): void => {
    if (destroyed) return
    if (!isSelectedRoute()) {
      if (selectedCleanup || selectedMounting || selectedContainer) teardownSelectedSession()
      setIndexLauncherVisible(true)
      return
    }
    setIndexLauncherVisible(false)
    const container = findSelectedPlayerContainer()
    if (!container) {
      if (selectedTarget?.isConnected) return
      if (selectedCleanup || selectedMounting || selectedContainer) teardownSelectedSession()
      if (selectedMissingLogged !== location.hash) {
        selectedMissingLogged = location.hash
        bili?.host?.log?.('jump selected route waiting for player container')
      }
      return
    }
    selectedMissingLogged = ''
    if (selectedContainer === container && selectedCleanup) return
    if (selectedMounting && selectedTarget === container) return

    teardownSelectedSession()
    selectedTarget = container
    selectedMounting = true
    const token = selectedToken
    void mountPlayerSession({
      hostId: 'biliworkshop-jump-selected',
      getContainer: () =>
        selectedTarget && selectedTarget.isConnected ? selectedTarget : findSelectedPlayerContainer()
    })
      .then((cleanup) => {
        if (token !== selectedToken || !container.isConnected || !isSelectedRoute()) {
          cleanup()
          return
        }
        selectedCleanup = cleanup
        selectedContainer = container
        selectedMounting = false
      })
      .catch((error) => {
        if (token === selectedToken) {
          selectedMounting = false
          selectedTarget = null
        }
        bili?.host?.log?.(`jump selected session error: ${(error as Error)?.stack || String(error)}`)
      })
  }

  const badgeCache = new Map<string, { ts: number; labels: Array<{ category: string; action: string }>; full: string[] }>()
  const thumbQueue: string[] = []
  const queued = new Set<string>()
  let activeFetches = 0
  let lastScan = 0
  let lastHref = ''

  function labelText(entry: { labels: Array<{ category: string; action: string }>; full: string[] }): string {
    const names = new Set<string>()
    for (const label of entry.labels) names.add(categoryLabel(label.category))
    for (const label of entry.full) names.add(label)
    return [...names].slice(0, 3).join(' · ')
  }

  function applyBadge(anchor: HTMLAnchorElement, entry: { labels: Array<{ category: string; action: string }>; full: string[] }): void {
    if (destroyed || !anchor.isConnected) return
    const card = (anchor.closest('.bili-video-card, .video-page-card-small, .feed-card, .bili-video-card__wrap, .video-card') || anchor.parentElement) as HTMLElement | null
    if (!card) return
    let badge = card.querySelector<HTMLElement>('.bw-jump-badge')
    const text = labelText(entry)
    if (!text) {
      badge?.remove()
      return
    }
    if (!badge) {
      if (getComputedStyle(card).position === 'static') card.style.position = 'relative'
      badge = document.createElement('div')
      badge.className = 'bw-jump-badge'
      badge.style.cssText =
        'position:absolute;left:6px;top:6px;z-index:12;display:inline-flex;align-items:center;gap:4px;max-width:calc(100% - 12px);padding:2px 7px 2px 4px;border-radius:999px;background:rgba(13,27,42,.82);color:#fff;font:600 12px/1.5 "Microsoft YaHei UI",system-ui,sans-serif;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 4px 12px rgba(0,0,0,.25)'
      const img = document.createElement('img')
      img.src = LOGO
      img.alt = ''
      img.style.cssText = 'width:16px;height:16px;display:block;flex:none'
      const span = document.createElement('span')
      span.style.cssText = 'overflow:hidden;text-overflow:ellipsis'
      badge.append(img, span)
      card.appendChild(badge)
    }
    const span = badge.querySelector('span')
    if (span) span.textContent = text
  }

  function processQueue(): void {
    if (destroyed || activeFetches >= 2 || thumbQueue.length === 0) return
    const bvid = thumbQueue.shift()!
    const epoch = queueEpoch
    activeFetches += 1
    const stillActive = (): boolean => !destroyed && epoch === queueEpoch
    api.queryCommunity(bvid, undefined, config, false, stillActive)
      .then(async (result) => {
        if (!stillActive()) return
        const full: string[] = []
        const labels: Array<{ category: string; action: string }> = []
        const seen = new Set<string>()
        for (const seg of result.segments) {
          if (!seen.has(seg.category || 'sponsor')) {
            seen.add(seg.category || 'sponsor')
            labels.push({ category: seg.category || 'sponsor', action: seg.action || categoryAction(seg.category || 'sponsor') })
          }
          if (categoryAction(seg.category || '') === 'full' && !full.includes(categoryLabel(seg.category || ''))) full.push(categoryLabel(seg.category || ''))
        }
        const entry = { ts: Date.now(), labels, full }
        badgeCache.set(bvid, entry)
        queued.delete(bvid)
        try {
          await bili.storage?.set(`jump:label:${bvid}`, entry)
        } catch {
          // Ignore.
        }
        if (!stillActive()) return
        document.querySelectorAll<HTMLAnchorElement>(`a[href*="${bvid}"]`).forEach((anchor) => applyBadge(anchor, entry))
      })
      .catch(() => {
        if (stillActive()) queued.delete(bvid)
      })
      .finally(() => {
        if (!stillActive()) return
        activeFetches = Math.max(0, activeFetches - 1)
        processQueue()
      })
  }

  async function enqueueLabel(bvid: string): Promise<boolean> {
    if (destroyed) return false
    const epoch = queueEpoch
    const stillActive = (): boolean => !destroyed && epoch === queueEpoch
    if (badgeCache.has(bvid)) return true
    try {
      const cached = await bili.storage?.get<{ ts: number; labels: any[]; full: string[] }>(`jump:label:${bvid}`)
      if (!stillActive()) return false
      if (cached && Date.now() - cached.ts < 12 * 60 * 60 * 1000) {
        badgeCache.set(bvid, cached)
        return true
      }
    } catch {
      // Ignore.
    }
    if (!stillActive()) return false
    if (!queued.has(bvid) && thumbQueue.length < 40) {
      queued.add(bvid)
      thumbQueue.push(bvid)
      processQueue()
    }
    return false
  }

  function scanThumbnails(force = false): void {
    if (destroyed) return
    if (!config.thumbnailLabels) {
      document.querySelectorAll('.bw-jump-badge').forEach((el) => el.remove())
      return
    }
    const epoch = queueEpoch
    const anchors = [...document.querySelectorAll<HTMLAnchorElement>('a[href*="/video/BV"]')]
    let known = 0
    for (const anchor of anchors) {
      const bv = bvFromText(anchor.getAttribute('href') || '')[0]
      if (!bv) continue
      const cached = badgeCache.get(bv)
      if (cached) {
        applyBadge(anchor, cached)
        known += 1
      } else {
        void enqueueLabel(bv).then((ok) => {
          if (destroyed || epoch !== queueEpoch) return
          if (ok) {
            const entry = badgeCache.get(bv)
            if (entry) applyBadge(anchor, entry)
            else if (!badgeCache.has(bv)) {
              const emptyEntry = { ts: Date.now(), labels: [], full: [] }
              badgeCache.set(bv, emptyEntry)
            }
          }
        })
      }
    }
    const nextStat = `当前页发现 ${anchors.length} 个视频卡片，已命中 ${known} 个空降标签。`
    if (nextStat !== indexState.stat) indexState.stat = nextStat
  }

  function scanPortPill(): void {
    if (destroyed) return
    if (!config.portPill) {
      document.querySelectorAll('.bw-jump-port-pill').forEach((el) => el.remove())
      return
    }
    const bv = currentPageBv()
    if (!bv) return
    const containers = [...document.querySelectorAll<HTMLElement>('#v_desc, .desc-info-text, .video-desc-container, .basic-desc-info, .desc-info, .video-info-container')]
    for (const container of containers) {
      if (container.querySelector('.bw-jump-port-pill')) continue
      const other = bvFromText(container.textContent || '').find((item) => item !== bv)
      if (!other) continue
      const pill = document.createElement('button')
      pill.type = 'button'
      pill.className = 'bw-jump-port-pill'
      pill.style.cssText =
        'display:inline-flex;align-items:center;gap:6px;margin:6px 0 0;padding:4px 10px 4px 6px;border:1px solid rgba(0,174,236,.35);border-radius:999px;background:rgba(0,174,236,.08);color:#0088bd;font:600 12px/1.5 "Microsoft YaHei UI",system-ui,sans-serif;cursor:pointer'
      const img = document.createElement('img')
      img.src = LOGO
      img.alt = ''
      img.style.cssText = 'width:16px;height:16px'
      pill.append(img, document.createTextNode(`空降助手 · 发现原视频 ${other}，点击绑定`))
      pill.addEventListener('click', async (event) => {
        event.preventDefault()
        event.stopPropagation()
        if (destroyed) return
        const nextPortMap = { ...config.portMap, [bv]: other }
        try {
          const saved = await bili.settings?.update?.({ portMap: nextPortMap })
          if (destroyed || !pill.isConnected) return
          config = applySettings(config, (saved || { portMap: nextPortMap }) as Partial<JumpSettings>)
        } catch {
          if (destroyed || !pill.isConnected) return
          config.portMap = nextPortMap
        }
        pill.textContent = `空降助手 · 已绑定原视频 ${other}`
        showToast(rootUi, 'success', '已绑定原视频，打开播放页后按原视频查询空降数据')
      })
      container.appendChild(pill)
    }
  }

  function tick(): void {
    if (destroyed) return
    if (Date.now() - lastScan > 1400) {
      lastScan = Date.now()
      const href = location.href
      if (href !== lastHref) {
        lastHref = href
        resetIndexUiForRoute()
        document.querySelectorAll('.bw-jump-port-pill').forEach((el) => el.remove())
      }
      scanThumbnails()
      scanPortPill()
      syncIndexLauncher()
    }
  }
  const unsubscribeSettings =
    typeof bili.settings?.onChange === 'function'
      ? bili.settings.onChange((next: Partial<JumpSettings>) => applyRuntimeSettings(next))
      : () => {}
  const unregisterActions = registerSettingsActions(
    () => config,
    () => {
      scanThumbnails(true)
      scanPortPill()
    }
  )
  syncSelectedSession()
  fixedObserver = new MutationObserver(scheduleFixedSync)
  fixedObserver.observe(document.body || document.documentElement, { childList: true, subtree: true })
  syncIndexLauncher()
  const onHashChange = (): void => {
    resetIndexUiForRoute()
    syncSelectedSession()
  }
  window.addEventListener('hashchange', onHashChange)
  const selectedTimer = window.setInterval(syncSelectedSession, 300)
  tick()
  const tickTimer = window.setInterval(tick, 1400)
  const cleanup = (): void => {
    if (destroyed) return
    destroyed = true
    queueEpoch += 1
    thumbQueue.length = 0
    queued.clear()
    activeFetches = 0
    window.clearInterval(tickTimer)
    window.clearInterval(selectedTimer)
    window.removeEventListener('hashchange', onHashChange)
    if (fixedSyncFrame) window.cancelAnimationFrame(fixedSyncFrame)
    fixedSyncFrame = 0
    fixedObserver?.disconnect()
    fixedObserver = null
    teardownSelectedSession()
    unsubscribeSettings()
    unregisterActions()
    document.querySelectorAll('.bw-jump-badge, .bw-jump-port-pill').forEach((element) => element.remove())
    indexOpenToken += 1
    indexPanelOpening = false
    indexState.panelOpen = false
    indexState.panelMouse = null
    try {
      window.localStorage.removeItem(INDEX_PANEL_STORAGE_KEY)
    } catch {
      // Ignore storage failures.
    }
    if (fixedUi) {
      disposeAntApp(fixedUi)
      fixedUi = null
    }
    fixedHost?.remove()
    fixedHost = null
    if (fallbackUi) {
      disposeAntApp(fallbackUi)
      fallbackUi = null
    }
    fallbackHost?.remove()
    fallbackHost = null
    if (rootUi) {
      disposeAntApp(rootUi)
      rootUi = null
    }
    if (host) host.remove()
  }
  if (typeof bili.host?.onDispose === 'function') bili.host.onDispose(cleanup)
  window.addEventListener('pagehide', cleanup, { once: true })
}

if (bili) {
  bili.host.log(`jump v${VERSION} loaded page=${PAGE} dom=${typeof bili.dom} player=${typeof bili.player} storage=${typeof bili.storage} http=${typeof bili.http}`)
  const boot = (): void => {
    if (PAGE === 'player') {
      void mountPlayerSession({
        hostId: 'biliworkshop-jump',
        getContainer: findStandalonePlayerContainer
      })
        .then((cleanup) => {
          const dispose = (): void => cleanup()
          window.addEventListener('pagehide', dispose, { once: true })
          if (typeof bili.host?.onDispose === 'function') bili.host.onDispose(dispose)
        })
        .catch((error) =>
          bili?.host?.log?.(`jump player start error: ${(error as Error)?.stack || String(error)}`)
        )
    }
    else if (PAGE === 'index') void startIndexPage().catch((error) => bili?.host?.log?.(`jump index start error: ${(error as Error)?.stack || String(error)}`))
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true })
  else boot()
}
