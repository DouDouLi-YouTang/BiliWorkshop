// Every repository location that must follow the unified release version
// (root package.json). Shared by check-versions.mjs and set-version.mjs so the
// checked and written fields can never drift apart.
import fs from 'node:fs'
import path from 'node:path'
import { readJson, writeJson } from './cli.mjs'

const TAURI_CONF_VERSION = /("version":\s*")([^"]+)(")/
const CARGO_PACKAGE_VERSION = /(\[package\][\s\S]*?\nversion = ")([^"]+)(")/
const CARGO_LOCK_INSTALLER_VERSION = /(name = "biliworkshop-installer"\nversion = ")([^"]+)(")/
const MANIFEST_MIN_HOST = /("minHost":\s*")([^"]+)(")/

export function relPath(repoRoot, file) {
  return path.relative(repoRoot, file).split(path.sep).join('/')
}

function listWorkspaceDirs(repoRoot) {
  const dirs = []
  for (const group of ['packages', 'apps']) {
    const dir = path.join(repoRoot, group)
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const pkgFile = path.join(dir, entry.name, 'package.json')
      if (fs.existsSync(pkgFile)) dirs.push(`${group}/${entry.name}`)
    }
  }
  return dirs
}

function jsonVersionTarget(repoRoot, rel, readVersion, mutate) {
  const file = path.join(repoRoot, rel)
  return {
    label: rel,
    entries: () => [{ label: rel, value: readVersion(readJson(file)) }],
    write: (version) => {
      const value = readJson(file)
      const before = JSON.stringify(value)
      mutate(value, version)
      if (JSON.stringify(value) === before) return 'skip'
      writeJson(file, value)
      return 'ok'
    }
  }
}

function textVersionTarget(repoRoot, rel, pattern, { label = rel, required = true } = {}) {
  const file = path.join(repoRoot, rel)
  return {
    label,
    entries: () => {
      const match = fs.readFileSync(file, 'utf8').match(pattern)
      if (!match && !required) return []
      return [{ label, value: match?.[2] }]
    },
    write: (version) => {
      const before = fs.readFileSync(file, 'utf8')
      if (!pattern.test(before)) {
        if (required) throw new Error(`${rel} 中找不到版本字段`)
        return 'skip'
      }
      const after = before.replace(pattern, `$1${version}$3`)
      if (after === before) return 'skip'
      fs.writeFileSync(file, after, 'utf8')
      return 'ok'
    }
  }
}

function packageLockTarget(repoRoot) {
  const rel = 'package-lock.json'
  const file = path.join(repoRoot, rel)
  return {
    label: rel,
    entries: () => {
      const lock = readJson(file)
      const list = [
        { label: `${rel} version`, value: lock.version },
        { label: `${rel} packages[""]`, value: lock.packages?.['']?.version }
      ]
      for (const [key, entry] of Object.entries(lock.packages || {})) {
        // plugins/* carry their own plugin version (e.g. @biliworkshop/plugin-jump 0.4.1);
        // only their manifest minHost follows the app release version.
        if (key === '' || key.startsWith('node_modules/') || key.startsWith('plugins/')) continue
        if (entry && typeof entry.version === 'string') {
          list.push({ label: `${rel} ${key}`, value: entry.version })
        }
      }
      return list
    },
    write: (version) => {
      const lock = readJson(file)
      const before = JSON.stringify(lock)
      if (lock.version) lock.version = version
      if (lock.packages?.['']?.version) lock.packages[''].version = version
      for (const [key, entry] of Object.entries(lock.packages || {})) {
        if (key === '' || key.startsWith('node_modules/') || key.startsWith('plugins/')) continue
        if (entry && typeof entry.version === 'string') entry.version = version
      }
      if (JSON.stringify(lock) === before) return 'skip'
      writeJson(file, lock)
      return 'ok'
    }
  }
}

/**
 * All locations that must match the root package.json version, in reporting order.
 * Each target exposes `entries()` (label + current value for check:versions) and
 * `write(version)` (returns 'ok' when a file changed, 'skip' when already current).
 */
export function collectVersionTargets(repoRoot) {
  const targets = [
    jsonVersionTarget(repoRoot, 'package.json', (pkg) => pkg.version, (pkg, version) => {
      pkg.version = version
    }),
    ...listWorkspaceDirs(repoRoot).map((dir) =>
      jsonVersionTarget(repoRoot, `${dir}/package.json`, (pkg) => pkg.version, (pkg, version) => {
        pkg.version = version
      })
    ),
    // Text replaces keep the hand-formatted tauri.conf.json / manifests intact.
    textVersionTarget(repoRoot, 'apps/installer/src-tauri/tauri.conf.json', TAURI_CONF_VERSION),
    // The installer crate version drives BOOTSTRAP_VERSION (env!("CARGO_PKG_VERSION"))
    // and the runtime version recorded in state.json.
    textVersionTarget(repoRoot, 'apps/installer/src-tauri/Cargo.toml', CARGO_PACKAGE_VERSION),
    // Keeps `cargo check --locked` happy.
    textVersionTarget(repoRoot, 'apps/installer/src-tauri/Cargo.lock', CARGO_LOCK_INSTALLER_VERSION),
    packageLockTarget(repoRoot)
  ]
  const pluginsDir = path.join(repoRoot, 'plugins')
  for (const entry of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const manifest = path.join(pluginsDir, entry.name, 'manifest.json')
    if (!fs.existsSync(manifest)) continue
    const rel = relPath(repoRoot, manifest)
    targets.push(
      textVersionTarget(repoRoot, rel, MANIFEST_MIN_HOST, {
        label: `${rel} minHost`,
        required: false
      })
    )
  }
  return targets
}
