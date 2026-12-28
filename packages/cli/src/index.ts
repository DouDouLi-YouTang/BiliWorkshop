import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { build as esbuild, type Plugin } from 'esbuild'
import { STATIC_RUNTIME_EXPORTS, type RuntimeExportLists } from './runtime-exports'

const RUNTIME_MISSING_MESSAGE =
  'BiliWorkshop Ant UI runtime is not available. Add "permissions": { "antd": true } to manifest.json and reload the page.'

const PLUGIN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9][A-Za-z0-9_-]*)*$/
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i
const DANGEROUS_ID_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor'])
const SCRIPT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs'])

function isValidPluginId(value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (!value || value.length > 128) return false
  if (value !== value.trim()) return false
  if (value.endsWith('.') || value.endsWith(' ')) return false
  if (!PLUGIN_ID_PATTERN.test(value)) return false
  for (const segment of value.split('.')) {
    if (!segment || segment === '.' || segment === '..') return false
    if (DANGEROUS_ID_SEGMENTS.has(segment.toLowerCase())) return false
    if (WINDOWS_RESERVED_NAME.test(segment)) return false
  }
  return true
}

function normalizeSafeRelativePath(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined
  if (!input || input.length > 4096) return undefined
  if (input.includes('\0') || input.includes(':')) return undefined
  if (input.startsWith('/') || input.startsWith('\\')) return undefined
  if (/^[A-Za-z]:/.test(input)) return undefined
  const segments: string[] = []
  for (const segment of input.split(/[\\/]/)) {
    if (!segment || segment === '.' || segment === '..') return undefined
    if (segment !== segment.trim()) return undefined
    if (segment.endsWith('.') || segment.endsWith(' ')) return undefined
    if (WINDOWS_RESERVED_NAME.test(segment)) return undefined
    segments.push(segment)
  }
  if (segments.length === 0) return undefined
  return segments.join('/')
}

function normalizeEntryPath(entry: unknown): string | undefined {
  const normalized = normalizeSafeRelativePath(entry)
  if (!normalized) return undefined
  if (!SCRIPT_EXTENSIONS.has(path.posix.extname(normalized).toLowerCase())) return undefined
  return normalized
}

function isContainedPath(baseDir: string, target: string): boolean {
  const base = path.resolve(baseDir)
  const resolved = path.resolve(target)
  if (base === resolved) return false
  const rel = path.relative(base, resolved)
  if (!rel || rel === '..' || path.isAbsolute(rel)) return false
  if (rel.startsWith(`..${path.sep}`) || rel.startsWith('../')) return false
  return true
}

function resolveWithin(baseDir: string, relativePath: unknown): string | undefined {
  const normalized = normalizeSafeRelativePath(relativePath)
  if (!normalized) return undefined
  const target = path.resolve(baseDir, ...normalized.split('/'))
  if (!isContainedPath(baseDir, target)) return undefined
  return target
}

let runtimeExportsPromise: Promise<RuntimeExportLists> | undefined

function isValidExportName(name: string): boolean {
  return name !== 'default' && name !== '__esModule' && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)
}

async function probeExports(specifier: string): Promise<string[]> {
  try {
    const mod = (await import(specifier)) as Record<string, unknown>
    return Object.keys(mod).filter(isValidExportName)
  } catch {
    return []
  }
}

function mergeExports(base: string[], extra: string[]): string[] {
  if (extra.length === 0) return base
  const merged = new Set(base)
  for (const name of extra) merged.add(name)
  return [...merged].sort()
}

async function resolveRuntimeExports(): Promise<RuntimeExportLists> {
  if (!runtimeExportsPromise) {
    runtimeExportsPromise = (async () => {
      const [vue, antd, icons, cssinjs] = await Promise.all([
        probeExports('vue'),
        probeExports('antdv-next'),
        probeExports('@antdv-next/icons'),
        probeExports('@antdv-next/cssinjs')
      ])
      return {
        vue: mergeExports(STATIC_RUNTIME_EXPORTS.vue, vue),
        antd: mergeExports(STATIC_RUNTIME_EXPORTS.antd, antd),
        icons: mergeExports(STATIC_RUNTIME_EXPORTS.icons, icons),
        cssinjs: mergeExports(STATIC_RUNTIME_EXPORTS.cssinjs, cssinjs)
      }
    })()
  }
  return runtimeExportsPromise
}

function moduleShim(runtimeKey: keyof RuntimeExportLists, exportNames: string[]): string {
  const lines = [
    'const __rt = globalThis.__BILIWORKSHOP_UI__;',
    `if (!__rt) { throw new Error(${JSON.stringify(RUNTIME_MISSING_MESSAGE)}); }`,
    `const __m = __rt.${runtimeKey};`,
    `if (!__m) { throw new Error(${JSON.stringify(`BiliWorkshop Ant UI runtime is missing "${runtimeKey}".`)}); }`
  ]
  for (const name of [...new Set(exportNames)].filter(isValidExportName).sort()) {
    // Pure IIFE lets esbuild drop unused exports (important for @antdv-next/icons).
    lines.push(`export const ${name} = /* @__PURE__ */ (() => __m.${name})();`)
  }
  lines.push(
    'const __default = /* @__PURE__ */ (() => (__m.default !== undefined ? __m.default : __m))();',
    'export default __default;'
  )
  return lines.join('\n')
}

function dayjsShim(): string {
  return [
    'const __rt = globalThis.__BILIWORKSHOP_UI__;',
    `if (!__rt || !__rt.dayjs) { throw new Error(${JSON.stringify(RUNTIME_MISSING_MESSAGE)}); }`,
    'const dayjs = __rt.dayjs;',
    'export default dayjs;'
  ].join('\n')
}

function uiModuleShim(): string {
  return [
    'const __rt = globalThis.__BILIWORKSHOP_UI__;',
    `if (!__rt || typeof __rt.createAntApp !== 'function') { throw new Error(${JSON.stringify(RUNTIME_MISSING_MESSAGE)}); }`,
    'export const createAntApp = __rt.createAntApp;'
  ].join('\n')
}

function createRuntimeShim(specifier: string, exports: RuntimeExportLists): string {
  switch (specifier) {
    case 'vue':
      return moduleShim('vue', exports.vue)
    case 'antdv-next':
      return moduleShim('antd', exports.antd)
    case '@antdv-next/icons':
      return moduleShim('icons', exports.icons)
    case '@antdv-next/cssinjs':
      return moduleShim('cssinjs', exports.cssinjs)
    case 'dayjs':
      return dayjsShim()
    case '@biliworkshop/ui':
      return uiModuleShim()
    default:
      throw new Error(`Unknown UI runtime module: ${specifier}`)
  }
}

function createUiRuntimePlugin(exports: RuntimeExportLists): Plugin {
  return {
    name: 'biliworkshop-ui-runtime',
    setup(build) {
      build.onResolve(
        { filter: /^(?:vue|antdv-next|@antdv-next\/icons|@antdv-next\/cssinjs|dayjs|@biliworkshop\/ui)$/ },
        (args) => ({ path: args.path, namespace: 'bili-runtime' })
      )
      build.onLoad({ filter: /.*/, namespace: 'bili-runtime' }, (args) => ({
        contents: createRuntimeShim(args.path, exports),
        loader: 'js'
      }))
    }
  }
}

interface Manifest {
  id: string
  name: string
  version: string
  license?: string
  entry?: string
  styles?: string
  pages?: string[]
  permissions?: Record<string, unknown>
  [key: string]: unknown
}

const BILI_TYPES = `declare global {
  interface Window {
    bili: {
      host: {
        version: string
        clientVersion?: string
        plugin: { id: string; name: string; version: string }
        log(message: unknown): void
      }
      player?: {
        getManifest(): Promise<Record<string, unknown> | null>
        getCurrentTime(): Promise<number | null>
        getDuration(): Promise<number | null>
        seek(seconds: number): Promise<boolean>
        play(): Promise<boolean>
        pause(): Promise<boolean>
        setRate(rate: number): Promise<boolean>
        setVolume(volume: number): Promise<boolean>
        on(event: string, callback: (payload?: unknown) => void): () => void
      }
      dom?: { mount(options?: { id?: string; parent?: string }): string }
      ui?: {
        toast(
          message: unknown,
          options?: { duration?: number; action?: { label: string; onClick: () => void } }
        ): void
      }
      storage?: {
        get<T = unknown>(key: string, fallback?: T): Promise<T>
        set(key: string, value: unknown): Promise<boolean>
        remove(key: string): Promise<boolean>
      }
      http?: {
        fetch(
          url: string,
          init?: { method?: string; headers?: Record<string, string>; body?: string }
        ): Promise<{
          ok: boolean
          status: number
          headers: Record<string, string | string[]>
          text(): Promise<string>
          json<T = unknown>(): Promise<T>
          arrayBuffer(): Promise<ArrayBuffer>
        }>
      }
      events?: { on(event: string, callback: (payload?: unknown) => void): () => void }
      clipboard?: { writeText(text: unknown): Promise<boolean> }
    }
  }
}
export {}
`

function rendererTemplate(slug: string, name: string): string {
  return `/// <reference path="./bili.d.ts" />

function mount(): void {
  const el = document.createElement('div');
  el.id = 'plugin-${slug}';
  el.style.display = 'none';
  el.textContent = '${name}';
  document.documentElement.appendChild(el);
  window.bili.host.log('plugin activated on ' + location.href);
  window.bili.ui?.toast('${name} 已加载');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount);
} else {
  mount();
}
`
}

function usage(): void {
  console.log(`BiliWorkshop plugin CLI

用法：
  bw-plugin new <目录>       创建插件模板
  bw-plugin build [目录]     用 esbuild 打包 src/renderer.ts -> renderer.js
  bw-plugin validate [目录]  校验 manifest 和入口
  bw-plugin pack [目录] [--out <目录>]  生成 [--out]/<id>/<版本>/<id>-<版本>.zip（默认 <目录>/dist）
`)
}

function readManifest(dir: string): Manifest {
  const file = path.join(dir, 'manifest.json')
  if (!fs.existsSync(file)) throw new Error(`缺少 manifest.json：${file}`)
  let parsedRaw: unknown
  try {
    parsedRaw = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`manifest.json 解析失败：${(error as Error)?.message ?? String(error)}`)
  }
  if (!parsedRaw || typeof parsedRaw !== 'object' || Array.isArray(parsedRaw)) {
    throw new Error('manifest.json 必须是对象')
  }
  const parsed = parsedRaw as Manifest
  const rawId = typeof parsed.id === 'string' ? parsed.id : ''
  const id = rawId.trim()
  if (!id || rawId !== id || !isValidPluginId(id)) throw new Error('manifest.id 缺失或非法')
  parsed.id = id
  const name = typeof parsed.name === 'string' ? parsed.name.trim() : ''
  if (!name) throw new Error('manifest.name 缺失')
  parsed.name = name
  const version = typeof parsed.version === 'string' ? parsed.version.trim() : ''
  if (!version) throw new Error('manifest.version 缺失')
  if (/[\\/:*?"<>|\0]/.test(version) || version === '.' || version === '..') {
    throw new Error(`manifest.version 非法：${version.slice(0, 80)}`)
  }
  parsed.version = version
  const rawEntry = parsed.entry === undefined || parsed.entry === '' ? 'renderer.js' : parsed.entry
  if (typeof rawEntry !== 'string') throw new Error('manifest.entry 必须是字符串')
  const entry = normalizeEntryPath(rawEntry.trim())
  if (!entry) throw new Error(`manifest.entry 非法或越界：${String(rawEntry).slice(0, 120)}`)
  parsed.entry = entry
  if (parsed.styles !== undefined) {
    if (typeof parsed.styles !== 'string') throw new Error('manifest.styles 必须是字符串')
    const styles = parsed.styles.trim()
    if (styles) {
      const normalizedStyles = normalizeSafeRelativePath(styles)
      if (!normalizedStyles) throw new Error(`manifest.styles 非法或越界：${styles.slice(0, 120)}`)
      parsed.styles = normalizedStyles
    } else {
      parsed.styles = ''
    }
  }
  return parsed
}

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content, 'utf8')
}

function commandNew(args: string[]): void {
  const target = path.resolve(args[0] || 'my-plugin')
  let slug = path.basename(target)
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/\.+/g, '.')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/[^a-z0-9]+$/, '')
  if (!slug) slug = 'plugin'
  if (!isValidPluginId(`local.${slug}`)) {
    slug = `plugin-${slug.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'x'}`
  }
  const name = path.basename(target)
  if (fs.existsSync(target) && fs.readdirSync(target).length > 0) {
    throw new Error(`目录非空：${target}`)
  }
  fs.mkdirSync(path.join(target, 'src'), { recursive: true })

  const manifest = {
    id: `local.${slug}`,
    name,
    version: '0.1.0',
    apiVersion: 1,
    minHost: '0.1.0',
    description: `${name} plugin`,
    author: { name: '' },
    license: 'MIT',
    entry: 'renderer.js',
    pages: ['index.html', 'player.html'],
    permissions: { dom: true, ui: true }
  }
  write(path.join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  write(path.join(target, 'src', 'bili.d.ts'), BILI_TYPES)
  write(path.join(target, 'src', 'renderer.ts'), rendererTemplate(slug, name))
  write(
    path.join(target, 'package.json'),
    JSON.stringify(
      {
        name: `biliworkshop-plugin-${slug}`,
        private: true,
        version: '0.1.0',
        scripts: { build: 'bw-plugin build', pack: 'bw-plugin pack' },
        devDependencies: { typescript: '^5.9.0' }
      },
      null,
      2
    ) + '\n'
  )
  write(
    path.join(target, 'tsconfig.json'),
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2021',
          module: 'ESNext',
          moduleResolution: 'Bundler',
          strict: true,
          lib: ['ES2021', 'DOM'],
          noEmit: true,
          skipLibCheck: true
        },
        include: ['src']
      },
      null,
      2
    ) + '\n'
  )
  write(
    path.join(target, 'README.md'),
    `# ${name}\n\nBiliWorkshop 插件模板。\n\n\`\`\`powershell\nnode ${process.argv[1]} build "${target}"\nnode ${process.argv[1]} pack "${target}"\n\`\`\`\n\n把生成的 zip 通过客户端内的 BiliWorkshop 管理器安装。\n\n## 可选：Vue 3 + Antdv Next 运行时\n\n在 \`manifest.json\` 的 \`permissions\` 中声明 \`"antd": true\` 后，宿主会在插件入口前注入完整的 Vue 3 + Antdv Next 运行时。可以直接写：\n\n\`\`\`ts\nimport { h, ref } from 'vue'\nimport { Button } from 'antdv-next'\nimport { ReloadOutlined } from '@antdv-next/icons'\nimport dayjs from 'dayjs'\nimport { createAntApp } from '@biliworkshop/ui'\n\`\`\`\n\nCLI 构建会把上述模块映射到运行时全局对象，不会把 Vue / Ant 代码打进插件产物；插件由宿主按 \`permissions.antd\` 按需注入运行时。\n`
  )
  console.log(`已创建插件：${target}`)
  console.log(`下一步：node ${process.argv[1]} build "${target}"`)
}

function pluginSourceLabel(dir: string): string {
  const candidates = [process.cwd(), path.resolve(__dirname, '..', '..', '..')]
  for (const base of candidates) {
    const rel = path.relative(base, dir)
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      return rel.split(path.sep).join('/')
    }
  }
  return path.basename(dir)
}

function buildBanner(manifest: Manifest, dir: string): string {
  const clean = (value: unknown): string =>
    String(value ?? '')
      .replace(/\s+/g, ' ')
      .replace(/\*\//g, '* /')
      .trim()
  const name = clean(manifest.name)
  const version = clean(manifest.version)
  const license = clean(manifest.license) || 'UNLICENSED'
  const source = pluginSourceLabel(dir)
  const licenseNote =
    license === 'GPL-3.0-only' ? ` (corresponding source: ${source}/src; license text: ${source}/LICENSE)` : ''
  // Deterministic header: no timestamps or machine-specific absolute paths.
  return `/*! ${name} v${version} | ${license} | generated by @biliworkshop/cli; source: ${source}${licenseNote} */`
}

async function commandBuild(args: string[]): Promise<void> {
  const dir = path.resolve(args[0] || '.')
  const manifest = readManifest(dir)
  const entry = normalizeEntryPath(manifest.entry || 'renderer.js')
  const outfile = entry ? resolveWithin(dir, entry) : undefined
  if (!entry || !outfile) throw new Error(`manifest.entry 路径非法或越界：${String(manifest.entry)}`)
  const candidates = ['src/renderer.ts', 'src/index.ts'].map((item) => path.join(dir, item))
  const source = candidates.find((item) => fs.existsSync(item))
  if (!source) throw new Error('找不到 src/renderer.ts 或 src/index.ts')
  const runtimeExports = await resolveRuntimeExports()
  await esbuild({
    absWorkingDir: dir,
    entryPoints: [path.relative(dir, source)],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['chrome108'],
    outfile,
    logLevel: 'info',
    banner: { js: buildBanner(manifest, dir) },
    plugins: [createUiRuntimePlugin(runtimeExports)]
  })
  console.log(`构建完成：${outfile}`)
}

function validatePlugin(dir: string, requireEntry: boolean): Manifest {
  const manifest = readManifest(dir)
  const entry = normalizeEntryPath(manifest.entry || 'renderer.js')
  const entryPath = entry ? resolveWithin(dir, entry) : undefined
  if (!entry || !entryPath) throw new Error(`manifest.entry 路径非法或越界：${String(manifest.entry)}`)
  if (fs.existsSync(entryPath)) {
    const stat = fs.lstatSync(entryPath)
    if (!stat.isFile()) throw new Error(`manifest.entry 不是普通文件：${entry}`)
    if (!isContainedPath(fs.realpathSync(dir), fs.realpathSync(entryPath))) {
      throw new Error(`manifest.entry 越出插件目录：${entry}`)
    }
  } else if (requireEntry) {
    throw new Error(`缺少构建产物 ${entry}，请先运行 build`)
  }
  if (!Array.isArray(manifest.pages) || manifest.pages.length === 0) {
    throw new Error('manifest.pages 不能为空')
  }
  if (manifest.permissions && typeof manifest.permissions !== 'object') {
    throw new Error('manifest.permissions 必须是对象')
  }
  return manifest
}

function commandValidate(args: string[]): void {
  const dir = path.resolve(args[0] || '.')
  const manifest = validatePlugin(dir, false)
  console.log(`OK ${manifest.id} v${manifest.version}`)
  console.log(`entry: ${manifest.entry || 'renderer.js'}`)
  console.log(`pages: ${(manifest.pages || []).join(', ')}`)
}

/**
 * Parses `pack [目录] [--out <目录>]`. Both `--out <dir>` and `--out=<dir>` are
 * accepted so npm scripts can pass either form. Unknown `--flags` are rejected
 * instead of being silently treated as a plugin directory.
 */
function parsePackArgs(args: string[]): { dir: string; outDir?: string } {
  let dir = ''
  let outDir: string | undefined
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!
    if (arg === '--out') {
      const value = args[index + 1]
      if (!value || value.startsWith('--')) throw new Error('--out 需要一个目录参数')
      outDir = value
      index += 1
      continue
    }
    if (arg.startsWith('--out=')) {
      const value = arg.slice('--out='.length)
      if (!value) throw new Error('--out 需要一个目录参数')
      outDir = value
      continue
    }
    if (arg.startsWith('--')) throw new Error(`未知参数：${arg}`)
    if (!dir) dir = arg
  }
  return { dir, outDir }
}

function commandPack(args: string[]): void {
  const { dir: rawDir, outDir: outDirArg } = parsePackArgs(args)
  const dir = path.resolve(rawDir || '.')
  const manifest = validatePlugin(dir, true)
  const entry = normalizeEntryPath(manifest.entry || 'renderer.js')
  if (!entry) throw new Error(`manifest.entry 路径非法或越界：${String(manifest.entry)}`)
  const dirReal = fs.realpathSync(dir)
  const zip = new AdmZip()

  const addContainedFile = (rel: string, zipName = rel): boolean => {
    const normalized = normalizeSafeRelativePath(rel)
    const entryName = normalizeSafeRelativePath(zipName)
    const target = normalized ? resolveWithin(dir, normalized) : undefined
    if (!normalized || !entryName || !target) {
      throw new Error(`打包路径非法或越界：${rel.slice(0, 120)}`)
    }
    let stat: fs.Stats
    try {
      stat = fs.lstatSync(target)
    } catch {
      return false
    }
    if (stat.isSymbolicLink()) throw new Error(`拒绝打包符号链接：${rel}`)
    if (!stat.isFile()) {
      if (stat.isDirectory()) return false
      throw new Error(`打包路径不是普通文件：${rel}`)
    }
    const real = fs.realpathSync(target)
    if (!isContainedPath(dirReal, real)) throw new Error(`文件越出插件目录：${rel}`)
    zip.addFile(entryName, fs.readFileSync(real), '', stat as unknown as number)
    return true
  }

  const addContainedFolder = (relFolder: string, zipPrefix: string): void => {
    const normalized = normalizeSafeRelativePath(relFolder)
    const folder = normalized ? resolveWithin(dir, normalized) : undefined
    const prefix = normalizeSafeRelativePath(zipPrefix)
    if (!normalized || !prefix || !folder) {
      throw new Error(`打包目录非法或越界：${relFolder.slice(0, 120)}`)
    }
    let stat: fs.Stats
    try {
      stat = fs.lstatSync(folder)
    } catch {
      return
    }
    if (stat.isSymbolicLink()) throw new Error(`拒绝打包符号链接目录：${relFolder}`)
    if (!stat.isDirectory()) throw new Error(`打包路径不是目录：${relFolder}`)
    if (!isContainedPath(dirReal, fs.realpathSync(folder))) {
      throw new Error(`目录越出插件目录：${relFolder}`)
    }
    const walk = (absDir: string, relPosix: string): void => {
      const items = fs.readdirSync(absDir, { withFileTypes: true })
      for (const item of items) {
        const childAbs = path.join(absDir, item.name)
        const childRel = `${relPosix}/${item.name}`
        let childStat: fs.Stats
        try {
          childStat = fs.lstatSync(childAbs)
        } catch {
          continue
        }
        if (childStat.isSymbolicLink()) throw new Error(`拒绝打包符号链接：${childRel}`)
        if (childStat.isDirectory()) {
          walk(childAbs, childRel)
        } else if (childStat.isFile()) {
          const realChild = fs.realpathSync(childAbs)
          if (!isContainedPath(dirReal, realChild)) {
            throw new Error(`文件越出插件目录：${childRel}`)
          }
          const entryName = normalizeSafeRelativePath(childRel)
          if (!entryName) throw new Error(`非法打包路径：${childRel}`)
          zip.addFile(entryName, fs.readFileSync(realChild), '', childStat as unknown as number)
        }
      }
    }
    walk(folder, prefix)
  }

  addContainedFile('manifest.json')
  if (!addContainedFile(entry)) throw new Error(`缺少构建产物 ${entry}，请先运行 build`)
  const styles = manifest.styles || 'styles.css'
  if (normalizeSafeRelativePath(styles)) addContainedFile(styles)
  const assetsDir = resolveWithin(dir, 'assets')
  if (assetsDir && fs.existsSync(assetsDir)) addContainedFolder('assets', 'assets')
  for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'README.md']) {
    addContainedFile(name)
  }
  // `--out <dir>` writes <dir>/<plugin id>/<version>/<id>-<version>.zip so release
  // artifacts can be grouped per plugin and per version; without it the legacy
  // <plugin dir>/dist/ location is kept so out-of-repo plugin authors are unaffected.
  const outDir = outDirArg
    ? path.resolve(outDirArg, manifest.id, manifest.version)
    : resolveWithin(dir, 'dist')!
  fs.mkdirSync(outDir, { recursive: true })
  const zipPath = path.join(outDir, `${manifest.id}-${manifest.version}.zip`)
  zip.writeZip(zipPath)
  console.log(`已打包：${zipPath}`)
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const command = args[0]
  const rest = args.slice(1)
  if (!command || command === 'help' || command === '--help') {
    usage()
    return
  }
  if (command === 'new') {
    commandNew(rest)
    return
  }
  if (command === 'build') {
    await commandBuild(rest)
    return
  }
  if (command === 'validate') {
    commandValidate(rest)
    return
  }
  if (command === 'pack') {
    commandPack(rest)
    return
  }
  usage()
  process.exitCode = 1
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
