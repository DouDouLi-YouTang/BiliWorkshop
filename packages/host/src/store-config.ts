// Static registry / npm / GitHub mirror / report configuration for the plugin store
// and in-app updater. Kept free of Electron imports so URL building and validation
// can be tested in isolation.

export const REGISTRY_REPO_OWNER = 'DouDouLi-YouTang'
export const REGISTRY_REPO_NAME = 'biliworkshop-registry'
export const REGISTRY_REPO_BRANCH = 'main'
export const MAIN_REPO_NAME = 'BiliWorkshop'

/** Official GitHub Pages base for the registry repository. */
export const OFFICIAL_PAGES_BASE = `https://${REGISTRY_REPO_OWNER.toLowerCase()}.github.io/${REGISTRY_REPO_NAME}`
/** Official raw.githubusercontent.com base for the registry repository. */
export const OFFICIAL_RAW_BASE = `https://raw.githubusercontent.com/${REGISTRY_REPO_OWNER}/${REGISTRY_REPO_NAME}/${REGISTRY_REPO_BRANCH}`

/**
 * Built-in public GitHub mirrors (tried before official sources).
 * jsDelivr serves the same GitHub repository through several public edges.
 */
export const BUILTIN_MIRROR_BASES: readonly string[] = [
  `https://cdn.jsdelivr.net/gh/${REGISTRY_REPO_OWNER}/${REGISTRY_REPO_NAME}@${REGISTRY_REPO_BRANCH}`,
  `https://fastly.jsdelivr.net/gh/${REGISTRY_REPO_OWNER}/${REGISTRY_REPO_NAME}@${REGISTRY_REPO_BRANCH}`,
  `https://gcore.jsdelivr.net/gh/${REGISTRY_REPO_OWNER}/${REGISTRY_REPO_NAME}@${REGISTRY_REPO_BRANCH}`
]

/**
 * Built-in public GitHub Release file proxy mirrors (tried in order before
 * falling back to official github.com).
 */
export const BUILTIN_GITHUB_DOWNLOAD_MIRRORS: readonly string[] = [
  'https://wget.la',
  'https://gh-proxy.com',
  'https://ghproxy.net'
]

/** npm registries in priority order (npmmirror first, official npm fallback). */
export const NPM_REGISTRIES: readonly string[] = [
  'https://registry.npmmirror.com',
  'https://registry.npmjs.org'
]

/** GitHub new-issue endpoint for reporting a plugin from the store detail view. */
export const REPORT_ISSUE_BASE_URL = `https://github.com/${REGISTRY_REPO_OWNER}/${MAIN_REPO_NAME}/issues/new`

export const MAX_CUSTOM_MIRRORS = 8

export const INDEX_FILE_NAMES = ['registry.json', 'community.json', 'latest.json'] as const

export type IndexFileName = (typeof INDEX_FILE_NAMES)[number]

const INDEX_FILE_SUFFIX_PATTERN = new RegExp(
  `/(?:${INDEX_FILE_NAMES.map((name) => name.replace(/\./g, '\\.')).join('|')})$`,
  'i'
)

export type RegistrySourceKind =
  | 'official-pages'
  | 'official-raw'
  | 'builtin-mirror'
  | 'custom-mirror'
  | 'snapshot'

export interface RegistrySourceCandidate {
  kind: Exclude<RegistrySourceKind, 'snapshot'>
  id: string
  baseUrl: string
}

export type GithubDownloadSourceKind = 'custom-mirror' | 'builtin-mirror' | 'official-github'

export interface GithubDownloadCandidate {
  kind: GithubDownloadSourceKind
  id: string
  label: string
  mirrorBase?: string
  url: string
}

export function sourceKindLabel(kind: RegistrySourceKind): string {
  switch (kind) {
    case 'official-pages':
      return 'GitHub 官方源（Pages）'
    case 'official-raw':
      return 'GitHub 官方源（raw）'
    case 'builtin-mirror':
      return '内置公共镜像'
    case 'custom-mirror':
      return '自定义镜像'
    case 'snapshot':
      return '内置快照'
  }
}

function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
}

/**
 * Normalizes a user-supplied registry mirror base URL. Accepts `https://` URLs and
 * `http://` for loopback hosts only (local testing); strips a pasted
 * `registry.json` / `community.json` / `latest.json` suffix and trailing slashes.
 */
export function normalizeMirrorBase(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  let text = raw.trim()
  if (!text || text.length > 2048) return undefined
  text = text.replace(INDEX_FILE_SUFFIX_PATTERN, '')
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return undefined
  }
  if (url.username || url.password) return undefined
  if (url.search || url.hash) return undefined
  const https = url.protocol === 'https:'
  const loopbackHttp = url.protocol === 'http:' && isLoopbackHostname(url.hostname)
  if (!https && !loopbackHttp) return undefined
  if (!url.hostname) return undefined
  const normalized = url.toString().replace(/\/+$/, '')
  return normalized || undefined
}

/** Validates and deduplicates user custom registry mirror URLs, preserving order. */
export function normalizeCustomMirrors(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const result: string[] = []
  for (const item of input) {
    const normalized = normalizeMirrorBase(item)
    if (!normalized) continue
    if (!result.includes(normalized)) result.push(normalized)
    if (result.length >= MAX_CUSTOM_MIRRORS) break
  }
  return result
}

/**
 * Normalizes a user-supplied GitHub Release download mirror prefix or template.
 * Supports:
 * - Prefix style: `https://ghfast.top` or `https://mirror.example.com/gh`
 * - Template style: `https://mirror.example.com/proxy?url={url}` or `{rawUrl}`
 */
export function normalizeGithubMirror(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const text = raw.trim()
  if (!text || text.length > 2048) return undefined
  const hasTemplate = text.includes('{url}') || text.includes('{rawUrl}')
  const probeText = hasTemplate
    ? text.replace(/\{(?:url|rawUrl)\}/g, 'https://github.com/example/repo')
    : text
  let url: URL
  try {
    url = new URL(probeText)
  } catch {
    return undefined
  }
  if (url.username || url.password) return undefined
  if (!hasTemplate && (url.search || url.hash)) return undefined
  const https = url.protocol === 'https:'
  const loopbackHttp = url.protocol === 'http:' && isLoopbackHostname(url.hostname)
  if (!https && !loopbackHttp) return undefined
  if (!url.hostname) return undefined
  return hasTemplate ? text : text.replace(/\/+$/, '')
}

/** Validates and deduplicates user custom GitHub download mirrors, preserving order. */
export function normalizeCustomGithubMirrors(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const result: string[] = []
  for (const item of input) {
    const normalized = normalizeGithubMirror(item)
    if (!normalized) continue
    if (!result.includes(normalized)) result.push(normalized)
    if (result.length >= MAX_CUSTOM_MIRRORS) break
  }
  return result
}

/** Builds a mirrored download URL from a normalized GitHub download mirror. */
export function buildGithubDownloadUrl(mirror: string, githubUrl: string): string {
  if (mirror.includes('{url}')) {
    return mirror.replaceAll('{url}', encodeURIComponent(githubUrl))
  }
  if (mirror.includes('{rawUrl}')) {
    return mirror.replaceAll('{rawUrl}', githubUrl)
  }
  return `${mirror.replace(/\/+$/, '')}/${githubUrl}`
}

function mirrorHostLabel(mirror: string): string {
  try {
    return new URL(mirror.replace(/\{(?:url|rawUrl)\}/g, 'https://github.com')).hostname
  } catch {
    return mirror
  }
}

/**
 * Returns registry source candidates in mirror-first order:
 * custom mirrors → built-in mirrors (jsDelivr) → official Pages → official raw.
 */
export function registrySourceCandidates(customMirrors: readonly string[]): RegistrySourceCandidate[] {
  const candidates: RegistrySourceCandidate[] = []
  customMirrors.forEach((baseUrl, index) => {
    candidates.push({ kind: 'custom-mirror', id: `custom-mirror-${index + 1}`, baseUrl })
  })
  BUILTIN_MIRROR_BASES.forEach((baseUrl, index) => {
    candidates.push({ kind: 'builtin-mirror', id: `builtin-mirror-${index + 1}`, baseUrl })
  })
  candidates.push(
    { kind: 'official-pages', id: 'github-pages', baseUrl: OFFICIAL_PAGES_BASE },
    { kind: 'official-raw', id: 'github-raw', baseUrl: OFFICIAL_RAW_BASE }
  )
  return candidates
}

/**
 * Returns GitHub Release download candidates in mirror-first order:
 * user custom GitHub mirrors → built-in GitHub proxy mirrors → official github.com.
 */
export function githubDownloadCandidates(
  githubUrl: string,
  customGithubMirrors: readonly string[] = []
): GithubDownloadCandidate[] {
  const candidates: GithubDownloadCandidate[] = []
  const seenUrls = new Set<string>()
  const pushUnique = (candidate: GithubDownloadCandidate): void => {
    if (seenUrls.has(candidate.url)) return
    seenUrls.add(candidate.url)
    candidates.push(candidate)
  }

  customGithubMirrors.forEach((mirror, index) => {
    const normalized = normalizeGithubMirror(mirror)
    if (!normalized) return
    pushUnique({
      kind: 'custom-mirror',
      id: `custom-github-mirror-${index + 1}`,
      label: `自定义镜像（${mirrorHostLabel(normalized)}）`,
      mirrorBase: normalized,
      url: buildGithubDownloadUrl(normalized, githubUrl)
    })
  })

  BUILTIN_GITHUB_DOWNLOAD_MIRRORS.forEach((mirror, index) => {
    pushUnique({
      kind: 'builtin-mirror',
      id: `builtin-github-mirror-${index + 1}`,
      label: `镜像站（${mirrorHostLabel(mirror)}）`,
      mirrorBase: mirror,
      url: buildGithubDownloadUrl(mirror, githubUrl)
    })
  })

  pushUnique({
    kind: 'official-github',
    id: 'github-official',
    label: 'GitHub 官方直连',
    url: githubUrl
  })

  return candidates
}

export function indexFileUrl(candidate: RegistrySourceCandidate, file: IndexFileName): string {
  return `${candidate.baseUrl.replace(/\/+$/, '')}/${file}`
}

/** Builds the npm tarball URLs for a package/version (npmmirror first). */
export function buildNpmTarballUrls(npmPackage: string, version: string): string[] {
  const scoped = npmPackage.startsWith('@')
  const baseName = scoped ? npmPackage.slice(npmPackage.indexOf('/') + 1) : npmPackage
  const file = `${baseName}-${version}.tgz`
  return NPM_REGISTRIES.map((registry) => `${registry.replace(/\/+$/, '')}/${npmPackage}/-/${file}`)
}
