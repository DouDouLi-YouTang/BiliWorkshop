#!/usr/bin/env node
// Verify that the committed plugins/jump/renderer.js matches a fresh build
// from plugins/jump/src. The original file is restored on any mismatch/failure.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cli = path.join(repoRoot, 'packages', 'cli', 'dist', 'index.js')
const pluginDir = path.join(repoRoot, 'plugins', 'jump')
const rendererPath = path.join(pluginDir, 'renderer.js')

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

if (!fs.existsSync(cli)) {
  console.error('check:renderer: packages/cli/dist/index.js not found. Run `npm run build -w @biliworkshop/cli` first.')
  process.exit(1)
}

if (!fs.existsSync(rendererPath)) {
  console.error(`check:renderer: missing ${path.relative(repoRoot, rendererPath)}`)
  process.exit(1)
}

const original = fs.readFileSync(rendererPath)
const originalHash = sha256(original)
let builtHash = null
let buildFailed = false

try {
  const result = spawnSync(process.execPath, [cli, 'build', pluginDir], {
    cwd: repoRoot,
    encoding: 'utf8'
  })
  if (result.status !== 0) {
    buildFailed = true
    process.stderr.write(result.stdout || '')
    process.stderr.write(result.stderr || '')
    console.error(`check:renderer: plugin build failed with exit code ${result.status ?? 'unknown'}`)
  } else if (fs.existsSync(rendererPath)) {
    builtHash = sha256(fs.readFileSync(rendererPath))
  } else {
    buildFailed = true
    console.error('check:renderer: build did not produce plugins/jump/renderer.js')
  }
} finally {
  // Always put the committed artifact back; CI/user decides whether to rebuild.
  fs.writeFileSync(rendererPath, original)
}

if (buildFailed) {
  process.exit(1)
}

if (originalHash !== builtHash) {
  console.error('check:renderer: plugins/jump/renderer.js is out of date with plugins/jump/src.')
  console.error(`  committed sha256: ${originalHash}`)
  console.error(`  built sha256:     ${builtHash}`)
  console.error('Run `npm run build:plugins` (or `npm run build`) and commit plugins/jump/renderer.js.')
  process.exit(1)
}

console.log(`check:renderer: OK (${originalHash})`)
