import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const version = JSON.parse(
  fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
).version

const outfile = fileURLToPath(new URL('./dist/index.js', import.meta.url))
fs.mkdirSync(new URL('./dist', import.meta.url), { recursive: true })

await build({
  entryPoints: [fileURLToPath(new URL('./src/index.ts', import.meta.url))],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node16',
  external: ['electron'],
  define: {
    __BILIWORKSHOP_VERSION__: JSON.stringify(version)
  },
  outfile
})
console.log(`host built: ${outfile} (v${version})`)
