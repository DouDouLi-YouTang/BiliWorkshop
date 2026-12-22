/* BiliWorkshop hello plugin (M1)
 * Runs in an isolated world: shared DOM, no Node.js globals.
 * Uses the BiliWorkshop `bili` API when available.
 */

interface HelloBiliApi {
  host: {
    log(message: unknown): void
    onDispose?(callback: () => void): void
  }
  ui?: { toast(message: unknown): void }
  storage?: {
    get<T = unknown>(key: string, fallback?: T): Promise<T>
    set(key: string, value: unknown): Promise<unknown>
  }
  player?: { getManifest(): Promise<unknown> }
}

declare global {
  interface Window {
    bili?: HelloBiliApi
  }
  const require: unknown
}

let disposed = false

function cleanup(): void {
  disposed = true
  try {
    document.removeEventListener('DOMContentLoaded', mount)
    const el = document.getElementById('biliworkshop-hello')
    if (el) el.remove()
  } catch {
    // The plugin must never break the client page.
  }
}

function registerDispose(): void {
  try {
    if (window.bili && window.bili.host && typeof window.bili.host.onDispose === 'function') {
      window.bili.host.onDispose(cleanup)
    }
  } catch {
    // Ignore.
  }
}

function mount(): void {
  try {
    if (disposed) return
    if (document.getElementById('biliworkshop-hello')) return
    const el = document.createElement('div')
    el.id = 'biliworkshop-hello'
    el.setAttribute('data-biliworkshop', 'hello')
    el.setAttribute('data-node', typeof require === 'undefined' ? 'no-node' : 'node')
    el.textContent = 'BiliWorkshop hello'
    el.style.display = 'none'
    document.documentElement.appendChild(el)

    if (window.bili) {
      const bili = window.bili
      bili.host.log('hello activated on ' + location.href)
      try {
        bili.ui?.toast('BiliWorkshop hello')
      } catch (e) {
        bili.host.log('toast error: ' + ((e && (e as Error).message) || e))
      }
      bili.storage
        ?.get('count', 0)
        .then((value) => {
          const next = (Number(value) || 0) + 1
          el.setAttribute('data-count', String(next))
          bili.host.log('storage count ' + next)
          return bili.storage?.set('count', next)
        })
        .catch((e) => {
          bili.host.log('storage error: ' + ((e && e.message) || e))
        })
      bili.player
        ?.getManifest()
        .then((manifest) => {
          el.setAttribute('data-manifest', JSON.stringify(manifest))
          bili.host.log('manifest ' + JSON.stringify(manifest))
        })
        .catch((e) => {
          bili.host.log('manifest error: ' + ((e && e.message) || e))
        })
    }
  } catch {
    // The plugin must never break the client page.
  }
}

registerDispose()
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount)
} else {
  mount()
}
