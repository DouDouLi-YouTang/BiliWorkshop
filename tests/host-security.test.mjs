import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import zlib from 'node:zlib'
import test, { after, before } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import AdmZip from 'adm-zip'
import { build as esbuild } from 'esbuild'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'biliworkshop-host-test-'))
const zipsDir = path.join(tempRoot, 'zips')
const appDataRoot = path.join(tempRoot, 'appdata')
const dataDir = path.join(appDataRoot, 'BiliWorkshop')
const pluginsDir = path.join(dataDir, 'plugins')

let pure
let electron
let hostBundlePath
let originalWatch
const mainRequire = createRequire(import.meta.url)

function cleanupPollution() {
  delete Object.prototype.polluted
  delete Object.prototype.polluted2
  delete Object.prototype.pollutedManager
}

after(() => {
  cleanupPollution()
  try {
    if (originalWatch) mainRequire('node:fs').watch = originalWatch
  } catch {
    // ignore
  }
  fs.rmSync(tempRoot, { recursive: true, force: true })
})

function writeZip(name, files) {
  fs.mkdirSync(zipsDir, { recursive: true })
  const zipPath = path.join(zipsDir, name)
  const zip = new AdmZip()
  for (const [entry, content] of Object.entries(files)) {
    zip.addFile(entry, Buffer.from(content))
  }
  zip.writeZip(zipPath)
  return zipPath
}

function writeZipWithRawEntryName(name, rawEntryName, content, extraFiles = {}) {
  fs.mkdirSync(zipsDir, { recursive: true })
  const zipPath = path.join(zipsDir, name)
  const zip = new AdmZip()
  const placeholder = 'q'.repeat(Buffer.byteLength(rawEntryName))
  zip.addFile(placeholder, Buffer.from(content))
  for (const [entry, value] of Object.entries(extraFiles)) {
    zip.addFile(entry, Buffer.from(value))
  }
  const buffer = zip.toBuffer()
  const raw = Buffer.from(rawEntryName, 'latin1')
  const placeholderBuffer = Buffer.from(placeholder, 'latin1')
  let offset = 0
  let replaced = 0
  while (true) {
    const index = buffer.indexOf(placeholderBuffer, offset)
    if (index === -1) break
    raw.copy(buffer, index)
    offset = index + raw.length
    replaced += 1
  }
  assert.ok(replaced > 0, 'raw zip entry placeholder was not found')
  fs.writeFileSync(zipPath, buffer)
  return zipPath
}

function manifestFor(id, overrides = {}) {
  return {
    id,
    name: `Plugin ${id}`,
    version: '1.0.0',
    apiVersion: 1,
    minHost: '0.1.0',
    entry: 'renderer.js',
    pages: ['index.html'],
    permissions: { network: ['api.example.com', 'cdn.example.com', 'localhost'] },
    ...overrides
  }
}

async function invoke(channel, payload) {
  const handler = electron.__handlers.get(channel)
  assert.ok(handler, `missing host IPC handler: ${channel}`)
  return handler(null, payload)
}

before(async () => {
  const pureDir = path.join(tempRoot, 'pure')
  fs.mkdirSync(pureDir, { recursive: true })
  await esbuild({
    absWorkingDir: repoRoot,
    entryPoints: [
      path.join(repoRoot, 'packages/host/src/path-policy.ts'),
      path.join(repoRoot, 'packages/host/src/settings-policy.ts'),
      path.join(repoRoot, 'packages/host/src/http-policy.ts')
    ],
    outdir: pureDir,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node16'
  })
  pure = {
    path: await import(pathToFileURL(path.join(pureDir, 'path-policy.mjs')).href),
    settings: await import(pathToFileURL(path.join(pureDir, 'settings-policy.mjs')).href),
    http: await import(pathToFileURL(path.join(pureDir, 'http-policy.mjs')).href)
  }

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
function request(options) {
  const req = new EventEmitter()
  req.options = options
  req.written = []
  req.followRedirectCount = 0
  req.abortCount = 0
  req.write = (data) => { req.written.push(data) }
  req.end = () => {}
  req.followRedirect = () => { req.followRedirectCount += 1 }
  req.abort = () => { req.abortCount += 1 }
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
  __requests: requests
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
  fs.mkdirSync(pluginsDir, { recursive: true })

  // Install one well-formed plugin used by settings/storage/http tests.
  const baseZip = writeZip('base.zip', {
    'manifest.json': JSON.stringify(
      manifestFor('test.valid', {
        settings: {
          version: 1,
          groups: [
            {
              id: 'general',
              label: 'General',
              sections: [
                {
                  title: 'Main',
                  fields: [
                    { key: 'autoSkip', type: 'boolean', label: 'Auto skip', default: true },
                    { key: 'hotkeys.toggle', type: 'boolean', label: 'Toggle', default: false },
                    { key: 'webdav.url', type: 'string', label: 'URL', default: 'https://example.com' },
                    { key: '__proto__.polluted', type: 'string', label: 'Evil', default: 'polluted' },
                    {
                      key: 'prototype.polluted2',
                      type: 'string',
                      label: 'Evil2',
                      default: 'polluted2'
                    }
                  ]
                }
              ]
            }
          ]
        }
      }),
      null,
      2
    ),
    'renderer.js': "console.log('ok')\n"
  })
  await invoke('biliworkshop:plugins:install-zip', baseZip)
})

test('plugin ID validation rejects traversal and Windows-reserved names while allowing existing IDs', () => {
  for (const valid of ['biliworkshop.jump', 'biliworkshop.hello', 'test.sample', 'a-b_c.d1']) {
    assert.equal(pure.path.isValidPluginId(valid), true, `expected valid: ${valid}`)
  }
  for (const invalid of [
    '',
    '.',
    '..',
    '...',
    'foo.',
    ' foo',
    'foo ',
    'con',
    'CON.plugin',
    'com1',
    'lpt9.foo',
    'a/b',
    'a\\b',
    'C:foo',
    '__proto__',
    'constructor.x',
    'prototype',
    'a..b',
    'a.',
    null,
    undefined,
    42
  ]) {
    assert.equal(pure.path.isValidPluginId(invalid), false, `expected invalid: ${String(invalid)}`)
  }
})

test('relative path/entry/zip validation confines paths to the plugin directory', () => {
  assert.equal(pure.path.normalizePluginEntryPath('renderer.js'), 'renderer.js')
  assert.equal(pure.path.normalizePluginEntryPath('dist/renderer.js'), 'dist/renderer.js')
  assert.equal(pure.path.normalizePluginEntryPath('renderer.mjs'), 'renderer.mjs')
  assert.equal(pure.path.normalizePluginEntryPath('renderer.cjs'), 'renderer.cjs')
  for (const invalid of [
    '../renderer.js',
    '../../evil.js',
    '/abs/renderer.js',
    'C:/evil.js',
    'C:\\evil.js',
    '\\\\server\\share\\evil.js',
    'renderer.js:ads',
    'renderer.txt',
    'a/../renderer.js',
    './renderer.js',
    'a//renderer.js',
    'con.js'
  ]) {
    assert.equal(
      pure.path.normalizePluginEntryPath(invalid),
      undefined,
      `expected invalid entry: ${invalid}`
    )
    assert.equal(pure.path.resolvePluginEntry('F:/some/plugin', invalid), undefined)
  }
  assert.equal(pure.path.resolveWithin('F:/base', '../x'), undefined)
  assert.equal(pure.path.resolveWithin('F:/base', '/x'), undefined)
  assert.equal(pure.path.resolveWithin('F:/base', 'a/b.png'), path.resolve('F:/base', 'a', 'b.png'))

  assert.equal(pure.path.isSafeZipEntryName('manifest.json'), true)
  assert.equal(pure.path.isSafeZipEntryName('assets/icon.svg'), true)
  assert.equal(pure.path.isSafeZipEntryName('assets/'), true)
  for (const invalid of ['../escape.txt', '/abs.txt', 'C:/abs.txt', 'foo:ads', 'a/../b', 'con.txt', 'a//b', 'a./b']) {
    assert.equal(pure.path.isSafeZipEntryName(invalid), false, `expected unsafe zip entry: ${invalid}`)
  }
})

test('settings helpers reject dangerous path segments and resist prototype pollution', () => {
  cleanupPollution()
  const target = {}
  assert.equal(pure.settings.setByPath(target, 'hotkeys.toggle', true), true)
  assert.equal(target.hotkeys.toggle, true)
  assert.equal(pure.settings.setByPath(target, '__proto__.polluted', 1), false)
  assert.equal(pure.settings.setByPath(target, 'constructor.prototype.polluted', 1), false)
  assert.equal(pure.settings.setByPath(target, 'hotkeys.__proto__.polluted', 1), false)
  assert.equal(Object.prototype.polluted, undefined)
  assert.equal(pure.settings.getByPath(target, '__proto__.polluted'), undefined)
  assert.equal(pure.settings.getByPath(target, 'constructor.prototype.polluted'), undefined)
  assert.equal(pure.settings.getByPath(target, 'hotkeys.toggle'), true)
  assert.equal(pure.settings.hasByPath(target, '__proto__'), false)
  assert.equal(pure.settings.hasByPath(target, 'hotkeys.toggle'), true)

  const stored = JSON.parse('{"__proto__":{"polluted":2},"hotkeys":{"toggle":false},"constructor":{"prototype":{"polluted":3}}}')
  const merged = pure.settings.mergeSettingValues({ hotkeys: { toggle: true }, webdav: { url: 'x' } }, stored)
  assert.equal(merged.hotkeys.toggle, false)
  assert.equal(merged.webdav.url, 'x')
  assert.equal(Object.prototype.polluted, undefined)
  assert.equal(Object.getPrototypeOf(merged), Object.prototype)

  const logs = []
  const bindings = pure.settings.collectSettingBindings(
    {
      groups: [
        {
          id: 'g',
          label: 'G',
          sections: [
            {
              fields: [
                { key: '__proto__.polluted', type: 'string', default: 1 },
                { key: 'constructor.prototype.polluted', type: 'string', default: 1 },
                { key: 'hotkeys.toggle', type: 'boolean', default: true }
              ]
            }
          ]
        }
      ]
    },
    (message) => logs.push(message)
  )
  assert.deepEqual(bindings.roots, ['hotkeys'])
  assert.equal(bindings.defaults.hotkeys.toggle, true)
  assert.equal(Object.prototype.polluted, undefined)
  assert.ok(logs.some((line) => line.includes('__proto__.polluted')))
  assert.ok(logs.length >= 2)

  const schemaLogs = []
  const schema = pure.settings.normalizeSettingsSchema(
    {
      groups: [
        {
          id: 'g',
          label: 'G',
          sections: [
            {
              fields: [
                { key: '__proto__.polluted', type: 'string' },
                { key: 'hotkeys.toggle', type: 'boolean' }
              ]
            }
          ]
        }
      ]
    },
    (message) => schemaLogs.push(message)
  )
  const fieldKeys = schema.groups[0].sections[0].fields.map((field) => field.key)
  assert.deepEqual(fieldKeys, ['hotkeys.toggle'])
  assert.ok(schemaLogs.length >= 1)
  cleanupPollution()
})

test('HTTP policy rejects cross-origin redirects and filters unsafe request/response headers', () => {
  const manifest = { id: 'test.valid', permissions: { network: ['api.example.com', 'cdn.example.com'] } }
  const log = []
  const origin = new URL('https://api.example.com/start')
  const same = pure.http.checkRedirectTarget(
    manifest,
    'https://api.example.com/next',
    new Set(['https://api.example.com/start']),
    1,
    (line) => log.push(line),
    origin
  )
  assert.equal(same.origin, 'https://api.example.com')
  assert.throws(
    () =>
      pure.http.checkRedirectTarget(
        manifest,
        'https://cdn.example.com/next',
        new Set(['https://api.example.com/start']),
        1,
        (line) => log.push(line),
        origin
      ),
    /跨源重定向/
  )
  assert.throws(
    () =>
      pure.http.checkRedirectTarget(
        manifest,
        'https://cdn.example.com/next',
        new Set(['https://api.example.com/start']),
        1,
        (line) => log.push(line)
      ),
    /跨源重定向/
  )
  assert.ok(log.some((line) => line.includes('reason=cross-origin')))

  const headers = pure.http.sanitizeRequestHeaders(
    {
      Authorization: 'Bearer token',
      'Content-Type': 'application/json',
      Range: 'bytes=0-1',
      Host: 'evil.example',
      'Content-Length': '4',
      Connection: 'keep-alive',
      'Transfer-Encoding': 'chunked',
      Cookie: 'sid=1'
    },
    (line) => log.push(line)
  )
  assert.equal(headers.Authorization, 'Bearer token')
  assert.equal(headers['Content-Type'], 'application/json')
  assert.equal(headers.Range, 'bytes=0-1')
  for (const blocked of ['Host', 'Content-Length', 'Connection', 'Transfer-Encoding', 'Cookie']) {
    assert.equal(Object.prototype.hasOwnProperty.call(headers, blocked), false)
  }
  assert.throws(() => pure.http.sanitizeRequestHeaders({ 'X-Test': 1 }), /必须为字符串/)
  assert.throws(() => pure.http.sanitizeRequestHeaders({ 'X-Test': 'a\r\nb' }), /请求头值非法/)
  assert.throws(() => pure.http.sanitizeRequestHeaders({ 'Bad Header': 'x' }), /请求头名称非法/)
  assert.throws(() => pure.http.sanitizeRequestHeaders('nope'), /必须为对象/)

  const filtered = pure.http.filterResponseHeaders({
    'set-cookie': ['a=1'],
    cookie: 'b',
    'content-type': 'text/plain'
  })
  assert.equal(filtered['set-cookie'], undefined)
  assert.equal(filtered.cookie, undefined)
  assert.equal(filtered['content-type'], 'text/plain')
})

test('installFromZip rejects traversal IDs and entries and never deletes data directories', async () => {
  fs.writeFileSync(path.join(dataDir, 'sentinel.txt'), 'keep', 'utf8')
  const sentinel = path.join(pluginsDir, 'sentinel-plugin', 'marker.txt')
  fs.mkdirSync(path.dirname(sentinel), { recursive: true })
  fs.writeFileSync(sentinel, 'keep', 'utf8')

  for (const id of ['..', '.', 'foo.', 'con', 'a/b', '__proto__']) {
    const zipPath = writeZip(`bad-id-${Buffer.from(id).toString('hex')}.zip`, {
      'manifest.json': JSON.stringify(manifestFor(id)),
      'renderer.js': "console.log('bad')\n"
    })
    await assert.rejects(
      async () => invoke('biliworkshop:plugins:install-zip', zipPath),
      /manifest\.json 校验失败/
    )
    assert.equal(fs.existsSync(dataDir), true)
    assert.equal(fs.existsSync(path.join(dataDir, 'sentinel.txt')), true)
    assert.equal(fs.existsSync(sentinel), true)
    assert.equal(fs.existsSync(pluginsDir), true)
  }

  const badEntryZip = writeZip('bad-entry.zip', {
    'manifest.json': JSON.stringify(manifestFor('test.badentry', { entry: '../../evil.js' })),
    'renderer.js': "console.log('x')\n"
  })
  await assert.rejects(
    async () => invoke('biliworkshop:plugins:install-zip', badEntryZip),
    /manifest\.json 校验失败/
  )
  assert.equal(fs.existsSync(path.join(pluginsDir, 'test.badentry')), false)

  const escapeZip = writeZipWithRawEntryName(
    'bad-zip-entry.zip',
    '../escape.txt',
    'escape',
    {
      'manifest.json': JSON.stringify(manifestFor('test.badzip')),
      'renderer.js': "console.log('x')\n"
    }
  )
  await assert.rejects(
    async () => invoke('biliworkshop:plugins:install-zip', escapeZip),
    /非法路径/
  )
  assert.equal(fs.existsSync(path.join(dataDir, 'escape.txt')), false)
})

test('host settings IPC ignores dangerous schema keys and keeps normal nested keys working', async () => {
  cleanupPollution()
  const result = await invoke('biliworkshop:settings:get', { pluginId: 'test.valid' })
  assert.equal(result.pluginId, 'test.valid')
  assert.equal(result.values.autoSkip, true)
  assert.equal(result.values.hotkeys.toggle, false)
  assert.equal(result.values.webdav.url, 'https://example.com')
  assert.equal(Object.prototype.polluted, undefined)
  assert.equal(Object.prototype.polluted2, undefined)
  const fieldKeys = result.schema.groups[0].sections[0].fields.map((field) => field.key)
  assert.deepEqual(fieldKeys, ['autoSkip', 'hotkeys.toggle', 'webdav.url'])
  assert.equal(JSON.stringify(result.values).includes('__proto__'), false)
  const hostLog = fs.readFileSync(path.join(dataDir, 'logs', 'host.log'), 'utf8')
  assert.match(hostLog, /非法设置字段 key/)

  const evilPatch = JSON.parse(
    '{"__proto__":{"pollutedManager":true},"constructor":{"prototype":{"pollutedManager":true}},"hotkeys":{"toggle":true},"webdav":{"url":"https://updated.example.com"}}'
  )
  const updated = await invoke('biliworkshop:settings:update', {
    pluginId: 'test.valid',
    patch: evilPatch
  })
  assert.equal(updated.values.hotkeys.toggle, true)
  assert.equal(updated.values.webdav.url, 'https://updated.example.com')
  assert.equal(Object.prototype.pollutedManager, undefined)
  cleanupPollution()

  for (const badId of ['..', '.', '../evil', 'a/b', 'con']) {
    await assert.rejects(
      async () => invoke('biliworkshop:settings:get', { pluginId: badId }),
      /非法插件 ID/
    )
  }
})

test('storage and uninstall paths reject traversal plugin IDs', async () => {
  const stateDir = path.join(dataDir, 'data')
  for (const badId of ['..', '.', '../evil', 'a/b', '__proto__']) {
    await assert.rejects(
      async () => invoke('biliworkshop:storage:set', { pluginId: badId, key: 'k', value: 1 }),
      /非法插件 ID/
    )
    await assert.rejects(
      async () => invoke('biliworkshop:storage:get', { pluginId: badId, key: 'k' }),
      /非法插件 ID/
    )
    await assert.rejects(async () => invoke('biliworkshop:plugins:uninstall', badId), /非法插件 ID/)
  }
  assert.equal(fs.existsSync(path.join(dataDir, 'storage.json')), false)
  assert.equal(fs.existsSync(path.join(dataDir, 'settings.json')), false)
  assert.equal(fs.existsSync(stateDir), true)

  await invoke('biliworkshop:storage:set', { pluginId: 'test.valid', key: 'k', value: { a: 1 } })
  const stored = await invoke('biliworkshop:storage:get', { pluginId: 'test.valid', key: 'k' })
  assert.deepEqual(stored, { a: 1 })
})

test('uninstall removes only the targeted plugin directory', async () => {
  const zipPath = writeZip('uninstall.zip', {
    'manifest.json': JSON.stringify(manifestFor('test.uninstall')),
    'renderer.js': "console.log('bye')\n"
  })
  await invoke('biliworkshop:plugins:install-zip', zipPath)
  assert.equal(fs.existsSync(path.join(pluginsDir, 'test.uninstall')), true)
  await invoke('biliworkshop:plugins:uninstall', 'test.uninstall')
  assert.equal(fs.existsSync(path.join(pluginsDir, 'test.uninstall')), false)
  assert.equal(fs.existsSync(path.join(pluginsDir, 'test.valid')), true)
  assert.equal(fs.existsSync(path.join(pluginsDir, 'sentinel-plugin', 'marker.txt')), true)
})

function startFetch(payload) {
  const before = electron.__requests.length
  const promise = invoke('biliworkshop:http:fetch', payload)
  const req = electron.__requests[electron.__requests.length - 1]
  assert.ok(req && electron.__requests.length === before + 1, 'net.request was not called')
  return { promise, req }
}

function respond(req, { statusCode = 200, headers = {}, body = '' }) {
  const response = new EventEmitter()
  response.statusCode = statusCode
  response.headers = headers
  req.emit('response', response)
  response.emit('data', Buffer.from(body))
  response.emit('end')
}

test('bili.http allows same-origin redirects and sanitizes request/response headers', async () => {
  const { promise, req } = startFetch({
    pluginId: 'test.valid',
    url: 'https://api.example.com/start',
    init: {
      method: 'POST',
      body: 'data',
      headers: {
        Authorization: 'Bearer token',
        'Content-Type': 'application/json',
        Range: 'bytes=0-1',
        'X-Keep': 'yes',
        Host: 'evil.example',
        'Content-Length': '99',
        Connection: 'keep-alive',
        'Transfer-Encoding': 'chunked',
        Cookie: 'sid=1'
      }
    }
  })
  assert.equal(req.options.redirect, 'manual')
  assert.equal(req.options.headers.Authorization, 'Bearer token')
  assert.equal(req.options.headers['Content-Type'], 'application/json')
  assert.equal(req.options.headers.Range, 'bytes=0-1')
  assert.equal(req.options.headers['X-Keep'], 'yes')
  for (const blocked of ['Host', 'Content-Length', 'Connection', 'Transfer-Encoding', 'Cookie']) {
    assert.equal(Object.prototype.hasOwnProperty.call(req.options.headers, blocked), false)
  }

  req.emit('redirect', 302, 'POST', 'https://api.example.com/final')
  assert.equal(req.followRedirectCount, 1)
  assert.equal(req.abortCount, 0)

  respond(req, {
    statusCode: 200,
    headers: {
      'content-type': 'text/plain',
      'set-cookie': ['a=1'],
      cookie: 'b=2',
      'x-keep': 'yes'
    },
    body: 'hello'
  })
  const result = await promise
  assert.equal(result.body, 'hello')
  assert.equal(result.headers['x-keep'], 'yes')
  assert.equal(result.headers['set-cookie'], undefined)
  assert.equal(result.headers.cookie, undefined)
})

test('bili.http rejects cross-origin redirects without following them', async () => {
  const { promise, req } = startFetch({
    pluginId: 'test.valid',
    url: 'https://api.example.com/start'
  })
  req.emit('redirect', 302, 'GET', 'https://cdn.example.com/other')
  assert.equal(req.followRedirectCount, 0)
  assert.equal(req.abortCount, 1)
  await assert.rejects(promise, /跨源重定向/)
  const hostLog = fs.readFileSync(path.join(dataDir, 'logs', 'host.log'), 'utf8')
  assert.match(hostLog, /reason=cross-origin/)
})

test('bili.http rejects scheme changes (http to https) and port changes as cross-origin', async () => {
  const schemeChange = startFetch({
    pluginId: 'test.valid',
    url: 'http://localhost:8080/start'
  })
  schemeChange.req.emit('redirect', 302, 'GET', 'https://localhost:8080/other')
  assert.equal(schemeChange.req.followRedirectCount, 0)
  assert.equal(schemeChange.req.abortCount, 1)
  await assert.rejects(schemeChange.promise, /跨源重定向/)

  const portChange = startFetch({
    pluginId: 'test.valid',
    url: 'https://api.example.com/start'
  })
  portChange.req.emit('redirect', 302, 'GET', 'https://api.example.com:8443/other')
  assert.equal(portChange.req.followRedirectCount, 0)
  assert.equal(portChange.req.abortCount, 1)
  await assert.rejects(portChange.promise, /跨源重定向/)
})

test('bili.http detects redirect loops and enforces the hop limit', async () => {
  const loop = startFetch({
    pluginId: 'test.valid',
    url: 'https://api.example.com/start'
  })
  loop.req.emit('redirect', 302, 'GET', 'https://api.example.com/a')
  assert.equal(loop.req.followRedirectCount, 1)
  loop.req.emit('redirect', 302, 'GET', 'https://api.example.com/a')
  assert.equal(loop.req.abortCount, 1)
  await assert.rejects(loop.promise, /重定向循环/)

  const hops = startFetch({
    pluginId: 'test.valid',
    url: 'https://api.example.com/start'
  })
  for (let hop = 1; hop <= 5; hop += 1) {
    hops.req.emit('redirect', 302, 'GET', `https://api.example.com/p${hop}`)
  }
  assert.equal(hops.req.followRedirectCount, 5)
  hops.req.emit('redirect', 302, 'GET', 'https://api.example.com/p6')
  assert.equal(hops.req.followRedirectCount, 5)
  assert.equal(hops.req.abortCount, 1)
  await assert.rejects(hops.promise, /重定向次数超过上限/)
})

test('bili.http rejects invalid header types and header injection', async () => {
  await assert.rejects(
    async () =>
      invoke('biliworkshop:http:fetch', {
        pluginId: 'test.valid',
        url: 'https://api.example.com/start',
        init: { headers: { 'X-Test': 1 } }
      }),
    /必须为字符串/
  )
  await assert.rejects(
    async () =>
      invoke('biliworkshop:http:fetch', {
        pluginId: 'test.valid',
        url: 'https://api.example.com/start',
        init: { headers: { 'X-Test': 'a\r\nInjected: 1' } }
      }),
    /请求头值非法/
  )
})

test('network wildcard "*" is limited to the explicit official plugin whitelist', () => {
  for (const id of ['biliworkshop.jump', 'biliworkshop.hello']) {
    assert.equal(pure.http.isOfficialPluginId(id), true, `expected official: ${id}`)
    const url = pure.http.hostAllowed(
      { id, permissions: { network: ['*'] } },
      'https://any.example.org/path'
    )
    assert.equal(url.hostname, 'any.example.org')
  }

  assert.equal(pure.http.isOfficialPluginId('biliworkshop.evil'), false)
  assert.throws(
    () =>
      pure.http.hostAllowed(
        { id: 'biliworkshop.evil', permissions: { network: ['*'] } },
        'https://any.example.org/'
      ),
    /网络域名未授权/
  )

  const explicit = { id: 'biliworkshop.evil', permissions: { network: ['api.example.com'] } }
  assert.equal(pure.http.hostAllowed(explicit, 'https://api.example.com/data').hostname, 'api.example.com')
  assert.throws(() => pure.http.hostAllowed(explicit, 'https://other.example.org/'), /网络域名未授权/)
})

test('bili.http times out stalled requests, aborts them and clears the timeout', async () => {
  const started = Date.now()
  const { promise, req } = startFetch({
    pluginId: 'test.valid',
    url: 'https://api.example.com/slow',
    init: { timeoutMs: 1000 }
  })
  await assert.rejects(promise, /请求超时（1 秒）/)
  const elapsed = Date.now() - started
  assert.ok(elapsed < 4000, `timeout took too long: ${elapsed}ms`)
  assert.equal(req.abortCount, 1)
})

test('bili.http rejects compressed response bodies that inflate past 8 MB', async () => {
  const { promise, req } = startFetch({
    pluginId: 'test.valid',
    url: 'https://api.example.com/bomb',
    init: { timeoutMs: 5000 }
  })
  const compressed = zlib.gzipSync(Buffer.alloc(9 * 1024 * 1024))
  assert.ok(compressed.length < 1024 * 1024, 'gzip bomb fixture should be small on the wire')
  respond(req, {
    statusCode: 200,
    headers: { 'content-encoding': 'gzip' },
    body: compressed
  })
  await assert.rejects(promise, /响应体超过 8 MB 限制/)
  assert.equal(req.abortCount, 1)
})

test('installFromZip rejects archives whose actual decompressed size exceeds 50 MB', { timeout: 60000 }, async () => {
  const zipPath = writeZip('zip-bomb.zip', {
    'manifest.json': JSON.stringify(manifestFor('test.zipbomb')),
    'renderer.js': "console.log('ok')\n",
    'assets/huge.bin': Buffer.alloc(51 * 1024 * 1024)
  })
  await assert.rejects(
    async () => invoke('biliworkshop:plugins:install-zip', zipPath),
    /插件包解压后超过 50 MB 限制/
  )
  assert.equal(fs.existsSync(path.join(pluginsDir, 'test.zipbomb')), false)
  const cacheDir = path.join(dataDir, 'cache')
  if (fs.existsSync(cacheDir)) {
    const leftovers = fs.readdirSync(cacheDir).filter((name) => name.startsWith('install-'))
    assert.deepEqual(leftovers, [])
  }
})
