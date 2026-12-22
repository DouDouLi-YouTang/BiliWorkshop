// SPDX-License-Identifier: GPL-3.0-only
/// <reference types="@biliworkshop/sdk" />

export type ActionType = 'skip' | 'mute' | 'full' | 'poi'
export type SkipMode = 'auto' | 'manual' | 'disabled' | 'mark'

export interface CategoryDef {
  id: string
  label: string
  desc: string
  color: string
  support: ActionType[]
  group?: string
  fullOnly?: boolean
}

export const CATEGORIES: CategoryDef[] = [
  {
    id: 'sponsor',
    label: '赞助广告',
    desc: '恰饭口播、品牌赞助、商单推广',
    color: '#00a1d6',
    support: ['skip', 'mute', 'full']
  },
  {
    id: 'selfpromo',
    label: '自我推广',
    desc: 'UP 主自己的商品、周边、二店或其它频道',
    color: '#00c2a8',
    support: ['skip', 'mute', 'full']
  },
  {
    id: 'exclusive_access',
    label: '独占内容',
    desc: '仅在会员、提前观看或独家渠道提供的内容（整片标签）',
    color: '#f59e0b',
    support: ['full'],
    fullOnly: true
  },
  {
    id: 'interaction',
    label: '三连提醒',
    desc: '求点赞、投币、收藏、关注、转发',
    color: '#fb7299',
    support: ['skip', 'mute']
  },
  {
    id: 'poi_highlight',
    label: '高能时刻',
    desc: '精彩片段与高能点，支持一键跳转',
    color: '#e056fd',
    support: ['poi']
  },
  {
    id: 'intro',
    label: '片头',
    desc: '开场动画、片头曲、频道开场',
    color: '#8b5cf6',
    support: ['skip', 'mute']
  },
  {
    id: 'outro',
    label: '片尾',
    desc: '片尾动画、鸣谢、下期预告与结束语',
    color: '#6366f1',
    support: ['skip', 'mute']
  },
  {
    id: 'preview',
    label: '预告 / 回顾',
    desc: '本集预告、上集回顾、内容速览',
    color: '#14b8a6',
    support: ['skip', 'mute']
  },
  {
    id: 'padding',
    label: '填充内容',
    desc: '与正片无关的填充、黑屏、静帧',
    color: '#64748b',
    support: ['skip']
  },
  {
    id: 'filler',
    label: '闲聊跑题',
    desc: '与主题无关的闲聊、玩笑、支线话题',
    color: '#f97316',
    support: ['skip', 'mute']
  },
  {
    id: 'music_offtopic',
    label: '非音乐部分',
    desc: '音乐视频中与音乐无关的部分',
    color: '#22c55e',
    support: ['skip']
  },
  {
    id: 'jumpscare',
    label: '惊吓片段',
    desc: '突然出现的高音量或惊吓画面，仅静音处理',
    color: '#ef4444',
    support: ['mute']
  },
  {
    id: 'aigc',
    label: 'AIGC 生成内容',
    desc: '整片为 AI 生成的配音、文案、画面或综合内容（整片标签）',
    color: '#a855f7',
    support: ['full'],
    group: 'aigc',
    fullOnly: true
  },
  {
    id: 'aigc_voiceover',
    label: 'AIGC 配音',
    desc: '整片使用 AI 合成配音（整片标签）',
    color: '#a855f7',
    support: ['full'],
    group: 'aigc',
    fullOnly: true
  },
  {
    id: 'aigc_script',
    label: 'AIGC 文案',
    desc: '整片使用 AI 生成文案（整片标签）',
    color: '#a855f7',
    support: ['full'],
    group: 'aigc',
    fullOnly: true
  },
  {
    id: 'aigc_video',
    label: 'AIGC 画面',
    desc: '整片使用 AI 生成画面（整片标签）',
    color: '#a855f7',
    support: ['full'],
    group: 'aigc',
    fullOnly: true
  },
  {
    id: 'aigc_overall',
    label: 'AIGC 综合',
    desc: '整片为 AI 生成内容（整片标签）',
    color: '#a855f7',
    support: ['full'],
    group: 'aigc',
    fullOnly: true
  }
]

export const CATEGORY_MAP: Record<string, CategoryDef> = Object.assign(
  Object.create(null) as Record<string, CategoryDef>,
  Object.fromEntries(CATEGORIES.map((category) => [category.id, category]))
)

export const DEFAULT_CATEGORY_MODES: Record<string, SkipMode> = {
  sponsor: 'auto',
  selfpromo: 'manual',
  interaction: 'manual',
  poi_highlight: 'manual',
  intro: 'auto',
  outro: 'manual',
  preview: 'manual',
  padding: 'manual',
  filler: 'manual',
  music_offtopic: 'manual',
  jumpscare: 'auto',
  exclusive_access: 'mark',
  aigc: 'mark',
  aigc_voiceover: 'mark',
  aigc_script: 'mark',
  aigc_video: 'mark',
  aigc_overall: 'mark'
}

export interface UploaderRule {
  id: string
  uid: string
  seconds: number
  enabled: boolean
}

export interface RegexRule {
  id: string
  pattern: string
  category: string
  flags: string
  enabled: boolean
}

export interface WebDavConfig {
  url: string
  username: string
  password: string
}

export interface JumpSettings {
  version: number
  serverUrl: string
  mirrorUrls: string[]
  categoryModes: Record<string, SkipMode>
  showNotice: boolean
  thumbnailLabels: boolean
  portPill: boolean
  noticeDuration: number
  autoSkip: boolean
  skipOnSeek: boolean
  minDuration: number
  speedUpEnabled: boolean
  speedUpMax: number
  muteEnabled: boolean
  whitelist: string[]
  uploaderRules: UploaderRule[]
  regexRules: RegexRule[]
  portMap: Record<string, string>
  hotkeys: Record<string, string>
  llmEndpoint: string
  llmModel: string
  llmApiKey: string
  llmEnabled: boolean
  webdav: WebDavConfig
}

export interface JumpRuntime {
  userID: string
  contributionSkipped: number
  contributionSavedSeconds: number
  lastServerRefresh: number
}

export interface JumpConfig extends JumpSettings, JumpRuntime {}

export const DEFAULT_CONFIG: JumpConfig = {
  version: 2,
  serverUrl: 'https://bsb.prts.cc',
  mirrorUrls: ['https://bsb.mugendaimewtype.com'],
  categoryModes: { ...DEFAULT_CATEGORY_MODES },
  showNotice: true,
  thumbnailLabels: true,
  portPill: true,
  noticeDuration: 5,
  autoSkip: true,
  skipOnSeek: true,
  minDuration: 1,
  speedUpEnabled: false,
  speedUpMax: 3,
  muteEnabled: true,
  whitelist: [],
  uploaderRules: [],
  regexRules: [],
  userID: '',
  portMap: {},
  hotkeys: { toggle: 'Alt+J', skip: 'Alt+S', undo: 'Alt+Z', submit: 'Alt+U', highlight: 'Alt+H' },
  llmEndpoint: 'https://api.openai.com/v1/chat/completions',
  llmModel: 'gpt-4o-mini',
  llmApiKey: '',
  llmEnabled: false,
  webdav: { url: '', username: '', password: '' },
  contributionSkipped: 0,
  contributionSavedSeconds: 0,
  lastServerRefresh: 0
}

export const CONFIG_KEY = 'jump:config:v2'
export const RUNTIME_KEY = 'jump:runtime:v1'
const RUNTIME_FIELDS = new Set<keyof JumpRuntime>([
  'userID',
  'contributionSkipped',
  'contributionSavedSeconds',
  'lastServerRefresh'
])
const LEGACY_AUTOSKIP_KEY = 'autoSkip'
const LEGACY_LLM_KEY = 'llm'

export function categoryLabel(id: string): string {
  return CATEGORY_MAP[id]?.label || id
}

export function categoryColor(id: string): string {
  return CATEGORY_MAP[id]?.color || '#00a1d6'
}

export function categoryAction(category: string): ActionType {
  if (category === 'poi_highlight') return 'poi'
  if (category === 'jumpscare') return 'mute'
  if (category === 'aigc' || category.startsWith('aigc_')) return 'full'
  if (category === 'exclusive_access') return 'full'
  if (CATEGORY_MAP[category]?.support.length === 1) return CATEGORY_MAP[category].support[0]
  return 'skip'
}

const SKIP_MODES = new Set<string>(['auto', 'manual', 'disabled', 'mark'])

function pickMode(value: unknown): SkipMode | undefined {
  return typeof value === 'string' && SKIP_MODES.has(value) ? (value as SkipMode) : undefined
}

export function modeFor(config: JumpConfig, category: string): SkipMode {
  const def = CATEGORY_MAP[category]
  if (!def) return 'manual'
  const key = def.group || category
  const modes = config.categoryModes
  return pickMode(modes?.[category]) || pickMode(modes?.[key]) || 'manual'
}

export function setCategoryMode(config: JumpConfig, category: string, mode: SkipMode): void {
  const def = CATEGORY_MAP[category]
  if (!def) return
  const key = def.group || category
  config.categoryModes[key] = mode
  if (def.group) config.categoryModes[category] = mode
}

async function makeUserId(): Promise<string> {
  const random = new Uint8Array(16)
  crypto.getRandomValues(random)
  const bytes = new TextEncoder().encode(
    'biliworkshop-jump:' + Array.from(random).map((b) => b.toString(16).padStart(2, '0')).join('')
  )
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function normalizeUploaderRules(raw: unknown): UploaderRule[] {
  if (!Array.isArray(raw)) return []
  const result: UploaderRule[] = []
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object') return
    const record = item as Record<string, unknown>
    const uid = String(record.uid ?? '').trim()
    const seconds = Number(record.seconds)
    if (!uid || !Number.isFinite(seconds) || seconds <= 0) return
    result.push({
      id: typeof record.id === 'string' && record.id ? record.id : `uploader-${index}`,
      uid,
      seconds: Math.max(1, Math.min(600, Math.floor(seconds))),
      enabled: record.enabled !== false
    })
  })
  return result
}

function normalizeRegexRules(raw: unknown): RegexRule[] {
  if (!Array.isArray(raw)) return []
  const result: RegexRule[] = []
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object') return
    const record = item as Record<string, unknown>
    const pattern = typeof record.pattern === 'string' ? record.pattern.trim() : ''
    if (!pattern) return
    const category =
      typeof record.category === 'string' && CATEGORY_MAP[record.category]
        ? record.category
        : 'sponsor'
    result.push({
      id: typeof record.id === 'string' && record.id ? record.id : `regex-${index}`,
      pattern,
      category,
      flags: typeof record.flags === 'string' ? record.flags : 'i',
      enabled: record.enabled !== false
    })
  })
  return result
}

export function normalizeConfig(raw: Partial<JumpConfig> | undefined | null): JumpConfig {
  const rawCategoryModes =
    raw?.categoryModes && typeof raw.categoryModes === 'object' ? raw.categoryModes : {}
  const categoryModes: Record<string, SkipMode> = { ...DEFAULT_CATEGORY_MODES }
  for (const [key, value] of Object.entries(rawCategoryModes)) {
    const mode = pickMode(value)
    if (mode) categoryModes[key] = mode
  }
  for (const category of CATEGORIES) {
    if (!category.group) continue
    const groupMode = pickMode(rawCategoryModes[category.group])
    if (groupMode) categoryModes[category.id] = groupMode
  }
  const config: JumpConfig = {
    ...DEFAULT_CONFIG,
    ...(raw || {}),
    contributionSkipped: Math.max(0, Number(raw?.contributionSkipped) || 0),
    contributionSavedSeconds: Math.max(0, Number(raw?.contributionSavedSeconds) || 0),
    lastServerRefresh: Math.max(0, Number(raw?.lastServerRefresh) || 0),
    categoryModes,
    mirrorUrls: Array.isArray(raw?.mirrorUrls)
      ? raw!.mirrorUrls.map((item) => String(item || '').trim()).filter(Boolean)
      : [...DEFAULT_CONFIG.mirrorUrls],
    whitelist: Array.isArray(raw?.whitelist)
      ? raw!.whitelist.map((item) => String(item || '').trim()).filter(Boolean)
      : [],
    uploaderRules: normalizeUploaderRules(raw?.uploaderRules),
    regexRules: normalizeRegexRules(raw?.regexRules),
    portMap:
      raw?.portMap && typeof raw.portMap === 'object'
        ? { ...(raw.portMap as Record<string, string>) }
        : {},
    hotkeys: { ...DEFAULT_CONFIG.hotkeys, ...(raw?.hotkeys || {}) },
    webdav: { ...DEFAULT_CONFIG.webdav, ...(raw?.webdav || {}) }
  }
  if (!config.serverUrl) config.serverUrl = DEFAULT_CONFIG.serverUrl
  config.noticeDuration = Math.max(1, Math.min(30, Number(config.noticeDuration) || 5))
  config.speedUpMax = Math.max(1.1, Math.min(16, Number(config.speedUpMax) || 3))
  const minDuration = Number(config.minDuration)
  config.minDuration = Number.isFinite(minDuration)
    ? Math.max(0, Math.min(30, minDuration))
    : 1
  return config
}

export function runtimeFromConfig(config: JumpConfig): JumpRuntime {
  return {
    userID: String(config.userID || ''),
    contributionSkipped: Math.max(0, Number(config.contributionSkipped) || 0),
    contributionSavedSeconds: Math.max(0, Number(config.contributionSavedSeconds) || 0),
    lastServerRefresh: Math.max(0, Number(config.lastServerRefresh) || 0)
  }
}

export function settingsFromConfig(config: JumpConfig): JumpSettings {
  const result: Record<string, unknown> = {}
  for (const key of Object.keys(DEFAULT_CONFIG) as Array<keyof JumpConfig>) {
    if (!RUNTIME_FIELDS.has(key as keyof JumpRuntime)) result[key] = config[key]
  }
  return result as unknown as JumpSettings
}

export function applySettings(
  config: JumpConfig,
  settings: Partial<JumpSettings>
): JumpConfig {
  const runtime = runtimeFromConfig(config)
  return normalizeConfig({ ...settingsFromConfig(config), ...settings, ...runtime })
}

export async function loadConfig(): Promise<JumpConfig> {
  const bili = window.bili as any
  let settings: Partial<JumpSettings> | undefined
  let legacy: Partial<JumpConfig> | undefined
  let runtime: Partial<JumpRuntime> | undefined
  try {
    if (bili?.settings?.get) {
      settings = await bili.settings.get<Partial<JumpSettings>>()
    }
  } catch {
    settings = undefined
  }
  try {
    legacy = await bili?.storage?.get<Partial<JumpConfig>>(CONFIG_KEY)
  } catch {
    legacy = undefined
  }
  try {
    runtime = await bili?.storage?.get<Partial<JumpRuntime>>(RUNTIME_KEY)
  } catch {
    runtime = undefined
  }
  const runtimeSeed: Partial<JumpRuntime> | undefined =
    runtime ||
    (legacy
      ? {
          userID: legacy.userID,
          contributionSkipped: legacy.contributionSkipped,
          contributionSavedSeconds: legacy.contributionSavedSeconds,
          lastServerRefresh: legacy.lastServerRefresh
        }
      : undefined)
  const config = normalizeConfig({
    ...(legacy || {}),
    ...(settings || {}),
    ...(runtimeSeed || {})
  })
  if (!runtime && legacy) {
    // Older versions kept runtime data in the settings blob. Move it once.
    try {
      await bili?.storage?.set(RUNTIME_KEY, runtimeFromConfig(config))
    } catch {
      // Runtime storage failures should never interrupt playback.
    }
  }
  if (!settings && legacy) {
    try {
      const legacyAuto = await bili?.storage?.get<boolean>(LEGACY_AUTOSKIP_KEY)
      if (typeof legacyAuto === 'boolean') config.autoSkip = legacyAuto
      const legacyLlm = await bili?.storage?.get<any>(LEGACY_LLM_KEY)
      if (legacyLlm && typeof legacyLlm === 'object') {
        config.llmEnabled = legacyLlm.enabled === true
        config.llmEndpoint = String(legacyLlm.endpoint || config.llmEndpoint)
        config.llmModel = String(legacyLlm.model || config.llmModel)
        config.llmApiKey = String(legacyLlm.apiKey || '')
      }
    } catch {
      // Ignore legacy migration failures.
    }
  }
  let userIDChanged = false
  if (!config.userID || config.userID.length < 30) {
    userIDChanged = true
    try {
      config.userID = await makeUserId()
    } catch {
      const randomParts = Array.from({ length: 4 }, () =>
        Math.random().toString(36).slice(2, 10).padEnd(8, '0')
      ).join('')
      config.userID = `bw-${Date.now().toString(36)}-${randomParts}`
    }
  }
  if (userIDChanged) {
    try {
      await bili?.storage?.set(RUNTIME_KEY, runtimeFromConfig(config))
    } catch {
      // Runtime storage failures should never interrupt playback.
    }
  }
  return config
}

export async function saveConfig(config: JumpConfig): Promise<void> {
  const bili = window.bili as any
  try {
    await bili?.storage?.set(RUNTIME_KEY, runtimeFromConfig(config))
  } catch {
    // Storage failures should never interrupt playback.
  }
}

export interface RegexMatchResult {
  hits: string[]
  labels: string[]
}

/**
 * Matches configured regex rules against explicit video metadata fields
 * (title/description) only, truncating each field to bound work. Hits are
 * whole-video labels/markers only; they never produce skip or mute segments.
 */
export function matchRegexRules(
  rules: readonly RegexRule[] | undefined | null,
  fields: { title?: unknown; desc?: unknown },
  maxFieldLength = 2000
): RegexMatchResult {
  const hits: string[] = []
  const labels: string[] = []
  const limit = Math.max(0, Math.floor(Number(maxFieldLength) || 0))
  const clip = (value: unknown): string =>
    typeof value === 'string' && value ? value.slice(0, limit) : ''
  const text = [clip(fields?.title), clip(fields?.desc)].filter(Boolean).join('\n')
  if (!text || !Array.isArray(rules)) return { hits, labels }
  for (const rule of rules) {
    if (!rule || typeof rule !== 'object') continue
    if (!rule.enabled || typeof rule.pattern !== 'string' || !rule.pattern) continue
    let regex: RegExp
    try {
      regex = new RegExp(rule.pattern, rule.flags || 'i')
    } catch {
      continue
    }
    if (!regex.test(text)) continue
    const def = CATEGORY_MAP[rule.category] || CATEGORY_MAP.sponsor
    const hit = `${regex.source} → ${def.label}`
    if (!hits.includes(hit)) hits.push(hit)
    if (!labels.includes(def.label)) labels.push(def.label)
  }
  return { hits, labels }
}

/** Clears runtime contribution counters on the in-memory config object. */
export function resetRuntimeStats(config: JumpConfig): void {
  config.contributionSkipped = 0
  config.contributionSavedSeconds = 0
}

/**
 * Applies a runtime snapshot read from storage to an in-memory config.
 * Returns true when any runtime field changed.
 */
export function applyRuntimeSnapshot(
  config: JumpConfig,
  snapshot: Partial<JumpRuntime> | undefined | null
): boolean {
  if (!snapshot || typeof snapshot !== 'object') return false
  const skipped = Math.max(0, Number(snapshot.contributionSkipped) || 0)
  const savedSeconds = Math.max(0, Number(snapshot.contributionSavedSeconds) || 0)
  const lastServerRefresh = Math.max(0, Number(snapshot.lastServerRefresh) || 0)
  const userId =
    typeof snapshot.userID === 'string' && snapshot.userID ? snapshot.userID : config.userID
  const changed =
    skipped !== config.contributionSkipped ||
    savedSeconds !== config.contributionSavedSeconds ||
    lastServerRefresh !== config.lastServerRefresh ||
    userId !== config.userID
  if (!changed) return false
  config.contributionSkipped = skipped
  config.contributionSavedSeconds = savedSeconds
  config.lastServerRefresh = lastServerRefresh
  config.userID = userId
  return true
}

/** Reads the persisted runtime snapshot used for cross-page stats sync. */
export async function readRuntimeStorage(): Promise<Partial<JumpRuntime> | undefined> {
  const bili = (typeof window !== 'undefined' ? (window.bili as any) : undefined)
  try {
    const stored = await bili?.storage?.get<Partial<JumpRuntime>>(RUNTIME_KEY)
    return stored && typeof stored === 'object' ? stored : undefined
  } catch {
    return undefined
  }
}

export interface SkipRunOptions {
  target: number
  isActive: () => boolean
  seek: (target: number) => Promise<unknown>
  getCurrentTime: () => Promise<number | null>
  delay: (ms: number) => Promise<void>
  onBeforeSeek?: () => void
  onCompleted?: () => void
  onFailed?: (error: unknown) => void
  retryDelays?: number[]
  tolerance?: number
}

export type SkipRunResult = 'completed' | 'cancelled' | 'failed'

/**
 * Runs the seek/retry sequence for one skip while checking `isActive()` after
 * every await. Cancelled runs never retry, record stats, or touch the DOM.
 */
export async function runSkipSequence(options: SkipRunOptions): Promise<SkipRunResult> {
  const {
    target,
    isActive,
    seek,
    getCurrentTime,
    delay,
    onBeforeSeek,
    onCompleted,
    onFailed
  } = options
  const retryDelays = options.retryDelays ?? [500, 1100]
  const tolerance = options.tolerance ?? 2
  if (!isActive()) return 'cancelled'
  try {
    onBeforeSeek?.()
    await seek(target)
    if (!isActive()) return 'cancelled'
    for (const ms of retryDelays) {
      await delay(ms)
      if (!isActive()) return 'cancelled'
      const now = await getCurrentTime().catch(() => null)
      if (!isActive()) return 'cancelled'
      if (typeof now === 'number' && Math.abs(now - target) > tolerance) {
        onBeforeSeek?.()
        await seek(target).catch(() => {})
        if (!isActive()) return 'cancelled'
      }
    }
    if (!isActive()) return 'cancelled'
    onCompleted?.()
    return 'completed'
  } catch (error) {
    if (!isActive()) return 'cancelled'
    onFailed?.(error)
    return 'failed'
  }
}

export interface SerialTaskQueue {
  enqueue(task: () => Promise<void>): Promise<void>
  reset(): void
}

/** Serializes async tasks; `reset()` prevents queued/not-started work from running. */
export function createSerialTaskQueue(): SerialTaskQueue {
  let tail: Promise<void> = Promise.resolve()
  let generation = 0
  return {
    enqueue(task: () => Promise<void>): Promise<void> {
      const expected = generation
      const run = async (): Promise<void> => {
        if (expected !== generation) return
        await task()
      }
      const next = tail.then(run, run)
      tail = next.then(
        () => {},
        () => {}
      )
      return next
    },
    reset(): void {
      generation += 1
      tail = Promise.resolve()
    }
  }
}
