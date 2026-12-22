import { Fragment, createTextVNode, defineComponent, h, type Component, type PropType, type VNode } from 'vue'
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Divider,
  Empty,
  Flex,
  Form,
  FormItem,
  Input,
  InputNumber,
  InputPassword,
  Popconfirm,
  Progress,
  Select,
  Slider,
  Space,
  Spin,
  Switch,
  Tag,
  TextArea,
  Tooltip,
  Typography
} from 'antdv-next'
import {
  CheckOutlined,
  ClockCircleOutlined,
  CloseOutlined,
  CopyOutlined,
  DeleteOutlined,
  DislikeOutlined,
  InfoCircleOutlined,
  LikeOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  StepForwardOutlined,
  WarningOutlined
} from '@antdv-next/icons'
import type { HostUiNode, HostUiNodeChild } from '../host-ui'

/** Built-in icon name → Ant icon component mapping shared by content tree / buttons / notifications. */
export const HOST_UI_ICONS: Record<string, Component> = {
  reload: ReloadOutlined,
  close: CloseOutlined,
  plus: PlusOutlined,
  delete: DeleteOutlined,
  copy: CopyOutlined,
  like: LikeOutlined,
  dislike: DislikeOutlined,
  check: CheckOutlined,
  info: InfoCircleOutlined,
  warning: WarningOutlined,
  clock: ClockCircleOutlined,
  play: PlayCircleOutlined,
  skip: StepForwardOutlined
}

export function resolveHostIcon(name: unknown): Component | null {
  if (typeof name !== 'string') return null
  return HOST_UI_ICONS[name] ?? null
}

/**
 * Registry of declarative content-tree component names → Antdv Next components.
 * `Icon` is handled specially (name lookup in HOST_UI_ICONS).
 */
export const HOST_UI_COMPONENTS: Record<string, Component> = {
  Flex,
  Space,
  Divider,
  Text: Typography.Text,
  Title: Typography.Title,
  Paragraph: Typography.Paragraph,
  Link: Typography.Link,
  Tag,
  Badge,
  Avatar,
  Card,
  Empty,
  Alert,
  Progress,
  Slider,
  Tooltip,
  Popconfirm,
  Spin,
  Button,
  Switch,
  Input,
  TextArea,
  Password: InputPassword,
  InputNumber,
  Select,
  Checkbox,
  Form,
  FormItem
}

const warnedUnknownTypes = new Set<string>()

function warnUnknownType(type: string): void {
  if (warnedUnknownTypes.has(type)) return
  if (warnedUnknownTypes.size >= 50) return
  warnedUnknownTypes.add(type)
  try {
    console.warn(`[BiliWorkshop host-ui] 未知组件类型 "${type}"，已跳过`)
  } catch {
    // Ignore.
  }
}

function logNodeError(label: string, error: unknown): void {
  try {
    console.error(`[BiliWorkshop host-ui] ${label}`, error)
  } catch {
    // Ignore.
  }
}

function isPrimitiveArg(value: unknown): value is string | number | boolean | null | undefined {
  return (
    value === null ||
    value === undefined ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  )
}

/** Only primitives (and arrays of primitives) may cross contextBridge to the plugin world. */
function toBridgeArg(value: unknown): unknown {
  if (isPrimitiveArg(value)) return value
  if (Array.isArray(value)) {
    return value.map((item) => (isPrimitiveArg(item) ? item : undefined))
  }
  return undefined
}

function wrapEventHandler(
  name: string,
  fn: (...args: unknown[]) => unknown
): (...args: unknown[]) => void {
  return (...args: unknown[]) => {
    const safeArgs = args.map(toBridgeArg)
    try {
      const result = fn(...safeArgs)
      if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
        Promise.resolve(result).catch((error) => logNodeError(`事件 ${name} 异步错误`, error))
      }
    } catch (error) {
      logNodeError(`事件 ${name} 错误`, error)
    }
  }
}

function isPlainProps(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function buildProps(node: HostUiNode, fallbackKey: string): Record<string, unknown> {
  const raw = isPlainProps(node.props) ? node.props : {}
  const out: Record<string, unknown> = {}
  for (const name of Object.keys(raw)) {
    if (name === 'key') continue
    const value = raw[name]
    if (typeof value === 'function' && /^on/i.test(name)) {
      out[name] = wrapEventHandler(name, value as (...args: unknown[]) => unknown)
    } else {
      out[name] = value
    }
  }
  const rawKey = raw.key
  out.key =
    node.key !== undefined
      ? node.key
      : typeof rawKey === 'string' || typeof rawKey === 'number'
        ? rawKey
        : fallbackKey
  return out
}

function renderNodeList(
  raw: HostUiNodeChild | HostUiNodeChild[] | undefined,
  fallbackKey: string
): VNode[] {
  const out: VNode[] = []
  const visit = (value: unknown, path: string): void => {
    if (value === null || value === undefined || typeof value === 'boolean') return
    if (typeof value === 'string' || typeof value === 'number') {
      out.push(createTextVNode(String(value)))
      return
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}.${index}`))
      return
    }
    if (typeof value === 'object' && typeof (value as HostUiNode).type === 'string') {
      const vnode = renderNode(value as HostUiNode, path)
      if (vnode) out.push(vnode)
      return
    }
    // Invalid child shape: ignore.
  }
  visit(raw, fallbackKey)
  return out
}

function renderNode(node: HostUiNode, fallbackKey: string): VNode | null {
  const type = typeof node.type === 'string' ? node.type : ''
  if (!type) return null
  const childKey = node.key !== undefined ? String(node.key) : fallbackKey

  if (type === 'Icon') {
    const raw = isPlainProps(node.props) ? node.props : {}
    const iconComp = resolveHostIcon(raw.name)
    if (!iconComp) return null
    const props = buildProps(node, childKey)
    delete props.name
    return h(iconComp, props)
  }

  const component = HOST_UI_COMPONENTS[type]
  if (!component) {
    warnUnknownType(type)
    const fallbackChildren = renderNodeList(node.children, `${childKey}.children`)
    if (fallbackChildren.length === 0) return null
    return h(Fragment, { key: node.key ?? fallbackKey }, fallbackChildren)
  }

  const props = buildProps(node, childKey)
  if (type === 'Button' && typeof props.icon === 'string') {
    const iconComp = resolveHostIcon(props.icon)
    if (iconComp) props.icon = h(iconComp)
    else delete props.icon
  }
  const children = renderNodeList(node.children, `${childKey}.children`)
  if (children.length === 0) return h(component, props)
  return h(component, props, () => children)
}

/** Recursive renderer for declarative HostUiNode trees. */
export const HostNode = defineComponent({
  name: 'HostNode',
  props: {
    node: {
      type: null as unknown as PropType<HostUiNodeChild | HostUiNodeChild[]>,
      required: false,
      default: undefined
    }
  },
  setup(props) {
    return () => {
      const nodes = renderNodeList(props.node, 'n')
      if (nodes.length === 0) return null
      if (nodes.length === 1) return nodes[0]!
      return h(Fragment, nodes)
    }
  }
})

export default HostNode
