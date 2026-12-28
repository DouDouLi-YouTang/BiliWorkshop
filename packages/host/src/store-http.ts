// Host-side downloads for the plugin store (registry JSON, npm tarballs).
// Uses Electron `net.request` with a dedicated session (no client cookies),
// bounded redirects, timeouts and size limits. Kept free of direct Electron
// imports so the logic can be unit-tested with a fake request factory.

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

export interface DownloadOptions {
  maxBytes: number
  timeoutMs?: number
  maxRedirects?: number
  /** Validate each redirect target before following it; throw to block. */
  validateRedirect?: (target: string, from: string) => void
}

const DEFAULT_DOWNLOAD_TIMEOUT_MS = 30_000
const MAX_DOWNLOAD_REDIRECTS = 5

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

/** Downloads a URL into a bounded Buffer, following same-scheme redirects. */
export function downloadBuffer(
  createRequest: HostDownloadRequestFactory,
  initialUrl: string,
  options: DownloadOptions
): Promise<DownloadResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_DOWNLOAD_TIMEOUT_MS
  const maxRedirects = options.maxRedirects ?? MAX_DOWNLOAD_REDIRECTS

  return new Promise((resolve, reject) => {
    let settled = false
    let redirects = 0
    let currentUrl = initialUrl
    const visited = new Set<string>([initialUrl])

    const fail = (error: unknown, request?: HostDownloadRequest): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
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

    const chunks: Buffer[] = []
    let size = 0

    const attach = (req: HostDownloadRequest): void => {
      req.on('redirect', (statusCode: number, _method: string, redirectUrl: string) => {
        if (settled) return
        redirects += 1
        if (redirects > maxRedirects) {
          fail(new Error(`重定向次数超过上限（${maxRedirects}）`), req)
          return
        }
        let target: string
        try {
          const resolved = new URL(redirectUrl, currentUrl)
          if (!isHttpsUrl(resolved.toString())) throw new Error('只允许 HTTPS 下载')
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
        // followRedirect must be called synchronously inside the redirect event.
        try {
          ;(req as unknown as { followRedirect?: () => void }).followRedirect?.()
        } catch (error) {
          fail(error, req)
        }
      })

      req.on('response', (response: any) => {
        if (settled) return
        const status = Number(response.statusCode) || 0
        response.on('data', (chunk: Buffer) => {
          if (settled) return
          size += chunk.length
          if (size > options.maxBytes) {
            fail(new Error('下载内容超过大小限制'), req)
            return
          }
          chunks.push(chunk)
        })
        response.on('end', () => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          if (status < 200 || status >= 300) {
            reject(new Error(`HTTP ${status}`))
            return
          }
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