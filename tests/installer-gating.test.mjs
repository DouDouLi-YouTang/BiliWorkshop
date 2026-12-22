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
