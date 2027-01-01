#!/usr/bin/env node
// Build the store-independent app update manifest `latest.json` and write it
// into the registry repository. Used by .github/workflows/build-client.yml on
// tag pushes; the app's Host fetches this file (registry fallback chain) to
// check for a newer release.
//
// Subcommand: write --version <v> --tag <vX> --notes-file <path> --download-url <url>
//             --sha256 <hex> --size <bytes> --published-at <iso> --out <path>
//
// Pure helpers are exported for tests/release.test.mjs.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const SHA256_PATTERN = /^[a-f0-9]{64}$/
const MAX_NOTES_LENGTH = 20000

/** Builds the latest.json document from release facts (validates everything). */
export function buildLatestJson({ version, tag, notes, downloadUrl, sha256, size, publishedAt }) {
  if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) {
    throw new Error(`版本号非法：${String(version)}`)
  }
  if (tag !== `v${version}`) {
    throw new Error(`tag（${String(tag)}）必须等于 v${version}`)
  }
  const sha = String(sha256 ?? '').toLowerCase()
  if (!SHA256_PATTERN.test(sha)) throw new Error(`sha256 非法：${String(sha256).slice(0, 80)}`)
  const bytes = Number(size)
  if (!Number.isInteger(bytes) || bytes <= 0) throw new Error(`size 非法：${String(size)}`)
  let url
  try {
    url = new URL(String(downloadUrl))
  } catch {
    throw new Error(`downloadUrl 非法：${String(downloadUrl).slice(0, 120)}`)
  }
  if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'github.com') {
    throw new Error(`downloadUrl 必须是 https://github.com 链接：${url.href}`)
  }
  const published = String(publishedAt ?? '').trim()
  if (!published || Number.isNaN(Date.parse(published))) {
    throw new Error(`publishedAt 非法：${String(publishedAt)}`)
  }
  const body = typeof notes === 'string' ? notes.trim().slice(0, MAX_NOTES_LENGTH) : ''
  return {
    schemaVersion: 1,
    version,
    tag,
    publishedAt: new Date(published).toISOString(),
    notes: body,
    downloadUrl: url.href,
    sha256: sha,
    size: bytes
  }
}

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i]
    if (!item.startsWith('--')) continue
    const key = item.slice(2)
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) args[key] = 'true'
    else {
      args[key] = value
      i += 1
    }
  }
  return args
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
    publishedAt: args['published-at']
  })
  const out = path.resolve(args.out ?? 'latest.json')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify(doc, null, 2) + '\n', 'utf8')
  console.log(`latest.json 已写入：${out}（v${doc.version}）`)
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
if (isMain) {
  const [command, ...rest] = process.argv.slice(2)
  try {
    if (command === 'write') commandWrite(rest)
    else {
      console.error('用法：release-latest-json.mjs write --version ... --tag ... --notes-file ... --download-url ... --sha256 ... --size ... --published-at ... --out ...')
      process.exitCode = 1
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
