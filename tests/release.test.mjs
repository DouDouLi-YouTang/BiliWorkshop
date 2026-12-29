import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const scriptUrl = pathToFileURL(path.join(repoRoot, 'scripts', 'release-community-plugin.mjs')).href

const release = await import(scriptUrl)

function jumpInputs(overrides = {}) {
  const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'plugins', 'jump', 'manifest.json'), 'utf8'))
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'plugins', 'jump', 'package.json'), 'utf8'))
  return {
    manifest,
    pkg,
    npmPackage: pkg.name,
    version: pkg.version,
    sha256: 'a'.repeat(64),
    updatedAt: '2026-12-29T00:00:00Z',
    repositoryUrl: pkg.repository.url,
    ...overrides
  }
}

test('buildCommunityEntry generates a complete registry entry from plugins/jump', () => {
  const entry = release.buildCommunityEntry(jumpInputs())
  assert.equal(entry.id, 'biliworkshop.jump')
  assert.equal(entry.name, '空降助手')
  assert.equal(entry.npmPackage, '@biliworkshop/plugin-jump')
  assert.equal(entry.version, '0.4.1')
  assert.equal(entry.repository, 'https://github.com/DouDouLi-YouTang/BiliWorkshop')
  assert.equal(entry.apiVersion, '1')
  assert.deepEqual(entry.permissions.slice(0, 6), ['dom', 'player', 'storage', 'ui', 'antd', 'clipboard'])
  assert.ok(entry.permissions.includes('network:bsb.prts.cc'))
  assert.ok(entry.permissions.includes('network:*'))
  assert.equal(entry.sha256, 'a'.repeat(64))
  assert.equal(entry.updatedAt, '2026-12-29T00:00:00Z')
  assert.ok(entry.keywords.includes('biliworkshop-plugin'))
  assert.ok(entry.description.length > 0)
  assert.ok(entry.author.length > 0)
})

test('buildCommunityEntry rejects mismatched versions, ids and sha256', () => {
  assert.throws(() => release.buildCommunityEntry(jumpInputs({ version: '9.9.9' })), /版本/)
  const manifest = { ...jumpInputs().manifest, id: 'alice.jump' }
  assert.throws(() => release.buildCommunityEntry(jumpInputs({ manifest })), /biliworkshop\./)
  assert.throws(() => release.buildCommunityEntry(jumpInputs({ sha256: 'not-a-hash' })), /sha256/)
  const pkg = { ...jumpInputs().pkg, name: 'other-package' }
  assert.throws(() => release.buildCommunityEntry(jumpInputs({ pkg })), /包名/)
})

test('upsertRegistryEntry replaces an existing plugin id and keeps others', () => {
  const entry = release.buildCommunityEntry(jumpInputs())
  const registry = release.upsertRegistryEntry(
    {
      schemaVersion: 1,
      plugins: [
        { id: 'biliworkshop.hello', name: 'Hello', version: '0.2.0' },
        { id: 'biliworkshop.jump', name: '旧条目', version: '0.3.0' }
      ]
    },
    entry
  )
  assert.equal(registry.schemaVersion, 1)
  assert.deepEqual(registry.plugins.map((item) => item.id), ['biliworkshop.hello', 'biliworkshop.jump'])
  assert.equal(registry.plugins[1].version, '0.4.1')
  assert.equal(registry.plugins[1].sha256, 'a'.repeat(64))
})

test('replaceRegistrySnapshot rewrites only BUILTIN_SNAPSHOT_REGISTRY', async () => {
  const entry = release.buildCommunityEntry(jumpInputs())
  const registry = release.upsertRegistryEntry({ schemaVersion: 1, plugins: [] }, entry)
  const snapshotFile = path.join(repoRoot, 'packages', 'host', 'src', 'store-snapshot.ts')
  const source = fs.readFileSync(snapshotFile, 'utf8')
  const updated = release.replaceRegistrySnapshot(source, registry)
  assert.match(updated, /export const BUILTIN_SNAPSHOT_REGISTRY: ParsedStoreIndex = \{/)
  assert.match(updated, /id: 'biliworkshop\.jump'/)
  assert.match(updated, /apiVersion: 1,/)
  assert.match(updated, /zone: 'community'/)
  assert.match(updated, /export const BUILTIN_SNAPSHOT_COMMUNITY: ParsedStoreIndex = \{\s*plugins: \[\],\s*generatedAt: null\s*\}/)
  // Re-running on the output is stable (idempotent).
  assert.equal(release.replaceRegistrySnapshot(updated, registry), updated)
  // The rewritten snapshot actually evaluates to the same plugin list.
  const js = updated
    .replace(/^import type .*$/m, '')
    .replace(/export const BUILTIN_SNAPSHOT_REGISTRY: ParsedStoreIndex =/, 'export const BUILTIN_SNAPSHOT_REGISTRY =')
    .replace(/export const BUILTIN_SNAPSHOT_COMMUNITY: ParsedStoreIndex =/, 'export const BUILTIN_SNAPSHOT_COMMUNITY =')
  const { BUILTIN_SNAPSHOT_REGISTRY, BUILTIN_SNAPSHOT_COMMUNITY } = await import(
    `data:text/javascript;base64,${Buffer.from(js, 'utf8').toString('base64')}`
  )
  assert.equal(BUILTIN_SNAPSHOT_REGISTRY.plugins.length, 1)
  assert.equal(BUILTIN_SNAPSHOT_REGISTRY.plugins[0].id, 'biliworkshop.jump')
  assert.equal(BUILTIN_SNAPSHOT_REGISTRY.plugins[0].apiVersion, 1)
  assert.equal(BUILTIN_SNAPSHOT_REGISTRY.plugins[0].zone, 'community')
  assert.deepEqual(BUILTIN_SNAPSHOT_COMMUNITY, { plugins: [], generatedAt: null })
})

test('publish workflow publishes, updates registry.json and syncs the snapshot', () => {
  const workflow = fs.readFileSync(path.join(repoRoot, '.github', 'workflows', 'publish.yml'), 'utf8')
  assert.match(workflow, /plugins\/jump\/package\.json/)
  assert.match(workflow, /workflow_dispatch:/)
  assert.match(workflow, /id-token: write/)
  assert.match(workflow, /npm pkg delete private/)
  assert.match(workflow, /npm publish --access public/)
  // The publish step authenticates via OIDC Trusted Publisher: no token env.
  assert.doesNotMatch(workflow, /NODE_AUTH_TOKEN\s*:/)
  assert.match(workflow, /secrets\.REGISTRY_TOKEN/)
  assert.match(workflow, /release-community-plugin\.mjs npm-meta/)
  assert.match(workflow, /release-community-plugin\.mjs entry/)
  assert.match(workflow, /validate-registry\.mjs/)
  assert.match(workflow, /release-community-plugin\.mjs snapshot/)
  assert.match(workflow, /packages\/host\/src\/store-snapshot\.ts/)
})

test('registry-starter registry.json is a valid empty community registry', () => {
  const registry = JSON.parse(fs.readFileSync(path.join(repoRoot, 'registry-starter', 'registry.json'), 'utf8'))
  assert.equal(registry.schemaVersion, 1)
  assert.deepEqual(registry.plugins, [])
  const workflow = fs.readFileSync(
    path.join(repoRoot, 'registry-starter', '.github', 'workflows', 'update-community.yml'),
    'utf8'
  )
  assert.match(workflow, /push:/)
  assert.match(workflow, /registry\.json/)
})
