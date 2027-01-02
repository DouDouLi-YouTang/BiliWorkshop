import path from 'node:path'
import { clipboard, ipcRenderer } from 'electron'
import {
  mountManager,
  type ManagerBridge,
  type ManagerController,
  type ManagerPluginSettings,
  type ManagerThemeGate,
  type ManagerUpdateProgress
} from '@biliworkshop/manager'
import managerCss from '@biliworkshop/manager/style.css'

const DEFAULT_LAYER_Z = 9990

type SettingActionHandler = (input?: string) => unknown | Promise<unknown>

export interface EmbeddedManagerOptions {
  dataDir: string
  logsDir: string
  log: (message: string) => void
  settingActions: Map<string, Map<string, SettingActionHandler>>
}

interface SidebarController {
  setActive(active: boolean): void
  destroy(): void
}

interface InlineStyleSnapshot {
  element: HTMLElement | SVGElement
  style: string | null
}

/** Mounts the Vue + Antdv Next plugin market inside a shadow root and wires it to host IPC. */
export function installEmbeddedManager(options: EmbeddedManagerOptions): void {
  if (document.getElementById('biliworkshop-manager-host')) return

  const log = options.log
  const layer = document.createElement('div')
  layer.id = 'biliworkshop-manager-host'
  layer.style.cssText =
    `position:fixed;left:64px;top:76px;right:0;bottom:0;z-index:${DEFAULT_LAYER_Z};display:none;`

  const shadow = layer.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = managerCss
  shadow.appendChild(style)
  document.documentElement.appendChild(layer)

  let visible = false
  let controller: ManagerController | undefined
  let sidebar: SidebarController | undefined

  const themeListeners = new Set<() => void>()
  let themeHeld = false
  const themeGate: ManagerThemeGate = {
    isHeld: () => themeHeld,
    subscribe: (listener) => {
      themeListeners.add(listener)
      return () => themeListeners.delete(listener)
    }
  }
  const setThemeHeld = (held: boolean): void => {
    if (themeHeld === held) return
    themeHeld = held
    if (!held) {
      for (const listener of [...themeListeners]) {
        try {
          listener()
        } catch (error) {
          log(`theme gate listener error: ${(error as Error)?.message ?? String(error)}`)
        }
      }
    }
  }

  installThemeTransitionGuard({
    layer,
    visible: () => visible,
    setHeld: setThemeHeld,
    log
  })

  const errorDetail = (error: unknown): string => {
    if (error instanceof Error) return error.stack || error.message
    return String(error)
  }

  const fallback = document.createElement('div')
  fallback.className = 'bw-manager-fallback'
  fallback.style.cssText =
    'display:none;position:absolute;inset:0;z-index:3;padding:28px 32px;background:#fff;color:#18191c;font:14px/1.6 "Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif;overflow:auto;white-space:pre-wrap;'
  shadow.appendChild(fallback)

  const showFallback = (detail: string): void => {
    fallback.textContent =
      `插件市场加载失败。\n\n请把下面的错误和日志目录中的 preload.log 发给开发者；按 Ctrl+Shift+B 可以关闭或重试。\n\n${detail}`
    fallback.style.display = 'block'
  }

  const clearFallback = (): void => {
    fallback.style.display = 'none'
  }

  const dispatchHidden = (): void => {
    try {
      window.dispatchEvent(new CustomEvent('biliworkshop:manager-hidden'))
    } catch {
      // Ignore.
    }
  }

  const hide = (): void => {
    if (!visible) return
    visible = false
    layer.style.display = 'none'
    sidebar?.setActive(false)
    dispatchHidden()
    log('manager hide')
  }

  const show = (): void => {
    visible = true
    layer.style.display = 'block'
    sidebar?.setActive(true)
    log('manager show')
    if (controller) {
      clearFallback()
      controller.refresh()
      return
    }
    log('manager mount start')
    let mountFailed = false
    let lastError = ''
    try {
      const next = mountManager(shadow, bridge, {
        themeGate,
        onError: (error, info) => {
          lastError = errorDetail(error)
          mountFailed = true
          log(`manager runtime error (${info}): ${lastError}`)
          const mount = shadow.querySelector('.bw-manager-mount')
          if (!mount || mount.childElementCount === 0) showFallback(lastError)
        }
      })
      if (mountFailed) {
        next.destroy()
        if (!lastError) lastError = 'unknown manager mount error'
        showFallback(lastError)
        log(`manager mount failed: ${lastError}`)
        return
      }
      controller = next
      clearFallback()
      log('manager mount ok')
    } catch (error) {
      const detail = errorDetail(error)
      log(`manager mount error: ${detail}`)
      showFallback(detail)
    }
  }

  const toggle = (): void => {
    if (visible) hide()
    else show()
  }

  const decorateSettingsSnapshot = async (
    request: Promise<ManagerPluginSettings>
  ): Promise<ManagerPluginSettings> => {
    const snapshot = await request
    const available = options.settingActions.get(snapshot.pluginId)
    return {
      ...snapshot,
      availableActions: available ? [...available.keys()] : []
    }
  }

  const bridge: ManagerBridge = {
    listPlugins: () => ipcRenderer.invoke('biliworkshop:plugins:list'),
    setEnabled: (id, enabled) =>
      ipcRenderer.invoke('biliworkshop:plugins:set-enabled', { id, enabled }),
    uninstall: (id) => ipcRenderer.invoke('biliworkshop:plugins:uninstall', id),
    pickInstall: () => ipcRenderer.invoke('biliworkshop:plugins:pick-install'),
    versions: () => ipcRenderer.invoke('biliworkshop:manager:versions'),
    pluginLog: (id) => ipcRenderer.invoke('biliworkshop:manager:plugin-log', id),
    openDataDir: () => ipcRenderer.invoke('biliworkshop:manager:open-data'),
    openLogsDir: () => ipcRenderer.invoke('biliworkshop:manager:open-logs'),
    copyText: (text) => {
      clipboard.writeText(text)
      return Promise.resolve(true)
    },
    getPluginSettings: (id) =>
      decorateSettingsSnapshot(
        ipcRenderer.invoke('biliworkshop:settings:get', { pluginId: id })
      ),
    updatePluginSettings: (id, patch) =>
      decorateSettingsSnapshot(
        ipcRenderer.invoke('biliworkshop:settings:update', { pluginId: id, patch })
      ),
    runPluginSettingAction: async (id, actionId, input) => {
      const handler = options.settingActions.get(id)?.get(actionId)
      if (!handler) {
        throw new Error('插件当前未加载，无法执行该操作。请先启用插件并打开支持的页面。')
      }
      const result = await handler(input)
      if (result === undefined || result === null) return
      if (typeof result === 'string') return result
      if (typeof result === 'object') return JSON.stringify(result, null, 2)
      return String(result)
    },
    paths: () => ({
      dataDir: options.dataDir,
      devPluginsDir: path.join(options.dataDir, 'plugins-dev'),
      logsDir: options.logsDir
    }),
    close: hide,
    storeCatalog: (request) =>
      ipcRenderer.invoke(
        'biliworkshop:store:catalog',
        Array.isArray(request?.customMirrors) ? { customMirrors: request.customMirrors } : {}
      ),
    storePrepareInstall: (request) =>
      ipcRenderer.invoke('biliworkshop:store:prepare-install', request),
    storeCommitInstall: (request) =>
      ipcRenderer.invoke('biliworkshop:store:commit-install', request),
    storeRollback: (id) => ipcRenderer.invoke('biliworkshop:store:rollback', id),
    storeOpenReport: (request) =>
      ipcRenderer.invoke('biliworkshop:store:open-report', request),
    storeOpenExternal: (url) =>
      ipcRenderer.invoke('biliworkshop:store:open-external', { url }),
    getMirrors: () => ipcRenderer.invoke('biliworkshop:mirrors:get'),
    saveMirrors: (config) => ipcRenderer.invoke('biliworkshop:mirrors:set', config),
    checkUpdate: (request) =>
      ipcRenderer.invoke('biliworkshop:update:check', {
        force: request?.force === true,
        ...(Array.isArray(request?.customMirrors)
          ? { customMirrors: request.customMirrors }
          : {})
      }),
    getUpdateInstallState: () => ipcRenderer.invoke('biliworkshop:update:state'),
    dismissUpdateRollback: () => ipcRenderer.invoke('biliworkshop:update:dismiss-rollback'),
    installUpdate: (request) => ipcRenderer.invoke('biliworkshop:update:install', request || {}),
    cancelUpdate: () => ipcRenderer.invoke('biliworkshop:update:cancel'),
    restartClient: () => ipcRenderer.invoke('biliworkshop:update:restart'),
    onUpdateProgress: (listener) => {
      const handler = (_event: unknown, payload: ManagerUpdateProgress): void => {
        listener(payload)
      }
      ipcRenderer.on('biliworkshop:update:progress', handler)
      return () => {
        ipcRenderer.removeListener('biliworkshop:update:progress', handler)
      }
    }
  }

  ;(window as unknown as { __biliworkshopToggleManager?: () => void }).__biliworkshopToggleManager =
    toggle

  window.addEventListener('hashchange', hide)
  window.addEventListener('popstate', hide)
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'b') {
        event.preventDefault()
        toggle()
      }
    },
    true
  )

  sidebar = installSidebarEntry({
    onToggle: toggle,
    onOtherNavigation: hide,
    log
  })
}

/* ------------------------------------------------------------------ */
/* Theme transition layering                                           */
/* ------------------------------------------------------------------ */

function readThemeSignature(): string {
  const html = document.documentElement
  const body = document.body
  const bodyStyle = body ? window.getComputedStyle(body) : undefined
  const htmlStyle = window.getComputedStyle(html)
  const bg1 =
    bodyStyle?.getPropertyValue('--bg1').trim() ||
    htmlStyle.getPropertyValue('--bg1').trim() ||
    ''
  const themeClasses = `${html.className} ${body?.className || ''}`
    .split(/\s+/)
    .filter((name) => /dark|light|theme|color.?scheme/i.test(name))
    .sort()
    .join(' ')
  return `${themeClasses}|${bg1}`
}

function isFullViewport(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect()
  return rect.width >= window.innerWidth * 0.65 && rect.height >= window.innerHeight * 0.65
}

function findThemeOverlay(layer: HTMLElement): { element: HTMLElement; z: number } | null {
  if (!document.body) return null
  const candidates: Array<{ element: HTMLElement; z: number; score: number }> = []
  const elements = document.body.querySelectorAll<HTMLElement>('*')
  const limit = Math.min(elements.length, 5000)
  for (let index = 0; index < limit; index += 1) {
    const element = elements[index]!
    if (element === layer || layer.contains(element)) continue
    const style = window.getComputedStyle(element)
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      continue
    }
    if (style.position !== 'fixed' && style.position !== 'absolute') continue
    if (!isFullViewport(element)) continue
    const z = Number.parseInt(style.zIndex, 10)
    if (!Number.isFinite(z) || z < 100) continue

    const tokens = `${element.id} ${typeof element.className === 'string' ? element.className : ''}`
    const hasAnimation =
      (style.animationName && style.animationName !== 'none') ||
      (style.clipPath && style.clipPath !== 'none') ||
      (typeof element.getAnimations === 'function' && element.getAnimations().length > 0)
    const thematic = /theme|dark|light|ripple|wave|mask|switch|transition/i.test(tokens)
    if (!hasAnimation && !thematic) continue

    const pointerPassive = style.pointerEvents === 'none'
    const hasPaint =
      style.backgroundImage !== 'none' ||
      (style.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
        style.backgroundColor !== 'transparent') ||
      (style.clipPath && style.clipPath !== 'none')
    const score = (hasAnimation ? 4 : 0) + (pointerPassive ? 2 : 0) + (hasPaint ? 1 : 0) + (thematic ? 2 : 0)
    candidates.push({ element, z, score })
  }
  candidates.sort((left, right) => right.z - left.z || right.score - left.score)
  const best = candidates[0]
  return best ? { element: best.element, z: best.z } : null
}

function installThemeTransitionGuard(options: {
  layer: HTMLElement
  visible: () => boolean
  setHeld: (held: boolean) => void
  log: (message: string) => void
}): void {
  let lastSignature = readThemeSignature()
  let active = false
  let frame = 0

  const run = (): void => {
    if (active) return
    const overlay = findThemeOverlay(options.layer)
    active = true
    options.setHeld(true)

    if (overlay && overlay.z > 1) {
      options.layer.style.zIndex = String(overlay.z - 1)
      let fallbackTimer = 0
      let done = false
      const cleanup = (): void => {
        if (done) return
        done = true
        window.clearTimeout(fallbackTimer)
        document.removeEventListener('animationend', onAnimationEnd, true)
        active = false
        options.setHeld(false)
        window.setTimeout(() => {
          if (!active) options.layer.style.zIndex = String(DEFAULT_LAYER_Z)
        }, 80)
      }
      const onAnimationEnd = (event: Event): void => {
        if (!(event.target instanceof Node) || !overlay.element.contains(event.target)) return
        cleanup()
      }
      document.addEventListener('animationend', onAnimationEnd, true)
      fallbackTimer = window.setTimeout(cleanup, 950)
      options.log(`theme ripple layer detected at z-index ${overlay.z}`)
      return
    }

    options.layer.style.visibility = 'hidden'
    window.setTimeout(() => options.setHeld(false), 50)
    window.setTimeout(() => {
      options.layer.style.visibility = ''
      active = false
    }, 680)
    options.log('theme ripple layer not found; hiding manager during transition')
  }

  const observer = new MutationObserver(() => {
    if (frame) window.cancelAnimationFrame(frame)
    frame = window.requestAnimationFrame(() => {
      frame = 0
      const next = readThemeSignature()
      if (next === lastSignature) return
      lastSignature = next
      if (options.visible()) run()
    })
  })
  const config: MutationObserverInit = {
    attributes: true,
    attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme']
  }
  observer.observe(document.documentElement, config)
  if (document.body) observer.observe(document.body, config)

  window.addEventListener(
    'pagehide',
    () => {
      if (frame) window.cancelAnimationFrame(frame)
      observer.disconnect()
    },
    { once: true }
  )
}

/* ------------------------------------------------------------------ */
/* Sidebar entry and selected-state sync                               */
/* ------------------------------------------------------------------ */

function isElementVisible(element: Element): boolean {
  const style = window.getComputedStyle(element)
  return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0
}

function isTransparentColor(value: string): boolean {
  const normalized = value.replace(/\s+/g, '').toLowerCase()
  return (
    !normalized ||
    normalized === 'transparent' ||
    normalized === 'rgba(0,0,0,0)' ||
    normalized === 'rgba(0,0,0,0.0)'
  )
}

function isActiveSidebarLink(link: HTMLAnchorElement): boolean {
  if (link.matches('.router-link-exact-active, .router-link-active')) return true
  if (link.getAttribute('aria-current') === 'page') return true
  const listItem = link.closest('li')
  const className = `${link.className} ${listItem?.className || ''}`
  return /(^|\s)(active|is-active|selected|current|on)(\s|$)/i.test(className)
}

export function installSidebarEntry(options: {
  onToggle: () => void
  onOtherNavigation: () => void
  log: (message: string) => void
}): SidebarController {
  let sidebarRoot: HTMLElement | null = null
  let item: HTMLLIElement | null = null
  let link: HTMLAnchorElement | null = null
  let svg: SVGSVGElement | null = null
  let desiredActive = false
  let active = false
  let suppressed: InlineStyleSnapshot[] = []
  let attempts = 0
  let disposed = false
  let captureTarget: HTMLElement | null = null
  let captureHandler: ((event: Event) => void) | null = null

  const detachCapture = (): void => {
    if (captureTarget && captureHandler) {
      captureTarget.removeEventListener('click', captureHandler, true)
    }
    captureTarget = null
    captureHandler = null
  }

  const restoreSuppressed = (): void => {
    for (const snapshot of suppressed) {
      if (snapshot.style === null) snapshot.element.removeAttribute('style')
      else snapshot.element.setAttribute('style', snapshot.style)
    }
    suppressed = []
  }

  const captureStyle = (element: Element): void => {
    const styled = element as HTMLElement | SVGElement
    suppressed.push({ element: styled, style: element.getAttribute('style') })
  }

  const clearEntryActiveStyle = (): void => {
    if (link) {
      link.removeAttribute('style')
      link.removeAttribute('aria-current')
      link.setAttribute('aria-pressed', 'false')
    }
    if (svg) svg.removeAttribute('style')
    if (item) {
      item.removeAttribute('style')
      item.style.cursor = 'pointer'
    }
  }

  const applyActiveStyles = (): void => {
    if (!sidebarRoot || !item || !link || !svg) return
    restoreSuppressed()
    const links = [...sidebarRoot.querySelectorAll<HTMLAnchorElement>('a')].filter(
      (candidate) => candidate !== link && isElementVisible(candidate)
    )
    const explicitlyActive = links.find(isActiveSidebarLink) || null
    const inactiveReference = links.find(
      (candidate) => candidate !== explicitlyActive && !isActiveSidebarLink(candidate)
    )
    const rootStyle = window.getComputedStyle(document.documentElement)
    const brandPink =
      rootStyle.getPropertyValue('--brand_pink').trim() ||
      rootStyle.getPropertyValue('--brand-pink').trim() ||
      '#fb7299'

    let activeColor = brandPink
    let activeLinkOpacity = '1'
    let activeBackground = 'transparent'
    let activeItemBackground = 'transparent'
    let activeRadius = ''
    let inactiveColor = window.getComputedStyle(document.body).color || '#61666d'
    let inactiveOpacity = '0.72'

    if (inactiveReference) {
      const style = window.getComputedStyle(inactiveReference)
      const referenceSvg = inactiveReference.querySelector('svg')
      const svgStyle = referenceSvg ? window.getComputedStyle(referenceSvg) : undefined
      inactiveColor =
        [svgStyle?.color, style.color].find((value) => value && !isTransparentColor(value)) ||
        inactiveColor
      inactiveOpacity = style.opacity || inactiveOpacity
    }

    const current =
      explicitlyActive ||
      links.find((candidate) => {
        const style = window.getComputedStyle(candidate)
        const candidateSvg = candidate.querySelector('svg')
        const svgStyle = candidateSvg ? window.getComputedStyle(candidateSvg) : undefined
        const color = [svgStyle?.color, style.color].find(
          (value) => value && !isTransparentColor(value)
        )
        return (
          (color && color !== inactiveColor) ||
          !isTransparentColor(style.backgroundColor)
        )
      }) ||
      null

    if (current) {
      const style = window.getComputedStyle(current)
      const currentSvg = current.querySelector('svg')
      const svgStyle = currentSvg ? window.getComputedStyle(currentSvg) : undefined
      const candidateColor = [svgStyle?.color, style.color].find(
        (value) => value && !isTransparentColor(value)
      )
      if (candidateColor) activeColor = candidateColor
      activeLinkOpacity = style.opacity || '1'
      if (!isTransparentColor(style.backgroundColor)) activeBackground = style.backgroundColor
      const currentItem = current.closest('li') as HTMLLIElement | null
      if (currentItem) {
        const itemStyle = window.getComputedStyle(currentItem)
        if (!isTransparentColor(itemStyle.backgroundColor)) {
          activeItemBackground = itemStyle.backgroundColor
        }
        if (itemStyle.borderRadius && itemStyle.borderRadius !== '0px') {
          activeRadius = itemStyle.borderRadius
        }
      }
      if (isTransparentColor(activeBackground)) {
        activeBackground = activeItemBackground
      }

      const elements: Element[] = [
        ...(currentItem ? [currentItem] : []),
        current,
        ...current.querySelectorAll('*')
      ]
      for (const element of elements) captureStyle(element)
      if (currentItem) {
        currentItem.style.setProperty('background-color', 'transparent', 'important')
        currentItem.style.setProperty('box-shadow', 'none', 'important')
      }
      current.style.setProperty('color', inactiveColor, 'important')
      current.style.setProperty('background-color', 'transparent', 'important')
      current.style.setProperty('opacity', inactiveOpacity, 'important')
      for (const descendant of current.querySelectorAll<HTMLElement | SVGElement>('*')) {
        descendant.style.setProperty('color', inactiveColor, 'important')
        if (descendant.tagName.toLowerCase() === 'svg') {
          descendant.style.setProperty('opacity', inactiveOpacity, 'important')
        }
      }
    }

    link.style.setProperty('color', activeColor, 'important')
    link.style.setProperty('background-color', activeBackground, 'important')
    link.style.setProperty('opacity', activeLinkOpacity, 'important')
    svg.style.setProperty('color', activeColor, 'important')
    svg.style.setProperty('opacity', activeLinkOpacity, 'important')
    if (activeRadius) item.style.setProperty('border-radius', activeRadius, 'important')
    item.style.setProperty('background-color', activeItemBackground, 'important')
    link.setAttribute('aria-current', 'page')
    link.setAttribute('aria-pressed', 'true')
  }

  const setActive = (next: boolean): void => {
    desiredActive = next
    if (next && (!item || !item.isConnected)) {
      item = null
      link = null
      svg = null
      sidebarRoot = null
      active = false
      attempts = 0
      install()
      return
    }
    if (!item || !link || !svg) return
    if (next === active) {
      if (next && !link.hasAttribute('aria-current')) {
        active = false
        applyActiveStyles()
        active = true
      }
      return
    }
    if (next) {
      clearEntryActiveStyle()
      applyActiveStyles()
      active = true
    } else {
      active = false
      restoreSuppressed()
      clearEntryActiveStyle()
    }
  }

  const install = (): void => {
    if (disposed || document.querySelector('[data-biliworkshop-entry="true"]')) return
    const settingsLink = document.querySelector('a[href="#/page/settings"]') as HTMLAnchorElement | null
    const settingsItem = settingsLink?.closest('li') as HTMLLIElement | null
    if (!settingsLink || !settingsItem || !settingsItem.parentElement) {
      attempts += 1
      if (attempts < 30) window.setTimeout(install, 500)
      else options.log('manager sidebar anchor not found; use the built-in shortcut')
      return
    }

    sidebarRoot = (settingsItem.closest('.app_sidebar') || settingsItem.parentElement) as HTMLElement
    item = settingsItem.cloneNode(true) as HTMLLIElement
    item.title = '哔哩工坊'
    item.dataset.biliworkshopEntry = 'true'
    item.style.cursor = 'pointer'
    const stripActiveClasses = (element: HTMLElement): void => {
      element.className = element.className
        .split(/\s+/)
        .filter(
          (name) =>
            name &&
            !/(^|[-_])(active|selected|current|on)($|[-_])|router-link-(exact-)?active/i.test(name)
        )
        .join(' ')
    }
    stripActiveClasses(item)
    link = item.querySelector('a') as HTMLAnchorElement | null
    if (!link) {
      link = document.createElement('a')
      link.className = settingsLink.className
      item.appendChild(link)
    }
    stripActiveClasses(link)
    link.dataset.biliworkshopEntry = 'true'
    link.removeAttribute('href')
    link.setAttribute('role', 'button')
    link.setAttribute('tabindex', '0')
    link.setAttribute('aria-label', '哔哩工坊')
    link.setAttribute('aria-pressed', 'false')
    link.title = '哔哩工坊'
    const dot = link.querySelector('.settings-update-dot')
    if (dot) dot.remove()
    const label = link.querySelector('[class*="label"], [class*="name"], span:last-child')
    if (label && label !== link && !label.querySelector('svg')) {
      label.textContent = '工坊'
    }

    const oldSvg = link.querySelector('svg')
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('width', '32')
    svg.setAttribute('height', '32')
    svg.setAttribute('viewBox', '0 0 32 32')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('aria-hidden', 'true')

    const top = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    top.setAttribute('fill', 'currentColor')
    top.setAttribute('d', 'M16 5.4 26.8 11.2 16 17 5.2 11.2 16 5.4Z')

    const middle = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    middle.setAttribute('d', 'm6.6 16.4 9.4 5.2 9.4-5.2')
    middle.setAttribute('stroke', 'currentColor')
    middle.setAttribute('stroke-width', '2.4')
    middle.setAttribute('stroke-linecap', 'round')
    middle.setAttribute('stroke-linejoin', 'round')
    middle.setAttribute('opacity', '0.62')

    const bottom = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    bottom.setAttribute('d', 'm6.6 21.4 9.4 5.2 9.4-5.2')
    bottom.setAttribute('stroke', 'currentColor')
    bottom.setAttribute('stroke-width', '2.4')
    bottom.setAttribute('stroke-linecap', 'round')
    bottom.setAttribute('stroke-linejoin', 'round')
    bottom.setAttribute('opacity', '0.36')

    svg.append(top, middle, bottom)
    if (oldSvg) oldSvg.replaceWith(svg)
    else link.appendChild(svg)

    const activate = (event: Event): void => {
      event.preventDefault()
      event.stopPropagation()
      options.onToggle()
    }
    item.addEventListener('click', activate)
    link.addEventListener('click', activate)
    link.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        event.stopPropagation()
        options.onToggle()
      }
    })
    settingsItem.parentElement.insertBefore(item, settingsItem)

    detachCapture()
    captureTarget = sidebarRoot
    captureHandler = (event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('[data-biliworkshop-entry="true"]')) return
      options.onOtherNavigation()
    }
    sidebarRoot.addEventListener('click', captureHandler, true)

    active = false
    clearEntryActiveStyle()
    options.log('manager sidebar entry installed')
    if (desiredActive) setActive(true)
  }

  install()

  return {
    setActive,
    destroy: () => {
      disposed = true
      detachCapture()
      restoreSuppressed()
      item?.remove()
    }
  }
}
