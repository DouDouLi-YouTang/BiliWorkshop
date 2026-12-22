// Pure network-policy helpers for bili.http. Kept free of Electron imports so
// the policy can be unit-tested and reused without loading the host bundle.

export const MAX_HTTP_REDIRECTS = 5

export interface HttpPolicyManifest {
  id: string
  permissions: {
    network: string[]
  }
}

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])
const SENSITIVE_RESPONSE_HEADERS = new Set(['set-cookie', 'set-cookie2', 'cookie'])
const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authorization',
  'transfer-encoding',
  'upgrade',
  'te',
  'trailer',
  'cookie'
])
const HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

function defineHeader(record: Record<string, string>, name: string, value: string): void {
  Object.defineProperty(record, name, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  })
}

/**
 * Validates plugin-supplied request headers. Header names/values must be
 * strings (no CR/LF), and hop-by-hop / credential-forwarding headers such as
 * Host, Content-Length, Connection, Transfer-Encoding and Cookie are dropped
 * so Electron/Chromium controls framing and cookie handling.
 */
export function sanitizeRequestHeaders(
  input: unknown,
  log?: (message: string) => void
): Record<string, string> | undefined {
  if (input === undefined || input === null) return undefined
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('bili.http 请求头必须为对象')
  }
  const result: Record<string, string> = {}
  for (const [rawName, rawValue] of Object.entries(input as Record<string, unknown>)) {
    if (typeof rawName !== 'string' || typeof rawValue !== 'string') {
      throw new Error('bili.http 请求头键值必须为字符串')
    }
    if (!HEADER_NAME_PATTERN.test(rawName)) {
      throw new Error(`bili.http 请求头名称非法：${rawName.slice(0, 80)}`)
    }
    if (/[\r\n\0]/.test(rawValue)) {
      throw new Error(`bili.http 请求头值非法：${rawName.slice(0, 80)}`)
    }
    const lower = rawName.toLowerCase()
    if (HOP_BY_HOP_REQUEST_HEADERS.has(lower)) {
      log?.(`bili.http header blocked name=${lower}`)
      continue
    }
    defineHeader(result, rawName, rawValue)
  }
  return result
}

/**
 * Explicit hardcoded whitelist of first-party plugins allowed to request the
 * wildcard `*` network permission. A third-party plugin cannot gain wildcard
 * access by prefixing its id with `biliworkshop.`.
 */
export const OFFICIAL_PLUGIN_IDS: ReadonlySet<string> = new Set([
  'biliworkshop.jump',
  'biliworkshop.hello'
])

export function isOfficialPluginId(id: string): boolean {
  return typeof id === 'string' && OFFICIAL_PLUGIN_IDS.has(id)
}

export function isLoopbackHostname(hostname: string): boolean {
  const host = String(hostname || '').toLowerCase()
  return LOOPBACK_HOSTNAMES.has(host)
}

export function hostAllowed(
  manifest: HttpPolicyManifest,
  rawUrl: string,
  log?: (message: string) => void
): URL {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    log?.(`bili.http denied plugin=${manifest.id} reason=invalid-url`)
    throw new Error(`无效 URL：${rawUrl}`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    log?.(`bili.http denied plugin=${manifest.id} reason=protocol:${url.protocol}`)
    throw new Error(`只允许 http/https：${url.protocol}`)
  }
  const host = url.hostname.toLowerCase()
  // HTTPS is required by default. Plain HTTP is only allowed for loopback
  // addresses (localhost / 127.0.0.1 / [::1]) so local debugging endpoints
  // such as a local LLM server keep working without allowing cleartext
  // traffic to remote hosts.
  if (url.protocol === 'http:' && !isLoopbackHostname(host)) {
    log?.(`bili.http denied plugin=${manifest.id} host=${host} reason=http-not-loopback`)
    throw new Error(
      `仅允许 HTTPS 请求；HTTP 仅限本机回环地址（localhost/127.0.0.1/[::1]）：${host}`
    )
  }
  const network = Array.isArray(manifest.permissions?.network) ? manifest.permissions.network : []
  const allowAll = network.includes('*')
  const explicit = network
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0 && entry.trim() !== '*')
    .map((entry) => entry.trim().toLowerCase())
  const explicitAllowed = explicit.some((domain) => host === domain || host.endsWith(`.${domain}`))
  if (allowAll) {
    if (isOfficialPluginId(manifest.id)) return url
    if (explicitAllowed) return url
    log?.(`bili.http denied plugin=${manifest.id} host=${host} reason=wildcard-not-allowed`)
    throw new Error(
      `网络域名未授权：${host}（通配权限 "*" 仅允许官方白名单插件使用；插件 ${manifest.id} 请在 permissions.network 中显式声明域名）`
    )
  }
  if (!explicitAllowed) {
    log?.(`bili.http denied plugin=${manifest.id} host=${host} reason=domain-not-allowed`)
    throw new Error(`网络域名未授权：${host}`)
  }
  return url
}

export function normalizeRedirectUrl(url: URL): string {
  const normalized = new URL(url.toString())
  normalized.hash = ''
  return normalized.toString()
}

export function checkRedirectTarget(
  manifest: HttpPolicyManifest,
  redirectUrl: string,
  visited: ReadonlySet<string>,
  hop: number,
  log?: (message: string) => void,
  currentUrl?: URL | string
): URL {
  if (hop > MAX_HTTP_REDIRECTS) {
    log?.(`bili.http redirect denied plugin=${manifest.id} reason=too-many-hops`)
    throw new Error(`重定向次数超过上限（${MAX_HTTP_REDIRECTS}）`)
  }
  const target = hostAllowed(manifest, redirectUrl, log)
  let baseline: URL | undefined
  if (currentUrl !== undefined) {
    try {
      baseline = typeof currentUrl === 'string' ? new URL(currentUrl) : currentUrl
    } catch {
      log?.(`bili.http redirect denied plugin=${manifest.id} reason=invalid-origin`)
      throw new Error('无效的重定向来源地址')
    }
  } else if (visited.size > 0) {
    try {
      baseline = new URL([...visited][0]!)
    } catch {
      baseline = undefined
    }
  }
  if (baseline && target.origin !== baseline.origin) {
    log?.(
      `bili.http redirect denied plugin=${manifest.id} host=${target.hostname} reason=cross-origin from=${baseline.origin} to=${target.origin}`
    )
    throw new Error(`拒绝跨源重定向：${baseline.origin} -> ${target.origin}`)
  }
  const key = normalizeRedirectUrl(target)
  if (visited.has(key)) {
    log?.(`bili.http redirect denied plugin=${manifest.id} host=${target.hostname} reason=redirect-loop`)
    throw new Error(`检测到重定向循环：${target.hostname}`)
  }
  return target
}

/**
 * Removes cookie headers from responses before they are returned to plugins.
 * Everything else is preserved so existing callers keep working.
 */
export function filterResponseHeaders(
  headers: Record<string, string | string[] | undefined>
): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {}
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue
    if (SENSITIVE_RESPONSE_HEADERS.has(name.toLowerCase())) continue
    Object.defineProperty(result, name, {
      value,
      writable: true,
      enumerable: true,
      configurable: true
    })
  }
  return result
}
