import { createApp, type ComponentPublicInstance } from 'vue'
import App from './App.vue'
import './styles.css'
import type { ManagerBridge, ManagerController, ManagerThemeGate } from './bridge'

export * from './bridge'
export * from './host-ui'

export interface MountManagerOptions {
  onError?: (error: unknown, info: string) => void
  themeGate?: ManagerThemeGate
}

export function mountManager(
  root: ShadowRoot,
  bridge: ManagerBridge,
  options: MountManagerOptions = {}
): ManagerController {
  const container = document.createElement('div')
  container.className = 'bw-manager-mount'
  root.appendChild(container)

  const overlay = document.createElement('div')
  overlay.className = 'bw-overlay-root'
  root.appendChild(overlay)

  const app = createApp(App, {
    bridge,
    shadowRoot: root,
    overlayRoot: overlay,
    themeGate: options.themeGate
  })
  app.config.errorHandler = (error: unknown, _instance: ComponentPublicInstance | null, info: string) => {
    try {
      options.onError?.(error, info)
    } catch {
      // Never let error reporting break the client.
    }
    console.error('[BiliWorkshop manager]', error)
  }
  const vm = app.mount(container) as unknown as { refresh?: () => void }
  return {
    refresh: () => vm.refresh?.(),
    destroy: () => {
      app.unmount()
      container.remove()
      overlay.remove()
    }
  }
}
