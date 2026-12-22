import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test, { after, before } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build as esbuild } from 'esbuild'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'biliworkshop-manager-settings-test-'))

let settings
let installDiff

function cleanupPollution() {
  delete Object.prototype.pollutedManager
  delete Object.prototype.polluted
}

after(() => {
  cleanupPollution()
  fs.rmSync(tempDir, { recursive: true, force: true })
})

before(async () => {
  const settingsOutfile = path.join(tempDir, 'settings.mjs')
  const installDiffOutfile = path.join(tempDir, 'install-diff.mjs')
  await Promise.all([
    esbuild({
      absWorkingDir: repoRoot,
      entryPoints: [path.join(repoRoot, 'packages/manager/src/lib/settings.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node16',
      outfile: settingsOutfile
    }),
    esbuild({
      absWorkingDir: repoRoot,
      entryPoints: [path.join(repoRoot, 'packages/manager/src/lib/install-diff.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node16',
      outfile: installDiffOutfile
    })
  ])
  settings = await import(pathToFileURL(settingsOutfile).href)
  installDiff = await import(pathToFileURL(installDiffOutfile).href)
})

test('manager getSettingValue/setSettingValue keep normal nested settings working', () => {
  const values = { hotkeys: { toggle: true }, webdav: { url: 'https://example.com' } }
  assert.equal(settings.getSettingValue(values, 'hotkeys.toggle'), true)
  assert.equal(settings.getSettingValue(values, 'webdav.url'), 'https://example.com')
  assert.equal(settings.getSettingValue(values, 'missing.key'), undefined)
  assert.equal(settings.getSettingValue(values, 'hotkeys.toString'), undefined)

  const next = settings.setSettingValue(values, 'hotkeys.toggle', false)
  assert.equal(next.hotkeys.toggle, false)
  assert.equal(values.hotkeys.toggle, true, 'original values must not be mutated')
  assert.equal(next.webdav.url, 'https://example.com')

  const created = settings.setSettingValue({}, 'webdav.url', 'https://new.example.com')
  assert.equal(created.webdav.url, 'https://new.example.com')
  assert.equal(settings.settingRootKey('hotkeys.toggle'), 'hotkeys')
  assert.equal(settings.settingRootKey('webdav.url'), 'webdav')
})

test('manager settings helpers reject dangerous path segments without prototype pollution', () => {
  cleanupPollution()
  const values = { hotkeys: { toggle: true } }
  assert.equal(settings.getSettingValue(values, '__proto__.pollutedManager'), undefined)
  assert.equal(settings.getSettingValue(values, 'constructor.prototype.pollutedManager'), undefined)
  assert.equal(settings.getSettingValue(values, 'hotkeys.__proto__.pollutedManager'), undefined)
  assert.equal(settings.settingRootKey('__proto__.x'), '')
  assert.equal(settings.settingRootKey('constructor.prototype.x'), '')

  for (const badPath of [
    '__proto__.pollutedManager',
    'prototype.pollutedManager',
    'constructor.prototype.pollutedManager',
    'hotkeys.__proto__.pollutedManager',
    'hotkeys.constructor.prototype.pollutedManager'
  ]) {
    const next = settings.setSettingValue(values, badPath, 1)
    assert.deepEqual(next, { hotkeys: { toggle: true } })
  }
  assert.equal(Object.prototype.pollutedManager, undefined)

  const withOwnProto = JSON.parse('{"__proto__":{"pollutedManager":true},"hotkeys":{"toggle":true}}')
  assert.equal(settings.getSettingValue(withOwnProto, '__proto__.pollutedManager'), undefined)
  assert.equal(settings.getSettingValue(withOwnProto, 'hotkeys.toggle'), true)
  const next = settings.setSettingValue(withOwnProto, '__proto__.pollutedManager', 2)
  assert.equal(Object.prototype.pollutedManager, undefined)
  assert.equal(next.hotkeys.toggle, true)
  cleanupPollution()
})

test('manager install diff distinguishes added, updated, and unchanged plugins', () => {
  const beforePlugins = [
    { id: 'kept', name: '保持', version: '1.0.0', rev: 'rev-a' },
    { id: 'upgraded', name: '升级', version: '1.0.0', rev: 'rev-a' },
    { id: 'revved', name: '修订', version: '1.0.0', rev: 'rev-a' }
  ]
  const before = installDiff.snapshotInstalledPlugins(beforePlugins)

  const diff = installDiff.diffInstalledPlugins(before, [
    { id: 'kept', name: '保持', version: '1.0.0', rev: 'rev-a' },
    { id: 'upgraded', name: '升级', version: '1.1.0', rev: 'rev-b' },
    { id: 'revved', name: '修订', version: '1.0.0', rev: 'rev-b' },
    { id: 'fresh', name: '新增', version: '2.0.0', rev: 'rev-c' }
  ])
  assert.deepEqual(diff.added.map((item) => item.id), ['fresh'])
  assert.deepEqual(diff.updated.map((item) => item.id), ['upgraded', 'revved'])
  assert.equal(diff.added[0].version, '2.0.0')
  assert.equal(diff.updated[0].version, '1.1.0')

  // A cancelled install returns the same list: nothing was added or updated.
  const cancelled = installDiff.diffInstalledPlugins(before, beforePlugins)
  assert.deepEqual(cancelled.added, [])
  assert.deepEqual(cancelled.updated, [])
})
