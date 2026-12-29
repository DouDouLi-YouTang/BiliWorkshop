import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cliPath = path.join(repoRoot, 'packages', 'cli', 'dist', 'index.js')

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function runValidate(pluginDir) {
  return spawnSync(process.execPath, [cliPath, 'validate', pluginDir], {
    cwd: repoRoot,
    encoding: 'utf8'
  })
}

test('plugins/jump manifest matches the expected v0.4.0 GPL plugin metadata', () => {
  assert.ok(fs.existsSync(cliPath), 'packages/cli/dist/index.js is missing; build the CLI first')
  const manifest = readJson(path.join(repoRoot, 'plugins', 'jump', 'manifest.json'))
  assert.equal(manifest.id, 'biliworkshop.jump')
  assert.equal(manifest.version, '0.4.0')
  assert.equal(manifest.license, 'GPL-3.0-only')
  assert.equal(manifest.entry, 'renderer.js')
  assert.equal(manifest.permissions?.antd, true)
  assert.ok(Array.isArray(manifest.pages) && manifest.pages.length > 0)

  const pkg = readJson(path.join(repoRoot, 'plugins', 'jump', 'package.json'))
  assert.equal(pkg.private, true)
  assert.equal(pkg.license, 'GPL-3.0-only')
  assert.equal(pkg.repository?.url, 'git+https://github.com/DouDouLi-YouTang/BiliWorkshop.git')
  assert.equal(pkg.repository?.directory, 'plugins/jump')
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes('manifest.json') && pkg.files.includes('renderer.js'))
  assert.ok(pkg.keywords.includes('biliworkshop-plugin'))
  assert.equal(pkg.scripts?.build, 'node ../../packages/cli/dist/index.js build .')
  assert.equal(
    pkg.scripts?.pack,
    'node ../../packages/cli/dist/index.js pack . --out ../../build/plugins'
  )

  const result = runValidate(path.join(repoRoot, 'plugins', 'jump'))
  assert.equal(result.status, 0, result.stderr || result.stdout)
  assert.match(result.stdout, /OK biliworkshop\.jump v0\.4\.0/)
})

test('plugins/hello manifest validates as an MIT example plugin', () => {
  assert.ok(fs.existsSync(cliPath), 'packages/cli/dist/index.js is missing; build the CLI first')
  const manifest = readJson(path.join(repoRoot, 'plugins', 'hello', 'manifest.json'))
  assert.equal(manifest.id, 'biliworkshop.hello')
  assert.equal(manifest.license, 'MIT')
  assert.equal(manifest.entry, 'renderer.js')
  assert.ok(Array.isArray(manifest.pages) && manifest.pages.length > 0)

  const result = runValidate(path.join(repoRoot, 'plugins', 'hello'))
  assert.equal(result.status, 0, result.stderr || result.stdout)
  assert.match(result.stdout, /OK biliworkshop\.hello v/)
})

test('plugins/jump source exists so renderer.js can be reproduced', () => {
  const srcDir = path.join(repoRoot, 'plugins', 'jump', 'src')
  assert.ok(fs.existsSync(path.join(srcDir, 'renderer.ts')), 'plugins/jump/src/renderer.ts is missing')
  assert.ok(fs.existsSync(path.join(repoRoot, 'plugins', 'jump', 'LICENSE')), 'plugins/jump/LICENSE is missing')
  assert.ok(fs.existsSync(path.join(repoRoot, 'plugins', 'jump', 'THIRD_PARTY_NOTICES.md')))
})

test('plugins/hello has source so renderer.js can be reproduced', () => {
  assert.ok(fs.existsSync(path.join(repoRoot, 'plugins', 'hello', 'src', 'renderer.ts')))
})
