import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const outfile = fileURLToPath(new URL('./dist/ui-runtime.js', import.meta.url))
fs.mkdirSync(new URL('./dist', import.meta.url), { recursive: true })

await build({
  entryPoints: [fileURLToPath(new URL('./src/index.ts', import.meta.url))],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome108'],
  minify: true,
  define: {
    'process.env.NODE_ENV': '"production"',
    __VUE_OPTIONS_API__: 'false',
    __VUE_PROD_DEVTOOLS__: 'false',
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false'
  },
  alias: { vue: 'vue/dist/vue.runtime.esm-bundler.js' },
  loader: { '.css': 'text' },
  // Skip the whole bundle when this isolated world already has the runtime.
  // Wrap in a real function so esbuild's leading "use strict" stays a valid directive.
  banner: { js: 'if(!globalThis.__BILIWORKSHOP_UI__){(function(){' },
  footer: { js: '})();}' },
  outfile
})

const stat = fs.statSync(outfile)
console.log(`ui-runtime built: ${outfile} (${(stat.size / 1024).toFixed(1)} KB)`)
