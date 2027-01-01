import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

const appVersion = JSON.parse(
  fs.readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')
).version

const shared = {
  plugins: [vue(), tailwindcss()],
  define: {
    __BILIWORKSHOP_VERSION__: JSON.stringify(appVersion)
  }
}

export default defineConfig(({ command }) => {
  if (command === 'serve') {
    return {
      ...shared,
      clearScreen: false,
      server: {
        port: 1430,
        strictPort: true,
        host: '127.0.0.1'
      }
    }
  }
  return {
    ...shared,
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'chrome105',
      cssCodeSplit: false,
      // Keep cssinjs function names distinct. The preload bundle re-bundles this
      // output with esbuild, which miscompiles minified block-scoped function
      // declarations in @antdv-next/cssinjs parseStyle (Chromium 108 mount error).
      minify: false,
      lib: {
        entry: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
        formats: ['es'],
        fileName: () => 'index.js',
        cssFileName: 'style'
      },
      rollupOptions: {
        external: ['vue']
      }
    }
  }
})
