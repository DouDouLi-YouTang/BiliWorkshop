import {
  createApp,
  defineComponent,
  h,
  type App,
  type VNodeChild
} from 'vue'
import * as vue from 'vue'
import * as antd from 'antdv-next'
import { App as AntApp, ConfigProvider } from 'antdv-next'
import * as icons from '@antdv-next/icons'
import * as cssinjs from '@antdv-next/cssinjs'
import { StyleProvider } from '@antdv-next/cssinjs'
import dayjs from 'dayjs'
import zhCN from 'antdv-next/locale/zh_CN'
import { createHostTheme, type AntThemeMode } from './theme'

export type { AntThemeMode } from './theme'

export interface CreateAntAppOptions {
  mountTarget?: HTMLElement
  overlay?: HTMLElement
  theme?: AntThemeMode
}

type AntAppProps = ReturnType<typeof AntApp.useApp>

export interface AntAppHandle {
  app: App<Element>
  message: AntAppProps['message']
  modal: AntAppProps['modal']
  notification: AntAppProps['notification']
  container: HTMLElement
  overlay: HTMLElement
  unmount: () => void
}

const BASE_CSS = `
.bw-ant-overlay{position:fixed;inset:0;pointer-events:none;z-index:2147482900;}
.bw-ant-overlay>*{pointer-events:auto;}
.bw-ant-overlay .ant-modal-wrap{pointer-events:auto;}
`

function ensureBaseStyle(shadowRoot: ShadowRoot): void {
  if (shadowRoot.querySelector('style[data-bw-ant-base]')) return
  const style = document.createElement('style')
  style.setAttribute('data-bw-ant-base', '')
  style.textContent = BASE_CSS
  // Prepend so plugin styles (e.g. non-modal panel wrapClassName pointer-events overrides) win.
  shadowRoot.prepend(style)
}

function normalizeRenderResult(result: VNodeChild): VNodeChild {
  return result
}

/**
 * Mounts a Vue 3 app inside a plugin ShadowRoot with shared Antdv Next providers:
 * StyleProvider (styles injected into the ShadowRoot), ConfigProvider (zh_CN, host palette
 * synced light/dark theme, popups mounted in the ShadowRoot overlay) and AntApp
 * (message/modal/notification instances bound to the overlay).
 */
export function createAntApp(
  shadowRoot: ShadowRoot,
  render: () => VNodeChild,
  options: CreateAntAppOptions = {}
): AntAppHandle {
  ensureBaseStyle(shadowRoot)

  const containerCreated = !options.mountTarget
  const container = options.mountTarget ?? document.createElement('div')
  if (containerCreated || !container.classList.contains('bw-ant-app')) {
    container.classList.add('bw-ant-app')
  }
  if (containerCreated) shadowRoot.appendChild(container)

  const overlayCreated = !options.overlay
  const overlay = options.overlay ?? document.createElement('div')
  overlay.classList.add('bw-ant-overlay')
  if (overlayCreated) shadowRoot.appendChild(overlay)

  const hostTheme = createHostTheme(overlay, options.theme ?? 'auto')
  const getPopupContainer = (): HTMLElement => overlay

  const bridge: { api: AntAppProps | null } = { api: null }
  const AntBridge = defineComponent({
    name: 'BwAntBridge',
    setup() {
      bridge.api = AntApp.useApp()
      return () => null
    }
  })

  const Root = defineComponent({
    name: 'BwAntRoot',
    setup() {
      return () => {
        const content = normalizeRenderResult(render())
        return h(
          StyleProvider,
          { container: shadowRoot },
          {
            default: () =>
              h(
                ConfigProvider,
                {
                  locale: zhCN,
                  theme: hostTheme.themeConfig.value,
                  getPopupContainer,
                  button: { autoInsertSpace: false }
                },
                {
                  default: () =>
                    h(
                      AntApp,
                      {
                        message: {
                          getContainer: getPopupContainer,
                          top: 80,
                          maxCount: 4,
                          pauseOnHover: true
                        },
                        notification: {
                          getContainer: getPopupContainer,
                          placement: 'bottomLeft',
                          maxCount: 6,
                          pauseOnHover: true
                        }
                      },
                      {
                        default: () => [content, h(AntBridge)]
                      }
                    )
                }
              )
          }
        )
      }
    }
  })

  const app = createApp(Root)
  const cleanup = (): void => {
    try {
      app.unmount()
    } catch {
      // Ignore unmount errors during cleanup.
    }
    hostTheme.dispose()
    if (containerCreated) container.remove()
    if (overlayCreated) overlay.remove()
  }

  try {
    app.mount(container)
  } catch (error) {
    hostTheme.dispose()
    if (containerCreated) container.remove()
    if (overlayCreated) overlay.remove()
    throw error
  }

  const api = bridge.api
  if (!api) {
    cleanup()
    throw new Error('BiliWorkshop Ant runtime failed to initialize AntApp context')
  }

  let unmounted = false
  const unmount = (): void => {
    if (unmounted) return
    unmounted = true
    cleanup()
  }

  return {
    app,
    message: api.message,
    modal: api.modal,
    notification: api.notification,
    container,
    overlay,
    unmount
  }
}

const runtime = {
  vue,
  antd,
  icons,
  cssinjs,
  dayjs,
  zhCN,
  createAntApp
}

export type BiliWorkshopUiRuntime = typeof runtime

const scope = globalThis as typeof globalThis & {
  __BILIWORKSHOP_UI__?: BiliWorkshopUiRuntime
}

if (!scope.__BILIWORKSHOP_UI__) {
  scope.__BILIWORKSHOP_UI__ = runtime
}
