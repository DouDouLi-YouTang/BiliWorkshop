/**
 * Types for the optional Vue 3 + Antdv Next plugin runtime.
 *
 * Declare `"antd": true` in `manifest.json` `permissions`; the host preload injects
 * the complete runtime (`globalThis.__BILIWORKSHOP_UI__`) into the plugin's isolated
 * world before the plugin entry runs. Plugin builds map `vue`, `antdv-next`,
 * `@antdv-next/icons`, `@antdv-next/cssinjs`, `dayjs` and `@biliworkshop/ui` to it.
 */
declare module '@biliworkshop/ui' {
  export type AntThemeMode = 'auto' | 'light' | 'dark'

  export interface CreateAntAppOptions {
    /** Mount node inside the ShadowRoot; a `<div class="bw-ant-app">` is created by default. */
    mountTarget?: HTMLElement
    /** Popup/message/notification container; a `<div class="bw-ant-overlay">` is created by default. */
    overlay?: HTMLElement
    /** Host palette sync mode. @default 'auto' */
    theme?: AntThemeMode
  }

  /**
   * Handle returned by {@link createAntApp}.
   * `message` / `modal` / `notification` are AntApp instances bound to the ShadowRoot overlay
   * and can be called immediately after `createAntApp` returns.
   */
  export interface AntAppHandle {
    app: import('vue').App<Element>
    message: ReturnType<typeof import('antdv-next').App.useApp>['message']
    modal: ReturnType<typeof import('antdv-next').App.useApp>['modal']
    notification: ReturnType<typeof import('antdv-next').App.useApp>['notification']
    container: HTMLElement
    overlay: HTMLElement
    unmount(): void
  }

  /**
   * Mounts a Vue 3 app into a plugin ShadowRoot with StyleProvider (styles inside the
   * ShadowRoot), ConfigProvider (zh_CN, host palette light/dark theme, popups in ShadowRoot)
   * and AntApp.
   */
  export function createAntApp(
    shadowRoot: ShadowRoot,
    render: () => import('vue').VNodeChild,
    options?: CreateAntAppOptions
  ): AntAppHandle
}

/** Injected runtime object available to plugins with `permissions.antd: true`. */
declare var __BILIWORKSHOP_UI__: BiliWorkshopUiRuntime | undefined

interface BiliWorkshopUiRuntime {
  vue: typeof import('vue')
  antd: typeof import('antdv-next')
  icons: typeof import('@antdv-next/icons')
  cssinjs: typeof import('@antdv-next/cssinjs')
  dayjs: typeof import('dayjs')
  zhCN: typeof import('antdv-next/locale/zh_CN').default
  createAntApp: typeof import('@biliworkshop/ui').createAntApp
}
