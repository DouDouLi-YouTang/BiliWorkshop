import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function bundleModule(entry, platform = 'node') {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform,
    write: false,
    logLevel: 'silent'
  })
  const code = result.outputFiles[0].text
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
}

const pathPolicy = await bundleModule(
  path.join(repoRoot, 'packages', 'preload', 'src', 'path-policy.ts')
)
const playerPolicy = await bundleModule(
  path.join(repoRoot, 'packages', 'preload', 'src', 'player-policy.ts'),
  'neutral'
)

const preloadSource = fs.readFileSync(
  path.join(repoRoot, 'packages', 'preload', 'src', 'index.ts'),
  'utf8'
)
const sdkSource = fs.readFileSync(
  path.join(repoRoot, 'packages', 'sdk', 'src', 'index.ts'),
  'utf8'
)

test('plugin entry containment accepts relative scripts inside the plugin directory', () => {
  const base = path.join(repoRoot, 'plugins', 'jump')
  for (const entry of ['renderer.js', './renderer.js', 'src/entry.mjs', 'assets/app.cjs', 'dir/sub/main.js']) {
    const result = pathPolicy.resolvePluginEntry(base, entry)
    assert.equal(result.ok, true, `${entry} should be accepted: ${JSON.stringify(result)}`)
    assert.ok(path.isAbsolute(result.resolved))
    const relative = path.relative(path.resolve(base), result.resolved)
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative))
  }
  const resolved = pathPolicy.resolvePluginEntry(base, 'renderer.js')
  assert.equal(resolved.ok, true)
  assert.equal(resolved.resolved, path.resolve(base, 'renderer.js'))
})

test('plugin entry containment rejects traversal, absolute/UNC/ADS and non-script entries', () => {
  const base = path.join(repoRoot, 'plugins', 'jump')
  const invalid = [
    '',
    '   ',
    '..',
    '../renderer.js',
    '..\\renderer.js',
    'a/../../evil.js',
    '/renderer.js',
    '\\renderer.js',
    'C:\\evil.js',
    'C:evil.js',
    '/etc/passwd.js',
    '\\\\server\\share\\evil.js',
    'renderer.js:stream',
    'renderer.js\0',
    'renderer.txt',
    'renderer.js/',
    '.js',
    '.mjs',
    'CON.js',
    'aux.cjs',
    'dir./a.js',
    'dir /a.js',
    'a//b.js'
  ]
  for (const entry of invalid) {
    const result = pathPolicy.resolvePluginEntry(base, entry)
    assert.equal(result.ok, false, `${JSON.stringify(entry)} must be rejected`)
    assert.equal(typeof result.reason, 'string')
  }
  assert.equal(pathPolicy.resolvePluginEntry('', 'renderer.js').ok, false)
})

function fakeStyle(overrides = {}) {
  return { display: 'block', visibility: 'visible', opacity: '1', ...overrides }
}

function createVideo(options = {}) {
  return {
    tagName: 'VIDEO',
    isConnected: options.connected !== false,
    getBoundingClientRect: () =>
      options.rect || { width: options.width ?? 640, height: options.height ?? 360 },
    _style: fakeStyle(options.style),
    duration: options.duration ?? 100,
    readyState: options.readyState ?? 4,
    paused: options.paused ?? false,
    ended: options.ended ?? false,
    currentTime: options.currentTime ?? 0,
    playbackRate: options.rate ?? 1,
    muted: options.muted ?? false,
    seeking: options.seeking ?? false,
    closest(selector) {
      if (selector === '.v-recommend-inline-player' && options.inline) return options.inlineOwner || {}
      return null
    }
  }
}

function createContainer(videos, options = {}) {
  return {
    isConnected: options.connected !== false,
    getBoundingClientRect: () => options.rect || { width: 1280, height: 720 },
    _style: fakeStyle(options.style),
    querySelectorAll: (selector) => (selector === 'video' ? [...videos] : [])
  }
}

function createDocument({ videos = [], containers = {} } = {}) {
  const listeners = {}
  return {
    listeners,
    querySelectorAll(selector) {
      if (selector === 'video') return [...videos]
      return Object.prototype.hasOwnProperty.call(containers, selector)
        ? [containers[selector]]
        : []
    },
    addEventListener(type, handler) {
      if (!listeners[type]) listeners[type] = []
      listeners[type].push(handler)
    }
  }
}

function getComputedStyleFor(el) {
  return el._style || fakeStyle()
}

function loadPrelude(windowObj, documentObj) {
  const factory = new Function(
    'window',
    'document',
    'getComputedStyle',
    `${playerPolicy.PLAYER_MAIN_PRELUDE}
     return { bwVisible, bwScore, bwPick, bwSelectMainVideo, bwVideoId };`
  )
  return factory(windowObj, documentObj, getComputedStyleFor)
}

function evalMainCode(windowObj, documentObj, code) {
  return new Function(
    'window',
    'document',
    'getComputedStyle',
    `return ${code}`
  )(windowObj, documentObj, getComputedStyleFor)
}

function evalPlayerBody(windowObj, documentObj, body) {
  return evalMainCode(windowObj, documentObj, playerPolicy.buildPlayerExecCode(body))
}

test('main video selection prefers active container and excludes inline recommend videos', () => {
  const inline = createVideo({ inline: true, currentTime: 5 })
  const hidden = createVideo({ width: 0, height: 0, currentTime: 6 })
  const main = createVideo({ currentTime: 7, playbackRate: 1.5, muted: true })
  const windows = {}
  const documentObj = createDocument({ videos: [inline, hidden, main] })
  const prelude = loadPrelude(windows, documentObj)
  assert.equal(prelude.bwSelectMainVideo(undefined), main)

  const containerVideo = createVideo({ paused: true, currentTime: 9 })
  const containerSelector = '.app_selected--active .app_selected--shown .bpx-player-container'
  const documentWithContainer = createDocument({
    videos: [inline, main],
    containers: { [containerSelector]: createContainer([containerVideo]) }
  })
  const preludeWithContainer = loadPrelude(windows, documentWithContainer)
  assert.equal(preludeWithContainer.bwSelectMainVideo(undefined), containerVideo)
})

test('player API bodies use the same selected main video for rate and mute operations', () => {
  const inline = createVideo({ inline: true, rate: 1, muted: false })
  const main = createVideo({ rate: 1.5, muted: true, currentTime: 12.5 })
  const win = {}
  const doc = createDocument({ videos: [inline, main] })

  const result = evalPlayerBody(win, doc, 'return v ? { rate: v.playbackRate, muted: v.muted } : null')
  assert.deepEqual(result, { rate: 1.5, muted: true })

  assert.equal(evalPlayerBody(win, doc, 'if(v)return Number(v.playbackRate)||1;return null'), 1.5)
  assert.equal(evalPlayerBody(win, doc, 'if(v)return !!v.muted;return null'), true)
  assert.equal(
    evalPlayerBody(win, doc, 'if(v){v.muted=false;return true}return false'),
    true
  )
  assert.equal(main.muted, false)
  assert.equal(inline.muted, false)
  assert.equal(
    evalPlayerBody(win, doc, 'if(v){v.playbackRate=2;return true}return false'),
    true
  )
  assert.equal(main.playbackRate, 2)
  assert.equal(inline.playbackRate, 1)
})

test('page bridge records real seeking/seeked events and snapshots selected video state', () => {
  const inline = createVideo({ inline: true, currentTime: 2 })
  const main = createVideo({ currentTime: 12.5, rate: 1.5, muted: true })
  const win = {}
  const doc = createDocument({ videos: [inline, main] })

  const installed = evalMainCode(win, doc, playerPolicy.PLAYER_BRIDGE_INSTALL_CODE)
  assert.equal(installed, true)
  assert.ok(Array.isArray(doc.listeners.seeking) && doc.listeners.seeking.length === 1)
  assert.ok(Array.isArray(doc.listeners.seeked) && doc.listeners.seeked.length === 1)

  doc.listeners.seeked[0]({ target: main })
  doc.listeners.seeked[0]({ target: inline })
  doc.listeners.seeking[0]({ target: main })

  const raw = evalPlayerBody(win, doc, playerPolicy.PLAYER_SNAPSHOT_BODY)
  assert.equal(typeof raw, 'string')
  const first = JSON.parse(raw)
  assert.equal(first.snapshot.hasVideo, true)
  assert.equal(first.snapshot.time, 12.5)
  assert.equal(first.snapshot.rate, 1.5)
  assert.equal(first.snapshot.muted, true)
  assert.ok(first.snapshot.videoPid > 0)
  assert.deepEqual(
    first.rawEvents.map((event) => event.type),
    ['seeked', 'seeking']
  )
  assert.ok(first.rawEvents.every((event) => event.time === 12.5))

  const second = JSON.parse(evalPlayerBody(win, doc, playerPolicy.PLAYER_SNAPSHOT_BODY))
  assert.deepEqual(second.rawEvents, [])
  assert.equal(second.snapshot.videoPid, first.snapshot.videoPid)
})

test('player event reducer emits derived play/pause/timeupdate and real seeked events', () => {
  let state = playerPolicy.createPlayerEventState()
  let result = playerPolicy.reducePlayerEvents(
    state,
    { hasVideo: true, videoPid: 1, time: 10, duration: 100, paused: true, seeking: false },
    [],
    1000
  )
  assert.equal(result.events.some((item) => item.event === 'pause'), false)
  assert.equal(result.events.some((item) => item.event === 'play'), false)
  assert.equal(result.events.some((item) => item.event === 'durationchange'), false)
  assert.ok(result.events.some((item) => item.event === 'timeupdate' && item.payload === 10))
  state = result.state

  result = playerPolicy.reducePlayerEvents(
    state,
    { hasVideo: true, videoPid: 1, time: 10.2, duration: 100, paused: false, seeking: false },
    [],
    1500
  )
  assert.ok(result.events.some((item) => item.event === 'play'))
  assert.ok(result.events.some((item) => item.event === 'timeupdate' && item.payload === 10.2))
  state = result.state

  // timeupdate is throttled, pause transition still immediate.
  result = playerPolicy.reducePlayerEvents(
    state,
    { hasVideo: true, videoPid: 1, time: 10.3, duration: 100, paused: true, seeking: false },
    [],
    1600
  )
  assert.ok(result.events.some((item) => item.event === 'pause'))
  assert.equal(result.events.some((item) => item.event === 'timeupdate'), false)
  state = result.state

  result = playerPolicy.reducePlayerEvents(
    state,
    { hasVideo: true, videoPid: 1, time: 40, duration: 100, paused: true, seeking: false },
    [{ type: 'seeked', time: 40 }],
    2500
  )
  const seeked = result.events.filter((item) => item.event === 'seeked')
  assert.equal(seeked.length, 1)
  assert.equal(seeked[0].payload, 40)
  assert.equal(result.events.some((item) => item.event === 'seeking'), false)
  state = result.state

  // Fallback seeking transitions when the raw bridge event is missed.
  result = playerPolicy.reducePlayerEvents(
    state,
    { hasVideo: true, videoPid: 1, time: 50, duration: 100, paused: true, seeking: true },
    [],
    3000
  )
  assert.ok(result.events.some((item) => item.event === 'seeking' && item.payload === 50))
  state = result.state
  result = playerPolicy.reducePlayerEvents(
    state,
    { hasVideo: true, videoPid: 1, time: 50, duration: 100, paused: true, seeking: false },
    [],
    3500
  )
  assert.ok(result.events.some((item) => item.event === 'seeked' && item.payload === 50))
  state = result.state

  // New video element: baseline resets without spurious pause/play.
  result = playerPolicy.reducePlayerEvents(
    state,
    { hasVideo: true, videoPid: 2, time: 0, duration: 50, paused: true, seeking: false },
    [],
    4000
  )
  assert.equal(result.events.some((item) => item.event === 'pause'), false)
  assert.equal(result.events.some((item) => item.event === 'play'), false)

  result = playerPolicy.reducePlayerEvents(result.state, { hasVideo: false }, [], 5000)
  assert.deepEqual(result.events, [])
})

test('shared player event hub uses one sampler interval for all listeners', async () => {
  const timers = []
  const cleared = []
  let now = 1000
  const responses = [
    JSON.stringify({
      snapshot: { hasVideo: true, videoPid: 1, time: 12, duration: 60, paused: true },
      rawEvents: [{ type: 'seeked', time: 12 }]
    }),
    JSON.stringify({
      snapshot: { hasVideo: true, videoPid: 1, time: 12, duration: 60, paused: true },
      rawEvents: []
    })
  ]
  const hub = playerPolicy.createPlayerEventHub({
    exec: async () => responses.shift() || JSON.stringify({ snapshot: { hasVideo: false }, rawEvents: [] }),
    installBridge: async () => true,
    setInterval: (fn, ms) => {
      const id = { fn, ms }
      timers.push(id)
      return id
    },
    clearInterval: (id) => cleared.push(id),
    now: () => now
  })

  const seeked = []
  const times = []
  const offSeeked = hub.on('seeked', (value) => seeked.push(value))
  const offTime = hub.on('timeupdate', (value) => times.push(value))
  assert.equal(timers.length, 1)
  assert.equal(timers[0].ms, 250)
  assert.equal(hub.listenerCount(), 2)

  const offUnknown = hub.on('not-an-event', () => {})
  assert.equal(typeof offUnknown, 'function')
  assert.equal(hub.listenerCount(), 2)
  assert.equal(timers.length, 1)

  await hub.poll()
  assert.deepEqual(seeked, [12])
  assert.deepEqual(times, [12])

  now = 2000
  await hub.poll()
  assert.deepEqual(times, [12])

  offSeeked()
  offSeeked()
  assert.equal(cleared.length, 0)
  offTime()
  assert.equal(cleared.length, 1)
  assert.equal(hub.listenerCount(), 0)

  const offAgain = hub.on('seeked', () => {})
  assert.equal(timers.length, 2)
  hub.dispose()
  assert.equal(cleared.length, 2)
  assert.equal(hub.listenerCount(), 0)
  assert.equal(typeof offAgain, 'function')
})

test('preload index and SDK expose the player contract and contained entry reads', () => {
  assert.match(preloadSource, /resolvePluginEntry\(plugin\.dir, plugin\.entry\)/)
  assert.equal(preloadSource.includes('path.join(plugin.dir, plugin.entry)'), false)
  assert.ok(preloadSource.includes('createPlayerEventHub'))
  assert.ok(preloadSource.includes('isPlayerEventName'))
  for (const method of ['getRate:', 'setRate:', 'getMuted:', 'setMuted:']) {
    assert.ok(preloadSource.includes(method), `preload must define player.${method}`)
  }
  for (const token of ["'seeked'", "'seeking'", 'getRate', 'getMuted', 'setMuted']) {
    assert.ok(sdkSource.includes(token), `SDK must expose ${token}`)
  }
})

async function bundleEmbeddedManager() {
  const stubs = {
    electron:
      'export const clipboard = { writeText() {}, readText() { return "" } }; export const ipcRenderer = { invoke: async () => null, send() {}, on() {}, removeListener() {} };',
    '@biliworkshop/manager': 'export const mountManager = () => ({})',
    '@biliworkshop/manager/style.css': 'export default ""'
  }
  const result = await build({
    entryPoints: [path.join(repoRoot, 'packages', 'preload', 'src', 'embedded-manager.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    logLevel: 'silent',
    plugins: [
      {
        name: 'stub-preload-deps',
        setup(buildApi) {
          buildApi.onResolve(
            { filter: /^(electron|@biliworkshop\/manager(\/style\.css)?)$/ },
            (args) => ({ path: args.path, namespace: 'stub' })
          )
          buildApi.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({
            contents: stubs[args.path],
            loader: 'js'
          }))
        }
      }
    ]
  })
  const code = result.outputFiles[0].text
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
}

function createFakeStyle() {
  const props = new Map()
  return {
    cursor: '',
    setProperty(name, value) {
      props.set(name, String(value))
    },
    getPropertyValue(name) {
      return props.get(name) || ''
    },
    removeProperty(name) {
      props.delete(name)
    }
  }
}

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName
    this.isConnected = true
    this.className = ''
    this.title = ''
    this.dataset = {}
    this.attributes = new Map()
    this.children = []
    this.parentElement = null
    this.listeners = []
    this.style = createFakeStyle()
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value))
  }
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null
  }
  removeAttribute(name) {
    this.attributes.delete(name)
  }
  hasAttribute(name) {
    return this.attributes.has(name)
  }
  addEventListener(type, handler, capture) {
    this.listeners.push({ type, handler, capture: capture === true })
  }
  removeEventListener(type, handler, capture) {
    this.listeners = this.listeners.filter(
      (item) =>
        !(item.type === type && item.handler === handler && item.capture === (capture === true))
    )
  }
  append(...nodes) {
    for (const node of nodes) this.appendChild(node)
  }
  appendChild(node) {
    node.parentElement = this
    this.children.push(node)
    return node
  }
  insertBefore(node) {
    node.parentElement = this
    this.children.push(node)
    return node
  }
  replaceWith() {}
  remove() {
    this.isConnected = false
  }
  closest() {
    return null
  }
  querySelector() {
    return null
  }
  querySelectorAll() {
    return []
  }
}

test('sidebar capture listener is replaced on reinstall and removed on destroy', async () => {
  const embedded = await bundleEmbeddedManager()
  const root = new FakeElement('DIV')
  root.className = 'app_sidebar'
  const settingsItem = new FakeElement('LI')
  settingsItem.parentElement = root
  root.children.push(settingsItem)
  settingsItem.closest = (selector) => (selector === '.app_sidebar' ? root : null)
  const settingsLink = new FakeElement('A')
  settingsLink.className = 'router-link'
  settingsLink.closest = (selector) => (selector === 'li' ? settingsItem : null)
  settingsItem.cloneNode = () => {
    const item = new FakeElement('LI')
    item.className = 'nav-item router-link-active'
    const link = new FakeElement('A')
    link.className = 'router-link-active nav-link'
    item.querySelector = (selector) => (selector === 'a' ? link : null)
    return item
  }
  const computed = {
    display: 'block',
    visibility: 'visible',
    opacity: '1',
    color: '#61666d',
    backgroundColor: 'transparent',
    borderRadius: '0px',
    getPropertyValue: () => ''
  }
  const documentObj = {
    documentElement: new FakeElement('HTML'),
    body: new FakeElement('BODY'),
    createElement: (tagName) => new FakeElement(String(tagName).toUpperCase()),
    createElementNS: (_namespace, tagName) => new FakeElement(String(tagName).toUpperCase()),
    querySelector: (selector) => {
      if (selector === 'a[href="#/page/settings"]') return settingsLink
      if (selector === '[data-biliworkshop-entry="true"]') {
        return (
          root.children.find(
            (child) => child.dataset.biliworkshopEntry === 'true' && child.isConnected
          ) || null
        )
      }
      return null
    }
  }
  const saved = {
    window: globalThis.window,
    document: globalThis.document,
    Element: globalThis.Element
  }
  globalThis.window = { getComputedStyle: () => computed, setTimeout, clearTimeout }
  globalThis.document = documentObj
  globalThis.Element = FakeElement
  try {
    let otherNavigation = 0
    const controller = embedded.installSidebarEntry({
      onToggle: () => {},
      onOtherNavigation: () => {
        otherNavigation += 1
      },
      log: () => {}
    })
    const captureListeners = () =>
      root.listeners.filter((item) => item.type === 'click' && item.capture)
    assert.equal(captureListeners().length, 1)

    const firstEntry = root.children.find(
      (child) => child.dataset.biliworkshopEntry === 'true'
    )
    assert.ok(firstEntry)
    firstEntry.isConnected = false
    controller.setActive(true)
    assert.equal(
      captureListeners().length,
      1,
      'reinstall must replace the capture listener instead of stacking another one'
    )

    for (const listener of captureListeners()) {
      listener.handler({ target: new FakeElement('SPAN') })
    }
    assert.equal(otherNavigation, 1)

    controller.destroy()
    assert.equal(captureListeners().length, 0)
  } finally {
    globalThis.window = saved.window
    globalThis.document = saved.document
    globalThis.Element = saved.Element
  }
})
