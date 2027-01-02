<script setup lang="ts">
import { computed, h, onMounted, ref } from 'vue'
import {
  Alert,
  App as AntApp,
  Button,
  Empty,
  Input,
  Popconfirm,
  Segmented,
  Skeleton,
  Tag,
  Tooltip
} from 'antdv-next'
import {
  ReloadOutlined,
  SearchOutlined,
  SettingOutlined
} from '@antdv-next/icons'
import type {
  ManagerBridge,
  ManagerPlugin,
  ManagerStoreCatalog,
  ManagerStorePlugin
} from '../bridge'
import { filterStorePlugins, type StoreFilter } from '../lib/store'
import StoreCard from './StoreCard.vue'
import StoreConsentModal from './StoreConsentModal.vue'
import StoreDrawer from './StoreDrawer.vue'
import type { ManagerStoreInstallPreview } from '../bridge'

const props = defineProps<{
  bridge: ManagerBridge
}>()

const emit = defineEmits<{
  (event: 'plugins-changed', plugins: ManagerPlugin[]): void
  (event: 'open-mirrors'): void
}>()

const { message } = AntApp.useApp()

const loading = ref(false)
const loaded = ref(false)
const error = ref('')
const catalog = ref<ManagerStoreCatalog | null>(null)
const search = ref('')
const filter = ref<StoreFilter>('all')
const selectedId = ref<string | null>(null)
const busyId = ref('')
const consent = ref<{ open: boolean; preview: ManagerStoreInstallPreview | null }>({
  open: false,
  preview: null
})

const plugins = computed<ManagerStorePlugin[]>(() => catalog.value?.plugins || [])
const selectedPlugin = computed(
  () => plugins.value.find((plugin) => plugin.id === selectedId.value) || null
)
const hostVersion = computed(() => catalog.value?.hostVersion || '')
const supportedApiVersions = computed(() => catalog.value?.supportedApiVersions || [])

const communityCount = computed(() => plugins.value.filter((item) => item.zone === 'community').length)
const unreviewedCount = computed(() => plugins.value.filter((item) => item.zone === 'unreviewed').length)
const updateCount = computed(() => plugins.value.filter((item) => item.updateAvailable).length)

const filterOptions = computed(() =>
  [
    { key: 'all' as StoreFilter, label: '全部', count: plugins.value.length },
    { key: 'community' as StoreFilter, label: 'biliworkshop社区', count: communityCount.value },
    { key: 'unreviewed' as StoreFilter, label: '未审核', count: unreviewedCount.value }
  ].map((item) => ({
    value: item.key,
    label: h('span', { class: 'bw-filter-label' }, [
      h('span', null, item.label),
      h('span', { class: 'bw-filter-count' }, String(item.count))
    ])
  }))
)

const filtered = computed(() =>
  filterStorePlugins(plugins.value, { filter: filter.value, search: search.value })
)

function errMessage(value: unknown): string {
  if (value instanceof Error) return value.message
  if (typeof value === 'string') return value
  return String(value)
}

const isOfflineFallback = computed(() => {
  const sections = catalog.value?.sections
  if (!sections) return false
  return (
    sections.registry.sourceKind === 'snapshot' ||
    sections.community.sourceKind === 'snapshot'
  )
})

async function loadCatalog(showSkeleton = true): Promise<void> {
  if (!props.bridge.storeCatalog) {
    error.value = '当前 Host 不支持商店功能'
    loaded.value = true
    return
  }
  if (loading.value) return
  if (showSkeleton) loading.value = true
  error.value = ''
  try {
    const next = await props.bridge.storeCatalog({})
    catalog.value = next
    if (Array.isArray(next.autoUpdated) && next.autoUpdated.length > 0) {
      message.success(`已自动更新 ${next.autoUpdated.length} 个社区插件`)
      if (props.bridge.listPlugins) {
        const list = await props.bridge.listPlugins()
        if (Array.isArray(list)) emit('plugins-changed', list)
      }
    }
    if (Array.isArray(next.autoUpdateErrors) && next.autoUpdateErrors.length > 0) {
      message.warning(`${next.autoUpdateErrors.length} 个社区插件自动更新失败`)
    }
  } catch (cause) {
    error.value = `读取商店索引失败：${errMessage(cause)}`
  } finally {
    loading.value = false
    loaded.value = true
  }
}

function onFilterChange(value: string | number): void {
  filter.value = value as StoreFilter
}

function openDetail(id: string): void {
  selectedId.value = id
}

function closeDetail(): void {
  selectedId.value = null
}

function openMirrors(): void {
  emit('open-mirrors')
}

function requestInstall(plugin: ManagerStorePlugin): void {
  void prepare(plugin, 'install')
}

function requestUpdate(plugin: ManagerStorePlugin): void {
  void prepare(plugin, 'update')
}

async function prepare(plugin: ManagerStorePlugin, mode: 'install' | 'update'): Promise<void> {
  if (!props.bridge.storePrepareInstall) {
    message.error('当前 Host 不支持商店安装')
    return
  }
  if (busyId.value) return
  busyId.value = plugin.id
  try {
    const preview = await props.bridge.storePrepareInstall({
      zone: plugin.zone,
      id: plugin.id,
      npmPackage: plugin.npmPackage,
      version: plugin.version,
      sha256: plugin.sha256,
      repository: plugin.repository,
      apiVersion: plugin.apiVersion,
      mode
    })
    consent.value = { open: true, preview }
  } catch (cause) {
    message.error(`${mode === 'update' ? '准备更新' : '准备安装'}失败：${errMessage(cause)}`)
  } finally {
    busyId.value = ''
  }
}

function cancelConsent(): void {
  consent.value = { open: false, preview: null }
}

async function confirmConsent(confirmedPermissionKeys: string[]): Promise<void> {
  const preview = consent.value.preview
  if (!preview || !props.bridge.storeCommitInstall) return
  if (busyId.value) return
  busyId.value = preview.id
  try {
    const list = await props.bridge.storeCommitInstall({
      token: preview.token,
      confirmed: true,
      confirmedPermissionKeys
    })
    consent.value = { open: false, preview: null }
    message.success(
      preview.mode === 'update'
        ? `已更新 ${preview.name} 到 v${preview.version}`
        : `已安装 ${preview.name} v${preview.version}`
    )
    if (Array.isArray(list)) emit('plugins-changed', list)
    await loadCatalog(false)
  } catch (cause) {
    message.error(`${preview.mode === 'update' ? '更新' : '安装'}失败：${errMessage(cause)}`)
  } finally {
    busyId.value = ''
  }
}

async function rollback(plugin: ManagerStorePlugin): Promise<void> {
  if (!props.bridge.storeRollback) return
  if (busyId.value) return
  busyId.value = plugin.id
  try {
    const list = await props.bridge.storeRollback(plugin.id)
    message.success(`已将 ${plugin.name} 回滚到 v${plugin.rollbackVersion || ''}`)
    if (Array.isArray(list)) emit('plugins-changed', list)
    await loadCatalog(false)
  } catch (cause) {
    message.error(`回滚失败：${errMessage(cause)}`)
  } finally {
    busyId.value = ''
  }
}

async function report(plugin: ManagerStorePlugin): Promise<void> {
  try {
    if (props.bridge.storeOpenReport) {
      const url = await props.bridge.storeOpenReport({
        id: plugin.id,
        name: plugin.name,
        version: plugin.version,
        repository: plugin.repository,
        npmPackage: plugin.npmPackage,
        zone: plugin.zone
      })
      message.info('已打开 GitHub 举报页面')
      void url
      return
    }
    if (props.bridge.storeOpenExternal) {
      await props.bridge.storeOpenExternal(
        `https://github.com/BiliWorkshop/BiliWorkshop/issues/new?title=${encodeURIComponent(`[插件举报] ${plugin.id}@${plugin.version}`)}`
      )
      message.info('已打开 GitHub 举报页面')
      return
    }
    message.error('当前 Host 不支持打开外部链接')
  } catch (cause) {
    message.error(`打开举报页面失败：${errMessage(cause)}`)
  }
}

async function openExternal(url: string): Promise<void> {
  try {
    if (props.bridge.storeOpenExternal) {
      await props.bridge.storeOpenExternal(url)
    } else {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  } catch (cause) {
    message.error(`打开链接失败：${errMessage(cause)}`)
  }
}

function installLocalZip(): void {
  void (async () => {
    if (!props.bridge.pickInstall) return
    try {
      const list = await props.bridge.pickInstall()
      if (Array.isArray(list)) emit('plugins-changed', list)
    } catch (cause) {
      message.error(`安装失败：${errMessage(cause)}`)
    }
  })()
}

onMounted(() => {
  void loadCatalog(true)
})

defineExpose({
  refresh: () => {
    void loadCatalog(false)
  }
})
</script>

<template>
  <div class="bw-view">
    <div class="flex items-center justify-between gap-5">
      <div class="min-w-0">
        <h1 class="bw-page-title">插件商店</h1>
        <p class="bw-page-summary">
          浏览与安装社区或第三方插件，未审核插件安装前需确认权限。
          <template v-if="updateCount > 0">有 {{ updateCount }} 个插件可更新。</template>
        </p>
      </div>

      <div class="flex w-[380px] shrink-0 items-center gap-2">
        <Input
          v-model:value="search"
          class="bw-search"
          placeholder="搜索插件名称、作者或描述"
          allow-clear
          spellcheck="false"
          aria-label="搜索商店插件"
        >
          <template #prefix><SearchOutlined /></template>
        </Input>
        <Tooltip title="网络与镜像设置">
          <Button
            shape="circle"
            aria-label="网络与镜像设置"
            @click="openMirrors"
          >
            <template #icon><SettingOutlined /></template>
          </Button>
        </Tooltip>
        <Tooltip title="刷新商店索引">
          <Button
            shape="circle"
            aria-label="刷新商店索引"
            :loading="loading"
            @click="loadCatalog(false)"
          >
            <template #icon><ReloadOutlined /></template>
          </Button>
        </Tooltip>
      </div>
    </div>

    <div class="mt-5 flex flex-wrap items-center gap-3">
      <Segmented
        class="bw-filters"
        :value="filter"
        :options="filterOptions"
        @change="onFilterChange"
      />
      <span class="text-[12px] text-faint">排序：社区置顶 → 最近更新</span>
    </div>

    <Alert
      v-if="isOfflineFallback"
      class="mt-4"
      type="warning"
      show-icon
      title="当前无法连接在线商店，显示的是内置离线列表，可稍后刷新或检查网络设置。"
    >
      <template #action>
        <Button type="link" size="small" @click="openMirrors">网络设置</Button>
      </template>
    </Alert>

    <Alert v-if="error" class="mt-4" type="error" show-icon :title="error" role="alert">
      <template #action>
        <Button type="link" size="small" @click="loadCatalog(false)">重试</Button>
      </template>
    </Alert>

    <div v-if="loading && !catalog" class="bw-card-grid mt-4" aria-label="加载中">
      <div v-for="index in 6" :key="index" class="bw-skeleton-card bw-pulse">
        <div class="aspect-[16/9] w-full bg-subtle"></div>
        <div class="p-4">
          <Skeleton active :title="{ width: '55%' }" :paragraph="{ rows: 2, width: ['100%', '72%'] }" />
        </div>
      </div>
    </div>

    <div v-else-if="filtered.length > 0" class="bw-card-grid mt-4">
      <StoreCard
        v-for="plugin in filtered"
        :key="plugin.id"
        :plugin="plugin"
        :busy="busyId === plugin.id"
        @open="openDetail(plugin.id)"
        @install="requestInstall(plugin)"
        @update="requestUpdate(plugin)"
        @rollback="rollback(plugin)"
      />
    </div>

    <div v-else-if="loaded && plugins.length === 0" class="bw-panel mt-5 px-6 py-10">
      <Empty>
        <template #description>
          <div class="mx-auto max-w-[52ch]">
            <div class="text-[16px] font-bold text-ink">商店里还没有插件</div>
            <p class="mt-1.5 text-[14px] leading-relaxed text-muted">
              暂时没有获取到插件列表，可以检查网络后刷新，或直接安装本地 zip 插件包。
            </p>
          </div>
        </template>
        <div class="mt-5 flex items-center justify-center gap-2.5">
          <Button type="primary" :loading="loading" @click="loadCatalog(false)">刷新商店</Button>
          <Button @click="installLocalZip">安装本地 zip</Button>
        </div>
      </Empty>
    </div>

    <div v-else-if="loaded" class="bw-panel mt-5 px-6 py-10">
      <Empty>
        <template #description>
          <div class="mx-auto text-center">
            <div class="text-[16px] font-bold text-ink">没有找到匹配的插件</div>
            <p class="mt-1.5 text-[14px] text-muted">试试更换关键词或切换区域筛选。</p>
          </div>
        </template>
        <Button
          v-if="search || filter !== 'all'"
          class="mt-4"
          @click="
            search = '';
            filter = 'all'
          "
        >
          重置筛选
        </Button>
      </Empty>
    </div>

    <p class="mt-6 text-[12px] leading-relaxed text-faint">
      社区插件会自动更新；未审核插件安装或更新前需手动确认权限。如遇问题插件，可在详情页点击「举报」。
    </p>

    <StoreDrawer
      :plugin="selectedPlugin"
      :busy="selectedPlugin ? busyId === selectedPlugin.id : false"
      :host-version="hostVersion"
      :supported-api-versions="supportedApiVersions"
      @close="closeDetail"
      @install="selectedPlugin && requestInstall(selectedPlugin)"
      @update="selectedPlugin && requestUpdate(selectedPlugin)"
      @rollback="selectedPlugin && rollback(selectedPlugin)"
      @report="selectedPlugin && report(selectedPlugin)"
      @open-external="openExternal"
    />

    <StoreConsentModal
      :open="consent.open"
      :preview="consent.preview"
      :busy="Boolean(busyId)"
      @cancel="cancelConsent"
      @confirm="confirmConsent"
    />
  </div>
</template>
