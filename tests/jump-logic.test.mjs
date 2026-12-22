import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function bundleModule(entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    logLevel: 'silent'
  })
  const code = result.outputFiles[0].text
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
}

const catalog = await bundleModule(path.join(repoRoot, 'plugins', 'jump', 'src', 'catalog.ts'))
const rendererSource = fs.readFileSync(
  path.join(repoRoot, 'plugins', 'jump', 'src', 'renderer.ts'),
  'utf8'
)

function withWindowBili(mock, run) {
  const previous = globalThis.window
  globalThis.window = { bili: mock }
  return Promise.resolve()
    .then(run)
    .finally(() => {
      if (previous === undefined) delete globalThis.window
      else globalThis.window = previous
    })
}

test('aigc category maps to whole-video labels and stays consistent with manifest', () => {
  const aigc = catalog.CATEGORY_MAP.aigc
  assert.ok(aigc, 'CATEGORY_MAP must include the aigc category')
  assert.equal(aigc.label, 'AIGC 生成内容')
  assert.equal(aigc.group, 'aigc')
  assert.equal(aigc.fullOnly, true)
  assert.deepEqual(aigc.support, ['full'])
  assert.equal(catalog.categoryAction('aigc'), 'full')
  assert.equal(catalog.categoryAction('aigc_voiceover'), 'full')
  assert.equal(catalog.categoryAction('aigc_overall'), 'full')

  const baseConfig = catalog.normalizeConfig({})
  assert.equal(catalog.modeFor(baseConfig, 'aigc'), 'mark')
  assert.equal(catalog.modeFor(baseConfig, 'aigc_video'), 'mark')
  assert.notEqual(catalog.modeFor(baseConfig, 'aigc'), 'manual')

  const disabled = catalog.normalizeConfig({ categoryModes: { aigc: 'disabled' } })
  assert.equal(catalog.modeFor(disabled, 'aigc'), 'disabled')
  assert.equal(catalog.modeFor(disabled, 'aigc_voiceover'), 'disabled')
  assert.equal(catalog.modeFor(disabled, 'aigc_overall'), 'disabled')

  // Prototype keys must not resolve to categories/modes.
  assert.equal(catalog.categoryAction('constructor'), 'skip')
  assert.equal(catalog.categoryAction('__proto__'), 'skip')
  assert.equal(catalog.modeFor(baseConfig, 'constructor'), 'manual')

  const manifest = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'plugins', 'jump', 'manifest.json'), 'utf8')
  )
  const groups = manifest.settings.groups
  const categoriesGroup = groups.find((group) => group.id === 'categories')
  const fields = categoriesGroup.sections.flatMap((section) => section.fields || [])
  const modeField = fields.find((field) => field.key === 'categoryModes')
  assert.ok(modeField, 'manifest categoryModes field is missing')
  const modeKeys = new Set(
    modeField.items
      .map((item) => item.key)
      .concat(Object.keys(modeField.default || {}))
  )
  assert.ok(modeKeys.has('aigc'))
  for (const key of modeKeys) {
    assert.ok(catalog.CATEGORY_MAP[key], `manifest category mode ${key} must exist in catalog`)
  }

  const rulesGroup = groups.find((group) => group.id === 'rules')
  const rulesFields = rulesGroup.sections.flatMap((section) => section.fields || [])
  const regexField = rulesFields.find((field) => field.key === 'regexRules')
  const categoryColumn = regexField.columns.find((column) => column.key === 'category')
  const values = categoryColumn.options.map((option) => option.value)
  assert.ok(values.includes('aigc'), 'regex rule category options must include aigc')
  for (const value of values) {
    assert.ok(catalog.CATEGORY_MAP[value], `regex category option ${value} must exist in catalog`)
  }
})

test('regex rules only match title/desc (bounded) and produce labels, never skip segments', () => {
  const config = catalog.normalizeConfig({
    regexRules: [
      { enabled: true, pattern: 'AI生成', category: 'aigc', flags: 'i' },
      { enabled: true, pattern: '恰饭', category: 'sponsor', flags: 'i' },
      { enabled: true, pattern: '忽略', category: 'nope' },
      { enabled: true, pattern: '' },
      null
    ]
  })
  assert.equal(config.regexRules.length, 3)
  assert.equal(
    config.regexRules.find((rule) => rule.pattern === '忽略').category,
    'sponsor'
  )

  const result = catalog.matchRegexRules(config.regexRules, {
    title: '这是一期AI生成的测评',
    desc: '感谢恰饭赞助'
  })
  assert.deepEqual(Object.keys(result).sort(), ['hits', 'labels'])
  assert.ok(result.labels.includes('AIGC 生成内容'))
  assert.ok(result.labels.includes('赞助广告'))
  assert.equal(result.hits.length, 2)
  assert.ok(result.hits.some((hit) => hit.includes('AI生成') && hit.includes('AIGC 生成内容')))
  assert.equal('segments' in result, false)

  // Fields beyond maxFieldLength must not be scanned.
  const longTitle = 'a'.repeat(2050) + 'AI生成'
  const truncated = catalog.matchRegexRules(config.regexRules, { title: longTitle }, 2000)
  assert.equal(truncated.labels.includes('AIGC 生成内容'), false)

  // Unrelated text is not accepted by the API at all.
  const unrelated = catalog.matchRegexRules(config.regexRules, {
    title: '普通标题',
    desc: '普通简介'
  })
  assert.deepEqual(unrelated, { hits: [], labels: [] })

  // Source contract: no DOM body scan and no regex skip segments.
  assert.equal(rendererSource.includes('document.body?.textContent'), false)
  assert.equal(rendererSource.includes('regexSegments'), false)
  assert.equal(rendererSource.includes("document.querySelector('video')"), false)
  assert.ok(rendererSource.includes('matchRegexRules'))
})

test('normalizeConfig preserves minDuration 0 and drops invalid rule entries', () => {
  const config = catalog.normalizeConfig({
    minDuration: 0,
    uploaderRules: [{ uid: '123', seconds: 5, enabled: true }, null, { uid: '', seconds: 4 }],
    regexRules: [null, { pattern: '' }, { pattern: 'abc', category: 'aigc', flags: 'i' }]
  })
  assert.equal(config.minDuration, 0)
  assert.equal(config.uploaderRules.length, 1)
  assert.equal(config.regexRules.length, 1)
  assert.equal(config.regexRules[0].category, 'aigc')
})

test('skip sequence retries when off-target and cancels immediately on token loss', async () => {
  const calls = []
  const seeks = []
  const times = [99, 50]
  const completed = await catalog.runSkipSequence({
    target: 50,
    isActive: () => true,
    seek: async (target) => {
      seeks.push(target)
    },
    getCurrentTime: async () => (times.length > 0 ? times.shift() : 50),
    delay: async () => {},
    onBeforeSeek: () => calls.push('before'),
    onCompleted: () => calls.push('done'),
    onFailed: () => calls.push('failed'),
    retryDelays: [0, 0],
    tolerance: 2
  })
  assert.equal(completed, 'completed')
  assert.deepEqual(seeks, [50, 50])
  assert.deepEqual(calls, ['before', 'before', 'done'])

  let active = true
  const cancelSeeks = []
  let completedAfterCancel = false
  let failedAfterCancel = false
  const cancelled = await catalog.runSkipSequence({
    target: 30,
    isActive: () => active,
    seek: async (target) => {
      cancelSeeks.push(target)
    },
    getCurrentTime: async () => 30,
    delay: async () => {
      active = false
    },
    onCompleted: () => {
      completedAfterCancel = true
    },
    onFailed: () => {
      failedAfterCancel = true
    },
    retryDelays: [100],
    tolerance: 2
  })
  assert.equal(cancelled, 'cancelled')
  assert.deepEqual(cancelSeeks, [30])
  assert.equal(completedAfterCancel, false)
  assert.equal(failedAfterCancel, false)

  let activeOnError = true
  let failedOnError = false
  const errored = await catalog.runSkipSequence({
    target: 10,
    isActive: () => activeOnError,
    seek: async () => {
      activeOnError = false
      throw new Error('video switched')
    },
    getCurrentTime: async () => 10,
    delay: async () => {},
    onFailed: () => {
      failedOnError = true
    }
  })
  assert.equal(errored, 'cancelled')
  assert.equal(failedOnError, false)
})

test('serial task queue runs tasks in order and reset drops pending work', async () => {
  const queue = catalog.createSerialTaskQueue()
  const order = []
  let release
  const first = queue.enqueue(async () => {
    order.push('a-start')
    await new Promise((resolve) => {
      release = resolve
    })
    order.push('a-end')
  })
  const second = queue.enqueue(async () => {
    order.push('second')
  })
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(order, ['a-start'])
  release()
  await first
  await second
  assert.deepEqual(order, ['a-start', 'a-end', 'second'])

  const resetQueue = catalog.createSerialTaskQueue()
  let ran = false
  const pending = resetQueue.enqueue(async () => {
    ran = true
  })
  resetQueue.reset()
  await pending
  assert.equal(ran, false)
})

test('reset-stats runtime sync updates live config from storage without stale resurrection', async () => {
  const store = new Map()
  const mock = {
    storage: {
      async get(key) {
        return store.has(key) ? JSON.parse(JSON.stringify(store.get(key))) : undefined
      },
      async set(key, value) {
        store.set(key, JSON.parse(JSON.stringify(value)))
        return true
      }
    }
  }
  await withWindowBili(mock, async () => {
    const indexConfig = catalog.normalizeConfig({
      contributionSkipped: 5,
      contributionSavedSeconds: 12.5
    })
    catalog.resetRuntimeStats(indexConfig)
    assert.equal(indexConfig.contributionSkipped, 0)
    assert.equal(indexConfig.contributionSavedSeconds, 0)
    await catalog.saveConfig(indexConfig)

    const stored = await catalog.readRuntimeStorage()
    assert.equal(stored.contributionSkipped, 0)
    assert.equal(stored.contributionSavedSeconds, 0)

    // Simulate an active player session holding stale in-memory counters.
    const playerConfig = catalog.normalizeConfig({
      contributionSkipped: 7,
      contributionSavedSeconds: 30
    })
    const changed = catalog.applyRuntimeSnapshot(playerConfig, stored)
    assert.equal(changed, true)
    assert.equal(playerConfig.contributionSkipped, 0)
    assert.equal(playerConfig.contributionSavedSeconds, 0)
    assert.equal(catalog.applyRuntimeSnapshot(playerConfig, stored), false)

    // The next skip increments from the reset baseline, not the stale value.
    playerConfig.contributionSkipped += 1
    await catalog.saveConfig(playerConfig)
    const saved = await catalog.readRuntimeStorage()
    assert.equal(saved.contributionSkipped, 1)
    assert.equal(saved.contributionSavedSeconds, 0)
  })
})

test('renderer wires player API, skip guard and reset-stats broadcast', () => {
  for (const token of [
    'bili.player.getRate()',
    'bili.player.setRate(',
    'bili.player.getMuted()',
    'bili.player.setMuted(',
    'consumeInternalSeek()',
    'config.autoSkip',
    'resetRuntimeStats(getConfig())',
    'bili.settings?.update?.({})',
    'createSerialTaskQueue()',
    'runSkipSequence(',
    'queueEpoch'
  ]) {
    assert.ok(rendererSource.includes(token), `renderer.ts must contain ${token}`)
  }
  assert.equal(rendererSource.includes("document.querySelector('video')"), false)
  assert.match(
    rendererSource,
    /if \(action === 'mute'\) \{[\s\S]{0,400}config\.autoSkip/
  )
  assert.match(
    rendererSource,
    /if \(!internal && !config\.skipOnSeek\) \{[\s\S]{0,200}manualSkipKeys\.add\(key\)/
  )
})

test('speed-up completion only counts a contribution when playback passed the segment end', () => {
  const start = rendererSource.indexOf('if (speedKey && data.duration > 0)')
  assert.ok(start > 0, 'handleTime must keep the speed-up completion block')
  const end = rendererSource.indexOf('for (const seg of active', start)
  assert.ok(end > start, 'speed-up completion block must stay ahead of the active segment loop')
  const block = rendererSource.slice(start, end)

  // Regression: a backwards playhead jump must not run the completion path.
  assert.equal(block.includes('|| time < speedSeg.start - 1'), false)
  const branchStart = block.indexOf('time < speedSeg.start - 1')
  assert.ok(branchStart > 0, 'backwards playhead branch must exist')
  const backBranch = block.slice(branchStart)
  assert.equal(backBranch.includes('contributionSkipped'), false)
  assert.equal(backBranch.includes('skipped.add'), false)
  assert.equal(backBranch.includes('stopSpeedUp()'), true)
})
