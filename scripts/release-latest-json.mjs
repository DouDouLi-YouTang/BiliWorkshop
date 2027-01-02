#!/usr/bin/env node
// Build the store-independent app update manifest `latest.json` and write it
// into the registry repository. Used by .github/workflows/build-client.yml on
// tag pushes; the app's Host fetches this file (registry fallback chain) to
// check for a newer release.
//
// Subcommand: write --version <v> --tag <vX> --notes-file <path> --download-url <url>
//             --sha256 <hex> --size <bytes> --published-at <iso>
//             [--runtime-url <url> --runtime-sha256 <hex> --runtime-size <bytes>
//              --min-bootstrap-version <v> --requires-installer]
//             --out <path>
//
// Pure helpers are exported for tests/release.test.mjs.

import fs from 'node:fs'
import path from 'node:path'
import { isMainModule, parseArgs } from './lib/cli.mjs'
import { isReleaseVersion, isSha256 } from './lib/version.mjs'

const MAX_NOTES_LENGTH = 20000

function validateGithubDownloadUrl(raw, label) {
  let url
  try {
    url = new URL(String(raw))
  } catch {
    throw new Error(`${label} 非法：${String(raw).slice(0, 120)}`)
  }
  if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'github.com') {
    throw new Error(`${label} 必须是 https://github.com 链接：${url.href}`)
  }
  return url.href
}

/** Builds the latest.json document from release facts (validates everything). */
export function buildLatestJson({
  version,
  tag,
  notes,
  downloadUrl,
  sha256,
  size,
  publishedAt,
  runtimeUrl,
  runtimeSha256,
  runtimeSize,
  minBootstrapVersion,
  requiresInstaller
}) {
  if (!isReleaseVersion(version)) {
    throw new Error(`版本号非法：${String(version)}`)
  }
  if (tag !== `v${version}`) {
    throw new Error(`tag（${String(tag)}）必须等于 v${version}`)
  }
  const sha = String(sha256 ?? '').toLowerCase()
  if (!isSha256(sha)) throw new Error(`sha256 非法：${String(sha256).slice(0, 80)}`)
  const bytes = Number(size)
  if (!Number.isInteger(bytes) || bytes <= 0) throw new Error(`size 非法：${String(size)}`)
  const verifiedDownloadUrl = validateGithubDownloadUrl(downloadUrl, 'downloadUrl')
  const published = String(publishedAt ?? '').trim()
  if (!published || Number.isNaN(Date.parse(published))) {
    throw new Error(`publishedAt 非法：${String(publishedAt)}`)
  }
  const body = typeof notes === 'string' ? notes.trim().slice(0, MAX_NOTES_LENGTH) : ''
  const doc = {
    schemaVersion: 1,
    version,
    tag,
    publishedAt: new Date(published).toISOString(),
    notes: body,
    downloadUrl: verifiedDownloadUrl,
    sha256: sha,
    size: bytes
  }

  const hasAnyRuntime =
    runtimeUrl !== undefined || runtimeSha256 !== undefined || runtimeSize !== undefined
  if (hasAnyRuntime) {
    const rSha = String(runtimeSha256 ?? '').toLowerCase()
    if (!isSha256(rSha)) throw new Error(`runtimeSha256 非法：${String(runtimeSha256).slice(0, 80)}`)
    const rBytes = Number(runtimeSize)
    if (!Number.isInteger(rBytes) || rBytes <= 0) {
      throw new Error(`runtimeSize 非法：${String(runtimeSize)}`)
    }
    const verifiedRuntimeUrl = validateGithubDownloadUrl(runtimeUrl, 'runtimeUrl')
    const runtime = {
      url: verifiedRuntimeUrl,
      sha256: rSha,
      size: rBytes
    }
    if (minBootstrapVersion !== undefined && String(minBootstrapVersion).trim() !== '') {
      const minBoot = String(minBootstrapVersion).trim()
      if (!isReleaseVersion(minBoot)) {
        throw new Error(`minBootstrapVersion 非法：${minBoot}`)
      }
      runtime.minBootstrapVersion = minBoot
    }
    doc.runtime = runtime
  }

  if (requiresInstaller === true || requiresInstaller === 'true') {
    doc.requiresInstaller = true
  }

  return doc
}

function commandWrite(argv) {
  const args = parseArgs(argv)
  const notesFile = args['notes-file']
  if (!notesFile) throw new Error('缺少 --notes-file')
  const notes = fs.existsSync(notesFile) ? fs.readFileSync(notesFile, 'utf8') : ''
  const doc = buildLatestJson({
    version: args.version,
    tag: args.tag,
    notes,
    downloadUrl: args['download-url'],
    sha256: args.sha256,
    size: args.size,
    publishedAt: args['published-at'],
    runtimeUrl: args['runtime-url'],
    runtimeSha256: args['runtime-sha256'],
    runtimeSize: args['runtime-size'],
    minBootstrapVersion: args['min-bootstrap-version'],
    requiresInstaller: args['requires-installer'] === 'true'
  })
  const out = path.resolve(args.out ?? 'latest.json')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify(doc, null, 2) + '\n', 'utf8')
  console.log(`latest.json 已写入：${out}（v${doc.version}）`)
}

if (isMainModule(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2)
  try {
    if (command === 'write') commandWrite(rest)
    else {
      console.error(
        '用法：release-latest-json.mjs write --version ... --tag ... --notes-file ... --download-url ... --sha256 ... --size ... --published-at ... [--runtime-url ... --runtime-sha256 ... --runtime-size ... --min-bootstrap-version ...] --out ...'
      )
      process.exitCode = 1
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
