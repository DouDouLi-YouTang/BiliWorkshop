/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, never>, Record<string, never>, unknown>
  export default component
}

// Injected at build time by vite.config.ts from the root package.json version.
declare const __BILIWORKSHOP_VERSION__: string
