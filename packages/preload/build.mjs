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
  loader: { '.css': 'text' },
  alias: { vue: 'vue/dist/vue.runtime.esm-bundler.js' },
  define: {
    'process.env.NODE_ENV': '"production"',
    __BILIWORKSHOP_VERSION__: JSON.stringify(version),
    __VUE_OPTIONS_API__: 'false',
    __VUE_PROD_DEVTOOLS__: 'false',
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false'
  },
  minify: true,
  outfile
})

const runtimeSource = fileURLToPath(new URL('../ui-runtime/dist/ui-runtime.js', import.meta.url))
const runtimeDest = fileURLToPath(new URL('./dist/ui-runtime.js', import.meta.url))
fs.copyFileSync(runtimeSource, runtimeDest)
console.log(`preload built: ${outfile}; ui-runtime copied: ${runtimeDest}`)
