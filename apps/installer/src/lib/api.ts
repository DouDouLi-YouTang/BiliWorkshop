import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type {
  ClientActionResult,
  ClientInfo,
  ClientStatusResult,
  InstallerApi,
  LogEvent
} from '../types'

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

const MOCK_HASH = 'a18e6c58f9283017782acc59dde4e49422232d13865c2d556e9e00a41778c52d'
const MOCK_HASH_ORIGINAL = '7f34fe2c3a4f39a2a9b0b0b69f6f0d0f2f1e2d3c4b5a69788796a5b4c3d2e1f0'
const MOCK_EMBEDDED_VERSION = __BILIWORKSHOP_VERSION__
const MOCK_RUNTIME_OLD = '0.1.0-m1'

function mockDemoState(): string {
  if (typeof window === 'undefined') return ''
  return new URLSearchParams(window.location.search).get('demo') ?? ''
}

function createMockApi(): InstallerApi {
  const listeners = new Set<(event: LogEvent) => void>()
  const demo = mockDemoState()
  const info: ClientInfo = {
    clientDir: 'C:\\Program Files\\bilibili',
    exePath: 'C:\\Program Files\\bilibili\\哔哩哔哩.exe',
    asarPath: 'C:\\Program Files\\bilibili\\resources\\app.asar',
    baseVersion: '1.19.0',
    effectiveVersion: '1.21.1',
    exeVersion: '1.19.0.5062'
  }
  let installed = demo === 'patched' || demo === 'running' || demo === 'outdated'
  let needsRepair = demo === 'repair'
  let runtimeFresh = demo !== 'outdated'

  const emit = (level: LogEvent['level'], message: string): void => {
    const event: LogEvent = { level, message, time: new Date().toISOString() }
    for (const listener of listeners) listener(event)
  }
  const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
  const buildStatus = (running = demo === 'running'): ClientStatusResult => {
    if (needsRepair) {
      return {
        client: info,
        status: 'needs-repair',
        running,
        currentHash: MOCK_HASH_ORIGINAL,
        originalHash: MOCK_HASH,
        patchedHash: MOCK_HASH_ORIGINAL,
        backupPath: 'C:\\Users\\demo\\AppData\\Roaming\\BiliWorkshop\\backup\\app.asar.a18e6c58f928.bak',
        runtimeVersion: MOCK_RUNTIME_OLD,
        embeddedVersion: MOCK_EMBEDDED_VERSION,
        message: '客户端 app.asar 已更新，需要重新安装补丁'
      }
    }
    if (installed) {
      return {
        client: info,
        status: 'patched',
        running,
        currentHash: MOCK_HASH_ORIGINAL,
        originalHash: MOCK_HASH,
        patchedHash: MOCK_HASH_ORIGINAL,
        backupPath: 'C:\\Users\\demo\\AppData\\Roaming\\BiliWorkshop\\backup\\app.asar.a18e6c58f928.bak',
        installedAt: new Date(Date.now() - 1000 * 60 * 26).toISOString(),
        runtimeVersion: runtimeFresh ? MOCK_EMBEDDED_VERSION : MOCK_RUNTIME_OLD,
        embeddedVersion: MOCK_EMBEDDED_VERSION,
        message: running ? '补丁已安装；客户端正在运行，请先退出' : '补丁已安装'
      }
    }
    return {
      client: info,
      status: 'not-installed',
      running,
      currentHash: MOCK_HASH,
      embeddedVersion: MOCK_EMBEDDED_VERSION,
      message: running ? '未安装补丁；客户端正在运行，请先退出' : '未安装补丁'
    }
  }

  return {
    async autoDetect() {
      await delay(120)
      return [info]
    },
    async browseClient() {
      return info.exePath
    },
    async status(clientPath) {
      await delay(110)
      if (!clientPath.trim()) throw new Error('请先选择客户端路径')
      return buildStatus()
    },
    async patch(clientPath) {
      if (!clientPath.trim()) throw new Error('请先选择客户端路径')
      emit('info', `目标客户端：${info.clientDir}`)
      emit('info', '安装基座版本：1.19.0；有效版本：1.21.1')
      emit('info', 'runtime files written (host/preload/ui-runtime embedded)')
      emit('info', '备份原始 app.asar…')
      await delay(420)
      emit('info', '解包 app.asar…')
      await delay(380)
      emit('info', '重打包 app.asar…')
      await delay(360)
      emit('info', '.appkey 已保留')
      emit('info', 'app.asar 已替换')
      emit('info', '补丁安装成功')
      installed = true
      needsRepair = false
      runtimeFresh = true
      return { ok: true, status: buildStatus(false), message: '补丁安装成功，正常启动客户端即可加载插件' }
    },
    async restore(clientPath) {
      if (!clientPath.trim()) throw new Error('请先选择客户端路径')
      emit('info', `目标客户端：${info.clientDir}`)
      emit('info', '恢复原始 app.asar…')
      await delay(520)
      emit('info', 'app.asar 已替换')
      emit('info', '恢复成功')
      installed = false
      needsRepair = false
      return { ok: true, status: buildStatus(false), message: '已恢复原始 app.asar' }
    },
    async refreshRuntime(clientPath) {
      if (!clientPath.trim()) throw new Error('请先选择客户端路径')
      emit('info', `目标客户端：${info.clientDir}`)
      emit('info', `更新运行时文件到 v${MOCK_EMBEDDED_VERSION}…`)
      await delay(360)
      runtimeFresh = true
      emit('info', `runtime files written (bootstrap ${MOCK_EMBEDDED_VERSION}, host/preload/ui-runtime embedded)`)
      emit('info', `运行时已更新到 v${MOCK_EMBEDDED_VERSION}`)
      return {
        ok: true,
        status: buildStatus(false),
        message: `运行时已更新到 v${MOCK_EMBEDDED_VERSION}`
      }
    },
    async launchA(clientPath) {
      if (!clientPath.trim()) throw new Error('请先选择客户端路径')
      emit('info', '以 A 模式启动客户端（--inspect=127.0.0.1:52341）')
      await delay(420)
      emit('info', '已连接主进程 inspector，等待 Node 就绪…')
      await delay(320)
      emit('info', 'bootstrap 注入成功，等待客户端 ready 后后台注入 hello')
      return {
        ok: true,
        message: '已通过 A 模式启动客户端；hello 将在后台注入（日志：%APPDATA%\\BiliWorkshop\\logs\\host.log）'
      }
    },
    async openDataDir() {},
    async openLogs() {},
    onLog(callback) {
      listeners.add(callback)
      return () => listeners.delete(callback)
    }
  }
}

const mockApi = createMockApi()

function onTauriLog(callback: (event: LogEvent) => void): () => void {
  let unlisten: (() => void) | undefined
  let disposed = false
  void listen<LogEvent>('installer:log', (event) => callback(event.payload)).then((fn) => {
    if (disposed) fn()
    else unlisten = fn
  })
  return () => {
    disposed = true
    unlisten?.()
  }
}

export const api: InstallerApi = isTauri
  ? {
      autoDetect: () => invoke<ClientInfo[]>('auto_detect'),
      browseClient: () => invoke<string | null>('browse_client'),
      status: (clientPath) => invoke<ClientStatusResult>('status', { clientPath }),
      patch: (clientPath) => invoke<ClientActionResult>('patch', { clientPath }),
      restore: (clientPath) => invoke<ClientActionResult>('restore', { clientPath }),
      refreshRuntime: (clientPath) => invoke<ClientActionResult>('refresh_runtime', { clientPath }),
      launchA: (clientPath) => invoke<ClientActionResult>('launch_a', { clientPath }),
      openDataDir: () => invoke<void>('open_data_dir'),
      openLogs: () => invoke<void>('open_logs'),
      onLog: onTauriLog
    }
  : mockApi
