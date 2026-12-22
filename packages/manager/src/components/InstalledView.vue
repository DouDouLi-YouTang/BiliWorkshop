<script setup lang="ts">
import { computed, h, ref } from 'vue'
import { Alert, Button, Empty, Input, Segmented, Skeleton } from 'antdv-next'
import { SearchOutlined } from '@antdv-next/icons'
import type { ManagerPlugin } from '../bridge'
import PluginCard from './PluginCard.vue'

const props = defineProps<{
  plugins: ManagerPlugin[]
  loading: boolean
  error: string
  busyIds: string[]
}>()

const emit = defineEmits<{
  (event: 'open', id: string): void
  (event: 'settings', id: string): void
  (event: 'toggle', plugin: ManagerPlugin, enabled: boolean): void
  (event: 'uninstall', plugin: ManagerPlugin): void
  (event: 'install'): void
  (event: 'refresh'): void
}>()

type FilterKey = 'all' | 'enabled' | 'disabled' | 'dev'

const search = ref('')
const filter = ref<FilterKey>('all')

const enabledCount = computed(() => props.plugins.filter((item) => item.enabled).length)
const disabledCount = computed(() => props.plugins.filter((item) => !item.enabled).length)
const devCount = computed(() => props.plugins.filter((item) => item.source === 'dev').length)

const filters = computed<Array<{ key: FilterKey; label: string; count: number }>>(() => [
  { key: 'all', label: '全部', count: props.plugins.length },
  { key: 'enabled', label: '已启用', count: enabledCount.value },
  { key: 'disabled', label: '已禁用', count: disabledCount.value },
  { key: 'dev', label: '开发插件', count: devCount.value }
])

const filterOptions = computed(() =>
  filters.value.map((item) => ({
    value: item.key,
    label: h('span', { class: 'bw-filter-label' }, [
      h('span', null, item.label),
      h('span', { class: 'bw-filter-count' }, String(item.count))
    ])
  }))
)

function onFilterChange(value: string | number): void {
  filter.value = value as FilterKey
}

const summary = computed(() => {
  const total = props.plugins.length
  if (total === 0) return '还没有安装任何插件'
  const parts = [`共 ${total} 个插件`, `${enabledCount.value} 个已启用`]
  if (devCount.value > 0) parts.push(`${devCount.value} 个开发插件`)
  return parts.join(' · ')
})

const filtered = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  return props.plugins.filter((plugin) => {
    if (filter.value === 'enabled' && !plugin.enabled) return false
    if (filter.value === 'disabled' && plugin.enabled) return false
    if (filter.value === 'dev' && plugin.source !== 'dev') return false
    if (!keyword) return true
    const haystack = [
      plugin.name,
      plugin.id,
      plugin.description || '',
      typeof plugin.author === 'string' ? plugin.author : plugin.author?.name || ''
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(keyword)
  })
})

const hasActiveFilter = computed(() => search.value.trim().length > 0 || filter.value !== 'all')

function resetFilters(): void {
  search.value = ''
  filter.value = 'all'
}
</script>

<template>
  <div class="bw-view">
    <div class="flex items-center justify-between gap-5">
      <div class="min-w-0">
        <h1 class="bw-page-title">已安装插件</h1>
        <p class="bw-page-summary">{{ summary }}</p>
      </div>

      <div class="w-[286px] shrink-0">
        <Input
          v-model:value="search"
          class="bw-search"
          placeholder="搜索插件名称、ID 或描述"
          allow-clear
          spellcheck="false"
          aria-label="搜索插件"
        >
          <template #prefix><SearchOutlined /></template>
        </Input>
      </div>
    </div>

    <div class="mt-5 flex items-center gap-3">
      <Segmented
        class="bw-filters"
        :value="filter"
        :options="filterOptions"
        @change="onFilterChange"
      />
    </div>

    <Alert
      v-if="error"
      class="mt-4"
      type="error"
      show-icon
      :title="error"
      role="alert"
    >
      <template #action>
        <Button type="link" size="small" @click="emit('refresh')">重试</Button>
      </template>
    </Alert>

    <div v-if="loading && plugins.length === 0" class="bw-card-grid mt-4" aria-label="加载中">
      <div v-for="index in 6" :key="index" class="bw-skeleton-card bw-pulse">
        <div class="aspect-[16/9] w-full bg-subtle"></div>
        <div class="p-4">
          <Skeleton active :title="{ width: '55%' }" :paragraph="{ rows: 2, width: ['100%', '72%'] }" />
        </div>
      </div>
    </div>

    <div v-else-if="filtered.length > 0" class="bw-card-grid mt-4">
      <PluginCard
        v-for="plugin in filtered"
        :key="plugin.id"
        :plugin="plugin"
        :busy="busyIds.includes(plugin.id)"
        @open="emit('open', plugin.id)"
        @settings="emit('settings', plugin.id)"
        @toggle="emit('toggle', plugin, $event)"
        @uninstall="emit('uninstall', plugin)"
      />
    </div>

    <div v-else-if="plugins.length === 0" class="bw-panel mt-5 px-6 py-10">
      <Empty>
        <template #image>
          <svg class="h-[112px] w-[140px]" viewBox="0 0 140 112" fill="none" aria-hidden="true">
            <rect x="22" y="20" width="96" height="64" rx="16" fill="#00aeec" fill-opacity="0.1" />
            <rect x="16" y="28" width="100" height="64" rx="16" fill="var(--bw-card)" stroke="#00aeec" stroke-opacity="0.28" stroke-width="2" />
            <path d="M16 44c0-8.8 7.2-16 16-16h68c8.8 0 16 7.2 16 16v10H16V44Z" fill="#00aeec" fill-opacity="0.14" />
            <circle cx="54" cy="64" r="14" fill="#fb7299" fill-opacity="0.18" />
            <path d="M54 58v12M48 64h12" stroke="#fb7299" stroke-width="2.6" stroke-linecap="round" />
            <rect x="76" y="58" width="24" height="5" rx="2.5" fill="#00aeec" fill-opacity="0.35" />
            <rect x="76" y="67" width="16" height="5" rx="2.5" fill="#00aeec" fill-opacity="0.2" />
            <circle cx="118" cy="24" r="10" fill="#fb7299" fill-opacity="0.16" />
            <path d="M118 19v10M113 24h10" stroke="#fb7299" stroke-width="2.2" stroke-linecap="round" />
          </svg>
        </template>
        <template #description>
          <div class="mx-auto max-w-[42ch]">
            <div class="text-[16px] font-bold text-ink">还没有插件</div>
            <p class="mt-1.5 text-[14px] leading-relaxed text-muted">
              安装本地 zip 插件包，或把开发插件放进 plugins-dev 目录后刷新列表。
            </p>
          </div>
        </template>
        <div class="mt-5 flex items-center justify-center gap-2.5">
          <Button type="primary" @click="emit('install')">安装 zip</Button>
          <Button @click="emit('refresh')">刷新列表</Button>
        </div>
      </Empty>
    </div>

    <div v-else class="bw-panel mt-5 px-6 py-10">
      <Empty>
        <template #image>
          <span class="grid h-16 w-16 place-items-center rounded-full bg-subtle text-faint">
            <svg class="h-7 w-7" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.2" stroke="currentColor" stroke-width="1.8" />
              <path d="m15.4 15.4 4.2 4.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
            </svg>
          </span>
        </template>
        <template #description>
          <div class="mx-auto text-center">
            <div class="text-[16px] font-bold text-ink">没有找到匹配的插件</div>
            <p class="mt-1.5 text-[14px] text-muted">试试更换关键词，或清空当前筛选条件。</p>
          </div>
        </template>
        <Button v-if="hasActiveFilter" class="mt-4" @click="resetFilters">重置筛选</Button>
      </Empty>
    </div>
  </div>
</template>
