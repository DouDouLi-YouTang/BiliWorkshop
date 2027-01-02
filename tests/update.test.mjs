import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test, { after, before } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build as esbuild } from 'esbuild'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'biliworkshop-update-test-'))

let updateCheck
let managerUpdate
let managerFormat
let storeConfig
let releaseLatest
let packageRuntime

function latestFixture(overrides = {}) {
  return {
    schemaVersion: 1,
    version: '0.2.0',
    tag: 'v0.2.0',
    publishedAt: '2027-01-01T08:00:00.000Z',
    notes: '## 更新内容\n\n- 新功能',
    downloadUrl: 'https://github.com/example/BiliWorkshop/releases/download/v0.2.0/BiliWorkshop-Setup-0.2.0.exe',
    sha256: 'a'.repeat(64),
    size: 85_412_345,
    ...overrides
  }
}

async function bundle(entry, name) {
  const outfile = path.join(tempDir, `${name}.mjs`)
  await esbuild({
    absWorkingDir: repoRoot,
    entryPoints: [path.join(repoRoot, entry)],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node16',
    outfile
  })
  return import(pathToFileURL(outfile).href)
}

before(async () => {
  updateCheck = await bundle('packages/host/src/update-check.ts', 'update-check')
  managerUpdate = await bundle('packages/manager/src/lib/update.ts', 'manager-update')
  managerFormat = await bundle('packages/manager/src/lib/format.ts', 'manager-format')
  storeConfig = await bundle('packages/host/src/store-config.ts', 'store-config')
  releaseLatest = await import(
    pathToFileURL(path.join(repoRoot, 'scripts', 'release-latest-json.mjs')).href
  )
  packageRuntime = await import(
    pathToFileURL(path.join(repoRoot, 'scripts', 'package-runtime.mjs')).href
  )
})

after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

test('parseLatestJson accepts a valid latest.json document', () => {
  const doc = latestFixture({ sha256: 'A'.repeat(64) })
  const parsed = updateCheck.parseLatestJson(JSON.stringify(doc))
  assert.equal(parsed.schemaVersion, 1)
  assert.equal(parsed.version, '0.2.0')
  assert.equal(parsed.tag, 'v0.2.0')
  assert.equal(parsed.sha256, 'a'.repeat(64))
  assert.equal(parsed.size, 85_412_345)
  assert.equal(parsed.downloadUrl, doc.downloadUrl)
  assert.equal(parsed.notes, doc.notes)
  assert.equal(parsed.publishedAt, doc.publishedAt)
})

test('parseLatestJson rejects malformed documents', () => {
  const invalid = [
    ['not json', '不是合法 JSON'],
    ['[]', 'JSON 对象'],
    [JSON.stringify(latestFixture({ schemaVersion: 2 })), 'schemaVersion'],
    [JSON.stringify(latestFixture({ version: 'abc', tag: 'vabc' })), 'version'],
    [JSON.stringify(latestFixture({ tag: 'v0.3.0' })), 'tag'],
    [JSON.stringify(latestFixture({ sha256: 'xyz' })), 'sha256'],
    [JSON.stringify(latestFixture({ size: 0 })), 'size'],
    [JSON.stringify(latestFixture({ size: 1.5 })), 'size'],
    [JSON.stringify(latestFixture({ downloadUrl: 'https://example.com/setup.exe' })), 'downloadUrl'],
    [
      JSON.stringify(
        latestFixture({
          downloadUrl: 'http://github.com/example/BiliWorkshop/releases/download/v0.2.0/setup.exe'
        })
      ),
      'downloadUrl'
    ],
    [JSON.stringify(latestFixture({ publishedAt: 'not-a-date' })), 'publishedAt']
  ]
  for (const [text, pattern] of invalid) {
    assert.throws(() => updateCheck.parseLatestJson(text), new RegExp(pattern), text.slice(0, 80))
  }
})

test('isUpdateCacheFresh enforces the 24h throttle window', () => {
  const now = Date.parse('2027-01-02T12:00:00Z')
  const fresh = { checkedAt: '2027-01-02T00:00:00Z', latest: latestFixture() }
  assert.equal(updateCheck.isUpdateCacheFresh(fresh, now), true)
  // Exactly 24h old is stale.
  const stale = { checkedAt: '2027-01-01T12:00:00Z', latest: latestFixture() }
  assert.equal(updateCheck.isUpdateCacheFresh(stale, now), false)
  // Future timestamps are not trusted.
  assert.equal(
    updateCheck.isUpdateCacheFresh({ checkedAt: '2027-01-03T00:00:00Z', latest: latestFixture() }, now),
    false
  )
  assert.equal(updateCheck.isUpdateCacheFresh(null, now), false)
  assert.equal(updateCheck.isUpdateCacheFresh({ checkedAt: 'nope' }, now), false)
})

test('parseUpdateCache returns undefined for missing or corrupt cache', () => {
  const valid = updateCheck.parseUpdateCache(
    JSON.stringify({ checkedAt: '2027-01-01T00:00:00Z', latest: latestFixture() })
  )
  assert.equal(valid.checkedAt, '2027-01-01T00:00:00Z')
  assert.equal(valid.latest.version, '0.2.0')

  assert.equal(updateCheck.parseUpdateCache('{'), undefined)
  assert.equal(updateCheck.parseUpdateCache('[]'), undefined)
  assert.equal(updateCheck.parseUpdateCache(JSON.stringify({ latest: latestFixture() })), undefined)
  assert.equal(
    updateCheck.parseUpdateCache(JSON.stringify({ checkedAt: '2027-01-01T00:00:00Z', latest: {} })),
    undefined
  )
})

test('buildUpdateResult compares against the current version', () => {
  const latest = updateCheck.parseLatestJson(JSON.stringify(latestFixture()))
  const available = updateCheck.buildUpdateResult('0.1.0', latest, '2027-01-02T00:00:00Z', {
    sourceKind: 'official-pages'
  })
  assert.equal(available.status, 'update-available')
  assert.equal(available.currentVersion, '0.1.0')
  assert.equal(available.latest.version, '0.2.0')
  assert.equal(available.sourceKind, 'official-pages')

  assert.equal(updateCheck.buildUpdateResult('0.2.0', latest, '2027-01-02T00:00:00Z').status, 'up-to-date')
  assert.equal(updateCheck.buildUpdateResult('0.3.0', latest, '2027-01-02T00:00:00Z').status, 'up-to-date')
  const cached = updateCheck.buildUpdateResult('0.1.0', latest, '2027-01-01T00:00:00Z', { cached: true })
  assert.equal(cached.cached, true)
})

test('fetchLatestWithFallback tries mirrors before official sources', async () => {
  const candidates = storeConfig.registrySourceCandidates(['https://custom.example.test/reg'])
  const valid = latestFixture({ version: '0.2.0' })
  const seen = []
  const result = await updateCheck.fetchLatestWithFallback(candidates, async (url) => {
    seen.push(url)
    if (url === 'https://custom.example.test/reg/latest.json') {
      throw new Error('custom down')
    }
    if (url.startsWith('https://cdn.jsdelivr.net/')) {
      return JSON.stringify(valid)
    }
    throw new Error('unexpected url')
  })
  assert.equal(result.latest.version, '0.2.0')
  assert.equal(result.sourceKind, 'builtin-mirror')
  assert.equal(result.attempts.length, 2)
  assert.equal(result.attempts[0].ok, false)
  assert.match(result.attempts[0].error, /custom down/)
  assert.equal(result.attempts[1].ok, true)
  assert.equal(seen[0], 'https://custom.example.test/reg/latest.json')
  assert.ok(seen[1].startsWith('https://cdn.jsdelivr.net/'))
})

test('fetchLatestWithFallback skips invalid documents and reaches official raw fallback', async () => {
  const candidates = storeConfig.registrySourceCandidates(['https://custom.example.test/reg'])
  const result = await updateCheck.fetchLatestWithFallback(candidates, async (url) => {
    if (url === `${storeConfig.OFFICIAL_RAW_BASE}/latest.json`) {
      return JSON.stringify(latestFixture({ version: '0.3.0', tag: 'v0.3.0' }))
    }
    return '{"schemaVersion":1,"version":"broken"}'
  })
  assert.equal(result.sourceKind, 'official-raw')
  assert.equal(result.latest.version, '0.3.0')
  assert.equal(result.attempts.length, candidates.length)
  assert.ok(result.attempts.slice(0, -1).every((attempt) => !attempt.ok))
  assert.equal(result.attempts.at(-1).ok, true)
})

test('resolveUpdatePlan picks runtime when compatible and falls back to installer when required', () => {
  const withRuntime = updateCheck.parseLatestJson(
    JSON.stringify(
      latestFixture({
        version: '0.3.0',
        tag: 'v0.3.0',
        runtime: {
          url: 'https://github.com/example/BiliWorkshop/releases/download/v0.3.0/biliworkshop-runtime-0.3.0.zip',
          sha256: 'd'.repeat(64),
          size: 1_500_000,
          minBootstrapVersion: '0.2.0'
        }
      })
    )
  )
  assert.equal(updateCheck.resolveUpdatePlan(withRuntime, '0.2.0').mode, 'runtime')
  assert.equal(updateCheck.resolveUpdatePlan(withRuntime, '0.2.0').size, 1_500_000)
  assert.equal(updateCheck.resolveUpdatePlan(withRuntime, '0.1.0').mode, 'installer')

  const forcedInstaller = updateCheck.parseLatestJson(
    JSON.stringify({
      ...withRuntime,
      requiresInstaller: true
    })
  )
  assert.equal(updateCheck.resolveUpdatePlan(forcedInstaller, '0.2.0').mode, 'installer')

  const legacyDoc = updateCheck.parseLatestJson(JSON.stringify(latestFixture()))
  assert.equal(updateCheck.resolveUpdatePlan(legacyDoc, '0.2.0').mode, 'installer')
})

test('buildLatestJson supports optional runtime metadata and packageRuntimeBundle builds valid zip', () => {
  const doc = releaseLatest.buildLatestJson({
    version: '0.3.0',
    tag: 'v0.3.0',
    notes: '更新',
    downloadUrl: 'https://github.com/example/BiliWorkshop/releases/download/v0.3.0/setup.exe',
    sha256: 'a'.repeat(64),
    size: '2000000',
    publishedAt: '2027-01-01T08:00:00Z',
    runtimeUrl: 'https://github.com/example/BiliWorkshop/releases/download/v0.3.0/runtime.zip',
    runtimeSha256: 'E'.repeat(64),
    runtimeSize: '123456',
    minBootstrapVersion: '0.2.0'
  })
  assert.deepEqual(doc.runtime, {
    url: 'https://github.com/example/BiliWorkshop/releases/download/v0.3.0/runtime.zip',
    sha256: 'e'.repeat(64),
    size: 123456,
    minBootstrapVersion: '0.2.0'
  })
  assert.equal(updateCheck.parseLatestJson(JSON.stringify(doc)).runtime.size, 123456)

  const fakeRoot = path.join(tempDir, 'fake-repo')
  fs.mkdirSync(path.join(fakeRoot, 'packages', 'host', 'dist'), { recursive: true })
  fs.mkdirSync(path.join(fakeRoot, 'packages', 'preload', 'dist'), { recursive: true })
  fs.writeFileSync(path.join(fakeRoot, 'package.json'), JSON.stringify({ version: '0.3.0' }))
  fs.writeFileSync(path.join(fakeRoot, 'packages', 'host', 'dist', 'index.js'), 'host')
  fs.writeFileSync(path.join(fakeRoot, 'packages', 'host', 'dist', 'bootstrap.js'), 'boot')
  fs.writeFileSync(path.join(fakeRoot, 'packages', 'preload', 'dist', 'index.js'), 'preload')
  fs.writeFileSync(path.join(fakeRoot, 'packages', 'preload', 'dist', 'ui-runtime.js'), 'ui')
  const pkgResult = packageRuntime.packageRuntimeBundle({ rootDir: fakeRoot })
  assert.equal(pkgResult.version, '0.3.0')
  assert.equal(fs.existsSync(pkgResult.outFile), true)
  assert.equal(fs.existsSync(`${pkgResult.outFile}.sha256`), true)
})

test('fetchLatestWithFallback aggregates errors when every source fails', async () => {
  const candidates = storeConfig.registrySourceCandidates([])
  await assert.rejects(
    () =>
      updateCheck.fetchLatestWithFallback(candidates, async (url) => {
        throw new Error(`offline: ${url}`)
      }),
    /无法获取 latest\.json/
  )
})

test('buildLatestJson generates a valid latest.json document', () => {
  const doc = releaseLatest.buildLatestJson({
    version: '0.2.0',
    tag: 'v0.2.0',
    notes: '  ## 更新内容\r\n- 修复问题  ',
    downloadUrl:
      'https://github.com/example/BiliWorkshop/releases/download/v0.2.0/BiliWorkshop-Setup-0.2.0.exe',
    sha256: 'B'.repeat(64),
    size: '123456',
    publishedAt: '2027-01-01T08:00:00Z'
  })
  assert.deepEqual(doc, {
    schemaVersion: 1,
    version: '0.2.0',
    tag: 'v0.2.0',
    publishedAt: '2027-01-01T08:00:00.000Z',
    notes: '## 更新内容\r\n- 修复问题',
    downloadUrl:
      'https://github.com/example/BiliWorkshop/releases/download/v0.2.0/BiliWorkshop-Setup-0.2.0.exe',
    sha256: 'b'.repeat(64),
    size: 123456
  })
  // The generated document round-trips through the Host parser.
  assert.equal(updateCheck.parseLatestJson(JSON.stringify(doc)).version, '0.2.0')

  const longNotes = releaseLatest.buildLatestJson({
    version: '0.2.0',
    tag: 'v0.2.0',
    notes: 'x'.repeat(25000),
    downloadUrl: doc.downloadUrl,
    sha256: doc.sha256,
    size: 1,
    publishedAt: doc.publishedAt
  })
  assert.equal(longNotes.notes.length, 20000)
})

test('buildLatestJson rejects inconsistent or unsafe inputs', () => {
  const base = {
    version: '0.2.0',
    tag: 'v0.2.0',
    notes: '',
    downloadUrl: 'https://github.com/example/BiliWorkshop/releases/download/v0.2.0/setup.exe',
    sha256: 'a'.repeat(64),
    size: 10,
    publishedAt: '2027-01-01T08:00:00Z'
  }
  assert.throws(() => releaseLatest.buildLatestJson({ ...base, version: 'v0.2.0' }), /版本号非法/)
  assert.throws(() => releaseLatest.buildLatestJson({ ...base, tag: 'v0.3.0' }), /tag/)
  assert.throws(() => releaseLatest.buildLatestJson({ ...base, sha256: 'abc' }), /sha256/)
  assert.throws(() => releaseLatest.buildLatestJson({ ...base, size: 0 }), /size/)
  assert.throws(() => releaseLatest.buildLatestJson({ ...base, size: 1.2 }), /size/)
  assert.throws(
    () => releaseLatest.buildLatestJson({ ...base, downloadUrl: 'https://evil.example/setup.exe' }),
    /downloadUrl/
  )
  assert.throws(
    () => releaseLatest.buildLatestJson({ ...base, downloadUrl: 'http://github.com/a/b' }),
    /downloadUrl/
  )
  assert.throws(() => releaseLatest.buildLatestJson({ ...base, publishedAt: 'yesterday' }), /publishedAt/)
})

test('release-latest-json.mjs write CLI writes latest.json', () => {
  const notesFile = path.join(tempDir, 'notes.md')
  const outFile = path.join(tempDir, 'out', 'latest.json')
  fs.writeFileSync(notesFile, '## 更新内容\n- 测试', 'utf8')
  execFileSync(
    process.execPath,
    [
      path.join(repoRoot, 'scripts', 'release-latest-json.mjs'),
      'write',
      '--version',
      '0.2.0',
      '--tag',
      'v0.2.0',
      '--notes-file',
      notesFile,
      '--download-url',
      'https://github.com/example/BiliWorkshop/releases/download/v0.2.0/BiliWorkshop-Setup-0.2.0.exe',
      '--sha256',
      'c'.repeat(64),
      '--size',
      '2048',
      '--published-at',
      '2027-01-01T08:00:00Z',
      '--out',
      outFile
    ],
    { cwd: repoRoot, encoding: 'utf8' }
  )
  const doc = JSON.parse(fs.readFileSync(outFile, 'utf8'))
  assert.equal(doc.version, '0.2.0')
  assert.equal(doc.tag, 'v0.2.0')
  assert.equal(doc.notes, '## 更新内容\n- 测试')
  assert.equal(doc.size, 2048)
  assert.equal(doc.sha256, 'c'.repeat(64))
})

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value))
  }
}

test('manager ignore-version storage remembers one ignored version', () => {
  const storage = memoryStorage()
  assert.equal(managerUpdate.readIgnoredUpdateVersion(storage), null)
  managerUpdate.writeIgnoredUpdateVersion('0.2.0', storage)
  assert.equal(managerUpdate.readIgnoredUpdateVersion(storage), '0.2.0')
  managerUpdate.writeIgnoredUpdateVersion('0.3.0', storage)
  assert.equal(managerUpdate.readIgnoredUpdateVersion(storage), '0.3.0')

  const blank = memoryStorage({ [managerUpdate.UPDATE_IGNORED_KEY]: '   ' })
  assert.equal(managerUpdate.readIgnoredUpdateVersion(blank), null)

  const broken = {
    getItem() {
      throw new Error('denied')
    },
    setItem() {
      throw new Error('denied')
    }
  }
  assert.equal(managerUpdate.readIgnoredUpdateVersion(broken), null)
  assert.doesNotThrow(() => managerUpdate.writeIgnoredUpdateVersion('0.2.0', broken))
  assert.equal(managerUpdate.readIgnoredUpdateVersion(null), null)
})

test('shouldPromptUpdate hides ignored versions until a newer one appears', () => {
  const latest = updateCheck.parseLatestJson(JSON.stringify(latestFixture()))
  assert.equal(managerUpdate.shouldPromptUpdate(latest, null), true)
  assert.equal(managerUpdate.shouldPromptUpdate(latest, '0.2.0'), false)
  assert.equal(managerUpdate.shouldPromptUpdate(latest, '0.1.0'), true)

  const newer = updateCheck.parseLatestJson(
    JSON.stringify(latestFixture({ version: '0.3.0', tag: 'v0.3.0' }))
  )
  assert.equal(managerUpdate.shouldPromptUpdate(newer, '0.2.0'), true)

  assert.equal(managerUpdate.shouldPromptUpdate(null, null), false)
  assert.equal(managerUpdate.shouldPromptUpdate(undefined, null), false)
})

test('describeUpdateState drives the About tab status text', () => {
  const latest = updateCheck.parseLatestJson(JSON.stringify(latestFixture()))
  assert.deepEqual(managerUpdate.describeUpdateState(null, true, false), {
    tone: 'info',
    text: '正在检查更新…',
    canView: false
  })
  assert.equal(managerUpdate.describeUpdateState(null, false, false), null)

  const available = managerUpdate.describeUpdateState(
    { status: 'update-available', latest },
    false,
    false
  )
  assert.equal(available.tone, 'warning')
  assert.match(available.text, /发现新版本 v0\.2\.0/)
  assert.equal(available.canView, true)

  const upToDate = managerUpdate.describeUpdateState({ status: 'up-to-date', latest: null }, false, false)
  assert.equal(upToDate.tone, 'success')
  assert.equal(upToDate.canView, false)

  const silentError = { status: 'error', latest: null, error: 'network down' }
  assert.equal(managerUpdate.describeUpdateState(silentError, false, false), null)
  const manualError = managerUpdate.describeUpdateState(silentError, false, true)
  assert.equal(manualError.tone, 'error')
  assert.match(manualError.text, /network down/)

  assert.equal(managerUpdate.updateLatestOrNull({ status: 'update-available', latest }).version, '0.2.0')
  assert.equal(managerUpdate.updateLatestOrNull({ status: 'up-to-date', latest: null }), null)
  assert.equal(managerUpdate.updateLatestOrNull(null), null)

  assert.deepEqual(managerUpdate.updateErrorResult('0.1.0', 'network down'), {
    status: 'error',
    currentVersion: '0.1.0',
    checkedAt: null,
    latest: null,
    error: 'network down'
  })

  const pendingState = managerUpdate.describeUpdateState(null, false, false, '0.3.0')
  assert.equal(pendingState.tone, 'success')
  assert.match(pendingState.text, /v0\.3\.0 已就绪/)
  assert.equal(pendingState.canView, true)

  assert.equal(
    managerUpdate.effectiveUpdateMode({
      status: 'update-available',
      currentVersion: '0.2.0',
      checkedAt: null,
      latest: { ...latest, runtime: { url: 'https://github.com/a/b.zip', sha256: 'a'.repeat(64), size: 512 } }
    }),
    'runtime'
  )
  assert.equal(managerUpdate.formatProgressBytes(1024, 2048), '1 KB / 2 KB')
})

test('update formatting helpers normalize notes, dates, and sizes', () => {
  assert.equal(managerUpdate.normalizeUpdateNotes('  a\r\nb\rc  '), 'a\nb\nc')
  assert.equal(managerUpdate.normalizeUpdateNotes(null), '')

  // Local-time formatting: a local noon always renders as the same calendar day.
  const localNoon = new Date(2027, 0, 1, 12, 0, 0).toISOString()
  assert.equal(managerFormat.formatDate(localNoon), '2027-01-01')
  assert.equal(managerFormat.formatDate('invalid'), '')
  assert.equal(managerFormat.formatDate(null), '')

  assert.equal(managerUpdate.formatUpdateSize(85_412_345), '81.5 MB')
  assert.equal(managerUpdate.formatUpdateSize(2048), '2 KB')
  assert.equal(managerUpdate.formatUpdateSize(512), '512 B')
  assert.equal(managerUpdate.formatUpdateSize(0), '')
  assert.equal(managerUpdate.formatUpdateSize(undefined), '')
})

test('store config strips any registry file suffix from custom mirrors', () => {
  assert.equal(
    storeConfig.normalizeMirrorBase('https://mirror.example/reg/registry.json'),
    'https://mirror.example/reg'
  )
  assert.equal(
    storeConfig.normalizeMirrorBase('https://mirror.example/reg/latest.json'),
    'https://mirror.example/reg'
  )
})

test('check:versions passes for the unified release version', () => {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  const script = path.join(repoRoot, 'scripts', 'check-versions.mjs')
  const output = execFileSync(process.execPath, [script], { cwd: repoRoot, encoding: 'utf8' })
  assert.match(output, new RegExp(`OK \\(${rootPkg.version.replace(/\./g, '\\.')}\\)`))

  const tagged = execFileSync(process.execPath, [script, '--tag', `v${rootPkg.version}`], {
    cwd: repoRoot,
    encoding: 'utf8'
  })
  assert.match(tagged, /OK/)
  assert.throws(
    () => execFileSync(process.execPath, [script, '--tag', 'v9.9.9'], { cwd: repoRoot, stdio: 'pipe' }),
    /Command failed/
  )
})
