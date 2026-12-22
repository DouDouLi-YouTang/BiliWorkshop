export type CoverVariant = 'jump' | 'hello' | 'generic'

export interface CoverPalette {
  from: string
  via: string
  to: string
}

export interface CoverSpec {
  variant: CoverVariant
  palette: CoverPalette
  glyph: string
  index: number
}

const PALETTES: CoverPalette[] = [
  { from: '#0098d8', via: '#18b8f2', to: '#69ddff' },
  { from: '#f25c86', via: '#fb7299', to: '#ffb199' },
  { from: '#5c6dff', via: '#7c7dff', to: '#b8a4ff' },
  { from: '#0da678', via: '#25c795', to: '#8fe8c6' },
  { from: '#f07a2b', via: '#ff9d45', to: '#ffd089' },
  { from: '#0f5fd0', via: '#197df2', to: '#5cb8ff' },
  { from: '#d9488a', via: '#ef6ba3', to: '#ffabca' },
  { from: '#137a86', via: '#1fa4ad', to: '#7ad7d9' }
]

function hashCode(text: string): number {
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return Math.abs(hash)
}

function initialGlyph(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '?'
  const first = Array.from(trimmed)[0] || '?'
  return first.toUpperCase()
}

export function coverSpec(plugin: { id: string; name: string }): CoverSpec {
  if (plugin.id === 'biliworkshop.jump') {
    return {
      variant: 'jump',
      palette: { from: '#0b67d0', via: '#00a6e8', to: '#6fe6ff' },
      glyph: '空',
      index: 0
    }
  }
  if (plugin.id === 'biliworkshop.hello') {
    return {
      variant: 'hello',
      palette: { from: '#f45680', via: '#fb7299', to: '#ffb28e' },
      glyph: 'H',
      index: 1
    }
  }
  const index = hashCode(`${plugin.id}:${plugin.name}`) % PALETTES.length
  const palette = PALETTES[index] ?? { from: '#0098d8', via: '#18b8f2', to: '#69ddff' }
  return {
    variant: 'generic',
    palette,
    glyph: initialGlyph(plugin.name),
    index
  }
}
