#!/usr/bin/env node
// Verify the unified BiliWorkshop version stays consistent everywhere:
// root package.json is the source of truth; workspace packages, the Tauri
// installer config, Cargo.toml / Cargo.lock, package-lock.json and bundled
// plugin manifests (minHost) must match it.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function rel(file) {
  return path.relative(repoRoot, file).split(path.sep).join('/')
}

const rootVersion = readJson(path.join(repoRoot, 'package.json')).version
const errors = []

function expect(label, actual) {
  if (actual !== rootVersion) errors.push(`${label}: ${String(actual)} != ${rootVersion}`)
}

// Workspace packages.
for (const group of ['packages', 'apps']) {
  const dir = path.join(repoRoot, group)
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const pkgFile = path.join(dir, entry.name, 'package.json')
    if (fs.existsSync(pkgFile)) expect(rel(pkgFile), readJson(pkgFile).version)
  }
}

// Tauri installer config.
const tauriConf = path.join(repoRoot, 'apps', 'installer', 'src-tauri', 'tauri.conf.json')
expect(rel(tauriConf), readJson(tauriConf).version)

// Cargo.toml [package] version.
const cargoToml = fs.readFileSync(path.join(repoRoot, 'apps', 'installer', 'src-tauri', 'Cargo.toml'), 'utf8')
const cargoVersion = cargoToml.match(/\[package\][\s\S]*?\nversion = "([^"]+)"/)?.[1]
expect('apps/installer/src-tauri/Cargo.toml', cargoVersion)

// Cargo.lock installer entry.
const cargoLock = fs.readFileSync(path.join(repoRoot, 'apps', 'installer', 'src-tauri', 'Cargo.lock'), 'utf8')
const lockVersion = cargoLock.match(/name = "biliworkshop-installer"\nversion = "([^"]+)"/)?.[1]
expect('apps/installer/src-tauri/Cargo.lock', lockVersion)

// package-lock.json root + workspaces.
const lock = readJson(path.join(repoRoot, 'package-lock.json'))
expect('package-lock.json version', lock.version)
expect('package-lock.json packages[""]', lock.packages?.['']?.version)
for (const [key, entry] of Object.entries(lock.packages || {})) {
  if (key === '' || key.startsWith('node_modules/')) continue
  // plugins/* carry their own plugin version (e.g. @biliworkshop/plugin-jump 0.4.1);
  // only their manifest minHost follows the app release version.
  if (key.startsWith('plugins/')) continue
  if (entry && typeof entry.version === 'string') expect(`package-lock.json ${key}`, entry.version)
}

// Bundled plugin manifests declare minHost = the release they ship with.
for (const entry of fs.readdirSync(path.join(repoRoot, 'plugins'), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const manifestFile = path.join(repoRoot, 'plugins', entry.name, 'manifest.json')
  if (!fs.existsSync(manifestFile)) continue
  const manifest = readJson(manifestFile)
  if (typeof manifest.minHost === 'string') expect(rel(manifestFile) + ' minHost', manifest.minHost)
}

if (errors.length > 0) {
  console.error(`check:versions 失败（根 package.json 版本为 ${rootVersion}）：`)
  for (const line of errors) console.error(`  - ${line}`)
  console.error('运行 `node scripts/set-version.mjs <version>` 统一版本号。')
  process.exit(1)
}
console.log(`check:versions: OK (${rootVersion})`)
