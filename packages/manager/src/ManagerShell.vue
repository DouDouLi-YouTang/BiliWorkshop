<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { App as AntApp, Button } from 'antdv-next'
import { CloseOutlined } from '@antdv-next/icons'
import type {
  ManagerBridge,
  ManagerPlugin,
  ManagerTab,
  ManagerUpdateCheckResult,
  ManagerVersions
} from './bridge'
import { diffInstalledPlugins, snapshotInstalledPlugins } from './lib/install-diff'
import { readCustomMirrors } from './lib/store'
import {
  describeUpdateState,
  readIgnoredUpdateVersion,
  shouldPromptUpdate,
  updateLatestOrNull,
  writeIgnoredUpdateVersion
} from './lib/update'
import AboutView from './components/AboutView.vue'
import InstalledView from './components/InstalledView.vue'
import MarketHeader from './components/MarketHeader.vue'
import PluginDrawer from './components/PluginDrawer.vue'
import PluginSettingsModal from './components/PluginSettingsModal.vue'
import SettingsView from './components/SettingsView.vue'
import StoreView from './components/StoreView.vue'
import UpdateModal from './components/UpdateModal.vue'

const props = defineProps<{ bridge: ManagerBridge }>()
const emit = defineEmits<{ (event: 'close'): void }>()
const { message, modal } = AntApp.useApp()

const TAB_KEY = 'biliworkshop.manager.tab'
const TABS: ManagerTab[] = ['installed', 'store', 'settings', 'about']

function readTab(): ManagerTab {
  try {
    const stored = window.localStorage.getItem(TAB_KEY)
    if (stored && (TABS as string[]).includes(stored)) return stored as ManagerTab
  } catch {
    // Storage may be unavailable.
  }
  return 'installed'
}

const tab = ref<ManagerTab>(readTab())
const plugins = ref<ManagerPlugin[]>([])
const loading = ref(true)
const error = ref('')
const busyIds = ref<string[]>([])
const installing = ref(false)
const selectedId = ref<string | null>(null)
const settingsId = ref<string | null>(null)
const versions = ref<ManagerVersions | null>(null)
const loadingVersions = ref(false)
const logText = ref('')
const logLoading = ref(false)
const logError = ref('')
const storeRef = ref<{ refresh(): void } | null>(null)
const updateResult = ref<ManagerUpdateCheckResult | null>(null)
const updateChecking = ref(false)
const updateManualCheck = ref(false)
const updateModalOpen = ref(false)
const updateOpening = ref(false)
const ignoredUpdateVersion = ref<string | null>(readIgnoredUpdateVersion())

const appVersion = typeof __BILIWORKSHOP_VERSION__ === 'string' ? __BILIWORKSHOP_VERSION__ : '0.0.0'
const currentVersion = computed(() => versions.value?.host || appVersion)
const updateLatest = computed(() => updateLatestOrNull(updateResult.value))
const updateBannerVisible = computed(() =>
  shouldPromptUpdate(updateResult.value, ignoredUpdateVersion.value)
)
const aboutUpdateState = computed(() =>
  describeUpdateState(updateResult.value, updateChecking.value, updateManualCheck.value)
)

function onStorePluginsChanged(list: ManagerPlugin[]): void {
  plugins.value = Array.isArray(list) ? list : plugins.value
}

const paths = props.bridge.paths()
const selectedPlugin = computed(() => plugins.value.find((item) => item.id === selectedId.value) || null)
const settingsPlugin = computed(
  () => plugins.value.find((item) => item.id === settingsId.value) || null
)

function errMessage(value: unknown): string {
  if (value instanceof Error) return value.message
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function notify(type: 'success' | 'error' | 'info', text: string): void {
  if (type === 'success') message.success(text)
  else if (type === 'error') message.error(text)
  else message.info(text)
}

async function loadVersions(): Promise<void> {
  if (loadingVersions.value) return
  loadingVersions.value = true
  try {
    versions.value = await props.bridge.versions()
  } catch {
    // Version info is best-effort.
  } finally {
    loadingVersions.value = false
  }
}

async function checkUpdate(force: boolean): Promise<void> {
  if (updateChecking.value) return
  if (typeof props.bridge.checkUpdate !== 'function') return
  if (force) updateManualCheck.value = true
  updateChecking.value = true
  try {
    const result = await props.bridge.checkUpdate({
      force,
      customMirrors: readCustomMirrors()
    })
    updateResult.value = result ?? null
  } catch (cause) {
    updateResult.value = {
      status: 'error',
      currentVersion: currentVersion.value,
      checkedAt: null,
      latest: null,
      error: errMessage(cause)
    }
  } finally {
    updateChecking.value = false
  }
}

function openUpdateModal(): void {
  if (!updateLatest.value) return
  updateModalOpen.value = true
}

function closeUpdateModal(): void {
  updateModalOpen.value = false
}

function ignoreUpdateVersion(version: string): void {
  if (!version) return
  ignoredUpdateVersion.value = version
  writeIgnoredUpdateVersion(version)
  updateModalOpen.value = false
}

function dismissUpdateBanner(): void {
  const version = updateLatest.value?.version
  if (version) ignoreUpdateVersion(version)
}

async function downloadUpdate(url: string): Promise<void> {
  if (updateOpening.value) return
  updateOpening.value = true
  try {
    if (props.bridge.storeOpenExternal) {
      await props.bridge.storeOpenExternal(url)
    } else if (!window.open(url, '_blank', 'noopener,noreferrer')) {
      notify('error', '打开下载页面失败，请稍后重试')
    }
  } catch (cause) {
    notify('error', `打开下载页面失败：${errMessage(cause)}`)
  } finally {
    updateOpening.value = false
  }
}

async function refresh(showSkeleton = true): Promise<void> {
  if (showSkeleton) loading.value = true
  error.value = ''
  try {
    const list = await props.bridge.listPlugins()
    plugins.value = Array.isArray(list) ? list : []
    if (selectedId.value && !plugins.value.some((item) => item.id === selectedId.value)) {
      closeDrawer()
    }
    if (settingsId.value && !plugins.value.some((item) => item.id === settingsId.value)) {
      closeSettings()
    }
  } catch (cause) {
    error.value = `读取插件列表失败：${errMessage(cause)}`
  } finally {
    loading.value = false
  }
}

async function togglePlugin(plugin: ManagerPlugin, enabled: boolean): Promise<void> {
  if (busyIds.value.includes(plugin.id)) return
  busyIds.value = [...busyIds.value, plugin.id]
  try {
    const next = await props.bridge.setEnabled(plugin.id, enabled)
    plugins.value = Array.isArray(next) ? next : await props.bridge.listPlugins()
    notify('success', `${enabled ? '已启用' : '已禁用'} ${plugin.name}`)
  } catch (cause) {
    notify('error', `操作失败：${errMessage(cause)}`)
  } finally {
    busyIds.value = busyIds.value.filter((id) => id !== plugin.id)
  }
}

let uninstallDialogOpen = false

function askUninstall(plugin: ManagerPlugin): void {
  if (uninstallDialogOpen || busyIds.value.includes(plugin.id)) return
  uninstallDialogOpen = true
  modal.confirm({
    title: `卸载 ${plugin.name}？`,
    content: '将删除插件的安装目录，此操作不可撤销。插件的本地存储数据会保留在数据目录中。',
    okText: '卸载插件',
    okType: 'danger',
    cancelText: '取消',
    centered: true,
    width: 440,
    onCancel: () => {
      uninstallDialogOpen = false
    },
    onOk: async () => {
      busyIds.value = [...busyIds.value, plugin.id]
      try {
        const next = await props.bridge.uninstall(plugin.id)
        plugins.value = Array.isArray(next) ? next : await props.bridge.listPlugins()
        if (selectedId.value === plugin.id) closeDrawer()
        if (settingsId.value === plugin.id) closeSettings()
        notify('success', `已卸载 ${plugin.name}`)
      } catch (cause) {
        notify('error', `卸载失败：${errMessage(cause)}`)
      } finally {
        busyIds.value = busyIds.value.filter((id) => id !== plugin.id)
        uninstallDialogOpen = false
      }
    }
  })
}

async function installZip(): Promise<void> {
  if (installing.value) return
  installing.value = true
  try {
    const before = snapshotInstalledPlugins(plugins.value)
    const next = await props.bridge.pickInstall()
    const list = Array.isArray(next) ? next : await props.bridge.listPlugins()
    const { added, updated } = diffInstalledPlugins(before, list)
    plugins.value = list
    if (added.length > 0 || updated.length > 0) {
      const parts: string[] = []
      if (added.length > 0) {
        parts.push(`已安装 ${added.map((item) => item.name).join('、')}`)
      }
      if (updated.length > 0) {
        parts.push(
          `已更新 ${updated.map((item) => `${item.name} ${item.version}`).join('、')}`
        )
      }
      notify('success', parts.join('，'))
    }
  } catch (cause) {
    notify('error', `安装失败：${errMessage(cause)}`)
  } finally {
    installing.value = false
  }
}

async function loadLog(id: string): Promise<void> {
  logLoading.value = true
  logError.value = ''
  try {
    const text = await props.bridge.pluginLog(id)
    if (selectedId.value === id) logText.value = typeof text === 'string' ? text : ''
  } catch (cause) {
    if (selectedId.value === id) logError.value = `读取日志失败：${errMessage(cause)}`
  } finally {
    if (selectedId.value === id) logLoading.value = false
  }
}

function openPlugin(id: string): void {
  selectedId.value = id
  logText.value = ''
  logError.value = ''
  void loadLog(id)
}

function closeDrawer(): void {
  selectedId.value = null
  logText.value = ''
  logError.value = ''
  logLoading.value = false
}

function openSettings(id: string): void {
  settingsId.value = id
}

function closeSettings(): void {
  settingsId.value = null
}

function refreshLog(): void {
  if (selectedId.value) void loadLog(selectedId.value)
}

async function openData(): Promise<void> {
  try {
    await props.bridge.openDataDir()
  } catch (cause) {
    notify('error', `打开数据目录失败：${errMessage(cause)}`)
  }
}

async function openLogs(): Promise<void> {
  try {
    await props.bridge.openLogsDir()
  } catch (cause) {
    notify('error', `打开日志目录失败：${errMessage(cause)}`)
  }
}

async function copyPath(payload: { text: string; label: string }): Promise<void> {
  try {
    await props.bridge.copyText(payload.text)
    notify('success', `已复制${payload.label}`)
  } catch (cause) {
    notify('error', `复制失败：${errMessage(cause)}`)
  }
}

function closePanel(): void {
  closeSettings()
  closeDrawer()
  emit('close')
  props.bridge.close()
}

watch(tab, (value) => {
  try {
    window.localStorage.setItem(TAB_KEY, value)
  } catch {
    // Ignore storage errors.
  }
  if (value !== 'installed') {
    closeDrawer()
    closeSettings()
  }
  if (value === 'settings' || value === 'about') void loadVersions()
})

function closeTransientUi(): void {
  closeDrawer()
  closeSettings()
}

onMounted(() => {
  void refresh(true)
  void loadVersions()
  void checkUpdate(false)
  window.addEventListener('biliworkshop:manager-hidden', closeTransientUi)
})

onBeforeUnmount(() => {
  window.removeEventListener('biliworkshop:manager-hidden', closeTransientUi)
})

defineExpose({
  refresh: () => {
    void refresh(false)
    void loadVersions()
  }
})
</script>

<template>
  <div class="bw-market relative flex h-full min-h-0 flex-col overflow-hidden bg-page">
    <MarketHeader
      :active-tab="tab"
      :plugin-count="plugins.length"
      :loading="loading"
      :busy="installing"
      @update:active-tab="tab = $event"
      @install="installZip"
      @refresh="refresh(true)"
      @open-data="openData"
      @open-logs="openLogs"
      @close="closePanel"
    />

    <div
      v-if="updateBannerVisible && updateLatest"
      class="bw-update-banner bw-rise"
      role="status"
    >
      <span class="bw-update-banner-dot" aria-hidden="true"></span>
      <span class="bw-update-banner-text">
        发现新版本 <strong class="tabular-nums">v{{ updateLatest.version }}</strong>
      </span>
      <span class="flex-1"></span>
      <Button type="primary" size="small" @click="openUpdateModal">查看更新</Button>
      <Button
        class="bw-icon-btn"
        type="text"
        size="small"
        shape="circle"
        aria-label="忽略此版本"
        @click="dismissUpdateBanner"
      >
        <template #icon><CloseOutlined /></template>
      </Button>
    </div>

    <main class="bw-scroll relative min-h-0 flex-1 overflow-y-auto">
      <InstalledView
        v-if="tab === 'installed'"
        :plugins="plugins"
        :loading="loading"
        :error="error"
        :busy-ids="busyIds"
        @open="openPlugin"
        @settings="openSettings"
        @toggle="togglePlugin"
        @uninstall="askUninstall"
        @install="installZip"
        @refresh="refresh(true)"
      />
      <StoreView
        v-else-if="tab === 'store'"
        ref="storeRef"
        :bridge="bridge"
        @plugins-changed="onStorePluginsChanged"
      />
      <SettingsView
        v-else-if="tab === 'settings'"
        :versions="versions"
        :paths="paths"
        :loading-versions="loadingVersions"
        @open-data="openData"
        @open-logs="openLogs"
        @copy="copyPath"
      />
      <AboutView
        v-else
        :versions="versions"
        :update-state="aboutUpdateState"
        :update-checking="updateChecking"
        @check-update="checkUpdate(true)"
        @view-update="openUpdateModal"
      />
    </main>

    <PluginDrawer
      :plugin="selectedPlugin"
      :busy="selectedPlugin ? busyIds.includes(selectedPlugin.id) : false"
      :log-text="logText"
      :log-loading="logLoading"
      :log-error="logError"
      @close="closeDrawer"
      @toggle="selectedPlugin && togglePlugin(selectedPlugin, $event)"
      @uninstall="selectedPlugin && askUninstall(selectedPlugin)"
      @refresh-log="refreshLog"
    />
    <PluginSettingsModal
      :bridge="bridge"
      :plugin="settingsPlugin"
      :open="settingsPlugin !== null"
      @close="closeSettings"
    />
    <UpdateModal
      :open="updateModalOpen"
      :latest="updateLatest"
      :current-version="currentVersion"
      :busy="updateOpening"
      @close="closeUpdateModal"
      @download="downloadUpdate"
      @ignore="ignoreUpdateVersion"
    />
  </div>
</template>
