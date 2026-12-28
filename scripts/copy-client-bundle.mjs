#!/usr/bin/env node
// Copy the Tauri NSIS installer into build/client/<version>/ so every
// distributable artifact lives under the repo-root build/ directory.
// Runs from the installer workspace's postbuild hook; a missing bundle only
// warns and exits 0 because `build:app` (--no-bundle) produces no installer.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tauriConf = path.join(repoRoot, 'apps', 'installer', 'src-tauri', 'tauri.conf.json')
const bundleDir = path.join(
  repoRoot,
  'apps',
  'installer',
  'src-tauri',
  'target',
  'release',
  'bundle',
  'nsis'
)

let version = ''
try {
  const parsed = JSON.parse(fs.readFileSync(tauriConf, 'utf8'))
  version = typeof parsed.version === 'string' ? parsed.version.trim() : ''
} catch (error) {
  console.warn(`copy-client-bundle: cannot read ${tauriConf}: ${(error && error.message) || error}`)
}
if (!version) {
  console.warn('copy-client-bundle: installer version is missing; skipping (no files copied)')
  process.exit(0)
}

if (!fs.existsSync(bundleDir)) {
  console.warn(
    `copy-client-bundle: ${bundleDir} not found; skipping (run \`npm run build -w @biliworkshop/installer\` to bundle)`
  )
  process.exit(0)
}

const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const pattern = new RegExp(`^BiliWorkshop_${escaped}_.*-setup\\.exe$`, 'i')
const matches = fs
  .readdirSync(bundleDir)
  .filter((name) => pattern.test(name))
  .sort()

if (matches.length === 0) {
  console.warn(
    `copy-client-bundle: no BiliWorkshop_${version}_*-setup.exe in ${bundleDir}; skipping`
  )
  process.exit(0)
}

const targetDir = path.join(repoRoot, 'build', 'client', version)
fs.mkdirSync(targetDir, { recursive: true })
for (const name of matches) {
  const target = path.join(targetDir, name)
  fs.copyFileSync(path.join(bundleDir, name), target)
  console.log(`copy-client-bundle: ${path.relative(repoRoot, target).split(path.sep).join('/')}`)
}
