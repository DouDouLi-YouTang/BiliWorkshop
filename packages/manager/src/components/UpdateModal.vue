<script setup lang="ts">
import { computed } from 'vue'
import { Button, Modal, Tag } from 'antdv-next'
import { DownloadOutlined } from '@antdv-next/icons'
import type { ManagerUpdateLatest } from '../bridge'
import { formatUpdateDate, formatUpdateSize, normalizeUpdateNotes } from '../lib/update'

const props = defineProps<{
  open: boolean
  latest: ManagerUpdateLatest | null
  currentVersion: string
  busy?: boolean
}>()

const emit = defineEmits<{
  (event: 'close'): void
  (event: 'download', url: string): void
  (event: 'ignore', version: string): void
}>()

const notes = computed(() => normalizeUpdateNotes(props.latest?.notes))
const published = computed(() => formatUpdateDate(props.latest?.publishedAt))
const size = computed(() => formatUpdateSize(props.latest?.size))
const publishedTitle = computed(() => {
  const value = props.latest?.publishedAt
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
})

function close(): void {
  if (props.busy) return
  emit('close')
}

function ignore(): void {
  if (props.busy || !props.latest) return
  emit('ignore', props.latest.version)
}

function download(): void {
  if (props.busy || !props.latest?.downloadUrl) return
  emit('download', props.latest.downloadUrl)
}
</script>

<template>
  <Modal
    class="bw-update-modal"
    :open="open && latest !== null"
    :width="560"
    centered
    :destroy-on-hidden="true"
    :mask-closable="!busy"
    :closable="!busy"
    @cancel="close"
  >
    <template #title>
      <div class="flex flex-wrap items-center gap-2">
        <span>发现新版本</span>
        <Tag color="blue" :bordered="false" class="tabular-nums">v{{ latest?.version }}</Tag>
      </div>
    </template>

    <template v-if="latest">
      <div class="bw-store-update-box">
        <div class="bw-store-kv">
          <span>当前版本</span>
          <code>v{{ currentVersion }}</code>
        </div>
        <div class="bw-store-kv">
          <span>最新版本</span>
          <code>v{{ latest.version }}</code>
        </div>
        <div v-if="published" class="bw-store-kv">
          <span>发布日期</span>
          <code :title="publishedTitle">{{ published }}</code>
        </div>
        <div v-if="size" class="bw-store-kv">
          <span>安装包大小</span>
          <code>{{ size }}</code>
        </div>
      </div>

      <section class="mt-4">
        <h3 class="bw-section-title !mb-2">更新内容</h3>
        <div class="bw-update-notes bw-scroll" :class="{ 'is-empty': !notes }">
          {{ notes || '暂无更新说明。' }}
        </div>
      </section>

      <p class="mt-3 text-[12px] leading-relaxed text-faint">
        将打开 GitHub Releases 下载页面，下载安装包后运行即可完成更新；已安装的插件和设置会保留。
      </p>
    </template>

    <template #footer>
      <div class="flex items-center justify-between gap-3">
        <Button type="text" class="!px-1" :disabled="busy" @click="ignore">忽略此版本</Button>
        <div class="flex items-center gap-2">
          <Button :disabled="busy" @click="close">稍后提醒</Button>
          <Button type="primary" :disabled="busy || !latest?.downloadUrl" @click="download">
            <template #icon><DownloadOutlined /></template>
            前往下载
          </Button>
        </div>
      </div>
    </template>
  </Modal>
</template>
