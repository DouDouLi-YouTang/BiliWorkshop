<script setup lang="ts">
import { computed } from 'vue'
import { Alert, Button, Modal, Progress, Tag } from 'antdv-next'
import {
  CheckCircleOutlined,
  CopyOutlined,
  DownloadOutlined,
  ExportOutlined,
  ReloadOutlined,
  SettingOutlined,
  SyncOutlined
} from '@antdv-next/icons'
import type {
  ManagerUpdateInstallResult,
  ManagerUpdateLatest,
  ManagerUpdateProgress
} from '../bridge'
import { formatDate } from '../lib/format'
import {
  formatProgressBytes,
  formatUpdateSize,
  normalizeUpdateNotes
} from '../lib/update'

const props = defineProps<{
  open: boolean
  latest: ManagerUpdateLatest | null
  currentVersion: string
  installMode: 'runtime' | 'installer'
  installSize: number
  installReason?: string
  installing: boolean
  progress: ManagerUpdateProgress | null
  installError: ManagerUpdateInstallResult | null
  pendingRestart: { version: string; mode: 'runtime'; aMode: boolean } | null
  restarting?: boolean
  fallbackUrl?: string
}>()

const emit = defineEmits<{
  (event: 'close'): void
  (event: 'install'): void
  (event: 'cancel-install'): void
  (event: 'restart'): void
  (event: 'ignore', version: string): void
  (event: 'open-mirrors'): void
  (event: 'open-external', url: string): void
  (event: 'copy-url', url: string): void
}>()

const notes = computed(() => normalizeUpdateNotes(props.latest?.notes))
const published = computed(() => formatDate(props.latest?.publishedAt))
const sizeText = computed(() => formatUpdateSize(props.installSize || props.latest?.size))
const publishedTitle = computed(() => {
  const value = props.latest?.publishedAt
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
})

const isPendingRestart = computed(() => Boolean(props.pendingRestart))
const isErrorState = computed(() => !props.installing && !isPendingRestart.value && Boolean(props.installError))
const lockedOpen = computed(() => props.installing || Boolean(props.restarting))

const displayVersion = computed(
  () => props.pendingRestart?.version || props.latest?.version || ''
)

const progressPercent = computed(() => {
  const raw = props.progress?.percent
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.min(100, Math.round(raw)))
  }
  return 0
})

const progressBytesText = computed(() =>
  formatProgressBytes(props.progress?.loaded, props.progress?.total ?? (props.installSize || undefined))
)

const failedAttempts = computed(() =>
  (props.installError?.attempts || []).filter((item) => !item.ok)
)

function close(): void {
  if (lockedOpen.value) return
  emit('close')
}

function ignore(): void {
  if (props.latest) emit('ignore', props.latest.version)
}
</script>

<template>
  <Modal
    class="bw-update-modal"
    :open="open"
    :width="560"
    centered
    :destroy-on-hidden="true"
    :mask-closable="!lockedOpen"
    :closable="!lockedOpen"
    @cancel="close"
  >
    <template #title>
      <div class="flex flex-wrap items-center gap-2">
        <span>{{ isPendingRestart ? '更新已准备就绪' : '发现新版本' }}</span>
        <Tag v-if="displayVersion" color="blue" :bordered="false" class="tabular-nums">
          v{{ displayVersion }}
        </Tag>
        <Tag v-if="!isPendingRestart" :color="installMode === 'runtime' ? 'cyan' : 'orange'" :bordered="false">
          {{ installMode === 'runtime' ? '站内热更新' : '安装器升级' }}
        </Tag>
      </div>
    </template>

    <template v-if="isPendingRestart && pendingRestart">
      <Alert
        type="success"
        show-icon
        :title="`新版本 v${pendingRestart.version} 已校验并准备完成`"
      >
        <template #icon><CheckCircleOutlined /></template>
        <p v-if="pendingRestart.aMode" class="text-[13px] leading-relaxed">
          当前以 A 模式（调试注入）运行，新版本运行时文件已更新到本机；请先退出哔哩哔哩客户端，再通过 BiliWorkshop 安装器重新启动。
        </p>
        <p v-else class="text-[13px] leading-relaxed">
          运行时更新已就绪，重启哔哩哔哩客户端后即可切换至新版本；已安装的插件与设置会全部保留。
        </p>
      </Alert>

      <div v-if="notes" class="mt-4">
        <h3 class="bw-section-title !mb-2">更新内容</h3>
        <div class="bw-update-notes bw-scroll">{{ notes }}</div>
      </div>
    </template>

    <template v-else-if="latest">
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
        <div v-if="sizeText" class="bw-store-kv">
          <span>更新大小</span>
          <code>{{ sizeText }}</code>
        </div>
      </div>

      <div v-if="installing" class="mt-4 rounded-xl border border-line-soft bg-subtle p-3.5">
        <div class="flex items-center justify-between gap-2 text-[13px]">
          <span class="font-medium text-ink">
            {{ progress?.message || '正在准备下载更新…' }}
          </span>
          <span v-if="progressBytesText" class="shrink-0 tabular-nums text-muted">
            {{ progressBytesText }}
          </span>
        </div>
        <Progress
          class="mt-2"
          :percent="progressPercent"
          status="active"
          :show-info="true"
          size="small"
        />
        <p v-if="progress?.sourceLabel" class="mt-1.5 text-[12px] text-faint">
          当前通道：{{ progress.sourceLabel }}
        </p>
      </div>

      <Alert
        v-else-if="isErrorState && installError"
        class="mt-4"
        type="error"
        show-icon
        :title="installError.sha256Mismatch ? '文件完整性校验失败' : '站内下载更新失败'"
      >
        <p class="text-[13px] leading-relaxed">{{ installError.error }}</p>
        <ul v-if="failedAttempts.length > 0" class="mt-2 space-y-1 text-[12px] text-muted">
          <li v-for="attempt in failedAttempts" :key="attempt.id" class="break-all">
            {{ attempt.label }}：{{ attempt.error || '失败' }}
          </li>
        </ul>
        <div
          v-if="!installError.sha256Mismatch && fallbackUrl"
          class="mt-3 flex flex-wrap items-center gap-2 border-t border-line-soft pt-2.5"
        >
          <span class="text-[12px] text-faint">极端网络下可改用：</span>
          <Button size="small" type="link" class="!h-auto !px-1" @click="emit('open-external', fallbackUrl)">
            <template #icon><ExportOutlined /></template>
            浏览器手动下载
          </Button>
          <Button size="small" type="link" class="!h-auto !px-1" @click="emit('copy-url', fallbackUrl)">
            <template #icon><CopyOutlined /></template>
            复制下载链接
          </Button>
        </div>
      </Alert>

      <section class="mt-4">
        <h3 class="bw-section-title !mb-2">更新内容</h3>
        <div class="bw-update-notes bw-scroll" :class="{ 'is-empty': !notes }">
          {{ notes || '暂无更新说明。' }}
        </div>
      </section>

      <p class="mt-3 text-[12px] leading-relaxed text-faint">
        <template v-if="installReason">{{ installReason }}；</template>
        <template v-if="installMode === 'runtime'">
          将直接通过加速线路下载更新并保留已安装的插件和设置，完成后重启客户端即可生效。
        </template>
        <template v-else>
          将通过加速线路下载安装包，完成后自动退出客户端并启动安装程序。
        </template>
      </p>
    </template>

    <template #footer>
      <div v-if="isPendingRestart && pendingRestart" class="flex items-center justify-end gap-2">
        <Button :disabled="restarting" @click="close">
          {{ pendingRestart.aMode ? '关闭' : '稍后重启' }}
        </Button>
        <Button
          v-if="!pendingRestart.aMode"
          type="primary"
          :loading="restarting"
          @click="emit('restart')"
        >
          <template #icon><SyncOutlined /></template>
          立即重启客户端
        </Button>
      </div>

      <div v-else-if="installing" class="flex items-center justify-end gap-2">
        <Button @click="emit('cancel-install')">取消下载</Button>
      </div>

      <div v-else-if="isErrorState" class="flex items-center justify-between gap-3">
        <Button @click="emit('open-mirrors')">
          <template #icon><SettingOutlined /></template>
          配置镜像
        </Button>
        <div class="flex items-center gap-2">
          <Button @click="close">关闭</Button>
          <Button type="primary" @click="emit('install')">
            <template #icon><ReloadOutlined /></template>
            重试更新
          </Button>
        </div>
      </div>

      <div v-else class="flex items-center justify-between gap-3">
        <Button type="text" class="!px-1" @click="ignore">忽略此版本</Button>
        <div class="flex items-center gap-2">
          <Button @click="close">稍后提醒</Button>
          <Button type="primary" :disabled="!latest" @click="emit('install')">
            <template #icon><DownloadOutlined /></template>
            立即更新
          </Button>
        </div>
      </div>
    </template>
  </Modal>
</template>
