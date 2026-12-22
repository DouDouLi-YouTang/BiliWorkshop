import { computed, onBeforeUnmount, onMounted, reactive, ref, watchEffect, type ComputedRef } from 'vue'
import { theme, type ThemeConfig } from 'antdv-next'
import type { ManagerThemeGate } from '../bridge'

export interface HostPalette {
  page: string
  card: string
  subtle: string
  text: string
  text2: string
  text3: string
  line: string
  lineSoft: string
  brand: string
}

const LIGHT: HostPalette = {
  page: '#f6f7f8',
  card: '#ffffff',
  subtle: '#f1f2f3',
  text: '#18191c',
  text2: '#61666d',
  text3: '#9499a0',
  line: '#e3e5e7',
  lineSoft: '#f1f2f3',
  brand: '#00aeec'
}

const DARK: HostPalette = {
  page: '#111214',
  card: '#1b1d20',
  subtle: '#292b2f',
  text: '#f1f2f3',
  text2: '#aeb3b9',
  text3: '#7b8086',
  line: '#34373c',
  lineSoft: '#26282b',
  brand: '#00aeec'
}

const FONT_FAMILY =
  '"PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif'

interface Rgb {
  r: number
  g: number
  b: number
}

function parseColor(input: string): Rgb | null {
  const value = input.trim().toLowerCase()
  if (!value) return null
  const hex = value.match(/^#([0-9a-f]{3,8})$/)
  if (hex) {
    const raw = hex[1]!
    if (raw.length === 3 || raw.length === 4) {
      const r = Number.parseInt(raw[0]! + raw[0]!, 16)
      const g = Number.parseInt(raw[1]! + raw[1]!, 16)
      const b = Number.parseInt(raw[2]! + raw[2]!, 16)
      return { r, g, b }
    }
    if (raw.length === 6 || raw.length === 8) {
      const r = Number.parseInt(raw.slice(0, 2), 16)
      const g = Number.parseInt(raw.slice(2, 4), 16)
      const b = Number.parseInt(raw.slice(4, 6), 16)
      return { r, g, b }
    }
    return null
  }
  const rgb = value.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/)
  if (rgb) {
    return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) }
  }
  return null
}

function luminance(color: Rgb): number {
  const channel = (value: number): number => {
    const next = value / 255
    return next <= 0.03928 ? next / 12.92 : ((next + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b)
}

function readFrom(style: CSSStyleDeclaration, name: string): string {
  return style.getPropertyValue(name).trim()
}

function firstDefined(sources: CSSStyleDeclaration[], name: string): string {
  for (const source of sources) {
    const value = readFrom(source, name)
    if (value) return value
  }
  return ''
}

function readPalette(anchor: HTMLElement): { palette: HostPalette; dark: boolean } {
  const sources: CSSStyleDeclaration[] = [window.getComputedStyle(anchor)]
  if (document.body) sources.push(window.getComputedStyle(document.body))
  sources.push(window.getComputedStyle(document.documentElement))
  const read = (name: string, fallback: string): string => firstDefined(sources, name) || fallback
  const prefersDark =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  const fallback = prefersDark ? DARK : LIGHT
  const bg = read('--bg1', fallback.card)
  const parsed = parseColor(bg)
  const dark = parsed ? luminance(parsed) < 0.36 : prefersDark
  const base = dark ? DARK : LIGHT
  return {
    palette: {
      page: read('--bg2', base.page),
      card: bg,
      subtle: read('--bg3', base.subtle),
      text: read('--text1', base.text),
      text2: read('--text2', base.text2),
      text3: read('--text3', base.text3),
      line: read('--line_regular', base.line),
      lineSoft: read('--line_light', base.lineSoft),
      brand: read('--brand_blue', base.brand)
    },
    dark
  }
}

function samePalette(a: HostPalette, b: HostPalette): boolean {
  return (Object.keys(a) as Array<keyof HostPalette>).every((key) => a[key] === b[key])
}

export interface HostTheme {
  dark: ReturnType<typeof ref<boolean>>
  palette: HostPalette
  themeConfig: ComputedRef<ThemeConfig>
  scopeStyle: ComputedRef<Record<string, string>>
  refresh: () => void
}

function toScopeStyle(palette: HostPalette): Record<string, string> {
  return {
    '--bw-page': palette.page,
    '--bw-card': palette.card,
    '--bw-subtle': palette.subtle,
    '--bw-text': palette.text,
    '--bw-text-2': palette.text2,
    '--bw-text-3': palette.text3,
    '--bw-line': palette.line,
    '--bw-line-soft': palette.lineSoft,
    '--bw-brand': palette.brand
  }
}

export function useHostTheme(anchor: HTMLElement, gate?: ManagerThemeGate): HostTheme {
  const dark = ref(false)
  const palette = reactive<HostPalette>({ ...LIGHT })
  let observer: MutationObserver | undefined
  let media: MediaQueryList | undefined
  let unsubscribeGate: (() => void) | undefined
  let frame = 0

  const initial = readPalette(anchor)
  Object.assign(palette, initial.palette)
  dark.value = initial.dark

  const refresh = (): void => {
    if (gate?.isHeld()) return
    if (frame) window.cancelAnimationFrame(frame)
    frame = window.requestAnimationFrame(() => {
      frame = 0
      if (gate?.isHeld()) return
      const next = readPalette(anchor)
      dark.value = next.dark
      if (!samePalette(palette, next.palette)) Object.assign(palette, next.palette)
    })
  }

  const scopeStyle = computed(() => toScopeStyle(palette))

  watchEffect(() => {
    for (const [name, value] of Object.entries(scopeStyle.value)) {
      anchor.style.setProperty(name, value)
    }
  })

  const onMutation = (): void => refresh()
  const onMedia = (): void => refresh()

  onMounted(() => {
    observer = new MutationObserver(onMutation)
    const options: MutationObserverInit = {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme']
    }
    observer.observe(document.documentElement, options)
    if (document.body) observer.observe(document.body, options)

    media = window.matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener?.('change', onMedia)
    if (gate) {
      unsubscribeGate = gate.subscribe(() => refresh())
    }
    window.addEventListener('focus', onMutation)
    document.addEventListener('visibilitychange', onMutation)
  })

  onBeforeUnmount(() => {
    if (frame) window.cancelAnimationFrame(frame)
    observer?.disconnect()
    unsubscribeGate?.()
    media?.removeEventListener?.('change', onMedia)
    window.removeEventListener('focus', onMutation)
    document.removeEventListener('visibilitychange', onMutation)
  })

  const themeConfig = computed<ThemeConfig>(() => {
    const p = palette
    const isDark = dark.value
    return {
      algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
      token: {
        colorPrimary: p.brand,
        colorInfo: p.brand,
        colorSuccess: isDark ? '#2bc48a' : '#00a870',
        colorWarning: isDark ? '#f0a63a' : '#dd8615',
        colorError: isDark ? '#ff6f7d' : '#f0485a',
        colorBgLayout: p.page,
        colorBgContainer: p.card,
        colorBgElevated: p.card,
        colorBgSpotlight: isDark ? '#2c2f34' : '#18191c',
        colorText: p.text,
        colorTextSecondary: p.text2,
        colorTextTertiary: p.text3,
        colorTextQuaternary: p.text3,
        colorBorder: p.line,
        colorBorderSecondary: p.lineSoft,
        colorFillAlter: p.subtle,
        colorFillSecondary: p.subtle,
        colorFillTertiary: p.subtle,
        colorSplit: p.lineSoft,
        fontFamily: FONT_FAMILY,
        fontSize: 14,
        borderRadius: 10,
        borderRadiusLG: 14,
        borderRadiusSM: 8,
        controlHeight: 36,
        controlHeightSM: 30,
        controlHeightLG: 44,
        boxShadowSecondary: isDark
          ? '0 16px 44px -16px rgba(0, 0, 0, 0.7)'
          : '0 16px 44px -20px rgba(13, 27, 42, 0.38)'
      },
      components: {
        Button: {
          fontWeight: 600,
          primaryShadow: 'none',
          defaultShadow: 'none',
          dangerShadow: 'none'
        },
        Card: {
          bodyPadding: 16,
          headerBg: 'transparent'
        },
        Tabs: {
          horizontalItemGutter: 26,
          horizontalItemPadding: '0 0 13px',
          horizontalMargin: '0',
          titleFontSize: 14,
          inkBarColor: p.brand
        },
        Segmented: {
          trackBg: p.subtle,
          trackPadding: 3,
          itemSelectedBg: p.card,
          itemSelectedColor: p.text,
          itemColor: p.text2,
          itemHoverColor: p.text,
          itemHoverBg: 'transparent'
        },
        Modal: {
          contentBg: p.card,
          headerBg: 'transparent',
          footerBg: 'transparent',
          titleColor: p.text,
          titleFontSize: 17
        },
        Drawer: {
          colorBgElevated: p.card
        },
        Message: {
          contentBg: p.card
        }
      }
    }
  })

  return { dark, palette, themeConfig, scopeStyle, refresh }
}
