import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import test, { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build as esbuild } from 'esbuild'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'biliworkshop-store-host-test-'))
const appDataRoot = path.join(tempRoot, 'appdata')
const dataDir = path.join(appDataRoot, 'BiliWorkshop')
const pluginsDir = path.join(dataDir, 'plugins')
const mainRequire = createRequire(import.meta.url)

let electron
let hostBundlePath
let originalWatch
let responder = () => ({ statusCode: 404, body: '' })
const requests = []

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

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

function buildNpmTgz(files) {
  const blocks = []
  for (const [name, value] of Object.entries(files)) {
    const data = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8')
    blocks.push(tarHeader(name, data.length, '0'))
    blocks.push(data)
    const pad = (512 - (data.length % 512)) % 512
    if (pad) blocks.push(Buffer.alloc(pad))
  }
  blocks.push(Buffer.alloc(1024))
  return zlib.gzipSync(Buffer.concat(blocks))
}

function makeTarball(id, version, overrides = {}) {
  const manifest = {
    id,
    name: `Plugin ${id}`,
    version,
    apiVersion: 1,
    description: '测试插件',
    license: 'MIT',
    entry: 'renderer.js',
    pages: ['index.html'],
    permissions: { dom: true, storage: true },
    ...overrides
  }
  return buildNpmTgz({
    'package/manifest.json': JSON.stringify(manifest, null, 2),
    'package/renderer.js': `console.log('${id} ${version}')\n`
  })
}

function indexEntry(overrides = {}) {
  return {
    id: 'alice.demo',
    name: '演示插件',
    description: '未审核示例',
    author: 'alice',
    repository: 'https://github.com/alice/bw-demo',
    npmPackage: 'bw-demo',
    version: '1.0.0',
    apiVersion: '1',
    permissions: ['dom', 'storage'],
    sha256: 'a'.repeat(64),
    updatedAt: '2026-12-26T12:00:00Z',
    ...overrides
  }
}

async function invoke(channel, payload) {
  const handler = electron.__handlers.get(channel)
  assert.ok(handler, `missing host IPC handler: ${channel}`)
  return handler(null, payload)
}

/** Responder builder: route URLs to index/tarball responses. */
function setRoutes(routes) {
  responder = (url) => {
    for (const [pattern, value] of routes) {
      if (typeof pattern === 'string' ? url === pattern : pattern.test(url)) {
        if (typeof value === 'function') return value(url)
        return value
      }
    }
    return { statusCode: 404, body: '' }
  }
}

function jsonResponse(value, statusCode = 200) {
  return { statusCode, body: JSON.stringify(value) }
}

function indexDoc(plugins) {
  return { schemaVersion: 1, generatedAt: '2026-12-27T00:00:00Z', plugins }
}

before(async () => {
  const harnessDir = path.join(tempRoot, 'harness')
  const electronDir = path.join(tempRoot, 'node_modules', 'electron')
  fs.mkdirSync(harnessDir, { recursive: true })
  fs.mkdirSync(electronDir, { recursive: true })
  fs.writeFileSync(
    path.join(electronDir, 'package.json'),
    JSON.stringify({ name: 'electron', version: '0.0.0', main: 'index.js' }),
    'utf8'
  )
  fs.writeFileSync(
    path.join(electronDir, 'index.js'),
    `'use strict'
const { EventEmitter } = require('node:events')
const handlers = new Map()
const requests = []
let responder = () => ({ statusCode: 404, body: '' })
function request(options) {
  const req = new EventEmitter()
  req.options = { ...options }
  req.abortCount = 0
  req.followRedirectCount = 0
  req.abort = () => { req.abortCount += 1 }
  req.followRedirect = () => { req.followRedirectCount += 1 }
  req.end = () => {
    setImmediate(() => {
      const result = responder(req.options.url)
      if (result.redirect) {
        req.emit('redirect', result.statusCode || 302, 'GET', result.redirect)
        return
      }
      const response = new EventEmitter()
      response.statusCode = result.statusCode || 200
      response.headers = {}
      req.emit('response', response)
      const body = Buffer.isBuffer(result.body) ? result.body : Buffer.from(String(result.body || ''), 'utf8')
      if (body.length > 0) response.emit('data', body)
      response.emit('end')
    })
  }
  requests.push(req)
  return req
}
module.exports = {
  dialog: { async showOpenDialog() { return { canceled: true, filePaths: [] } } },
  ipcMain: {
    handle(channel, listener) { handlers.set(channel, listener) },
    removeHandler(channel) { handlers.delete(channel) },
    on() {}
  },
  net: { request },
  session: { defaultSession: {} },
  shell: { async openPath() { return '' } },
  webContents: { getAllWebContents() { return [] } },
  __handlers: handlers,
  __requests: requests,
  __setResponder(fn) { responder = fn }
}
`,
    'utf8'
  )

  hostBundlePath = path.join(harnessDir, 'host.cjs')
  await esbuild({
    absWorkingDir: repoRoot,
    entryPoints: [path.join(repoRoot, 'packages/host/src/index.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node16',
    external: ['electron'],
    outfile: hostBundlePath
  })

  process.env.APPDATA = appDataRoot
  const nodeFs = mainRequire('node:fs')
  originalWatch = nodeFs.watch
  nodeFs.watch = () => ({ close() {}, unref() {} })
  mainRequire(hostBundlePath)
  electron = createRequire(hostBundlePath)('electron')
  electron.__setResponder((url) => responder(url))
  fs.mkdirSync(pluginsDir, { recursive: true })
})

after(() => {
  try {
    if (originalWatch) mainRequire('node:fs').watch = originalWatch
  } catch {
    // ignore
  }
  fs.rmSync(tempRoot, { recursive: true, force: true })
})

test('store catalog falls back from official source to custom mirror and finally snapshot', async () => {
  const officialRegistry =
    'https://doudouli-youtang.github.io/biliworkshop-registry/registry.json'
  const customBase = 'https://custom.example.test/reg'
  const communityEntry = indexEntry()

  // Official and built-in mirrors all fail; custom mirror serves both indexes.
  setRoutes([
    [officialRegistry, { statusCode: 500, body: '' }],
    [
      /^https:\/\/custom\.example\.test\/reg\/registry\.json$/,
      jsonResponse(indexDoc([indexEntry({ id: 'biliworkshop.hello', name: 'Hello' })]))
    ],
    [
      /^https:\/\/custom\.example\.test\/reg\/community\.json$/,
      jsonResponse(indexDoc([communityEntry]))
    ]
  ])
  const fromCustom = await invoke('biliworkshop:store:catalog', { customMirrors: [customBase] })
  assert.equal(fromCustom.sections.registry.sourceKind, 'custom-mirror')
  assert.equal(fromCustom.sections.community.sourceKind, 'custom-mirror')
  assert.equal(fromCustom.plugins.length, 2)
  assert.equal(fromCustom.plugins[0].zone, 'community')
  assert.equal(fromCustom.plugins[1].zone, 'unreviewed')
  assert.equal(fromCustom.plugins[1].compatible, true)
  assert.equal(fromCustom.plugins[1].updateAvailable, false)

  // Everything fails -> built-in snapshot (synced from registry.json) and attempts recorded.
  setRoutes([])
  const snapshot = await invoke('biliworkshop:store:catalog', { customMirrors: [] })
  assert.equal(snapshot.sections.registry.sourceKind, 'snapshot')
  assert.equal(snapshot.sections.community.sourceKind, 'snapshot')
  assert.deepEqual(
    snapshot.plugins.map((plugin) => plugin.id),
    ['biliworkshop.jump']
  )
  assert.equal(snapshot.plugins[0].zone, 'community')
  assert.equal(snapshot.plugins[0].npmPackage, '@biliworkshop/plugin-jump')
  assert.equal(snapshot.sections.community.generatedAt, null)
  assert.ok(
    snapshot.sections.registry.attempts.some((item) => item.kind === 'official-pages' && !item.ok)
  )
  assert.ok(
    snapshot.sections.registry.attempts.some((item) => item.kind === 'builtin-mirror' && !item.ok)
  )
  assert.equal(
    snapshot.sections.registry.attempts[snapshot.sections.registry.attempts.length - 1].kind,
    'snapshot'
  )
})

test('store catalog marks incompatible apiVersion, blacklist-free and drops reserved ids', async () => {
  const communityDoc = indexDoc([
    indexEntry({ id: 'biliworkshop.fake', npmPackage: 'fake-community' }),
    indexEntry({ id: 'bob.future', apiVersion: '2' }),
    indexEntry({ id: 'alice.ok', apiVersion: 1 })
  ])
  setRoutes([
    [/\/community\.json$/, jsonResponse(communityDoc)],
    [/\/registry\.json$/, jsonResponse(indexDoc([]))]
  ])
  const catalog = await invoke('biliworkshop:store:catalog', { customMirrors: [] })
  const ids = catalog.plugins.map((item) => item.id)
  assert.deepEqual(ids, ['bob.future', 'alice.ok'])
  const future = catalog.plugins.find((item) => item.id === 'bob.future')
  assert.equal(future.compatible, false)
  assert.match(future.incompatibleReason, /apiVersion 2/)
  assert.equal(future.zone, 'unreviewed')
  assert.deepEqual(catalog.supportedApiVersions, [1])
})

test('store prepare/commit enforces id namespace, sha256, apiVersion and permission confirmation', async () => {
  const tgz = makeTarball('alice.demo', '1.0.0')
  const digest = sha256(tgz)
  const communityDoc = indexDoc([
    indexEntry({ id: 'alice.demo', sha256: digest }),
    indexEntry({ id: 'biliworkshop.fake', npmPackage: 'fake-community', sha256: digest }),
    indexEntry({ id: 'bob.future', npmPackage: 'bw-future', version: '2.0.0', apiVersion: '2', sha256: digest }),
    indexEntry({ id: 'alice.tampered', npmPackage: 'bw-tampered', sha256: '0'.repeat(64) })
  ])
  setRoutes([
    [/\/community\.json$/, jsonResponse(communityDoc)],
    [/\/registry\.json$/, jsonResponse(indexDoc([]))],
    [/registry\.npmmirror\.com\/.*\.tgz$/, { statusCode: 200, body: tgz }]
  ])
  await invoke('biliworkshop:store:catalog', { customMirrors: [] })

  // Unreviewed id with reserved namespace is rejected before downloading.
  await assert.rejects(
    invoke('biliworkshop:store:prepare-install', {
      zone: 'unreviewed',
      id: 'biliworkshop.fake',
      npmPackage: 'fake-community',
      version: '1.0.0',
      sha256: digest,
      repository: '',
      apiVersion: 1,
      mode: 'install'
    }),
    /保留命名空间/
  )
  // Community id without reserved namespace is rejected.
  await assert.rejects(
    invoke('biliworkshop:store:prepare-install', {
      zone: 'community',
      id: 'alice.demo',
      npmPackage: 'bw-demo',
      version: '1.0.0',
      sha256: digest,
      repository: '',
      apiVersion: 1,
      mode: 'install'
    }),
    /必须以 biliworkshop\. 开头/
  )
  // Incompatible apiVersion is rejected.
  await assert.rejects(
    invoke('biliworkshop:store:prepare-install', {
      zone: 'unreviewed',
      id: 'bob.future',
      npmPackage: 'bw-future',
      version: '2.0.0',
      sha256: digest,
      repository: '',
      apiVersion: 2,
      mode: 'install'
    }),
    /apiVersion 2/
  )
  // Tampered tarball (sha256 mismatch) is rejected and never installed.
  await assert.rejects(
    invoke('biliworkshop:store:prepare-install', {
      zone: 'unreviewed',
      id: 'alice.tampered',
      npmPackage: 'bw-tampered',
      version: '1.0.0',
      sha256: '0'.repeat(64),
      repository: '',
      apiVersion: 1,
      mode: 'install'
    }),
    /sha256 校验失败/
  )
  assert.equal(fs.existsSync(path.join(pluginsDir, 'alice.tampered')), false)

  // Prepare a valid unreviewed install -> preview lists permissions.
  const preview = await invoke('biliworkshop:store:prepare-install', {
    zone: 'unreviewed',
    id: 'alice.demo',
    npmPackage: 'bw-demo',
    version: '1.0.0',
    sha256: digest,
    repository: 'https://github.com/alice/bw-demo',
    apiVersion: 1,
    mode: 'install'
  })
  assert.equal(preview.id, 'alice.demo')
  assert.equal(preview.zoneLabel, '未审核')
  assert.deepEqual(preview.permissionKeys, ['dom', 'storage'])
  assert.ok(preview.token)
  // Not confirmed -> rejected.
  await assert.rejects(
    invoke('biliworkshop:store:commit-install', { token: preview.token, confirmed: false }),
    /用户确认/
  )
  // Token is consumed after a failed commit; prepare again and confirm partially.
  const preview2 = await invoke('biliworkshop:store:prepare-install', {
    zone: 'unreviewed',
    id: 'alice.demo',
    npmPackage: 'bw-demo',
    version: '1.0.0',
    sha256: digest,
    repository: 'https://github.com/alice/bw-demo',
    apiVersion: 1,
    mode: 'install'
  })
  await assert.rejects(
    invoke('biliworkshop:store:commit-install', {
      token: preview2.token,
      confirmed: true,
      confirmedPermissionKeys: ['dom']
    }),
    /逐条确认全部权限.*storage/
  )
  assert.equal(fs.existsSync(path.join(pluginsDir, 'alice.demo')), false)

  // Full per-permission confirmation installs the plugin.
  const preview3 = await invoke('biliworkshop:store:prepare-install', {
    zone: 'unreviewed',
    id: 'alice.demo',
    npmPackage: 'bw-demo',
    version: '1.0.0',
    sha256: digest,
    repository: 'https://github.com/alice/bw-demo',
    apiVersion: 1,
    mode: 'install'
  })
  const list = await invoke('biliworkshop:store:commit-install', {
    token: preview3.token,
    confirmed: true,
    confirmedPermissionKeys: ['dom', 'storage']
  })
  const installed = list.find((item) => item.id === 'alice.demo')
  assert.ok(installed, 'plugin must be installed after confirmation')
  assert.equal(installed.version, '1.0.0')
  assert.equal(installed.apiVersion, 1)
  assert.equal(fs.existsSync(path.join(pluginsDir, 'alice.demo', 'renderer.js')), true)

  // Re-installing an existing id is rejected with an update hint.
  await assert.rejects(
    invoke('biliworkshop:store:prepare-install', {
      zone: 'unreviewed',
      id: 'alice.demo',
      npmPackage: 'bw-demo',
      version: '1.0.0',
      sha256: digest,
      repository: '',
      apiVersion: 1,
      mode: 'install'
    }),
    /已安装，请使用更新/
  )
})

test('store prepare rejects tarballs whose manifest id/version/apiVersion do not match', async () => {
  const tgz = makeTarball('alice.other', '1.0.0')
  setRoutes([
    [/registry\.npmmirror\.com\/.*\.tgz$/, { statusCode: 200, body: tgz }]
  ])
  await assert.rejects(
    invoke('biliworkshop:store:prepare-install', {
      zone: 'unreviewed',
      id: 'alice.mismatch',
      npmPackage: 'bw-mismatch',
      version: '1.0.0',
      sha256: sha256(tgz),
      repository: '',
      apiVersion: 1,
      mode: 'install'
    }),
    /manifest\.id（alice\.other）与索引 id（alice\.mismatch）不一致/
  )

  const futureTgz = makeTarball('alice.future', '1.0.0', { apiVersion: 2 })
  setRoutes([
    [/registry\.npmmirror\.com\/.*\.tgz$/, { statusCode: 200, body: futureTgz }]
  ])
  await assert.rejects(
    invoke('biliworkshop:store:prepare-install', {
      zone: 'unreviewed',
      id: 'alice.future',
      npmPackage: 'bw-future',
      version: '1.0.0',
      sha256: sha256(futureTgz),
      repository: '',
      apiVersion: 1,
      mode: 'install'
    }),
    /apiVersion 2/
  )

  const wrongVersion = makeTarball('alice.ver', '1.0.1')
  setRoutes([
    [/registry\.npmmirror\.com\/.*\.tgz$/, { statusCode: 200, body: wrongVersion }]
  ])
  await assert.rejects(
    invoke('biliworkshop:store:prepare-install', {
      zone: 'unreviewed',
      id: 'alice.ver',
      npmPackage: 'bw-ver',
      version: '1.0.0',
      sha256: sha256(wrongVersion),
      repository: '',
      apiVersion: 1,
      mode: 'install'
    }),
    /插件包版本（1\.0\.1）与索引版本（1\.0\.0）不一致/
  )
})

test('store update backs up the old version and rollback restores it; tarball falls back to npmjs', async () => {
  const v1 = makeTarball('alice.demo', '1.0.0')
  const v2 = makeTarball('alice.demo', '2.0.0')
  const sha2 = sha256(v2)
  setRoutes([
    [
      /^https:\/\/registry\.npmmirror\.com\/bw-demo\/-\/bw-demo-2\.0\.0\.tgz$/,
      { statusCode: 404, body: '' }
    ],
    [
      /^https:\/\/registry\.npmjs\.org\/bw-demo\/-\/bw-demo-2\.0\.0\.tgz$/,
      { statusCode: 200, body: v2 }
    ]
  ])

  // alice.demo v1.0.0 is installed by the previous test.
  const preview = await invoke('biliworkshop:store:prepare-install', {
    zone: 'unreviewed',
    id: 'alice.demo',
    npmPackage: 'bw-demo',
    version: '2.0.0',
    sha256: sha2,
    repository: 'https://github.com/alice/bw-demo',
    apiVersion: 1,
    mode: 'update'
  })
  assert.equal(preview.mode, 'update')
  assert.equal(preview.previousVersion, '1.0.0')
  assert.equal(preview.sourceUrl, 'https://registry.npmjs.org/bw-demo/-/bw-demo-2.0.0.tgz')

  const list = await invoke('biliworkshop:store:commit-install', {
    token: preview.token,
    confirmed: true,
    confirmedPermissionKeys: ['dom', 'storage']
  })
  const updated = list.find((item) => item.id === 'alice.demo')
  assert.equal(updated.version, '2.0.0')
  assert.match(
    fs.readFileSync(path.join(pluginsDir, 'alice.demo', 'renderer.js'), 'utf8'),
    /alice\.demo 2\.0\.0/
  )

  const rolledBack = await invoke('biliworkshop:store:rollback', 'alice.demo')
  const restored = rolledBack.find((item) => item.id === 'alice.demo')
  assert.equal(restored.version, '1.0.0')
  assert.match(
    fs.readFileSync(path.join(pluginsDir, 'alice.demo', 'renderer.js'), 'utf8'),
    /alice\.demo 1\.0\.0/
  )
  // Nothing left to roll back.
  await assert.rejects(invoke('biliworkshop:store:rollback', 'alice.demo'), /没有可回滚/)
  void v1
})

test('store catalog auto-updates community plugins but not unreviewed ones', async () => {
  const helloV1 = makeTarball('biliworkshop.hello', '0.1.0')
  const helloV2 = makeTarball('biliworkshop.hello', '0.2.0')
  const demoV3 = makeTarball('alice.demo', '3.0.0')
  const registryDoc = indexDoc([
    indexEntry({
      id: 'biliworkshop.hello',
      name: 'Hello',
      npmPackage: '@biliworkshop/plugin-hello',
      version: '0.1.0',
      sha256: sha256(helloV1)
    })
  ])
  const communityDoc = indexDoc([
    indexEntry({
      id: 'alice.demo',
      version: '3.0.0',
      sha256: sha256(demoV3)
    })
  ])
  const routes = [
    [/\/registry\.json$/, jsonResponse(registryDoc)],
    [/\/community\.json$/, jsonResponse(communityDoc)],
    [/registry\.npmmirror\.com\/@biliworkshop\/plugin-hello\/-\/plugin-hello-0\.1\.0\.tgz$/, { statusCode: 200, body: helloV1 }],
    [/registry\.npmmirror\.com\/bw-demo\/-\/bw-demo-3\.0\.0\.tgz$/, { statusCode: 200, body: demoV3 }]
  ]
  setRoutes(routes)

  const catalog1 = await invoke('biliworkshop:store:catalog', { customMirrors: [] })
  const helloEntry = catalog1.plugins.find((item) => item.id === 'biliworkshop.hello')
  assert.equal(helloEntry.zone, 'community')
  assert.equal(helloEntry.updateAvailable, false)

  // Install the community plugin through the store (no per-permission checklist).
  const preview = await invoke('biliworkshop:store:prepare-install', {
    zone: 'community',
    id: 'biliworkshop.hello',
    npmPackage: '@biliworkshop/plugin-hello',
    version: '0.1.0',
    sha256: sha256(helloV1),
    repository: 'https://github.com/DouDouLi-YouTang/BiliWorkshop',
    apiVersion: 1,
    mode: 'install'
  })
  await invoke('biliworkshop:store:commit-install', { token: preview.token, confirmed: true })

  // Publish a new community version and an unreviewed update; refresh the catalog.
  routes[0][1] = jsonResponse(
    indexDoc([
      indexEntry({
        id: 'biliworkshop.hello',
        name: 'Hello',
        npmPackage: '@biliworkshop/plugin-hello',
        version: '0.2.0',
        sha256: sha256(helloV2)
      })
    ])
  )
  routes.push([
    /registry\.npmmirror\.com\/@biliworkshop\/plugin-hello\/-\/plugin-hello-0\.2\.0\.tgz$/,
    { statusCode: 200, body: helloV2 }
  ])
  setRoutes(routes)

  const catalog2 = await invoke('biliworkshop:store:catalog', { customMirrors: [] })
  assert.deepEqual(catalog2.autoUpdated, ['biliworkshop.hello'])
  const helloAfter = catalog2.plugins.find((item) => item.id === 'biliworkshop.hello')
  assert.equal(helloAfter.installedVersion, '0.2.0')
  assert.equal(helloAfter.updateAvailable, false)
  assert.equal(helloAfter.rollbackVersion, '0.1.0')
  const helloFiles = fs.readdirSync(path.join(pluginsDir, 'biliworkshop.hello'))
  assert.ok(helloFiles.includes('renderer.js'))
  assert.match(
    fs.readFileSync(path.join(pluginsDir, 'biliworkshop.hello', 'renderer.js'), 'utf8'),
    /biliworkshop\.hello 0\.2\.0/
  )

  // Unreviewed plugin with a newer version stays on the old version and is marked updateAvailable.
  const demoAfter = catalog2.plugins.find((item) => item.id === 'alice.demo')
  assert.equal(demoAfter.zone, 'unreviewed')
  assert.equal(demoAfter.updateAvailable, true)
  assert.equal(demoAfter.installedVersion, '1.0.0')
  assert.equal(demoAfter.storeInstalled, true)
  assert.match(
    fs.readFileSync(path.join(pluginsDir, 'alice.demo', 'renderer.js'), 'utf8'),
    /alice\.demo 1\.0\.0/
  )
  assert.deepEqual(catalog2.autoUpdateErrors, [])
})

test('store external links are restricted to known hosts', async () => {
  const result = await invoke('biliworkshop:store:open-external', {
    url: 'https://github.com/DouDouLi-YouTang/BiliWorkshop/issues/new'
  })
  assert.equal(result, true)
  await assert.rejects(
    invoke('biliworkshop:store:open-external', { url: 'https://evil.example.com/x' }),
    /不允许打开该站点/
  )
  await assert.rejects(
    invoke('biliworkshop:store:open-external', { url: 'http://github.com/x' }),
    /只允许打开 https/
  )
  const reportUrl = await invoke('biliworkshop:store:open-report', {
    id: 'alice.demo',
    name: '演示插件',
    version: '1.0.0',
    repository: 'https://github.com/alice/bw-demo',
    npmPackage: 'bw-demo',
    zone: 'unreviewed'
  })
  assert.match(reportUrl, /issues\/new\?title=/)
  assert.match(reportUrl, /alice\.demo%401\.0\.0/)
})

function updateDoc(overrides = {}) {
  const version = overrides.version ?? '0.2.0'
  return {
    schemaVersion: 1,
    version,
    tag: `v${version}`,
    publishedAt: '2027-01-01T08:00:00.000Z',
    notes: '## 更新内容\n\n- 修复若干问题',
    downloadUrl: `https://github.com/DouDouLi-YouTang/BiliWorkshop/releases/download/v${version}/BiliWorkshop-Setup-${version}.exe`,
    sha256: 'b'.repeat(64),
    size: 12_345_678,
    ...overrides
  }
}

const OFFICIAL_LATEST_URL = /^https:\/\/[^/]+\.github\.io\/biliworkshop-registry\/latest\.json$/

test('update check reports an error when every source fails and no cache exists', async () => {
  const cacheFile = path.join(dataDir, 'cache', 'update.json')
  fs.rmSync(cacheFile, { force: true })
  setRoutes([])
  const result = await invoke('biliworkshop:update:check', { force: true, customMirrors: [] })
  assert.equal(result.status, 'error')
  assert.equal(result.currentVersion, '0.0.0')
  assert.equal(result.checkedAt, null)
  assert.equal(result.latest, null)
  assert.match(result.error, /无法获取 latest\.json/)
  assert.equal(fs.existsSync(cacheFile), false)
})

test('update check fetches latest.json, caches it, and falls back to custom mirrors', async () => {
  const cacheFile = path.join(dataDir, 'cache', 'update.json')
  fs.rmSync(cacheFile, { force: true })
  setRoutes([[OFFICIAL_LATEST_URL, jsonResponse(updateDoc())]])

  const first = await invoke('biliworkshop:update:check', { force: false, customMirrors: [] })
  assert.equal(first.status, 'update-available')
  assert.equal(first.sourceKind, 'official-pages')
  assert.equal(first.cached, undefined)
  assert.equal(first.currentVersion, '0.0.0')
  assert.equal(first.latest.version, '0.2.0')
  assert.equal(first.latest.notes, '## 更新内容\n\n- 修复若干问题')
  assert.ok(!Number.isNaN(Date.parse(first.checkedAt)))

  const cachedDoc = JSON.parse(fs.readFileSync(cacheFile, 'utf8'))
  assert.equal(cachedDoc.checkedAt, first.checkedAt)
  assert.equal(cachedDoc.latest.version, '0.2.0')

  // Within 24h the automatic check returns the cache without touching the network.
  const requestsBefore = electron.__requests.length
  setRoutes([])
  const throttled = await invoke('biliworkshop:update:check', { force: false, customMirrors: [] })
  assert.equal(throttled.status, 'update-available')
  assert.equal(throttled.cached, true)
  assert.equal(throttled.checkedAt, first.checkedAt)
  assert.equal(throttled.latest.version, '0.2.0')
  assert.equal(electron.__requests.length, requestsBefore)

  // force=true bypasses the cache, fetches again, and rewrites the cache.
  setRoutes([[OFFICIAL_LATEST_URL, jsonResponse(updateDoc({ version: '0.3.0' }))]])
  const forced = await invoke('biliworkshop:update:check', { force: true, customMirrors: [] })
  assert.equal(forced.status, 'update-available')
  assert.equal(forced.cached, undefined)
  assert.equal(forced.latest.version, '0.3.0')
  assert.equal(JSON.parse(fs.readFileSync(cacheFile, 'utf8')).latest.version, '0.3.0')

  // Official sources fail; the custom mirror serves latest.json.
  setRoutes([
    [OFFICIAL_LATEST_URL, { statusCode: 500, body: '' }],
    [
      'https://custom.example.test/reg/latest.json',
      jsonResponse(updateDoc({ version: '0.4.0' }))
    ]
  ])
  const fallback = await invoke('biliworkshop:update:check', {
    force: true,
    customMirrors: ['https://custom.example.test/reg']
  })
  assert.equal(fallback.status, 'update-available')
  assert.equal(fallback.sourceKind, 'custom-mirror')
  assert.equal(fallback.latest.version, '0.4.0')
})

test('update check falls back to a stale cache when the network fails', async () => {
  const cacheFile = path.join(dataDir, 'cache', 'update.json')
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true })
  const staleCheckedAt = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()
  fs.writeFileSync(
    cacheFile,
    JSON.stringify({ checkedAt: staleCheckedAt, latest: updateDoc() }),
    'utf8'
  )
  setRoutes([])
  const result = await invoke('biliworkshop:update:check', { force: false, customMirrors: [] })
  assert.equal(result.status, 'update-available')
  assert.equal(result.cached, true)
  assert.equal(result.checkedAt, staleCheckedAt)
  assert.equal(result.latest.version, '0.2.0')
  assert.match(result.error, /无法获取 latest\.json/)
})

test('update check reports up-to-date when latest.json is not newer', async () => {
  const cacheFile = path.join(dataDir, 'cache', 'update.json')
  fs.rmSync(cacheFile, { force: true })
  setRoutes([[OFFICIAL_LATEST_URL, jsonResponse(updateDoc({ version: '0.0.0' }))]])
  const result = await invoke('biliworkshop:update:check', { force: true, customMirrors: [] })
  assert.equal(result.status, 'up-to-date')
  assert.equal(result.currentVersion, '0.0.0')
  assert.equal(result.latest.version, '0.0.0')
})
