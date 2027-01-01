#!/usr/bin/env node
// Set the unified BiliWorkshop release version across the repository.
// The root package.json is the single source of truth; this script keeps the
// installer manifest (tauri.conf.json / Cargo.toml / Cargo.lock), every
// workspace package.json, package-lock.json and the plugin manifests' minHost
// in sync. Usage: node scripts/set-version.mjs <version>
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isReleaseVersion } from './lib/version.mjs'
import { collectVersionTargets } from './lib/version-targets.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const version = (process.argv[2] || '').trim()
if (!isReleaseVersion(version)) {
  console.error('用法：node scripts/set-version.mjs <version>（例如 0.2.0）')
  process.exit(1)
}

for (const target of collectVersionTargets(repoRoot)) {
  const status = target.write(version)
  console.log(`${status === 'ok' ? 'ok  ' : 'skip'} ${target.label}`)
}

console.log(`版本已统一为 ${version}`)
