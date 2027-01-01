<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Alert, App as AntApp, Button, ConfigProvider, Input, Modal, Tooltip } from 'antdv-next'
import zhCN from 'antdv-next/locale/zh_CN'
import {
  DownloadOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  ReloadOutlined,
  SearchOutlined
} from '@antdv-next/icons'
import AppTitleBar from './components/AppTitleBar.vue'
import LogConsole from './components/LogConsole.vue'
import StatusBoard from './components/StatusBoard.vue'
import { api } from './lib/api'
import { canRestoreStatus, isRuntimeOutdated } from './lib/gating'
import { installerTheme } from './theme'
import type { ClientActionResult, ClientInfo, ClientStatusResult, LogEvent } from './types'

type ConfirmKind = 'patch' | 'restore'
type BusyAction = 'patch' | 'restore' | 'runtime' | 'launch' | null

const clientPath = ref('')
const info = ref<ClientInfo | null>(null)
const status = ref<ClientStatusResult | null>(null)
const logs = ref<LogEvent[]>([])
const error = ref('')
const pending = ref(0)
const busyAction = ref<BusyAction>(null)
const confirm = ref<ConfirmKind | null>(null)
const lastConfirm = ref<ConfirmKind>('patch')
const activeConfirm = computed<ConfirmKind>(() => confirm.value ?? lastConfirm.value)
let unsubscribe: (() => void) | undefined

const busy = computed(() => pending.value > 0 || busyAction.value !== null)

const baseVersion = computed(() => info.value?.baseVersion || '未知')
const effectiveVersion = computed(() => info.value?.effectiveVersion || '未知')
const exeVersion = computed(() => info.value?.exeVersion || '未知')
const backupName = computed(() => status.value?.backupPath?.split(/[\\/]/).pop() || '')

const patchLabel = computed(() => {
  if (busyAction.value === 'patch') return '正在安装补丁…'
  if (!status.value) return '安装补丁'
  if (status.value.status === 'patched') return '补丁已安装'
  if (status.value.status === 'needs-repair') return '重新安装补丁'
  return '安装补丁'
})

const canPatch = computed(
  () =>
    Boolean(status.value) &&
    !busy.value &&
    !status.value?.running &&
    status.value?.status !== 'patched'
)
const canRestore = computed(
  () =>
    Boolean(status.value) &&
    !busy.value &&
    !status.value?.running &&
    canRestoreStatus(status.value?.status)
)
const canLaunchA = computed(
  () =>
    Boolean(status.value) &&
    !busy.value &&
    !status.value?.running &&
    status.value?.status !== 'patched'
)
const runtimeOutdated = computed(() => isRuntimeOutdated(status.value))
const canRefreshRuntime = computed(
  () =>
    Boolean(status.value) &&
    !busy.value &&
    !status.value?.running &&
    runtimeOutdated.value
)
const patchHint = computed(() => {
  if (status.value?.running) return '请先完全退出客户端'
  if (status.value?.status === 'patched') return '补丁已安装，无需重复操作'
  return undefined
})
const runtimeHint = computed(() => {
  if (status.value?.running) return '请先完全退出客户端'
  return undefined
})

const confirmTitle = computed(() => (activeConfirm.value === 'patch' ? '安装工坊补丁' : '恢复原始客户端'))
const confirmBody = computed(() =>
  activeConfirm.value === 'patch'
    ? '将改写客户端目录下的 resources/app.asar，并先把原文件备份到本机。\n\n请确认哔哩哔哩客户端已完全退出。'
    : '将使用安装前的备份恢复原始 app.asar。\n\n恢复后需要重新安装补丁才能加载插件，请确认客户端已退出。'
)
const confirmLabel = computed(() => {
  if (activeConfirm.value === 'patch') return busyAction.value === 'patch' ? '正在安装…' : '安装补丁'
  return busyAction.value === 'restore' ? '正在恢复…' : '恢复原版'
})
const confirmBusy = computed(() => busyAction.value === 'patch' || busyAction.value === 'restore')
const launchHint = '实验性：不改文件，仅本次启动生效；受客户端 inspector 启动时序影响，可能失败'

function errMessage(value: unknown): string {
  if (value instanceof Error) return value.message
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function pushLog(event: LogEvent): void {
  logs.value.push(event)
  if (logs.value.length > 500) logs.value.splice(0, logs.value.length - 500)
}

function clearLogs(): void {
  logs.value = []
}

function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', { hour12: false })
}

async function fetchStatus(): Promise<void> {
  if (!clientPath.value.trim()) return
  try {
    const next = await api.status(clientPath.value)
    status.value = next
    info.value = next.client
  } catch (e) {
    status.value = null
    info.value = null
    error.value = `读取状态失败：${errMessage(e)}`
  }
}

async function detect(): Promise<void> {
  error.value = ''
  pending.value += 1
  try {
    const clients = await api.autoDetect()
    if (clients.length === 0) {
      error.value = '未自动找到客户端，请点击“浏览”选择哔哩哔哩.exe'
      return
    }
    clientPath.value = clients[0]?.exePath ?? ''
    await fetchStatus()
  } catch (e) {
    error.value = `自动查找失败：${errMessage(e)}`
  } finally {
    pending.value -= 1
  }
}

async function choose(): Promise<void> {
  error.value = ''
  pending.value += 1
  try {
    const selected = await api.browseClient()
    if (!selected) return
    clientPath.value = selected
    await fetchStatus()
  } catch (e) {
    error.value = `选择客户端失败：${errMessage(e)}`
  } finally {
    pending.value -= 1
  }
}

async function refresh(): Promise<void> {
  error.value = ''
  pending.value += 1
  try {
    await fetchStatus()
  } finally {
    pending.value -= 1
  }
}

function applyResult(result: ClientActionResult): Promise<void> | void {
  if (result.status) {
    status.value = result.status
    info.value = result.status.client
  }
  if (!result.ok) error.value = result.message
  if (result.status) return
  return fetchStatus()
}

function install(): void {
  if (!canPatch.value) return
  lastConfirm.value = 'patch'
  confirm.value = 'patch'
}

function restore(): void {
  if (!canRestore.value) return
  lastConfirm.value = 'restore'
  confirm.value = 'restore'
}

function cancelConfirm(): void {
  if (confirmBusy.value) return
  confirm.value = null
}

async function confirmAction(): Promise<void> {
  const action = confirm.value
  if (!action || confirmBusy.value) return
  error.value = ''
  busyAction.value = action
  try {
    const result = action === 'patch' ? await api.patch(clientPath.value) : await api.restore(clientPath.value)
    await applyResult(result)
  } catch (e) {
    error.value = `${action === 'patch' ? '安装失败' : '恢复失败'}：${errMessage(e)}`
  } finally {
    busyAction.value = null
    confirm.value = null
  }
}

async function refreshRuntime(): Promise<void> {
  if (!canRefreshRuntime.value) return
  error.value = ''
  busyAction.value = 'runtime'
  try {
    const result = await api.refreshRuntime(clientPath.value)
    await applyResult(result)
  } catch (e) {
    error.value = `更新运行时失败：${errMessage(e)}`
  } finally {
    busyAction.value = null
  }
}

async function launchA(): Promise<void> {
  if (!canLaunchA.value) return
  error.value = ''
  busyAction.value = 'launch'
  try {
    const result = await api.launchA(clientPath.value)
    if (!result.ok) {
      error.value = result.message
    } else {
      pushLog({ level: 'info', message: result.message, time: new Date().toISOString() })
      await fetchStatus()
    }
  } catch (e) {
    error.value = `A 模式启动失败：${errMessage(e)}`
  } finally {
    busyAction.value = null
  }
}

function openData(): void {
  void api.openDataDir().catch((e) => {
    error.value = `打开数据目录失败：${errMessage(e)}`
  })
}

function openLogs(): void {
  void api.openLogs().catch((e) => {
    error.value = `打开日志目录失败：${errMessage(e)}`
  })
}

onMounted(() => {
  unsubscribe = api.onLog(pushLog)
  void detect()
})

onBeforeUnmount(() => {
  unsubscribe?.()
})
</script>

<template>
  <ConfigProvider :locale="zhCN" :theme="installerTheme" :button="{ autoInsertSpace: false }">
    <AntApp class="installer-shell">
      <div class="flex h-full min-h-0 flex-col bg-paper text-ink">
        <AppTitleBar />

        <main class="grid min-h-0 flex-1 grid-cols-[minmax(360px,0.84fr)_minmax(0,1.46fr)]">
          <StatusBoard :status="status" :client-path="clientPath" :busy="busy" />

          <section class="paper-grid relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-paper px-8 pb-6 pt-6">
            <div class="shrink-0">
              <div class="flex items-baseline justify-between gap-4">
                <h2 class="text-[15px] font-semibold tracking-[-0.01em] text-ink">客户端</h2>
                <span class="text-[13px] text-muted">支持官方哔哩哔哩 Windows 客户端</span>
              </div>

              <div class="mt-3 flex items-center gap-2">
                <Input
                  v-model:value="clientPath"
                  size="large"
                  class="bw-client-input min-w-0 flex-1"
                  placeholder="哔哩哔哩.exe 或客户端安装目录"
                  spellcheck="false"
                  aria-label="客户端路径"
                  @change="refresh"
                  @press-enter="refresh"
                />
                <Button size="large" class="shrink-0" :disabled="busy" @click="detect">
                  <template #icon><SearchOutlined /></template>
                  自动查找
                </Button>
                <Button size="large" class="shrink-0" :disabled="busy" @click="choose">
                  <template #icon><FolderOpenOutlined /></template>
                  浏览
                </Button>
              </div>

              <div class="mt-5 grid grid-cols-3 gap-x-5 border-y border-line/90 py-4">
                <div>
                  <p class="text-[13px] font-medium text-muted">安装基座</p>
                  <p class="mt-1 text-[16px] font-semibold tabular-nums tracking-[-0.01em] text-ink">
                    {{ baseVersion }}
                  </p>
                </div>
                <div>
                  <p class="text-[13px] font-medium text-muted">有效版本</p>
                  <p class="mt-1 text-[16px] font-semibold tabular-nums tracking-[-0.01em] text-ink">
                    {{ effectiveVersion }}
                  </p>
                </div>
                <div>
                  <p class="text-[13px] font-medium text-muted">文件版本</p>
                  <p class="mt-1 text-[16px] font-semibold tabular-nums tracking-[-0.01em] text-ink">
                    {{ exeVersion }}
                  </p>
                </div>
              </div>

              <div class="mt-3.5 flex items-baseline gap-3">
                <span class="shrink-0 text-[13px] font-medium text-muted">app.asar SHA-256</span>
                <span class="min-w-0 break-all font-mono text-[13px] leading-relaxed text-ink/75">
                  {{ status?.currentHash || '—' }}
                </span>
              </div>
              <p v-if="status?.installedAt" class="mt-1.5 text-[13px] text-muted">
                安装于 {{ formatDateTime(status.installedAt) }}
                <template v-if="backupName"> · 备份 {{ backupName }}</template>
              </p>

              <Alert
                v-if="error"
                class="mt-4"
                type="error"
                show-icon
                :title="error"
                role="alert"
              />

              <div class="mt-5 flex items-center gap-2.5">
                <Button
                  type="primary"
                  class="bw-install-btn"
                  :loading="busyAction === 'patch'"
                  :disabled="!canPatch"
                  :title="patchHint"
                  @click="install"
                >
                  <template #icon><DownloadOutlined /></template>
                  {{ patchLabel }}
                </Button>
                <Button
                  size="large"
                  class="bw-restore-btn shrink-0"
                  :disabled="!canRestore"
                  @click="restore"
                >
                  恢复原版
                </Button>
                <Button
                  v-if="runtimeOutdated"
                  size="large"
                  class="shrink-0"
                  :loading="busyAction === 'runtime'"
                  :disabled="!canRefreshRuntime"
                  :title="runtimeHint"
                  @click="refreshRuntime"
                >
                  <template #icon><ReloadOutlined /></template>
                  {{ busyAction === 'runtime' ? '正在更新运行时…' : '更新运行时' }}
                </Button>
              </div>

              <div class="mt-2.5 flex items-center gap-1.5">
                <Tooltip :title="canLaunchA ? launchHint : ''">
                  <span class="inline-flex">
                    <Button
                      type="link"
                      size="small"
                      class="bw-link-btn"
                      :disabled="!canLaunchA"
                      :title="launchHint"
                      @click="launchA"
                    >
                      <template #icon><ExperimentOutlined /></template>
                      A 模式（实验性）
                    </Button>
                  </span>
                </Tooltip>
                <span class="h-3 w-px bg-line" aria-hidden="true"></span>
                <Button type="link" size="small" class="bw-link-btn" @click="openData">
                  数据目录
                </Button>
                <Button type="link" size="small" class="bw-link-btn" @click="openLogs">
                  <template #icon><FileTextOutlined /></template>
                  打开日志
                </Button>
              </div>

              <p class="mt-2.5 text-[13px] leading-relaxed text-muted">
                安装会修改客户端 resources/app.asar，请先完全退出客户端。非官方项目，与哔哩哔哩无隶属关系，使用风险自负。
              </p>
            </div>

            <LogConsole class="mt-4 min-h-[140px] flex-1" :logs="logs" @clear="clearLogs" />
          </section>
        </main>

        <Modal
          :open="confirm !== null"
          :title="confirmTitle"
          centered
          :width="460"
          :confirm-loading="confirmBusy"
          :ok-text="confirmLabel"
          cancel-text="取消"
          :ok-button-props="activeConfirm === 'restore' ? { danger: true } : {}"
          :cancel-button-props="{ disabled: confirmBusy }"
          :closable="!confirmBusy"
          :keyboard="!confirmBusy"
          :mask="{ closable: !confirmBusy, blur: true }"
          @ok="confirmAction"
          @cancel="cancelConfirm"
        >
          <p class="whitespace-pre-line text-[15px] leading-relaxed text-muted">{{ confirmBody }}</p>
        </Modal>
      </div>
    </AntApp>
  </ConfigProvider>
</template>
