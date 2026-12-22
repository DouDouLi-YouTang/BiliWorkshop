<script setup lang="ts">
import { computed, h } from 'vue'
import { Button, Segmented, Tooltip } from 'antdv-next'
import {
  CloseOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  ImportOutlined,
  ReloadOutlined
} from '@antdv-next/icons'
import type { ManagerTab } from '../bridge'

const props = defineProps<{
  activeTab: ManagerTab
  pluginCount: number
  loading: boolean
  busy: boolean
}>()

const emit = defineEmits<{
  (event: 'update:activeTab', tab: ManagerTab): void
  (event: 'install'): void
  (event: 'refresh'): void
  (event: 'open-data'): void
  (event: 'open-logs'): void
  (event: 'close'): void
}>()

const tabs: Array<{ key: ManagerTab; label: string }> = [
  { key: 'installed', label: '已安装' },
  { key: 'store', label: '商店' },
  { key: 'settings', label: '设置' },
  { key: 'about', label: '关于' }
]

const options = computed(() =>
  tabs.map((tab) => ({
    value: tab.key,
    label:
      tab.key === 'installed'
        ? h('span', { class: 'bw-nav-label' }, [
            tab.label,
            h('span', { class: 'bw-nav-count' }, String(props.pluginCount))
          ])
        : tab.label
  }))
)

function onTabChange(value: string | number): void {
  emit('update:activeTab', value as ManagerTab)
}
</script>

<template>
  <header class="bw-header relative z-20 flex h-16 shrink-0 items-center gap-6 px-5">
    <div class="flex shrink-0 items-center gap-2.5">
      <span
        class="bw-brand-gradient grid h-9 w-9 place-items-center rounded-[11px] text-white shadow-[0_8px_18px_-8px_rgba(0,174,236,0.65)]"
        aria-hidden="true"
      >
        <svg class="h-[19px] w-[19px]" viewBox="0 0 20 20" fill="none">
          <path d="M10 2.4 17.6 6.4 10 10.4 2.4 6.4 10 2.4Z" fill="currentColor" />
          <path
            d="m3.8 10 6.2 3.2 6.2-3.2"
            stroke="currentColor"
            stroke-opacity="0.68"
            stroke-width="1.9"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <path
            d="m3.8 13.4 6.2 3.2 6.2-3.2"
            stroke="currentColor"
            stroke-opacity="0.36"
            stroke-width="1.9"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </span>
      <div class="leading-tight">
        <div class="bw-brand-name">哔哩工坊</div>
        <div class="bw-brand-sub">插件市场</div>
      </div>
    </div>

    <nav class="flex min-w-0 items-center" aria-label="插件市场导航">
      <Segmented
        class="bw-nav"
        :value="activeTab"
        :options="options"
        @change="onTabChange"
      />
    </nav>

    <div class="flex-1"></div>

    <div class="flex shrink-0 items-center gap-1">
      <Button type="primary" :loading="busy" @click="emit('install')">
        <template #icon><ImportOutlined /></template>
        安装 zip
      </Button>

      <span class="bw-header-divider ml-2" aria-hidden="true"></span>

      <Tooltip title="刷新插件列表" placement="bottom" :mouse-enter-delay="0.3">
        <Button
          class="bw-icon-btn"
          type="text"
          shape="circle"
          :loading="loading"
          aria-label="刷新插件列表"
          @click="emit('refresh')"
        >
          <template #icon><ReloadOutlined /></template>
        </Button>
      </Tooltip>
      <Tooltip title="打开数据目录" placement="bottom" :mouse-enter-delay="0.3">
        <Button
          class="bw-icon-btn"
          type="text"
          shape="circle"
          aria-label="打开数据目录"
          @click="emit('open-data')"
        >
          <template #icon><FolderOpenOutlined /></template>
        </Button>
      </Tooltip>
      <Tooltip title="打开日志目录" placement="bottom" :mouse-enter-delay="0.3">
        <Button
          class="bw-icon-btn"
          type="text"
          shape="circle"
          aria-label="打开日志目录"
          @click="emit('open-logs')"
        >
          <template #icon><FileTextOutlined /></template>
        </Button>
      </Tooltip>
      <span class="bw-header-divider" aria-hidden="true"></span>
      <Tooltip title="关闭插件市场" placement="bottom" :mouse-enter-delay="0.3">
        <Button
          class="bw-icon-btn"
          type="text"
          shape="circle"
          aria-label="关闭插件市场"
          @click="emit('close')"
        >
          <template #icon><CloseOutlined /></template>
        </Button>
      </Tooltip>
    </div>
  </header>
</template>
