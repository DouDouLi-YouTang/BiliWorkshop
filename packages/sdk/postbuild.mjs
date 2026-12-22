import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const src = path.join(root, 'src', 'ui-runtime.d.ts')
const distDir = path.join(root, 'dist')
const distAmbient = path.join(distDir, 'ui-runtime.d.ts')
const indexPath = path.join(distDir, 'index.d.ts')

fs.mkdirSync(distDir, { recursive: true })
fs.copyFileSync(src, distAmbient)

const reference = '/// <reference path="./ui-runtime.d.ts" />\n'
const content = fs.readFileSync(indexPath, 'utf8')
if (!content.includes('reference path="./ui-runtime.d.ts"')) {
  fs.writeFileSync(indexPath, reference + content, 'utf8')
}
