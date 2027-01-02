#!/usr/bin/env node
// Package the lightweight runtime zip (`biliworkshop-runtime-<version>.zip`)
// containing host/preload/bootstrap/ui-runtime for in-app updates inside the
// Bilibili client. Outputs into `build/client/<version>/`.
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMainModule, parseArgs } from './lib/cli.mjs'
import { isReleaseVersion } from './lib/version.mjs'

const requireFromHost = createRequire(new URL('../packages/host/package.json', import.meta.url))
const AdmZip = requireFromHost('adm-zip')

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const DEFAULT_MIN_BOOTSTRAP_VERSION = '0.2.0'

export function buildRuntimeManifest({
  version,
  minBootstrapVersion = DEFAULT_MIN_BOOTSTRAP_VERSION,
  builtAt = new Date().toISOString()
}) {
  if (!isReleaseVersion(version)) {
    throw new Error(`版本号非法：${String(version)}`)
  }
  if (!isReleaseVersion(minBootstrapVersion)) {
    throw new Error(`minBootstrapVersion 非法：${String(minBootstrapVersion)}`)
  }
  return {
    schemaVersion: 1,
    version,
    minBootstrapVersion,
    builtAt: new Date(builtAt).toISOString()
  }
}

export function packageRuntimeBundle({
  rootDir = repoRoot,
  version,
  minBootstrapVersion = DEFAULT_MIN_BOOTSTRAP_VERSION,
  outFile,
  builtAt = new Date().toISOString()
} = {}) {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'))
  const resolvedVersion = (version || rootPkg.version || '').trim()
  const manifest = buildRuntimeManifest({
    version: resolvedVersion,
    minBootstrapVersion,
    builtAt
  })

  const requiredEntries = [
    [path.join(rootDir, 'packages', 'host', 'dist', 'index.js'), 'host/host.js'],
    [path.join(rootDir, 'packages', 'host', 'dist', 'bootstrap.js'), 'host/bootstrap.js'],
    [path.join(rootDir, 'packages', 'preload', 'dist', 'index.js'), 'preload/preload.js'],
    [path.join(rootDir, 'packages', 'preload', 'dist', 'ui-runtime.js'), 'preload/ui-runtime.js']
  ]
  for (const [file] of requiredEntries) {
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      throw new Error(`缺少运行时构建产物：${path.relative(rootDir, file)}（请先执行 build）`)
    }
  }

  const dest =
    outFile ||
    path.join(
      rootDir,
      'build',
      'client',
      resolvedVersion,
      `biliworkshop-runtime-${resolvedVersion}.zip`
    )
  fs.mkdirSync(path.dirname(dest), { recursive: true })

  const zip = new AdmZip()
  zip.addFile(
    'runtime-manifest.json',
    Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  )
  for (const [file, zipPath] of requiredEntries) {
    zip.addFile(zipPath, fs.readFileSync(file))
  }
  const buffer = zip.toBuffer()
  fs.writeFileSync(dest, buffer)

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex')
  const assetName = path.basename(dest)
  fs.writeFileSync(`${dest}.sha256`, `${sha256}  ${assetName}\n`, 'utf8')

  return {
    outFile: dest,
    assetName,
    version: resolvedVersion,
    minBootstrapVersion,
    size: buffer.length,
    sha256
  }
}

if (isMainModule(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2))
  try {
    const result = packageRuntimeBundle({
      version: args.version,
      minBootstrapVersion: args['min-bootstrap-version'] || DEFAULT_MIN_BOOTSTRAP_VERSION,
      outFile: args.out ? path.resolve(args.out) : undefined
    })
    console.log(
      `package-runtime: ${path.relative(repoRoot, result.outFile).split(path.sep).join('/')} (${result.size} bytes, sha256=${result.sha256.slice(0, 12)}…)`
    )
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
