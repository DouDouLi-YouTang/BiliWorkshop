import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test, { after, before } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build as esbuild } from 'esbuild'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'biliworkshop-installer-gating-test-'))

let gating

after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

before(async () => {
  const outfile = path.join(tempDir, 'gating.mjs')
  await esbuild({
    absWorkingDir: repoRoot,
    entryPoints: [path.join(repoRoot, 'apps/installer/src/lib/gating.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node16',
    outfile
  })
  gating = await import(pathToFileURL(outfile).href)
})

test('installer restore is only allowed for patched status', () => {
  assert.equal(gating.canRestoreStatus('patched'), true)
  for (const status of ['unknown', 'needs-repair', 'not-installed', 'running', '', undefined, null]) {
    assert.equal(gating.canRestoreStatus(status), false, `expected ${String(status)} to be rejected`)
  }
})

test('runtime refresh is offered only for patched clients with an outdated runtime record', () => {
  const patched = (runtimeVersion, embeddedVersion = '0.1.0') => ({
    status: 'patched',
    runtimeVersion,
    embeddedVersion
  })
  // Same recorded runtime as the installer's embedded runtime -> up to date.
  assert.equal(gating.isRuntimeOutdated(patched('0.1.0')), false)
  // Older recorded runtime or legacy state without runtimeVersion -> outdated.
  assert.equal(gating.isRuntimeOutdated(patched('0.1.0-m1')), true)
  assert.equal(gating.isRuntimeOutdated(patched(undefined)), true)
  assert.equal(gating.isRuntimeOutdated(patched(null)), true)
  // Not patched -> never offered.
  assert.equal(gating.isRuntimeOutdated({ ...patched('0.1.0-m1'), status: 'needs-repair' }), false)
  assert.equal(gating.isRuntimeOutdated({ ...patched('0.1.0-m1'), status: 'not-installed' }), false)
  assert.equal(gating.isRuntimeOutdated({ ...patched('0.1.0-m1'), status: 'unknown' }), false)
  // Missing embedded version -> cannot compare.
  assert.equal(gating.isRuntimeOutdated({ status: 'patched', runtimeVersion: '0.1.0-m1' }), false)
  assert.equal(gating.isRuntimeOutdated(null), false)
  assert.equal(gating.isRuntimeOutdated(undefined), false)

  // Newer in-app updated runtime must NOT be flagged as outdated / downgraded.
  assert.equal(gating.isRuntimeOutdated(patched('0.2.0', '0.1.0')), false)
  assert.equal(gating.isRuntimeOutdated(patched('0.10.0', '0.2.0')), false)
  assert.equal(gating.isRuntimeOutdated(patched('0.2.0', '0.2.0-rc.1')), false)
  assert.equal(gating.isRuntimeOutdated(patched('0.2.0-rc.1', '0.2.0')), true)

  assert.equal(gating.isRuntimeNewer(patched('0.2.0', '0.1.0')), true)
  assert.equal(gating.isRuntimeNewer(patched('0.1.0', '0.1.0')), false)
  assert.equal(gating.isRuntimeNewer(patched('0.1.0-m1', '0.1.0')), false)
  assert.equal(gating.isRuntimeNewer({ ...patched('0.2.0', '0.1.0'), status: 'needs-repair' }), false)
})
