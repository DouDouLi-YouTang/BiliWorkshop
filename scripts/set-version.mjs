#!/usr/bin/env node
// Set the unified BiliWorkshop release version across the repository.
// The root package.json is the single source of truth; this script keeps the
// installer manifest (tauri.conf.json / Cargo.toml / Cargo.lock), every
// workspace package.json, package-lock.json and the plugin manifests' minHost
// in sync. Usage: node scripts/set-version.mjs <version>
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8')
}

function updateJson(file, mutate) {
  const value = readJson(file)
  if (mutate(value) === false) {
    console.log(`skip ${path.relative(repoRoot, file).split(path.sep).join('/')}`)
    return
  }
  writeJson(file, value)
  console.log(`ok   ${path.relative(repoRoot, file).split(path.sep).join('/')}`)
}

function updateText(file, mutate) {
  const before = fs.readFileSync(file, 'utf8')
  const after = mutate(before)
  if (after === before) {
    console.log(`skip ${path.relative(repoRoot, file).split(path.sep).join('/')}`)
    return
  }
  fs.writeFileSync(file, after, 'utf8')
  console.log(`ok   ${path.relative(repoRoot, file).split(path.sep).join('/')}`)
}

const version = (process.argv[2] || '').trim()
if (!VERSION_PATTERN.test(version)) {
  console.error('用法：node scripts/set-version.mjs <version>（例如 0.2.0）')
  process.exit(1)
}

// Root package.json is the source of truth.
updateJson(path.join(repoRoot, 'package.json'), (pkg) => {
  pkg.version = version
})

// Workspace packages.
const workspaceDirs = []
for (const group of ['packages', 'apps']) {
  const dir = path.join(repoRoot, group)
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const pkgFile = path.join(dir, entry.name, 'package.json')
    if (fs.existsSync(pkgFile)) workspaceDirs.push(path.join(group, entry.name))
  }
}
for (const rel of workspaceDirs) {
  updateJson(path.join(repoRoot, rel, 'package.json'), (pkg) => {
    pkg.version = version
  })
}

// Installer Tauri config (text replace to keep its hand-formatted arrays intact).
updateText(path.join(repoRoot, 'apps', 'installer', 'src-tauri', 'tauri.conf.json'), (text) => {
  if (!/"version":\s*"[^"]+"/.test(text)) throw new Error('tauri.conf.json 中找不到 version')
  return text.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`)
})

// Installer crate version (the Rust binary reads env!("CARGO_PKG_VERSION") for
// BOOTSTRAP_VERSION / runtime version, so this also drives those constants).
updateText(path.join(repoRoot, 'apps', 'installer', 'src-tauri', 'Cargo.toml'), (text) => {
  const match = text.match(/\[package\][\s\S]*?\nversion = "([^"]+)"/)
  if (!match) throw new Error('Cargo.toml 中找不到 [package] version')
  return text.replace(/(\[package\][\s\S]*?\nversion = ")[^"]+(")/, `$1${version}$2`)
})

// Cargo.lock entry for the installer crate (keeps `cargo check --locked` happy).
updateText(path.join(repoRoot, 'apps', 'installer', 'src-tauri', 'Cargo.lock'), (text) => {
  const re = /(name = "biliworkshop-installer"\nversion = ")[^"]+(")/
  if (!re.test(text)) throw new Error('Cargo.lock 中找不到 biliworkshop-installer')
  return text.replace(re, `$1${version}$2`)
})

// package-lock.json: root + workspace entries.
updateJson(path.join(repoRoot, 'package-lock.json'), (lock) => {
  if (lock.version) lock.version = version
  if (lock.packages?.['']?.version) lock.packages[''].version = version
  for (const rel of workspaceDirs) {
    const entry = lock.packages?.[rel]
    if (entry && entry.version) entry.version = version
  }
})

// Bundled plugin manifests declare minHost = the release they ship with
// (text replace keeps the hand-formatted manifest intact).
const pluginsDir = path.join(repoRoot, 'plugins')
for (const entry of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const manifest = path.join(pluginsDir, entry.name, 'manifest.json')
  if (!fs.existsSync(manifest)) continue
  updateText(manifest, (text) => {
    if (!/"minHost":\s*"[^"]+"/.test(text)) return text
    return text.replace(/("minHost":\s*")[^"]+(")/, `$1${version}$2`)
  })
}

console.log(`版本已统一为 ${version}`)
