export interface PermissionSet {
  dom?: boolean
  player?: boolean
  storage?: boolean
  ui?: boolean
  /**
   * 声明为 `true` 时，宿主会在注入插件入口前把 Vue 3 + Antdv Next 完整运行时
   * 注入该插件的 isolated world（`globalThis.__BILIWORKSHOP_UI__`）。
   * 插件可正常 `import { h } from 'vue'`、`import { Button } from 'antdv-next'`、
   * `import { createAntApp } from '@biliworkshop/ui'`（CLI 构建时映射到运行时）。
   */
  antd?: boolean
  clipboard?: boolean
  network?: string[]
}

export interface PluginAuthor {
  name?: string
  homepage?: string
}

export interface PluginSetting {
  key: string
  type?: 'text' | 'number' | 'boolean' | 'select'
  title?: string
  default?: unknown
  options?: Array<{ label: string; value: string }>
}

export interface PluginSettingOption {
  label: string
  value: string | number
}

export interface PluginSettingDisabledWhen {
  key: string
  equals?: unknown
  truthy?: boolean
}

export interface PluginSettingFieldBase {
  key: string
  label: string
  description?: string
  placeholder?: string
  disabledWhen?: PluginSettingDisabledWhen
}

export interface PluginSettingBooleanField extends PluginSettingFieldBase {
  type: 'boolean'
  default?: boolean
}

export interface PluginSettingNumberField extends PluginSettingFieldBase {
  type: 'number'
  default?: number
  min?: number
  max?: number
  step?: number
}

export interface PluginSettingTextField extends PluginSettingFieldBase {
  type: 'text' | 'password' | 'textarea'
  default?: string
}

export interface PluginSettingSelectField extends PluginSettingFieldBase {
  type: 'select'
  default?: string
  options: PluginSettingOption[]
}

export interface PluginSettingOptionsItem {
  key: string
  label: string
  description?: string
  color?: string
  options: PluginSettingOption[]
}

export interface PluginSettingOptionsField extends PluginSettingFieldBase {
  type: 'options'
  default?: Record<string, string>
  items: PluginSettingOptionsItem[]
}

export interface PluginSettingTagsField extends PluginSettingFieldBase {
  type: 'tags'
  default?: string[]
  pattern?: string
  patternMessage?: string
  addLabel?: string
}

export interface PluginSettingMapField extends PluginSettingFieldBase {
  type: 'map'
  default?: Record<string, string>
  keyLabel: string
  valueLabel: string
  keyPattern?: string
  keyPatternMessage?: string
  keyPlaceholder?: string
  valuePlaceholder?: string
}

export interface PluginSettingRecordColumn {
  key: string
  label: string
  type: 'text' | 'number' | 'boolean' | 'select'
  width?: number
  placeholder?: string
  min?: number
  max?: number
  step?: number
  options?: PluginSettingOption[]
}

export interface PluginSettingRecordsField extends PluginSettingFieldBase {
  type: 'records'
  default?: Array<Record<string, unknown>>
  columns: PluginSettingRecordColumn[]
  defaultItem?: Record<string, unknown>
  addLabel?: string
  rowKey?: string
}

export interface PluginSettingInfo {
  type: 'info'
  title?: string
  content: string
  tone?: 'info' | 'success' | 'warning' | 'error'
}

export type PluginSettingField =
  | PluginSettingBooleanField
  | PluginSettingNumberField
  | PluginSettingTextField
  | PluginSettingSelectField
  | PluginSettingOptionsField
  | PluginSettingTagsField
  | PluginSettingMapField
  | PluginSettingRecordsField

export interface PluginSettingActionInput {
  type?: 'text' | 'textarea'
  label?: string
  placeholder?: string
  defaultValue?: string
  required?: boolean
}

export interface PluginSettingAction {
  id: string
  label: string
  description?: string
  variant?: 'default' | 'primary' | 'dashed' | 'text' | 'link'
  danger?: boolean
  confirm?: string
  input?: PluginSettingActionInput
  autoRun?: boolean
  copyable?: boolean
}

export interface PluginSettingSection {
  title?: string
  description?: string
  fields?: Array<PluginSettingField | PluginSettingInfo>
  actions?: PluginSettingAction[]
}

export interface PluginSettingGroup {
  id: string
  label: string
  sections: PluginSettingSection[]
}

export interface PluginSettingsSchema {
  version?: 1
  sourceStorageKey?: string
  groups: PluginSettingGroup[]
}

export interface PluginManifest {
  id: string
  name: string
  version: string
  apiVersion?: number
  minHost?: string
  clientRange?: string
  description?: string
  author?: PluginAuthor | string
  license?: string
  repo?: string
  entry?: string
  styles?: string
  pages?: string[]
  permissions?: PermissionSet
  settings?: PluginSettingsSchema
  [key: string]: unknown
}

export interface PlayerManifest {
  bvid?: string | null
  aid?: number
  cid?: number
  duration?: number
  [key: string]: unknown
}

/**
 * 播放器事件名。
 *
 * - `timeupdate`：主视频播放时间变化（payload 为当前时间，单位秒）。
 * - `play` / `pause`：主视频播放/暂停状态切换（不会在首次采样时误报初始状态）。
 * - `durationchange`：主视频时长变化（payload 为新的时长秒数）。
 * - `seeking`：主视频开始 seek（payload 为当前时间秒数）。
 * - `seeked`：主视频完成 seek（来自真实 `<video>` seeked 事件，payload 为当前时间秒数）。
 */
export type PlayerEvent =
  | 'timeupdate'
  | 'play'
  | 'pause'
  | 'durationchange'
  | 'seeking'
  | 'seeked'

/**
 * 主播放器 API。
 *
 * 所有方法共用同一套主视频选择逻辑：优先当前激活播放器容器内可见的
 * `<video>`，否则选择可见且处于播放状态的最高分视频，并排除
 * `.v-recommend-inline-player` 推荐内联预览视频，确保倍速/静音/seek 始终作用于同一个主视频。
 */
export interface PlayerApi {
  getManifest(): Promise<PlayerManifest | null>
  getCurrentTime(): Promise<number | null>
  getDuration(): Promise<number | null>
  seek(seconds: number): Promise<boolean>
  play(): Promise<boolean>
  pause(): Promise<boolean>
  /** 获取当前主视频的播放倍速；没有主视频时返回 `null`。 */
  getRate(): Promise<number | null>
  /** 设置当前主视频的播放倍速；返回是否找到主视频。 */
  setRate(rate: number): Promise<boolean>
  /** 获取当前主视频是否静音；没有主视频时返回 `null`。 */
  getMuted(): Promise<boolean | null>
  /** 设置当前主视频的静音状态；返回是否找到主视频。 */
  setMuted(muted: boolean): Promise<boolean>
  setVolume(volume: number): Promise<boolean>
  /**
   * 监听主视频事件，返回取消监听的函数。
   * 多个监听器共享同一个采样器，不会为每个监听器单独创建轮询定时器。
   */
  on(event: PlayerEvent, callback: (payload?: unknown) => void): () => void
}

export interface DomApi {
  /** Creates a container with an open shadow root and returns its element id. */
  mount(options?: { id?: string; parent?: string }): string
}

/**
 * 宿主 Ant Message（toast）选项。
 * `duration` 为毫秒（默认 3200）。`action` 会渲染为 Ant Button（link/small）。
 * 点击按钮时先调用 `onClick`，然后关闭该 toast。
 */
export interface HostUiToastOptions {
  duration?: number
  action?: { label: string; onClick: () => void }
}

/** @deprecated 请使用 {@link HostUiToastOptions}。 */
export type ToastOptions = HostUiToastOptions

export type UiDialogActionType = 'primary' | 'default' | 'dashed' | 'text' | 'link'

/**
 * 按钮图标：宿主内置以下映射
 * reload→ReloadOutlined、close→CloseOutlined、plus→PlusOutlined、
 * delete→DeleteOutlined、copy→CopyOutlined；未知值忽略。
 */
export type UiDialogIcon = 'reload' | 'close' | 'plus' | 'delete' | 'copy' | string

export interface UiDialogAction {
  id: string
  label: string
  /** @default 'default' */
  type?: UiDialogActionType
  danger?: boolean
  disabled?: boolean
  loading?: boolean
  icon?: UiDialogIcon
  /** Tooltip / title 属性 */
  title?: string
}

export interface UiDialogPosition {
  left?: number
  top?: number
  right?: number
  bottom?: number
}

/**
 * 声明式 Ant 内容树子节点：嵌套节点、文本（string/number）或占位值。
 */
export type HostUiNodeChild = HostUiNode | string | number | boolean | null | undefined

/**
 * 声明式 Ant 组件树节点（Host UI Bridge v2，legacy）。
 *
 * @deprecated legacy 宿主桥：新插件请声明 `permissions.antd: true`，直接使用
 * `@biliworkshop/ui` 的 `createAntApp` + Vue 渲染函数 + `antdv-next` 组件。
 *
 * 宿主在对话框 Modal body 内用 Vue + Antdv Next 递归渲染该树；插件无需打包组件库。
 * 事件/回调 prop（以 `on` 开头，如 `onClick`、`onChange`、`onUpdate:value`）可跨
 * contextBridge 传入，宿主只向插件回传原始类型参数（DOM Event 等对象会变成
 * `undefined`）；非 `on*` 函数 prop（如 Slider 的 `tooltip.formatter`）保留返回值。
 *
 * 组件注册名（`type`）：
 * - 布局：`Flex`（vertical/gap/align/justify/wrap/style）、`Space`、`Divider`
 * - 排版：`Text`（type/strong/code/delete/underline/ellipsis/style）、`Title`（level）、`Paragraph`、`Link`
 * - 展示：`Tag`（color/bordered/closable/onClose）、`Badge`（color/status/text/dot）、
 *   `Avatar`（src/size/shape）、`Card`、`Empty`、`Alert`（title/description/type/showIcon）、
 *   `Progress`、`Slider`（value/min/max/step/disabled/tooltip/onChange/onChangeComplete）、
 *   `Tooltip`、`Popconfirm`、`Spin`
 * - 表单：`Button`（type/size/shape/danger/disabled/loading/block/icon/title/onClick，`icon` 可传图标名）、
 *   `Switch`（checked/disabled/size/`onUpdate:checked`）、
 *   `Input`（value/placeholder/disabled/allowClear/`onUpdate:value`/onPressEnter）、
 *   `TextArea`（value/rows/autoSize/placeholder/`onUpdate:value`）、`Password`、
 *   `InputNumber`（value/min/max/step/`onUpdate:value`）、
 *   `Select`（value/options/placeholder/disabled/`onUpdate:value`/onChange，options 为 `{ label, value, disabled? }[]`）、
 *   `Checkbox`、`Form`、`FormItem`
 * - 图标：`Icon`（props.name）：`reload` `close` `plus` `delete` `copy` `like` `dislike`
 *   `check` `info` `warning` `clock` `play` `skip`；未知名称忽略。
 *
 * 未知 `type` 仅输出 console.warn 并渲染其 children，不会导致崩溃。
 *
 * @example
 * ```ts
 * const content: HostUiNode = {
 *   type: 'Flex',
 *   props: { vertical: true, gap: 8 },
 *   children: [
 *     { type: 'Text', props: { strong: true }, children: '状态：已就绪' },
 *     {
 *       type: 'Flex',
 *       props: { gap: 8, align: 'center' },
 *       children: [
 *         { type: 'Input', props: { value: text, 'onUpdate:value': (v) => (text = String(v)) } },
 *         { type: 'Button', props: { type: 'primary', icon: 'check', onClick: () => submit() }, children: '确定' }
 *       ]
 *     }
 *   ]
 * }
 * const handle = bili.ui?.dialog?.({ title: '示例', content })
 * // 动态更新：
 * handle?.setContent(nextContent)
 * // 或 handle?.update({ content: nextContent })
 * ```
 */
export interface HostUiNode {
  /** 组件注册名，见 {@link HostUiNode} 文档中的组件列表。 */
  type: string
  /** 用作 Vue VNode key。 */
  key?: string | number
  /** 透传给 Ant 组件的 props 与事件回调（可序列化值 + 函数）。 */
  props?: Record<string, unknown>
  /** 子节点；字符串/数字渲染为文本节点，数组递归渲染。 */
  children?: HostUiNodeChild | HostUiNodeChild[]
}

/** 宿主 Ant Notification 的操作按钮（Ant Button）。 */
export interface HostUiNotifyAction {
  id: string
  label: string
  /** @default 'default' */
  type?: UiDialogActionType
  danger?: boolean
  /** 宿主内置图标名（同 UiDialogIcon） */
  icon?: UiDialogIcon
  title?: string
}

export type HostUiNotifyPlacement =
  | 'top'
  | 'topLeft'
  | 'topRight'
  | 'bottom'
  | 'bottomLeft'
  | 'bottomRight'

/**
 * 宿主 Ant Notification 选项（`bili.ui.notify`）。
 * 渲染在宿主 `#biliworkshop-host-ui` ShadowRoot 内（不落 document.body），并沿用宿主主题。
 *
 * @example
 * ```ts
 * const key = bili.ui?.notify?.({
 *   title: '已跳过片头',
 *   description: '00:00 - 01:20',
 *   icon: logoUrl, // Ant Avatar
 *   type: 'success',
 *   placement: 'bottomLeft',
 *   duration: 4000, // 毫秒；0 表示不自动关闭
 *   showProgress: true,
 *   actions: [
 *     { id: 'undo', label: '撤销' },
 *     { id: 'vote-up', label: '顶', type: 'primary' }
 *   ],
 *   onAction: (id) => { if (id === 'undo') rollback() },
 *   onClose: () => {}
 * })
 * bili.ui?.closeNotify?.(key)
 * ```
 */
export interface HostUiNotifyOptions {
  /** 显式 key；默认自动生成并作为 notify 返回值 */
  id?: string
  title?: string
  description?: string
  /** 图片 URL，宿主用 Ant Avatar 渲染为通知图标 */
  icon?: string
  type?: 'info' | 'success' | 'warning' | 'error'
  /** @default 'bottomLeft' */
  placement?: HostUiNotifyPlacement
  /** 毫秒；默认 4000；0 表示不自动关闭 */
  duration?: number
  /** 默认 duration > 0 时显示进度条 */
  showProgress?: boolean
  /** @default true */
  pauseOnHover?: boolean
  /** @default true */
  closable?: boolean
  /** 操作按钮组（Ant Button，排在内容下方） */
  actions?: HostUiNotifyAction[]
  /** 点击操作按钮时回调 action id */
  onAction?: (actionId: string) => void
  onClose?: () => void
}

export interface UiDialogOptions {
  /** 可选显式 id；默认自动生成 */
  id?: string
  /** @default 'dialog' */
  variant?: 'dialog' | 'panel'
  title?: string
  subtitle?: string
  /** 标题左侧图标图片 src（支持 data URL） */
  icon?: string
  /** @default dialog 520 / panel 384 */
  width?: number
  /** @default dialog true / panel false */
  mask?: boolean
  /** @default false */
  maskClosable?: boolean
  /** @default true */
  closable?: boolean
  /** @default panel true / dialog false */
  draggable?: boolean
  /** Esc 关闭，@default true */
  keyboard?: boolean
  /** @default dialog true / panel false */
  scrollLock?: boolean
  /** @default dialog true / panel false */
  centered?: boolean
  /** @default 'end' */
  footerAlign?: 'start' | 'center' | 'end' | 'between'
  /** footer 按钮（Ant Button） */
  actions?: UiDialogAction[]
  /** 标题栏右侧额外按钮（Ant Button，排在关闭按钮左侧） */
  headerActions?: UiDialogAction[]
  /** 初始位置（panel 默认 right:22, bottom:138） */
  position?: UiDialogPosition
  /** 拖拽后位置持久化 key（宿主 localStorage） */
  storageKey?: string
  zIndex?: number
  /**
   * 声明式 Ant 内容树（v2）。与 v1 slot 共存：同时提供时内容树渲染在 slot 之前。
   * 可通过 `handle.update({ content })` 或 `handle.setContent(content)` 响应式更新。
   */
  content?: HostUiNode | HostUiNode[]
  /** slot 元素已挂载到 DOM 后调用 */
  onReady?: () => void
  onAction?: (actionId: string) => void
  /** 用户点击关闭 / Esc / 遮罩（maskClosable）或 handle.close() 时调用 */
  onClose?: () => void
  onOpenChange?: (open: boolean) => void
}

/**
 * 宿主对话框句柄。
 *
 * 插件动态内容挂载方式：宿主在 `document.documentElement` 下创建
 * `#biliworkshop-host-ui`（open ShadowRoot），每个对话框的 Modal body 内都有
 * `<div data-bw-host-dialog-slot="<handle.id>">` 作为 slot 容器：
 *
 * ```ts
 * const host = document.getElementById('biliworkshop-host-ui')
 * const slot = host?.shadowRoot?.querySelector<HTMLElement>(
 *   `[data-bw-host-dialog-slot="${handle.id}"]`
 * )
 * slot?.appendChild(myContent)
 * ```
 *
 * slot 元素（以及插件追加的 DOM）位于宿主 ShadowRoot 内；如需为插件内容添加样式，
 * 请把 `<style>` 注入 `host.shadowRoot`（建议加 data 标记并幂等注入）。
 * `onReady` 触发时 slot 一定已挂载；未设置 `onReady` 时可用 requestAnimationFrame 轮询兜底。
 */
export interface UiDialogHandle {
  readonly id: string
  show(): void
  /** 隐藏但不销毁，不触发 onClose */
  hide(): void
  /** 隐藏并触发 onClose（若原本是 open） */
  close(): void
  /** 关闭并销毁（不触发 onClose） */
  destroy(): void
  /** 更新 title/subtitle/icon/width/actions/headerActions/position/content 等可序列化字段 */
  update(patch: Partial<UiDialogOptions>): void
  setActions(actions: UiDialogAction[]): void
  setHeaderActions(actions: UiDialogAction[]): void
  /** 响应式替换声明式内容树（传 undefined/null 清空） */
  setContent(content: HostUiNode | HostUiNode[] | undefined): void
}

export interface UiApi {
  /**
   * 显示宿主 Ant Message（toast，Shadow DOM 内，沿用宿主主题）。
   * `message` 为纯文本；如提供 `action`，内容用 Ant Space 排布文本 + Ant Button(link/small)。
   *
   * @deprecated legacy 宿主桥：新插件请声明 `permissions.antd: true` 并使用
   * `createAntApp` 返回的 `message`（Ant Message）。
   */
  toast(message: unknown, options?: HostUiToastOptions): void
  /**
   * 打开宿主渲染的 Ant Modal（可选能力；旧版本宿主没有该函数，调用前请判断）。
   * 使用 preload 内已有的 Vue 3 + Antdv Next 运行时渲染，插件无需打包组件库。
   * body 内可传 `content` 声明式 Ant 组件树（v2），同时也保留 v1 的
   * `[data-bw-host-dialog-slot="<id>"]` slot 元素。
   *
   * @deprecated legacy 宿主桥：新插件请声明 `permissions.antd: true`，通过
   * `createAntApp` 直接渲染 Vue + `antdv-next` 的 `Modal`。
   */
  dialog?(options: UiDialogOptions): UiDialogHandle
  /**
   * 显示宿主 Ant Notification（可选能力；旧版本宿主没有该函数）。
   * 返回 notification key（也是 options.id 或自动生成的 key），可用于 closeNotify。
   * 插件销毁时 preload 会自动关闭该插件创建的通知。
   *
   * @deprecated legacy 宿主桥：新插件请声明 `permissions.antd: true` 并使用
   * `createAntApp` 返回的 `notification`。
   */
  notify?(options: HostUiNotifyOptions): string
  /**
   * 按 key 关闭宿主 Ant Notification
   *
   * @deprecated legacy 宿主桥：新插件请使用 `createAntApp` 返回的 `notification.destroy(key)`。
   */
  closeNotify?(id: string): void
}

export interface StorageApi {
  get<T = unknown>(key: string, fallback?: T): Promise<T>
  set(key: string, value: unknown): Promise<boolean>
  remove(key: string): Promise<boolean>
  keys?(): Promise<string[]>
}

export type PluginSettingActionHandler = (input?: string) => unknown | Promise<unknown>

export interface SettingsApi {
  get<T = Record<string, unknown>>(): Promise<T>
  update<T = Record<string, unknown>>(patch: Record<string, unknown>): Promise<T>
  onChange<T = Record<string, unknown>>(callback: (values: T) => void): () => void
  registerAction(id: string, handler: PluginSettingActionHandler): () => void
}

export interface HttpRequestInit {
  method?: string
  headers?: Record<string, string>
  body?: string
}

export interface HttpResponse {
  ok: boolean
  status: number
  headers: Record<string, string | string[]>
  text(): Promise<string>
  json<T = unknown>(): Promise<T>
  arrayBuffer(): Promise<ArrayBuffer>
}

export interface HttpApi {
  fetch(url: string, init?: HttpRequestInit): Promise<HttpResponse>
}

export interface EventsApi {
  on(event: 'navigate' | string, callback: (payload?: unknown) => void): () => void
}

export interface ClipboardApi {
  writeText(text: unknown): Promise<boolean>
}

export interface HostApi {
  version: string
  clientVersion?: string
  plugin: { id: string; name: string; version: string }
  log(message: unknown): void
  /**
   * 注册插件卸载/更新/禁用时的清理回调。
   * 回调会按注册逆序执行，用于清理定时器、事件监听和挂到页面上的 DOM。
   * 未注册任何回调的插件在禁用/更新/卸载时会触发所在页面自动刷新兜底。
   */
  onDispose(callback: () => void): () => void
}

export interface BiliApi {
  host: HostApi
  player?: PlayerApi
  dom?: DomApi
  ui?: UiApi
  storage?: StorageApi
  settings?: SettingsApi
  http?: HttpApi
  events?: EventsApi
  clipboard?: ClipboardApi
}

declare global {
  interface Window {
    bili: BiliApi
  }
}

export {}
