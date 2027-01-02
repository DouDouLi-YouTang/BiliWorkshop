import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { EventEmitter } from 'node:events'
import test, { after, before } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build as esbuild } from 'esbuild'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'biliworkshop-store-logic-test-'))

let apiVersion
let blacklist
let manifestMod
let config
let index
let fallback
let httpMod
let npmMod
let stateMod
let tarMod
let managerStore

after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

/** Builds a ustar tar header for a file or directory. */
function tarHeader(name, size, type = '0') {
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, 'utf8')
  header.write('0000644\0', 100, 8, 'ascii')
  header.write('0000000\0', 108, 8, 'ascii')
  header.write('0000000\0', 116, 8, 'ascii')
  header.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii')
  header.write('00000000000\0', 136, 12, 'ascii')
  header.write('        ', 148, 8, 'ascii')
  header.write(type, 156, 1, 'ascii')
  header.write('ustar\0', 257, 6, 'ascii')
  header.write('00', 263, 2, 'ascii')
  let sum = 0
  for (const byte of header) sum += byte
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii')
  return header
}

/** Creates a tar buffer from { name: string | Buffer } entries (name ending / = dir). */
function buildTar(files, options = {}) {
  const blocks = []
  for (const [name, value] of Object.entries(files)) {
    if (name.endsWith('/')) {
      blocks.push(tarHeader(name, 0, '5'))
      continue
    }
    const data = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8')
    if (options.longNamePrefix && name.length > 99) {
      const record = `path=${name}\n`
      let length = record.length + 1
      while (`${length} ${record}`.length !== length) length = `${length} ${record}`.length
      const paxData = Buffer.from(`${length} ${record}`, 'utf8')
      blocks.push(tarHeader('PaxHeader', paxData.length, 'x'))
      blocks.push(paxData)
      const pad = (512 - (paxData.length % 512)) % 512
      if (pad) blocks.push(Buffer.alloc(pad))
      blocks.push(tarHeader(shortName(name), data.length, '0'))
    } else {
      blocks.push(tarHeader(name, data.length, '0'))
    }
    blocks.push(data)
    const pad = (512 - (data.length % 512)) % 512
    if (pad) blocks.push(Buffer.alloc(pad))
  }
  blocks.push(Buffer.alloc(1024))
  return Buffer.concat(blocks)
}

function shortName(name) {
  // Truncate to the last path segment so the ustar name fits (pax carries the real path).
  return name.slice(name.lastIndexOf('/') + 1).slice(0, 99)
}

function buildNpmTgz(files) {
  return zlib.gzipSync(buildTar(files))
}

function makeIndexPlugin(overrides = {}) {
  return {
    id: 'alice.auto-scroll',
    name: '自动滚动',
    description: '自动滚动评论区',
    author: 'alice',
    repository: 'https://github.com/alice/bw-auto-scroll',
    npmPackage: 'bw-auto-scroll',
    version: '1.2.0',
    apiVersion: '1',
    permissions: ['ui', 'storage'],
    sha256: 'a'.repeat(64),
    updatedAt: '2026-12-26T12:00:00Z',
    ...overrides
  }
}

before(async () => {
  const outDir = path.join(tempDir, 'modules')
  fs.mkdirSync(outDir, { recursive: true })
  const entries = [
    ['api-version', 'packages/host/src/api-version.ts'],
    ['blacklist', 'packages/host/src/blacklist.ts'],
    ['manifest', 'packages/host/src/manifest.ts'],
    ['store-config', 'packages/host/src/store-config.ts'],
    ['store-index', 'packages/host/src/store-index.ts'],
    ['store-fallback', 'packages/host/src/store-fallback.ts'],
    ['store-http', 'packages/host/src/store-http.ts'],
    ['store-npm', 'packages/host/src/store-npm.ts'],
    ['store-state', 'packages/host/src/store-state.ts'],
    ['tar', 'packages/host/src/tar.ts'],
    ['manager-store', 'packages/manager/src/lib/store.ts']
  ]
  await Promise.all(
    entries.map(([name, entry]) =>
      esbuild({
        absWorkingDir: repoRoot,
        entryPoints: [entry],
        outfile: path.join(outDir, `${name}.mjs`),
        bundle: true,
        format: 'esm',
        platform: 'node',
        target: 'node16'
      })
    )
  )
  const load = (name) => import(pathToFileURL(path.join(outDir, `${name}.mjs`)).href)
  ;[apiVersion, blacklist, manifestMod, config, index, fallback, httpMod, npmMod, stateMod, tarMod, managerStore] =
    await Promise.all([
      load('api-version'),
      load('blacklist'),
      load('manifest'),
      load('store-config'),
      load('store-index'),
      load('store-fallback'),
      load('store-http'),
      load('store-npm'),
      load('store-state'),
      load('tar'),
      load('manager-store')
    ])
})

test('apiVersion parsing and compatibility checks', () => {
  assert.equal(apiVersion.parseApiVersion(1), 1)
  assert.equal(apiVersion.parseApiVersion('1'), 1)
  assert.equal(apiVersion.parseApiVersion(' 2 '), 2)
  assert.equal(apiVersion.parseApiVersion(0), undefined)
  assert.equal(apiVersion.parseApiVersion(-1), undefined)
  assert.equal(apiVersion.parseApiVersion(1.5), undefined)
  assert.equal(apiVersion.parseApiVersion('v1'), undefined)
  assert.equal(apiVersion.parseApiVersion(undefined), undefined)
  assert.equal(apiVersion.isApiVersionSupported(1), true)
  assert.equal(apiVersion.isApiVersionSupported(2), false)
  assert.equal(apiVersion.apiVersionReason(1), undefined)
  assert.equal(apiVersion.apiVersionReason('1'), undefined)
  assert.match(apiVersion.apiVersionReason(2), /apiVersion 2.*仅支持.*1/)
  assert.match(apiVersion.apiVersionReason(undefined), /未声明 apiVersion/)
  assert.match(apiVersion.apiVersionReason('abc'), /无效/)
})

test('manifest inspection enforces apiVersion compatibility, reserved ids and blacklist', () => {
  const base = {
    id: 'alice.plugin',
    name: 'Alice',
    version: '1.0.0',
    apiVersion: 1,
    entry: 'renderer.js',
    pages: ['index.html'],
    permissions: { dom: true, network: ['Api.Example.com'] }
  }
  const ok = manifestMod.inspectManifestObject(base)
  assert.equal(ok.ok, true)
  assert.equal(ok.manifest.apiVersion, 1)
  assert.deepEqual(ok.manifest.permissions.network, ['api.example.com'])
  assert.deepEqual(ok.manifest.pages, ['index.html'])

  const future = manifestMod.inspectManifestObject({ ...base, apiVersion: 2 })
  assert.equal(future.ok, false)
  assert.equal(future.code, 'api-version')
  assert.match(future.message, /apiVersion 2/)

  const missing = manifestMod.inspectManifestObject({ ...base, apiVersion: undefined })
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'api-version')

  const badId = manifestMod.inspectManifestObject({ ...base, id: '../evil' })
  assert.equal(badId.ok, false)
  assert.equal(badId.code, 'id')

  const badEntry = manifestMod.inspectManifestObject({ ...base, entry: '../evil.js' })
  assert.equal(badEntry.ok, false)
  assert.equal(badEntry.code, 'entry')

  const blocked = manifestMod.inspectManifestObject(base, [
    { id: 'alice.plugin', reason: '窃取登录态' }
  ])
  assert.equal(blocked.ok, false)
  assert.equal(blocked.code, 'blacklist')
  assert.match(blocked.message, /本地黑名单.*窃取登录态/)
})

test('blacklist matcher is case-insensitive and returns reasons', () => {
  const entries = [{ id: 'Mallory.Evil', reason: '恶意代码' }]
  assert.equal(blacklist.findBlacklistEntry(entries, 'mallory.evil')?.id, 'Mallory.Evil')
  assert.equal(blacklist.isBlacklistedPlugin('mallory.evil'), false, 'built-in list is empty by default')
  assert.match(blacklist.blacklistReasonFor(entries, 'mallory.evil'), /本地黑名单：恶意代码/)
  assert.equal(blacklist.blacklistReasonFor(entries, 'someone.else'), undefined)
  assert.equal(blacklist.blacklistReasonFor(entries, ''), undefined)
})

test('mirror normalization and source candidate order', () => {
  assert.equal(config.normalizeMirrorBase('https://mirror.example.com/reg/'), 'https://mirror.example.com/reg')
  assert.equal(
    config.normalizeMirrorBase('https://mirror.example.com/reg/registry.json'),
    'https://mirror.example.com/reg'
  )
  assert.equal(config.normalizeMirrorBase('http://127.0.0.1:8080/mirror'), 'http://127.0.0.1:8080/mirror')
  assert.equal(config.normalizeMirrorBase('http://example.com/mirror'), undefined)
  assert.equal(config.normalizeMirrorBase('ftp://example.com'), undefined)
  assert.equal(config.normalizeMirrorBase('https://user:pass@example.com'), undefined)
  assert.equal(config.normalizeMirrorBase('https://example.com/?a=1'), undefined)
  assert.equal(config.normalizeMirrorBase('not a url'), undefined)

  const mirrors = config.normalizeCustomMirrors([
    'https://b.example.com/x',
    'bad',
    'https://b.example.com/x',
    'https://a.example.com/',
    'http://remote.example.com'
  ])
  assert.deepEqual(mirrors, ['https://b.example.com/x', 'https://a.example.com'])

  const candidates = config.registrySourceCandidates(mirrors)
  assert.equal(candidates[0].kind, 'custom-mirror')
  assert.equal(candidates[1].kind, 'custom-mirror')
  const firstBuiltin = candidates.findIndex((item) => item.kind === 'builtin-mirror')
  const lastCustom = candidates.map((item) => item.kind).lastIndexOf('custom-mirror')
  const officialPagesIdx = candidates.findIndex((item) => item.kind === 'official-pages')
  const officialRawIdx = candidates.findIndex((item) => item.kind === 'official-raw')
  assert.ok(firstBuiltin > lastCustom, 'built-in mirrors must come after custom mirrors')
  assert.ok(officialPagesIdx > firstBuiltin, 'official-pages must come after built-in mirrors')
  assert.ok(officialRawIdx > officialPagesIdx, 'official-raw must come after official-pages')
  assert.equal(config.indexFileUrl(candidates[0], 'registry.json').endsWith('/registry.json'), true)

  assert.equal(config.normalizeGithubMirror('https://ghfast.top/'), 'https://ghfast.top')
  assert.equal(
    config.normalizeGithubMirror('https://mirror.example.com/proxy?url={url}'),
    'https://mirror.example.com/proxy?url={url}'
  )
  assert.equal(config.normalizeGithubMirror('http://127.0.0.1:9000/'), 'http://127.0.0.1:9000')
  assert.equal(config.normalizeGithubMirror('http://remote.example.com/'), undefined)
  assert.equal(config.normalizeGithubMirror('https://user:pass@mirror.example.com/'), undefined)

  const githubMirrors = config.normalizeCustomGithubMirrors([
    'https://gh-custom.example.com/',
    'https://gh-custom.example.com',
    'https://proxy.example.com/?url={url}',
    'http://evil.example.com'
  ])
  assert.deepEqual(githubMirrors, [
    'https://gh-custom.example.com',
    'https://proxy.example.com/?url={url}'
  ])

  const targetUrl =
    'https://github.com/DouDouLi-YouTang/BiliWorkshop/releases/download/v0.3.0/biliworkshop-runtime-0.3.0.zip'
  const dlCandidates = config.githubDownloadCandidates(targetUrl, githubMirrors)
  assert.equal(dlCandidates[0].kind, 'custom-mirror')
  assert.equal(dlCandidates[0].url, `https://gh-custom.example.com/${targetUrl}`)
  assert.equal(dlCandidates[1].kind, 'custom-mirror')
  assert.equal(
    dlCandidates[1].url,
    `https://proxy.example.com/?url=${encodeURIComponent(targetUrl)}`
  )
  assert.ok(dlCandidates.some((item) => item.kind === 'builtin-mirror'))
  assert.equal(dlCandidates.at(-1).kind, 'official-github')
  assert.equal(dlCandidates.at(-1).url, targetUrl)

  const npmUrls = config.buildNpmTarballUrls('@scope/pkg', '1.2.3')
  assert.deepEqual(npmUrls, [
    'https://registry.npmmirror.com/@scope/pkg/-/pkg-1.2.3.tgz',
    'https://registry.npmjs.org/@scope/pkg/-/pkg-1.2.3.tgz'
  ])
})

test('index parsing validates entries, reserved namespaces and sha256', () => {
  const parsed = index.parseStoreIndexText(
    JSON.stringify({
      schemaVersion: 1,
      generatedAt: '2026-12-27T00:00:00Z',
      plugins: [
        makeIndexPlugin(),
        makeIndexPlugin({ id: 'bad id' }),
        makeIndexPlugin({ id: 'biliworkshop.fake' }),
        makeIndexPlugin({ id: 'bob.badsha', sha256: 'not-a-sha' }),
        makeIndexPlugin({ id: 'bob.npm', npmPackage: 'Bad Package!' }),
        makeIndexPlugin({ id: 'bob.future', apiVersion: '9', permissions: { dom: true, network: ['x.test'] } })
      ]
    }),
    'unreviewed'
  )
  const ids = parsed.plugins.map((item) => item.id)
  assert.deepEqual(ids, ['alice.auto-scroll', 'bob.future'])
  assert.equal(parsed.plugins[1].apiVersion, 9)
  assert.deepEqual(parsed.plugins[1].permissions, ['dom', 'network:x.test'])
  assert.equal(parsed.generatedAt, '2026-12-27T00:00:00Z')

  const registry = index.parseStoreIndexText(
    JSON.stringify({
      schemaVersion: 1,
      plugins: [
        makeIndexPlugin({ id: 'biliworkshop.jump', npmPackage: '@biliworkshop/plugin-jump' }),
        makeIndexPlugin({ id: 'alice.not-community' })
      ]
    }),
    'community'
  )
  assert.deepEqual(registry.plugins.map((item) => item.id), ['biliworkshop.jump'])

  assert.throws(() => index.parseStoreIndexText('{', 'unreviewed'), /不是合法 JSON/)
  assert.throws(() => index.parseStoreIndexText('{"schemaVersion":2,"plugins":[]}', 'unreviewed'), /schemaVersion/)
  assert.throws(() => index.parseStoreIndexText('{"schemaVersion":1}', 'unreviewed'), /plugins/)
})

test('catalog merge drops unreviewed id conflicts and reports version comparison', () => {
  const community = index
    .parseStoreIndexText(
      JSON.stringify({
        schemaVersion: 1,
        plugins: [makeIndexPlugin({ id: 'biliworkshop.jump' }), makeIndexPlugin({ id: 'biliworkshop.hello' })]
      }),
      'community'
    )
    .plugins
  const unreviewed = index
    .parseStoreIndexText(
      JSON.stringify({
        schemaVersion: 1,
        plugins: [
          makeIndexPlugin({ id: 'biliworkshop.jump' }),
          makeIndexPlugin({ id: 'alice.auto-scroll' }),
          makeIndexPlugin({ id: 'alice.auto-scroll', version: '9.9.9' })
        ]
      }),
      'unreviewed'
    )
    .plugins
  const merged = index.mergeStoreCatalog({ registry: community, community: unreviewed })
  assert.deepEqual(
    merged.map((item) => `${item.id}:${item.zone}`),
    ['biliworkshop.jump:community', 'biliworkshop.hello:community', 'alice.auto-scroll:unreviewed']
  )

  assert.equal(index.compareVersions('1.2.0', '1.10.0'), -1)
  assert.equal(index.compareVersions('1.2.0', '1.2.0'), 0)
  assert.equal(index.compareVersions('1.2.0', '1.2.0-beta.1'), 1)
  assert.equal(index.compareVersions('1.2.0-beta.2', '1.2.0-beta.1'), 1)
  assert.equal(index.isNewerVersion('0.5.0', '0.4.9'), true)
  assert.equal(index.isNewerVersion('0.4.0', '0.4.0'), false)
  assert.equal(index.isNewerVersion('0.4.0', '0.5.0'), false)
})

test('report URL carries plugin id, version and repository', () => {
  const url = new URL(
    index.buildStoreReportUrl({
      id: 'alice.auto-scroll',
      name: '自动滚动',
      version: '1.2.0',
      repository: 'https://github.com/alice/bw-auto-scroll',
      npmPackage: 'bw-auto-scroll',
      zone: 'unreviewed'
    })
  )
  assert.match(url.origin + url.pathname, /\/issues\/new$/)
  assert.match(url.searchParams.get('title'), /alice\.auto-scroll@1\.2\.0/)
  assert.match(url.searchParams.get('body'), /https:\/\/github\.com\/alice\/bw-auto-scroll/)
})

test('store index fallback: custom mirror -> builtin mirror -> official -> snapshot', async () => {
  const candidates = config.registrySourceCandidates(['https://custom.example.test/reg'])
  const custom = config.indexFileUrl(candidates[0], 'registry.json')
  const builtin = config.indexFileUrl(
    candidates.find((item) => item.kind === 'builtin-mirror'),
    'registry.json'
  )
  const official = config.indexFileUrl(
    candidates.find((item) => item.kind === 'official-pages'),
    'registry.json'
  )
  const okBody = JSON.stringify({
    schemaVersion: 1,
    plugins: [makeIndexPlugin({ id: 'biliworkshop.jump' })]
  })

  const toCustom = await fallback.fetchStoreIndexWithFallback({
    zone: 'community',
    file: 'registry.json',
    candidates,
    snapshot: { plugins: [], generatedAt: null },
    fetchText: async (url) => {
      if (url === custom) return okBody
      throw new Error(`HTTP 404: ${url}`)
    }
  })
  assert.equal(toCustom.sourceKind, 'custom-mirror')
  assert.equal(toCustom.index.plugins.length, 1)
  assert.equal(toCustom.attempts.length, 1)

  const toBuiltin = await fallback.fetchStoreIndexWithFallback({
    zone: 'community',
    file: 'registry.json',
    candidates,
    snapshot: { plugins: [], generatedAt: null },
    fetchText: async (url) => {
      if (url === custom) throw new Error('custom offline')
      if (url === builtin) return okBody
      throw new Error('should not reach official')
    }
  })
  assert.equal(toBuiltin.sourceKind, 'builtin-mirror')

  const toOfficial = await fallback.fetchStoreIndexWithFallback({
    zone: 'community',
    file: 'registry.json',
    candidates,
    snapshot: { plugins: [], generatedAt: null },
    fetchText: async (url) => {
      if (url === official) return okBody
      throw new Error(`HTTP 500: ${url}`)
    }
  })
  assert.equal(toOfficial.sourceKind, 'official-pages')

  const toSnapshot = await fallback.fetchStoreIndexWithFallback({
    zone: 'community',
    file: 'registry.json',
    candidates,
    snapshot: { plugins: [], generatedAt: null },
    fetchText: async (url) => {
      // Invalid JSON must be treated as a failure and continue falling back.
      if (url === custom) return 'not json'
      throw new Error('offline')
    }
  })
  assert.equal(toSnapshot.sourceKind, 'snapshot')
  assert.equal(toSnapshot.attempts[toSnapshot.attempts.length - 1].kind, 'snapshot')
  assert.equal(toSnapshot.attempts.length, candidates.length + 1)
})

function fakeRequestFactory(responder) {
  const requests = []
  const factory = (options) => {
    const req = new EventEmitter()
    req.options = { ...options }
    req.aborted = false
    req.followed = 0
    req.abort = () => {
      req.aborted = true
    }
    req.end = () => {
      setImmediate(() => responder(req))
    }
    req.followRedirect = () => {
      req.followed += 1
      // Mimics Electron: followRedirect re-issues the request on the same object.
      setImmediate(() => responder(req))
    }
    requests.push(req)
    return req
  }
  return { factory, requests }
}

test('downloadBuffer follows redirects, enforces limits and rejects non-HTTPS targets', async () => {
  const { factory } = fakeRequestFactory((req) => {
    if (req.aborted) return
    const url = req.options.url
    if (url.endsWith('/start')) {
      req.redirectTarget = 'https://cdn.example.com/final'
      req.emit('redirect', 302, 'GET', req.redirectTarget)
      return
    }
    if (url.endsWith('/loop')) {
      req.emit('redirect', 302, 'GET', url)
      return
    }
    if (url.endsWith('/big')) {
      const response = new EventEmitter()
      response.statusCode = 200
      response.headers = {}
      req.emit('response', response)
      response.emit('data', Buffer.alloc(64))
      response.emit('end')
      return
    }
    const response = new EventEmitter()
    response.statusCode = 200
    response.headers = {}
    req.emit('response', response)
    response.emit('data', Buffer.from('hello'))
    response.emit('end')
  })
  // After followRedirect(), the fake re-issues the request to the redirect target.
  const factoryFollowing = (options) => {
    const req = factory(options)
    const originalFollow = req.followRedirect
    req.followRedirect = () => {
      originalFollow()
      req.options.url = req.redirectTarget
    }
    return req
  }

  const ok = await httpMod.downloadBuffer(factoryFollowing, 'https://example.com/start', {
    maxBytes: 1024
  })
  assert.equal(ok.body.toString('utf8'), 'hello')
  assert.equal(ok.url, 'https://cdn.example.com/final')

  await assert.rejects(
    httpMod.downloadBuffer(factory, 'https://example.com/loop', { maxBytes: 1024 }),
    /重定向循环/
  )
  await assert.rejects(
    httpMod.downloadBuffer(factory, 'https://example.com/big', { maxBytes: 16 }),
    /超过大小限制/
  )

  const { factory: toHttp } = fakeRequestFactory((req) => {
    req.emit('redirect', 302, 'GET', 'http://insecure.example.com/file')
  })
  await assert.rejects(
    httpMod.downloadBuffer(toHttp, 'https://example.com/a', { maxBytes: 1024 }),
    /只允许 HTTPS/
  )

  const { factory: notFound } = fakeRequestFactory((req) => {
    const response = new EventEmitter()
    response.statusCode = 404
    response.headers = {}
    req.emit('response', response)
    response.emit('end')
  })
  await assert.rejects(
    httpMod.downloadBuffer(notFound, 'https://example.com/404', { maxBytes: 1024 }),
    /HTTP 404/
  )

  // Redirect to a host not accepted by validateRedirect must be refused.
  const { factory: toEvil } = fakeRequestFactory((req) => {
    req.emit('redirect', 302, 'GET', 'https://evil.example.com/file')
  })
  await assert.rejects(
    httpMod.downloadBuffer(toEvil, 'https://example.com/a', {
      maxBytes: 1024,
      validateRedirect: (target) => {
        if (new URL(target).hostname !== 'cdn.example.com') {
          throw new Error('拒绝跳转到未知下载源：evil.example.com')
        }
      }
    }),
    /未知下载源/
  )

  // Progress reporting and cancellation signal.
  const events = []
  let cancelListener = null
  let aborted = false
  const signal = {
    get aborted() {
      return aborted
    },
    onCancel(cb) {
      cancelListener = cb
      return () => {
        cancelListener = null
      }
    }
  }
  const { factory: cancellable } = fakeRequestFactory((req) => {
    const response = new EventEmitter()
    response.statusCode = 200
    response.headers = { 'content-length': '10' }
    req.emit('response', response)
    response.emit('data', Buffer.from('1234'))
    aborted = true
    cancelListener?.()
  })
  await assert.rejects(
    httpMod.downloadBuffer(cancellable, 'https://example.com/cancel', {
      maxBytes: 1024,
      signal,
      onProgress: (info) => events.push(info)
    }),
    /下载已取消/
  )
  assert.equal(events.length, 1)
  assert.equal(events[0].loaded, 4)
  assert.equal(events[0].total, 10)

  // connectTimeoutMs aborts hung request before response headers arrive.
  const { factory: hung } = fakeRequestFactory(() => {})
  await assert.rejects(
    httpMod.downloadBuffer(hung, 'https://example.com/hang', {
      maxBytes: 1024,
      connectTimeoutMs: 30,
      timeoutMs: 5000
    }),
    /连接响应超时/
  )
})

test('npm tarball extraction strips package/ prefix and verifies sha256', () => {
  const tgz = buildNpmTgz({
    'package/manifest.json': JSON.stringify({ id: 'alice.demo', name: 'Demo' }),
    'package/renderer.js': 'console.log(1)',
    'package/assets/icon.svg': '<svg/>'
  })
  const digest = npmMod.sha256Hex(tgz)
  assert.equal(digest.length, 64)
  assert.doesNotThrow(() => npmMod.assertSha256(digest, digest.toUpperCase()))
  assert.throws(() => npmMod.assertSha256(digest, '0'.repeat(64)), /sha256 校验失败/)

  const files = npmMod.decodeNpmTarball(tgz)
  assert.deepEqual(
    files.map((file) => file.name).sort(),
    ['assets/icon.svg', 'manifest.json', 'renderer.js']
  )

  assert.throws(
    () => npmMod.decodeNpmTarball(Buffer.from('not gzip')),
    /不是合法的 gzip/
  )
})

test('tar decoder rejects traversal, symlinks and supports pax long names', () => {
  const longPath = `package/${'nested/'.repeat(20)}deep.js`
  const paxTar = buildTar({ [longPath]: 'deep' }, { longNamePrefix: true })
  const entries = tarMod.decodeTarBuffer(paxTar)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].name, longPath)

  const evilTar = buildTar({ '../escape.txt': 'x' })
  assert.throws(() => tarMod.decodeTarBuffer(evilTar), /非法路径/)
  const absTar = buildTar({ '/abs.txt': 'x' })
  assert.throws(() => tarMod.decodeTarBuffer(absTar), /绝对路径/)

  // Symlink entry (type 2) must be rejected.
  const symlinkHeader = tarHeader('package/link', 0, '2')
  const symlinkTar = Buffer.concat([symlinkHeader, Buffer.alloc(1024)])
  assert.throws(() => tarMod.decodeTarBuffer(symlinkTar), /链接|符号链接/)

  // Truncated archive must fail instead of returning partial content.
  const truncated = buildTar({ 'package/a.txt': 'hello' }).subarray(0, 300)
  assert.throws(() => tarMod.decodeTarBuffer(truncated), /不完整|非法|tar/)
})

test('store state normalizes persisted records and caps backups', () => {
  const normalized = stateMod.normalizeStoreState({
    version: 1,
    installed: {
      'alice.demo': {
        zone: 'unreviewed',
        version: '1.2.0',
        npmPackage: 'bw-demo',
        sha256: 'A'.repeat(64),
        apiVersion: '1',
        installedAt: '2026-12-27T00:00:00Z',
        extra: 'ignored'
      },
      'bad.id': { version: '../bad' },
      __proto__: { polluted: true }
    },
    backups: {
      'alice.demo': [
        { version: '1.0.0', dir: 'alice.demo__1' },
        { version: '1.1.0', dir: '../escape' },
        { version: '1.1.1', dir: 'alice.demo__2' },
        { version: '1.1.2', dir: 'alice.demo__3' },
        { version: '1.1.3', dir: 'alice.demo__4' }
      ]
    }
  })
  assert.equal(normalized.installed['alice.demo'].version, '1.2.0')
  assert.equal(normalized.installed['alice.demo'].sha256, 'a'.repeat(64))
  assert.equal(normalized.installed['bad.id'], undefined)
  assert.equal(Object.prototype.polluted, undefined)
  // Traversal dir entries are dropped, remaining list capped at the last 3.
  assert.deepEqual(
    normalized.backups['alice.demo'].map((item) => item.dir),
    ['alice.demo__2', 'alice.demo__3', 'alice.demo__4']
  )
  const appended = stateMod.appendBackup(normalized.backups['alice.demo'], {
    version: '2.0.0',
    dir: 'alice.demo__5'
  })
  assert.equal(appended.length, 3)
  assert.equal(appended[2].version, '2.0.0')
  const removed = stateMod.removeInstalledRecord(normalized, 'alice.demo')
  assert.equal(removed.installed['alice.demo'], undefined)
  assert.equal(removed.backups['alice.demo'], undefined)
})

test('manager store helpers filter, search and sort with community pinned first', () => {
  const plugins = [
    {
      id: 'alice.old',
      name: '旧插件',
      description: '描述',
      npmPackage: 'bw-old',
      keywords: ['滚动'],
      zone: 'unreviewed',
      updatedAt: '2026-12-01T00:00:00Z'
    },
    {
      id: 'alice.new',
      name: '新插件',
      description: '描述',
      npmPackage: 'bw-new',
      keywords: [],
      zone: 'unreviewed',
      updatedAt: '2026-12-26T00:00:00Z'
    },
    {
      id: 'biliworkshop.jump',
      name: '空降助手',
      description: '跳过',
      npmPackage: '@biliworkshop/plugin-jump',
      keywords: ['skip'],
      zone: 'community',
      updatedAt: '2026-11-01T00:00:00Z'
    }
  ]
  const sorted = managerStore.filterStorePlugins(plugins, { filter: 'all', search: '' })
  assert.deepEqual(
    sorted.map((item) => item.id),
    ['biliworkshop.jump', 'alice.new', 'alice.old']
  )
  assert.deepEqual(
    managerStore.filterStorePlugins(plugins, { filter: 'unreviewed', search: '' }).map((item) => item.id),
    ['alice.new', 'alice.old']
  )
  assert.deepEqual(
    managerStore.filterStorePlugins(plugins, { filter: 'all', search: '滚动' }).map((item) => item.id),
    ['alice.old'],
    'keywords must be searchable'
  )
  assert.deepEqual(
    managerStore.filterStorePlugins(plugins, { filter: 'all', search: 'plugin-jump' }).map((item) => item.id),
    ['biliworkshop.jump'],
    'npm package name must be searchable'
  )
  assert.equal(managerStore.storeZoneLabel('community'), 'biliworkshop社区')
  assert.equal(managerStore.storeZoneLabel('unreviewed'), '未审核')

  const perms = managerStore.permissionSetFromIndex(['dom', 'storage', 'network:api.example.com'])
  assert.deepEqual(managerStore.permissionKeysFor(perms), ['dom', 'storage', 'network'])
  assert.deepEqual(managerStore.permissionSetFromIndex(['network:*']).network, ['*'])
  assert.equal(managerStore.storePermissionList({ permissions: ['dom', 'network:x.test'] }).length, 2)
})
