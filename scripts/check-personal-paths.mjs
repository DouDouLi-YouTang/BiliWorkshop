#!/usr/bin/env node
// Fail if developer-specific absolute paths (Windows user profile or work
// drive paths) appear in tracked source, docs or built artifacts.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'target', 'gen', '.idea', '.vscode', '.cache'])
const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.ico',
  '.webp',
  '.zip',
  '.asar',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.exe',
  '.dll',
  '.pdb',
  '.pdf'
])

// Matches the developer's user-profile path and work-drive path (case-insensitive).
const PATTERNS = [
  /[A-Za-z]:\\+Users\\+Dou\b/i,
  /[A-Za-z]:\/+Users\/+Dou\b/i,
  /[A-Za-z]:\\+Work\\+/i,
  /[A-Za-z]:\/+Work\/+/i
]

const findings = []

function scanFile(file) {
  const ext = path.extname(file).toLowerCase()
  if (BINARY_EXTENSIONS.has(ext)) return
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return
  }
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    if (PATTERNS.some((pattern) => pattern.test(lines[i]))) {
      findings.push(`${path.relative(repoRoot, file).split(path.sep).join('/')}:${i + 1}: ${lines[i].trim().slice(0, 160)}`)
    }
  }
}

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue
      walk(full)
    } else if (entry.isFile()) {
      scanFile(full)
    }
  }
}

walk(repoRoot)

if (findings.length > 0) {
  console.error('check-personal-paths: found developer-specific paths:')
  for (const finding of findings) console.error(`  ${finding}`)
  process.exit(1)
}

console.log('check-personal-paths: OK (no personal absolute paths found)')
