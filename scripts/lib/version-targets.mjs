// Every repository location that must follow the unified release version
// (root package.json). Shared by check-versions.mjs and set-version.mjs so the
// checked and written fields can never drift apart.
import fs from 'node:fs'
import path from 'node:path'
import { readJson, writeJson } from './cli.mjs'

// Text targets run against the checked-out file, which is CRLF on Windows runners.
const TAURI_CONF_VERSION = /("version":\s*")([^"]+)(")/
const CARGO_PACKAGE_VERSION = /(\[package\][\s\S]*?\r?\nversion = ")([^"]+)(")/
const CARGO_LOCK_INSTALLER_VERSION = /(name = "biliworkshop-installer"\r?\nversion = ")([^"]+)(")/
const MANIFEST_MIN_HOST = /("minHost":\s*")([^"]+)(")/

// npm resolves a workspace dependency locally only when the requested version
// satisfies the workspace package version; otherwise it falls back to the public
// registry, where these private packages do not exist (npm ci -> E404). Internal
// pins therefore have to move together with the release version.
const INTERNAL_DEP_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']

export function relPath(repoRoot, file) {
  return path.relative(repoRoot, file).split(path.sep).join('/')
}

function listWorkspaceDirs(repoRoot, groups) {
  const dirs = []
  for (const group of groups) {
    const dir = path.join(repoRoot, group)
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const pkgFile = path.join(dir, entry.name, 'package.json')
      if (fs.existsSync(pkgFile)) dirs.push(`${group}/${entry.name}`)
    }
  }
  return dirs
}

function rewriteInternalDeps(deps, internalNames, version) {
  let changed = false
  for (const name of Object.keys(deps)) {
    if (!internalNames.has(name) || deps[name] === version) continue
    deps[name] = version
    changed = true
  }
  return changed
}

function internalDepEntries(rel, owner, internalNames) {
  const list = []
  for (const field of INTERNAL_DEP_FIELDS) {
    const deps = owner[field]
    if (!deps || typeof deps !== 'object') continue
    for (const [name, value] of Object.entries(deps)) {
      if (internalNames.has(name)) list.push({ label: `${rel} ${field}.${name}`, value })
    }
  }
  return list
}

/**
 * A package.json that carries either the app release version (workspaces) or only
 * internal dependency pins (bundled plugins keep their own plugin version).
 */
function packageManifestTarget(repoRoot, rel, internalNames, { setVersion }) {
  const file = path.join(repoRoot, rel)
  return {
    label: rel,
    entries: () => {
      const pkg = readJson(file)
      const list = setVersion ? [{ label: rel, value: pkg.version }] : []
      return [...list, ...internalDepEntries(rel, pkg, internalNames)]
    },
    write: (version) => {
      const pkg = readJson(file)
      const before = JSON.stringify(pkg)
      if (setVersion) pkg.version = version
      for (const field of INTERNAL_DEP_FIELDS) {
        const deps = pkg[field]
        if (deps && typeof deps === 'object') rewriteInternalDeps(deps, internalNames, version)
      }
      if (JSON.stringify(pkg) === before) return 'skip'
      writeJson(file, pkg)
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
      // Function replacer: `$1${version}$3` would concatenate into `$10.2.0$3`.
      const after = before.replace(
        pattern,
        (_match, prefix, _current, suffix) => `${prefix}${version}${suffix}`
      )
      if (after === before) return 'skip'
      fs.writeFileSync(file, after, 'utf8')
      return 'ok'
    }
  }
}

function packageLockTarget(repoRoot, internalNames) {
  const rel = 'package-lock.json'
  const file = path.join(repoRoot, rel)
  const iterEntries = (lock, visit) => {
    for (const [key, entry] of Object.entries(lock.packages || {})) {
      if (entry && typeof entry === 'object') visit(key, entry)
    }
  }
  // plugins/* carry their own plugin version; only their internal pins follow the app version.
  const followsReleaseVersion = (key) =>
    key !== '' && !key.startsWith('node_modules/') && !key.startsWith('plugins/')
  return {
    label: rel,
    entries: () => {
      const lock = readJson(file)
      const list = [
        { label: `${rel} version`, value: lock.version },
        { label: `${rel} packages[""]`, value: lock.packages?.['']?.version }
      ]
      iterEntries(lock, (key, entry) => {
        if (followsReleaseVersion(key) && typeof entry.version === 'string') {
          list.push({ label: `${rel} ${key}`, value: entry.version })
        }
        list.push(...internalDepEntries(`${rel} ${key}`, entry, internalNames))
      })
      return list
    },
    write: (version) => {
      const lock = readJson(file)
      const before = JSON.stringify(lock)
      if (lock.version) lock.version = version
      if (lock.packages?.['']?.version) lock.packages[''].version = version
      iterEntries(lock, (key, entry) => {
        if (followsReleaseVersion(key) && typeof entry.version === 'string') entry.version = version
        for (const field of INTERNAL_DEP_FIELDS) {
          const deps = entry[field]
          if (deps && typeof deps === 'object') rewriteInternalDeps(deps, internalNames, version)
        }
      })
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
  const workspaceDirs = listWorkspaceDirs(repoRoot, ['packages', 'apps'])
  const pluginDirs = listWorkspaceDirs(repoRoot, ['plugins'])
  const internalNames = new Set()
  for (const dir of [...workspaceDirs, ...pluginDirs]) {
    const pkg = readJson(path.join(repoRoot, dir, 'package.json'))
    if (typeof pkg.name === 'string') internalNames.add(pkg.name)
  }

  const targets = [
    packageManifestTarget(repoRoot, 'package.json', internalNames, { setVersion: true }),
    ...workspaceDirs.map((dir) =>
      packageManifestTarget(repoRoot, `${dir}/package.json`, internalNames, { setVersion: true })
    ),
    ...pluginDirs.map((dir) =>
      packageManifestTarget(repoRoot, `${dir}/package.json`, internalNames, { setVersion: false })
    ),
    // Text replaces keep the hand-formatted tauri.conf.json / manifests intact.
    textVersionTarget(repoRoot, 'apps/installer/src-tauri/tauri.conf.json', TAURI_CONF_VERSION),
    // The installer crate version drives BOOTSTRAP_VERSION (env!("CARGO_PKG_VERSION"))
    // and the runtime version recorded in state.json.
    textVersionTarget(repoRoot, 'apps/installer/src-tauri/Cargo.toml', CARGO_PACKAGE_VERSION),
    // Keeps `cargo check --locked` happy.
    textVersionTarget(repoRoot, 'apps/installer/src-tauri/Cargo.lock', CARGO_LOCK_INSTALLER_VERSION),
    packageLockTarget(repoRoot, internalNames)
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
