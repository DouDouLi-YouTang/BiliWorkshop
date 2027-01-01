#!/usr/bin/env node
// Verify the unified BiliWorkshop version stays consistent everywhere:
// root package.json is the source of truth; workspace packages, the Tauri
// installer config, Cargo.toml / Cargo.lock, package-lock.json and bundled
// plugin manifests (minHost) must match it. With `--tag <ref>`, also verify
// the release tag equals `v<version>`.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readJson } from './lib/cli.mjs'
import { collectVersionTargets } from './lib/version-targets.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rootVersion = readJson(path.join(repoRoot, 'package.json')).version
const errors = []

for (const target of collectVersionTargets(repoRoot)) {
  for (const entry of target.entries()) {
    if (entry.label === 'package.json') continue
    if (entry.value !== rootVersion) {
      errors.push(`${entry.label}: ${String(entry.value)} != ${rootVersion}`)
    }
  }
}

if (errors.length > 0) {
  console.error(`check:versions 失败（根 package.json 版本为 ${rootVersion}）：`)
  for (const line of errors) console.error(`  - ${line}`)
  console.error('运行 `node scripts/set-version.mjs <version>` 统一版本号。')
  process.exit(1)
}

const tagIndex = process.argv.indexOf('--tag')
if (tagIndex >= 0) {
  const tag = process.argv[tagIndex + 1] ?? ''
  if (tag !== `v${rootVersion}`) {
    console.error(
      `check:versions 失败：tag ${tag || '(空)'} 与根 package.json 版本 v${rootVersion} 不一致`
    )
    process.exit(1)
  }
}

console.log(`check:versions: OK (${rootVersion})`)
