// Host-side downloads for the plugin store (registry JSON, npm tarballs) and
// in-app self-updates. Uses Electron `net.request` with a dedicated session
// (no client cookies), bounded redirects, timeouts and size limits. Kept free
// of direct Electron imports so the logic can be unit-tested with a fake
// request factory.

export interface HostDownloadRequest {
  on(event: string, listener: (...args: any[]) => void): void
  abort(): void
  end(): void
}

export interface HostDownloadRequestOptions {
  url: string
  method: string
  headers?: Record<string, string>
  redirect: 'manual'
}

export type HostDownloadRequestFactory = (options: HostDownloadRequestOptions) => HostDownloadRequest

export interface DownloadResult {
  status: number
  url: string
  body: Buffer
}

export interface DownloadProgressInfo {
  loaded: number
  total?: number
  url: string
}

export interface DownloadCancelSignal {
  readonly aborted: boolean
  onCancel(listener: () => void): () => void
}

export interface DownloadOptions {
  maxBytes: number
  timeoutMs?: number
  connectTimeoutMs?: number
  maxRedirects?: number
  allowLoopbackHttp?: boolean
  /** Validate each redirect target before following it; throw to block. */
  validateRedirect?: (target: string, from: string) => void
  onProgress?: (progress: DownloadProgressInfo) => void
  signal?: DownloadCancelSignal
}

const DEFAULT_DOWNLOAD_TIMEOUT_MS = 30_000
const MAX_DOWNLOAD_REDIRECTS = 5

function isLoopbackHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:') return false
    const host = url.hostname.toLowerCase()
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
  } catch {
    return false
  }
}

function isAllowedScheme(value: string, allowLoopbackHttp: boolean): boolean {
  try {
    const protocol = new URL(value).protocol
    if (protocol === 'https:') return true
    return allowLoopbackHttp && isLoopbackHttpUrl(value)
  } catch {
    return false
  }
}

/** Downloads a URL into a bounded Buffer, following bounded safe redirects. */
export function downloadBuffer(
  createRequest: HostDownloadRequestFactory,
  initialUrl: string,
  options: DownloadOptions
): Promise<DownloadResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS
  const connectTimeoutMs = options.connectTimeoutMs
  const maxRedirects = options.maxRedirects ?? MAX_DOWNLOAD_REDIRECTS
  const allowLoopback = Boolean(options.allowLoopbackHttp && isLoopbackHttpUrl(initialUrl))

  if (options.signal?.aborted) {
    return Promise.reject(new Error('下载已取消'))
  }

  return new Promise((resolve, reject) => {
    let settled = false
    let redirects = 0
    let currentUrl = initialUrl
    const visited = new Set<string>([initialUrl])
    let unsubscribeCancel: (() => void) | undefined
    let connectTimer: ReturnType<typeof setTimeout> | undefined

    const clearTimers = (): void => {
      clearTimeout(timer)
      if (connectTimer !== undefined) {
        clearTimeout(connectTimer)
        connectTimer = undefined
      }
      unsubscribeCancel?.()
      unsubscribeCancel = undefined
    }

    const fail = (error: unknown, request?: HostDownloadRequest): void => {
      if (settled) return
      settled = true
      clearTimers()
      try {
        request?.abort()
      } catch {
        // Ignore abort errors.
      }
      reject(error instanceof Error ? error : new Error(String(error)))
    }

    let request: HostDownloadRequest
    try {
      request = createRequest({ url: currentUrl, method: 'GET', redirect: 'manual' })
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }

    const timer = setTimeout(() => {
      fail(new Error(`下载超时（${Math.round(timeoutMs / 1000)} 秒）`), request)
    }, timeoutMs)

    if (typeof connectTimeoutMs === 'number' && connectTimeoutMs > 0 && connectTimeoutMs < timeoutMs) {
      connectTimer = setTimeout(() => {
        fail(new Error(`连接响应超时（${Math.round(connectTimeoutMs / 1000)} 秒）`), request)
      }, connectTimeoutMs)
    }

    if (options.signal) {
      unsubscribeCancel = options.signal.onCancel(() => {
        fail(new Error('下载已取消'), request)
      })
    }

    const chunks: Buffer[] = []
    let size = 0

    const attach = (req: HostDownloadRequest): void => {
      req.on('redirect', (_statusCode: number, _method: string, redirectUrl: string) => {
        if (settled) return
        redirects += 1
        if (redirects > maxRedirects) {
          fail(new Error(`重定向次数超过上限（${maxRedirects}）`), req)
          return
        }
        let target: string
        try {
          const resolved = new URL(redirectUrl, currentUrl)
          if (!isAllowedScheme(resolved.toString(), allowLoopback)) {
            throw new Error('只允许 HTTPS 下载')
          }
          target = resolved.toString()
          options.validateRedirect?.(target, currentUrl)
        } catch (error) {
          fail(error, req)
          return
        }
        if (visited.has(target)) {
          fail(new Error('检测到重定向循环'), req)
          return
        }
        visited.add(target)
        currentUrl = target
        try {
          ;(req as unknown as { followRedirect?: () => void }).followRedirect?.()
        } catch (error) {
          fail(error, req)
        }
      })

      req.on('response', (response: any) => {
        if (settled) return
        if (connectTimer !== undefined) {
          clearTimeout(connectTimer)
          connectTimer = undefined
        }
        const status = Number(response.statusCode) || 0
        const contentLengthHeader = response.headers?.['content-length']
        const rawLength = Array.isArray(contentLengthHeader)
          ? contentLengthHeader[0]
          : contentLengthHeader
        const parsedLength = rawLength !== undefined ? Number(rawLength) : NaN
        const total = Number.isFinite(parsedLength) && parsedLength > 0 ? parsedLength : undefined

        if (status < 200 || status >= 300) {
          // Fail fast on non-2xx responses instead of buffering HTML error pages.
          fail(new Error(`HTTP ${status}`), req)
          return
        }

        response.on('data', (chunk: Buffer) => {
          if (settled) return
          size += chunk.length
          if (size > options.maxBytes) {
            fail(new Error('下载内容超过大小限制'), req)
            return
          }
          chunks.push(chunk)
          options.onProgress?.({ loaded: size, total, url: currentUrl })
        })
        response.on('end', () => {
          if (settled) return
          settled = true
          clearTimers()
          resolve({ status, url: currentUrl, body: Buffer.concat(chunks) })
        })
        response.on('error', (error: Error) => fail(error, req))
      })
      req.on('error', (error: Error) => fail(error, req))
      req.end()
    }

    attach(request)
  })
}

/** Simple fetchText wrapper returning UTF-8 text. */
export async function downloadText(
  createRequest: HostDownloadRequestFactory,
  url: string,
  options: DownloadOptions
): Promise<string> {
  const result = await downloadBuffer(createRequest, url, options)
  return result.body.toString('utf8')
}
