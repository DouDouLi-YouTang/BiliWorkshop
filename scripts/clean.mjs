#!/usr/bin/env node
// Remove generated build outputs while keeping committed artifacts
// (plugins/*/renderer.js), node_modules, Cargo target and other user files.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const targets = [
  'build',
  'packages/sdk/dist',
  'packages/cli/dist',
  'packages/host/dist',
  'packages/preload/dist',
  'packages/manager/dist',
  'packages/ui-runtime/dist',
  'apps/installer/dist',
  'plugins/jump/dist',
  'plugins/hello/dist'
]

for (const rel of targets) {
  const target = path.join(repoRoot, rel)
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true })
    console.log(`removed ${rel}`)
  }
}

for (const base of ['packages', 'apps', 'plugins']) {
  const dir = path.join(repoRoot, base)
  if (!fs.existsSync(dir)) continue
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const pkgDir = path.join(dir, entry.name)
    for (const file of fs.readdirSync(pkgDir)) {
      if (file.endsWith('.tsbuildinfo')) {
        fs.rmSync(path.join(pkgDir, file), { force: true })
        console.log(`removed ${path.posix.join(base, entry.name, file)}`)
      }
    }
  }
}

console.log('clean complete (kept plugins/*/renderer.js, node_modules and Cargo target)')
