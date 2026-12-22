<script setup lang="ts">
import { Button, Card, Tooltip } from 'antdv-next'
import { CopyOutlined, FolderOpenOutlined } from '@antdv-next/icons'
import type { ManagerPaths, ManagerVersions } from '../bridge'

defineProps<{
  versions: ManagerVersions | null
  paths: ManagerPaths
  loadingVersions: boolean
}>()

const emit = defineEmits<{
  (event: 'open-data'): void
  (event: 'open-logs'): void
  (event: 'copy', payload: { text: string; label: string }): void
}>()
</script>

<template>
  <div class="bw-view !max-w-[1000px]">
    <h1 class="bw-page-title">设置</h1>
    <p class="bw-page-summary">查看运行环境、目录位置与快捷键说明。</p>

    <div class="mt-5 flex flex-col gap-4">
      <Card title="运行环境">
        <div class="grid grid-cols-3 gap-3">
          <div class="bw-info-tile">
            <p class="text-[13px] font-medium text-muted">Host 版本</p>
            <p class="mt-1 text-[18px] font-bold tabular-nums tracking-[-0.01em] text-ink">
              {{ loadingVersions && !versions ? '…' : versions?.host ?? '未知' }}
            </p>
          </div>
          <div class="bw-info-tile">
            <p class="text-[13px] font-medium text-muted">客户端版本</p>
            <p class="mt-1 text-[18px] font-bold tabular-nums tracking-[-0.01em] text-ink">
              {{ loadingVersions && !versions ? '…' : versions?.client ?? '未知' }}
            </p>
          </div>
          <div class="bw-info-tile">
            <p class="text-[13px] font-medium text-muted">Electron 版本</p>
            <p class="mt-1 text-[18px] font-bold tabular-nums tracking-[-0.01em] text-ink">
              {{ loadingVersions && !versions ? '…' : versions?.electron ?? '未知' }}
            </p>
          </div>
        </div>
      </Card>

      <Card title="目录">
        <div>
          <div class="bw-path-row">
            <div class="min-w-0 flex-1">
              <p class="text-[14px] font-medium text-ink">数据目录</p>
              <p class="mt-1 break-all font-mono text-[13px] leading-relaxed text-muted">
                {{ paths.dataDir }}
              </p>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <Tooltip title="复制数据目录路径">
                <Button
                  size="small"
                  :aria-label="'复制数据目录路径'"
                  @click="emit('copy', { text: paths.dataDir, label: '数据目录路径' })"
                >
                  <template #icon><CopyOutlined /></template>
                  复制
                </Button>
              </Tooltip>
              <Button size="small" @click="emit('open-data')">
                <template #icon><FolderOpenOutlined /></template>
                打开
              </Button>
            </div>
          </div>

          <div class="bw-path-row">
            <div class="min-w-0 flex-1">
              <p class="text-[14px] font-medium text-ink">日志目录</p>
              <p class="mt-1 break-all font-mono text-[13px] leading-relaxed text-muted">
                {{ paths.logsDir }}
              </p>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <Tooltip title="复制日志目录路径">
                <Button
                  size="small"
                  :aria-label="'复制日志目录路径'"
                  @click="emit('copy', { text: paths.logsDir, label: '日志目录路径' })"
                >
                  <template #icon><CopyOutlined /></template>
                  复制
                </Button>
              </Tooltip>
              <Button size="small" @click="emit('open-logs')">
                <template #icon><FolderOpenOutlined /></template>
                打开
              </Button>
            </div>
          </div>

          <div class="bw-path-row">
            <div class="min-w-0 flex-1">
              <p class="text-[14px] font-medium text-ink">开发插件目录</p>
              <p class="mt-1 break-all font-mono text-[13px] leading-relaxed text-muted">
                {{ paths.devPluginsDir }}
              </p>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <Tooltip title="复制开发插件目录路径">
                <Button
                  size="small"
                  :aria-label="'复制开发插件目录路径'"
                  @click="emit('copy', { text: paths.devPluginsDir, label: '开发插件目录路径' })"
                >
                  <template #icon><CopyOutlined /></template>
                  复制路径
                </Button>
              </Tooltip>
            </div>
          </div>
        </div>
      </Card>

      <Card title="快捷键">
        <div class="flex items-center justify-between gap-6">
          <div class="min-w-0">
            <p class="text-[14px] font-medium text-ink">打开 / 关闭插件市场</p>
            <p class="mt-1 text-[13px] leading-relaxed text-muted">
              切换页面路由时面板会自动收起，再次打开会恢复上次停留的标签页。
            </p>
          </div>
          <div class="flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-faint">
            <kbd class="bw-kbd">Ctrl</kbd>
            <span>+</span>
            <kbd class="bw-kbd">Shift</kbd>
            <span>+</span>
            <kbd class="bw-kbd">B</kbd>
          </div>
        </div>
      </Card>
    </div>
  </div>
</template>
