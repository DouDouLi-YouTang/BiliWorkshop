#!/usr/bin/env node
// Release helpers for community store plugins (@biliworkshop/*).
//
// Subcommands (used by .github/workflows/publish.yml):
//   npm-meta <npmPackage> <version>
//       Download the published npm tarball and print `sha256=...` and
//       `updated_at=...` lines (for $GITHUB_OUTPUT).
//   entry --plugin-dir <dir> --npm-package <name> --version <v>
//         --sha256 <hex> --updated-at <iso> --registry <registry.json>
//       Build the complete community index entry from manifest.json and
//       package.json, then upsert it into registry.json (by plugin id).
//   snapshot --registry <registry.json> --snapshot-file <store-snapshot.ts>
//       Rewrite BUILTIN_SNAPSHOT_REGISTRY in packages/host/src/store-snapshot.ts
//       from registry.json so the built-in fallback stays in sync.
//
// The pure helpers are exported for tests/release.test.mjs.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const NPM_REGISTRY = 'https://registry.npmjs.org'
const MANIFEST_PERMISSION_KEYS = ['dom', 'player', 'storage', 'ui', 'antd', 'clipboard']
const NPM_PACKAGE_PATTERN = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/
const STORE_VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,127}$/
const SHA256_PATTERN = /^[a-f0-9]{64}$/

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Normalizes a manifest `permissions` object into the store index string list. */
export function normalizeManifestPermissions(raw) {
  const result = []
  const push = (value) => {
    const item = String(value ?? '').trim()
    if (item && !result.includes(item)) result.push(item)
  }
  if (!isRecord(raw)) return result
  for (const key of MANIFEST_PERMISSION_KEYS) {
    if (raw[key] === true) push(key)
  }
  if (Array.isArray(raw.network)) {
    for (const host of raw.network) {
      if (typeof host !== 'string' || !host.trim()) continue
      push(`network:${host.trim().toLowerCase()}`)
    }
  }
  return result
}

function normalizeKeywords(raw) {
  if (!Array.isArray(raw)) return []
  const result = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const keyword = item.trim()
    if (!keyword || keyword.length > 64) continue
    if (!result.includes(keyword)) result.push(keyword)
    if (result.length >= 50) break
  }
  return result
}

function authorName(raw) {
  if (typeof raw === 'string') return raw.trim()
  if (isRecord(raw) && typeof raw.name === 'string') return raw.name.trim()
  return ''
}

/** Turns an npm `repository.url` (git+https://.../x.git) into a plain https URL. */
export function normalizeRepositoryUrl(raw) {
  let value = String(raw ?? '').trim()
  value = value.replace(/^git\+/, '').replace(/\.git$/i, '').replace(/\/+$/, '')
  return value
}

/**
 * Builds a complete community registry.json entry from a plugin's manifest,
 * package.json and npm release facts. Throws when the inputs are inconsistent.
 */
export function buildCommunityEntry({ manifest, pkg, npmPackage, version, sha256, updatedAt, repositoryUrl }) {
  if (!isRecord(manifest) || !isRecord(pkg)) throw new Error('manifest.json 与 package.json 必须是 JSON 对象')
  const id = typeof manifest.id === 'string' ? manifest.id.trim() : ''
  if (!id || !id.startsWith('biliworkshop.')) {
    throw new Error(`社区插件 id 必须以 biliworkshop. 开头：${String(manifest.id)}`)
  }
  if (typeof manifest.version !== 'string' || manifest.version !== pkg.version) {
    throw new Error(`manifest.version（${manifest.version}）与 package.json 的 version（${pkg.version}）必须一致`)
  }
  if (version !== manifest.version) {
    throw new Error(`发布版本 ${version} 与插件版本 ${manifest.version} 不一致`)
  }
  if (!STORE_VERSION_PATTERN.test(version)) throw new Error(`版本号非法：${version}`)
  if (!NPM_PACKAGE_PATTERN.test(npmPackage) || pkg.name !== npmPackage) {
    throw new Error(`npm 包名不一致或非法：${npmPackage}（package.json 为 ${pkg.name}）`)
  }
  const plainRepository = normalizeRepositoryUrl(repositoryUrl)
  if (!/^https:\/\/github\.com\/[^/\s]+\/[^/\s]+$/.test(plainRepository)) {
    throw new Error(`repository 必须是 GitHub 仓库地址：${repositoryUrl}`)
  }
  if (normalizeRepositoryUrl(pkg.repository?.url) !== plainRepository) {
    throw new Error(`package.json 的 repository.url 应为 ${repositoryUrl}`)
  }
  const sha = String(sha256 ?? '').toLowerCase()
  if (!SHA256_PATTERN.test(sha)) throw new Error(`sha256 非法：${String(sha256).slice(0, 80)}`)
  const apiVersion = Number(manifest.apiVersion)
  if (!Number.isInteger(apiVersion) || apiVersion < 1) {
    throw new Error(`manifest.apiVersion 非法：${String(manifest.apiVersion)}`)
  }
  const author = authorName(manifest.author)
  if (!author) throw new Error('manifest.author 缺少 name')
  const description = typeof manifest.description === 'string' ? manifest.description.trim() : ''
  if (!description) throw new Error('manifest.description 不能为空')
  const updated = typeof updatedAt === 'string' && updatedAt.trim() ? updatedAt.trim() : new Date().toISOString()

  return {
    id,
    name: String(manifest.name ?? '').trim() || id,
    description,
    author,
    repository: plainRepository,
    npmPackage,
    version,
    // registry.json keeps apiVersion as a string (matches validate-registry.mjs).
    apiVersion: String(apiVersion),
    permissions: normalizeManifestPermissions(manifest.permissions),
    keywords: normalizeKeywords(pkg.keywords),
    sha256: sha,
    updatedAt: updated
  }
}

/** Upserts an entry into a parsed registry.json document (by plugin id). */
export function upsertRegistryEntry(registry, entry) {
  const doc = isRecord(registry) ? registry : { schemaVersion: 1, plugins: [] }
  if (doc.schemaVersion !== 1) throw new Error(`不支持的 schemaVersion：${String(doc.schemaVersion)}`)
  const plugins = Array.isArray(doc.plugins) ? [...doc.plugins] : []
  const index = plugins.findIndex((item) => isRecord(item) && item.id === entry.id)
  if (index >= 0) plugins[index] = entry
  else plugins.push(entry)
  return { ...doc, schemaVersion: 1, plugins }
}

function tsString(value) {
  return `'${String(value)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')}'`
}

function tsValue(value, indent) {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'string') return tsString(value)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]'
    return `[${value.map((item) => tsValue(item, indent)).join(', ')}]`
  }
  if (isRecord(value)) {
    const keys = Object.keys(value)
    if (keys.length === 0) return '{}'
    const pad = ' '.repeat(indent + 2)
    const lines = keys.map((key) => `${pad}${key}: ${tsValue(value[key], indent + 2)}`)
    return `{\n${lines.join(',\n')}\n${' '.repeat(indent)}}`
  }
  throw new Error(`无法序列化的值类型：${typeof value}`)
}

/** Converts a registry.json entry into a ParsedStoreIndex plugin (zone=community). */
export function toSnapshotPlugin(raw) {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id.startsWith('biliworkshop.')) {
    throw new Error(`registry.json 条目非法：${JSON.stringify(raw?.id)}`)
  }
  const apiVersion = Number(raw.apiVersion)
  return {
    id: raw.id,
    name: String(raw.name ?? ''),
    description: String(raw.description ?? ''),
    author: String(raw.author ?? ''),
    repository: String(raw.repository ?? ''),
    npmPackage: String(raw.npmPackage ?? ''),
    version: String(raw.version ?? ''),
    apiVersion: Number.isInteger(apiVersion) && apiVersion >= 1 ? apiVersion : null,
    permissions: Array.isArray(raw.permissions) ? raw.permissions.map((item) => String(item)) : [],
    keywords: Array.isArray(raw.keywords) ? raw.keywords.map((item) => String(item)) : [],
    sha256: String(raw.sha256 ?? ''),
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : null,
    zone: 'community'
  }
}

/** Renders BUILTIN_SNAPSHOT_REGISTRY from a parsed registry.json document. */
export function renderRegistrySnapshot(registry) {
  const plugins = Array.isArray(registry?.plugins) ? registry.plugins.map(toSnapshotPlugin) : []
  const literal = tsValue({ plugins, generatedAt: null }, 0)
  return `export const BUILTIN_SNAPSHOT_REGISTRY: ParsedStoreIndex = ${literal}`
}

/** Replaces the BUILTIN_SNAPSHOT_REGISTRY constant in store-snapshot.ts source. */
export function replaceRegistrySnapshot(source, registry) {
  const start = source.indexOf('export const BUILTIN_SNAPSHOT_REGISTRY')
  if (start < 0) throw new Error('store-snapshot.ts 里找不到 BUILTIN_SNAPSHOT_REGISTRY')
  if (!source.includes('export const BUILTIN_SNAPSHOT_COMMUNITY')) {
    throw new Error('store-snapshot.ts 里找不到 BUILTIN_SNAPSHOT_COMMUNITY')
  }
  // Match the closing brace of the constant at column 0, whether the file
  // uses LF or CRLF line endings (local Windows checkouts get CRLF).
  const rest = source.slice(start)
  const endMatch = rest.match(/\r?\n}\r?\n|\r?\n}$/)
  if (!endMatch || endMatch.index === undefined) {
    throw new Error('store-snapshot.ts 的 BUILTIN_SNAPSHOT_REGISTRY 没有结束花括号')
  }
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const block = renderRegistrySnapshot(registry).replace(/\n/g, eol)
  const before = source.slice(0, start)
  const after = rest.slice(endMatch.index + endMatch[0].length)
  return `${before}${block}${eol}${after}`
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8')
}

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i]
    if (!item.startsWith('--')) continue
    const key = item.slice(2)
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) {
      args[key] = 'true'
    } else {
      args[key] = value
      i += 1
    }
  }
  return args
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// npm acknowledges a publish before the version is readable: new versions can
// take several minutes to show up on registry.npmjs.org (observed 1-6 minutes).
// Default window: 40 attempts x 15 s = 10 minutes.
async function resolveNpmTarball(npmPackage, version, attempts = 40, delayMs = 15000) {
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const res = await fetch(`${NPM_REGISTRY}/${encodeURIComponent(npmPackage)}`, {
        headers: { accept: 'application/json', 'user-agent': 'biliworkshop-release-script' }
      })
      if (!res.ok) throw new Error(`npm registry 查询失败：${res.status}`)
      const meta = await res.json()
      const tarball = meta?.versions?.[version]?.dist?.tarball
      if (!tarball) throw new Error(`npm 上找不到 ${npmPackage}@${version} 的 tarball`)
      const tarballRes = await fetch(tarball, { headers: { 'user-agent': 'biliworkshop-release-script' } })
      if (!tarballRes.ok) throw new Error(`tarball 下载失败：${tarballRes.status}`)
      const buffer = Buffer.from(await tarballRes.arrayBuffer())
      return {
        sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
        updatedAt: meta?.time?.[version] ?? new Date().toISOString()
      }
    } catch (error) {
      lastError = error
      if (attempt < attempts) await sleep(delayMs)
    }
  }
  throw lastError
}

async function commandNpmMeta(argv) {
  const [npmPackage, version] = argv
  if (!npmPackage || !version) {
    throw new Error('用法：npm-meta <npmPackage> <version>')
  }
  const { sha256, updatedAt } = await resolveNpmTarball(npmPackage, version)
  console.log(`sha256=${sha256}`)
  console.log(`updated_at=${updatedAt}`)
}

function commandEntry(argv) {
  const args = parseArgs(argv)
  const pluginDir = path.resolve(args['plugin-dir'] ?? 'plugins/jump')
  const manifest = readJson(path.join(pluginDir, 'manifest.json'))
  const pkg = readJson(path.join(pluginDir, 'package.json'))
  const entry = buildCommunityEntry({
    manifest,
    pkg,
    npmPackage: args['npm-package'] ?? pkg.name,
    version: args.version,
    sha256: args.sha256,
    updatedAt: args['updated-at'],
    repositoryUrl: args.repository ?? pkg.repository?.url
  })
  const registryFile = path.resolve(args.registry)
  const registry = fs.existsSync(registryFile) ? readJson(registryFile) : { schemaVersion: 1, plugins: [] }
  writeJson(registryFile, upsertRegistryEntry(registry, entry))
  console.log(`registry.json 已更新：${entry.id}@${entry.version}`)
}

function commandSnapshot(argv) {
  const args = parseArgs(argv)
  const registry = readJson(path.resolve(args.registry))
  const snapshotFile = path.resolve(args['snapshot-file'])
  const source = fs.readFileSync(snapshotFile, 'utf8')
  fs.writeFileSync(snapshotFile, replaceRegistrySnapshot(source, registry), 'utf8')
  console.log(`store-snapshot.ts 已同步：${registry.plugins?.length ?? 0} 个社区插件`)
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  if (command === 'npm-meta') await commandNpmMeta(rest)
  else if (command === 'entry') commandEntry(rest)
  else if (command === 'snapshot') commandSnapshot(rest)
  else {
    console.error('用法：release-community-plugin.mjs <npm-meta|entry|snapshot> ...')
    process.exitCode = 1
  }
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
if (isMain) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
