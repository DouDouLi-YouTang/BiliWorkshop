import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cliPath = path.join(repoRoot, 'packages', 'cli', 'dist', 'index.js')
const cleanupDirs = []

after(() => {
  for (const dir of cleanupDirs) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function assertCliBuilt() {
  assert.ok(
    fs.existsSync(cliPath),
    'packages/cli/dist/index.js is missing; run `npm run build -w @biliworkshop/cli` before tests'
  )
}

function runCli(args, cwd = repoRoot) {
  return spawnSync(process.execPath, [cliPath, ...args], { cwd, encoding: 'utf8' })
}

function makeTempPlugin(manifest, source = "window.bili?.host.log('ok')\n") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'biliworkshop-cli-security-'))
  cleanupDirs.push(dir)
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  fs.writeFileSync(path.join(dir, 'src', 'renderer.ts'), source, 'utf8')
  return dir
}

function manifest(id, overrides = {}) {
  return {
    id,
    name: 'Security Test Plugin',
    version: '0.1.0',
    license: 'MIT',
    entry: 'renderer.js',
    pages: ['index.html'],
    permissions: { dom: true },
    ...overrides
  }
}

test('CLI validate/build/pack reject traversal and reserved plugin IDs', () => {
  assertCliBuilt()
  const invalidIds = [
    '..',
    '.',
    '...',
    'foo.',
    'foo ',
    ' foo',
    'con',
    'CON.plugin',
    'com1',
    'lpt9.plugin',
    'a/b',
    'a\\b',
    'C:plugin',
    '__proto__',
    'constructor.plugin',
    'a..b'
  ]
  for (const id of invalidIds) {
    const dir = makeTempPlugin(manifest(id))
    const validate = runCli(['validate', dir])
    assert.notEqual(validate.status, 0, `validate must reject id ${id}`)
    assert.match(validate.stderr + validate.stdout, /manifest\.id 缺失或非法/)
  }

  for (const command of ['build', 'validate', 'pack']) {
    const dir = makeTempPlugin(manifest('..'))
    const result = runCli([command, dir])
    assert.notEqual(result.status, 0, `${command} must reject id ..`)
    assert.match(result.stderr + result.stdout, /manifest\.id 缺失或非法/)
  }

  const valid = makeTempPlugin(manifest('test.valid-id_1'))
  const built = runCli(['build', valid])
  assert.equal(built.status, 0, built.stderr || built.stdout)
  const validated = runCli(['validate', valid])
  assert.equal(validated.status, 0, validated.stderr || validated.stdout)
  assert.match(validated.stdout, /OK test\.valid-id_1 v0\.1\.0/)
})

test('CLI validate/build/pack reject unsafe manifest.entry values', () => {
  assertCliBuilt()
  const unsafeEntries = [
    '../evil.js',
    '../../evil.js',
    '/tmp/evil.js',
    'C:/evil.js',
    'C:\\evil.js',
    '\\\\server\\share\\evil.js',
    'renderer.js:ads',
    'renderer.txt',
    './renderer.js',
    'a/../renderer.js'
  ]
  for (const entry of unsafeEntries) {
    const dir = makeTempPlugin(manifest('test.badentry', { entry }))
    const validate = runCli(['validate', dir])
    assert.notEqual(validate.status, 0, `validate must reject entry ${entry}`)
    assert.match(validate.stderr + validate.stdout, /manifest\.entry 非法或越界/)
  }

  for (const command of ['build', 'validate', 'pack']) {
    const dir = makeTempPlugin(manifest('test.traverse', { entry: '../outside.js' }))
    const outside = path.join(dir, '..', 'outside.js')
    const result = runCli([command, dir])
    assert.notEqual(result.status, 0, `${command} must reject entry traversal`)
    assert.match(result.stderr + result.stdout, /manifest\.entry 非法或越界/)
    assert.equal(fs.existsSync(outside), false)
  }

  // Nested entry paths remain supported and are packed with their directory structure.
  const nested = makeTempPlugin(
    manifest('test.nested-entry', { entry: 'dist/renderer.js', styles: 'assets/theme.css' })
  )
  fs.mkdirSync(path.join(nested, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(nested, 'assets', 'theme.css'), 'body{}\n', 'utf8')
  const built = runCli(['build', nested])
  assert.equal(built.status, 0, built.stderr || built.stdout)
  assert.equal(fs.existsSync(path.join(nested, 'dist', 'renderer.js')), true)
  const packed = runCli(['pack', nested])
  assert.equal(packed.status, 0, packed.stderr || packed.stdout)
  const entries = new AdmZip(path.join(nested, 'dist', 'test.nested-entry-0.1.0.zip'))
    .getEntries()
    .map((entry) => entry.entryName.replace(/\\/g, '/'))
  assert.ok(entries.includes('dist/renderer.js'), entries.join(', '))
  assert.ok(entries.includes('assets/theme.css'), entries.join(', '))
})

test('CLI validate/pack reject unsafe manifest.styles and keep outside files out of the zip', () => {
  assertCliBuilt()
  for (const styles of ['../secret.css', '/etc/passwd', 'C:/secret.css', 'assets/../../secret.css', 'style.css:ads']) {
    const dir = makeTempPlugin(manifest('test.badstyles', { styles }))
    const validate = runCli(['validate', dir])
    assert.notEqual(validate.status, 0, `validate must reject styles ${styles}`)
    assert.match(validate.stderr + validate.stdout, /manifest\.styles 非法或越界/)
  }

  const dir = makeTempPlugin(manifest('test.pack-isolation', { styles: '../outside.css' }))
  const outsideCss = path.join(path.dirname(dir), 'outside.css')
  fs.writeFileSync(outsideCss, 'secret{}\n', 'utf8')
  const built = runCli(['build', dir])
  assert.notEqual(built.status, 0, 'build must also validate manifest.styles')
  assert.match(built.stderr + built.stdout, /manifest\.styles 非法或越界/)
  const packed = runCli(['pack', dir])
  assert.notEqual(packed.status, 0, 'pack must reject traversal styles')
  assert.match(packed.stderr + packed.stdout, /manifest\.styles 非法或越界/)
  assert.equal(fs.existsSync(outsideCss), true)
  assert.equal(fs.existsSync(path.join(dir, 'dist', 'test.pack-isolation-0.1.0.zip')), false)
})

test('CLI pack preserves nested assets paths and excludes folder traversal content', () => {
  assertCliBuilt()
  const dir = makeTempPlugin(manifest('test.nested-assets'))
  const built = runCli(['build', dir])
  assert.equal(built.status, 0, built.stderr || built.stdout)
  fs.mkdirSync(path.join(dir, 'assets', 'icons'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'assets', 'icons', 'icon.svg'), '<svg/>', 'utf8')
  fs.writeFileSync(path.join(dir, 'assets', 'top.txt'), 'top', 'utf8')
  const packed = runCli(['pack', dir])
  assert.equal(packed.status, 0, packed.stderr || packed.stdout)
  const entries = new AdmZip(path.join(dir, 'dist', 'test.nested-assets-0.1.0.zip'))
    .getEntries()
    .map((entry) => entry.entryName.replace(/\\/g, '/'))
  assert.ok(entries.includes('assets/icons/icon.svg'), entries.join(', '))
  assert.ok(entries.includes('assets/top.txt'), entries.join(', '))
  assert.ok(!entries.some((entry) => entry.includes('..')), entries.join(', '))
})
