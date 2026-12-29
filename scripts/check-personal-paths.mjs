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
// Matches Windows user-profile directories (a drive letter followed by /Users/
// or \Users\ and a user name) and work-drive paths containing a /Work/ or
// \Work\ segment, in either slash direction and case-insensitive. User names
// that are obvious placeholders (demo, public, user, example, ...) are allowed
// so docs and fixtures can keep neutral examples.
const PLACEHOLDER_USERS = new Set(['demo', 'public', 'user', 'users', 'example', 'test', 'placeholder', '<name>', 'your-name'])
const PATTERNS = [
  {
    pattern: /[A-Za-z]:\\+Users\\+([^\\/\s"'`]+)/i,
    isAllowed: (match) => PLACEHOLDER_USERS.has(match[1].toLowerCase())
  },
  {
    pattern: /[A-Za-z]:\/+Users\/+([^\\/\s"'`]+)/i,
    isAllowed: (match) => PLACEHOLDER_USERS.has(match[1].toLowerCase())
  },
  { pattern: /[A-Za-z]:\\+Work\\+/i, isAllowed: () => false },
  { pattern: /[A-Za-z]:\/+Work\/+/i, isAllowed: () => false }
]

function matchesPersonalPattern(line) {
  return PATTERNS.some(({ pattern, isAllowed }) => {
    const match = line.match(pattern)
    return Boolean(match) && !isAllowed(match)
  })
}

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
    if (matchesPersonalPattern(lines[i])) {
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
