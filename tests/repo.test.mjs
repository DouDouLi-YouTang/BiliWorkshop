import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('workspace packages declare MIT and the Jump plugin declares GPL-3.0-only', () => {
  for (const rel of [
    'packages/cli/package.json',
    'packages/host/package.json',
    'packages/preload/package.json',
    'packages/sdk/package.json',
    'packages/ui-runtime/package.json',
    'packages/manager/package.json',
    'apps/installer/package.json'
  ]) {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, rel), 'utf8'))
    assert.equal(pkg.license, 'MIT', `${rel} must declare license MIT`)
  }
  const rootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  assert.equal(rootPkg.license, 'MIT')
  const jumpPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'plugins/jump/package.json'), 'utf8'))
  assert.equal(jumpPkg.license, 'GPL-3.0-only')
})

test('package-lock.json uses the official npm registry', () => {
  const lockText = fs.readFileSync(path.join(repoRoot, 'package-lock.json'), 'utf8')
  const lock = JSON.parse(lockText)
  assert.ok(lock.packages && lock.packages['plugins/jump'], 'lockfile must include the plugins/jump workspace')
  assert.ok(!lockText.includes('registry.npmmirror.com'), 'lockfile must not depend on npmmirror URLs')
})

test('root THIRD_PARTY_NOTICES.md is up to date', () => {
  const result = spawnSync(process.execPath, [path.join(repoRoot, 'scripts', 'generate-notices.mjs'), '--check'], {
    cwd: repoRoot,
    encoding: 'utf8'
  })
  assert.equal(result.status, 0, result.stderr || result.stdout)
})
