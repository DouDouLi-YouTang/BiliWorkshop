<script setup lang="ts">
import { computed, ref } from 'vue'
import { Button, Card, Input, Modal, Segmented, Tooltip } from 'antdv-next'
import {
  CopyOutlined,
  DeleteOutlined,
  FolderOpenOutlined,
  PlusOutlined
} from '@antdv-next/icons'
import type { ManagerMirrorsConfig, ManagerPaths, ManagerVersions } from '../bridge'
import { isValidGithubMirrorInput, isValidRegistryMirrorInput } from '../lib/store'

type MirrorKind = 'registry' | 'github'

const props = defineProps<{
  versions: ManagerVersions | null
  paths: ManagerPaths
  loadingVersions: boolean
  mirrors: ManagerMirrorsConfig
  savingMirrors?: boolean
}>()

const emit = defineEmits<{
  (event: 'open-data'): void
  (event: 'open-logs'): void
  (event: 'copy', payload: { text: string; label: string }): void
  (event: 'save-mirrors', config: ManagerMirrorsConfig): void
}>()

const addModalOpen = ref(false)
const addKind = ref<MirrorKind>('registry')
const mirrorInput = ref('')
const modalError = ref('')

const registryList = computed(() => props.mirrors.registryMirrors || [])
const githubList = computed(() => props.mirrors.githubMirrors || [])
const hasAnyCustomMirror = computed(
  () => registryList.value.length > 0 || githubList.value.length > 0
)

const mirrorSections = computed(() => [
  {
    kind: 'registry' as const,
    title: '索引仓库镜像',
    summary: '未添加时默认使用内置源加速商店与更新检查',
    items: registryList.value
  },
  {
    kind: 'github' as const,
    title: 'GitHub 下载加速镜像',
    summary: '未添加时默认使用内置线路加速更新包下载',
    items: githubList.value
  }
])

const kindOptions = [
  { value: 'registry', label: '索引仓库镜像' },
  { value: 'github', label: 'GitHub 下载加速' }
]

const modalPlaceholder = computed(() =>
  addKind.value === 'registry'
    ? 'https://mirror.example.com/biliworkshop-registry'
    : 'https://gh-proxy.com'
)

const modalHint = computed(() =>
  addKind.value === 'registry'
    ? '填写可用于获取插件索引和版本信息的根地址（支持 https:// 或本机 loopback http://）。'
    : '填写加速前缀或带 {url} 占位符的模板（支持 https:// 或本机 loopback http://）。'
)

function openAddModal(kind: MirrorKind): void {
  addKind.value = kind
  mirrorInput.value = ''
  modalError.value = ''
  addModalOpen.value = true
}

function closeAddModal(): void {
  if (props.savingMirrors) return
  addModalOpen.value = false
  modalError.value = ''
}

function onKindChange(value: string | number): void {
  addKind.value = value as MirrorKind
  modalError.value = ''
}

function submitAdd(): void {
  const url = mirrorInput.value.trim()
  if (!url) {
    modalError.value = '请输入镜像地址'
    return
  }
  const valid =
    addKind.value === 'registry'
      ? isValidRegistryMirrorInput(url)
      : isValidGithubMirrorInput(url)
  if (!valid) {
    modalError.value = '地址无效，请使用 https://（或本机 loopback http://）'
    return
  }
  const currentList = addKind.value === 'registry' ? registryList.value : githubList.value
  const normalized = url.replace(/\/+$/, '')
  if (currentList.some((item) => item.replace(/\/+$/, '') === normalized)) {
    modalError.value = '该镜像地址已存在'
    return
  }
  const next: ManagerMirrorsConfig = {
    registryMirrors:
      addKind.value === 'registry' ? [...registryList.value, url] : [...registryList.value],
    githubMirrors:
      addKind.value === 'github' ? [...githubList.value, url] : [...githubList.value]
  }
  addModalOpen.value = false
  modalError.value = ''
  emit('save-mirrors', next)
}

function removeMirror(kind: MirrorKind, index: number): void {
  const next: ManagerMirrorsConfig = {
    registryMirrors:
      kind === 'registry'
        ? registryList.value.filter((_, itemIndex) => itemIndex !== index)
        : [...registryList.value],
    githubMirrors:
      kind === 'github'
        ? githubList.value.filter((_, itemIndex) => itemIndex !== index)
        : [...githubList.value]
  }
  emit('save-mirrors', next)
}

function clearAllMirrors(): void {
  emit('save-mirrors', {
    registryMirrors: [],
    githubMirrors: []
  })
}
</script>

<template>
  <div class="bw-view !max-w-[1000px]">
    <h1 class="bw-page-title">设置</h1>
    <p class="bw-page-summary">管理加速镜像、查看运行环境、目录位置与快捷键说明。</p>

    <div class="mt-5 flex flex-col gap-4">
      <Card id="bw-mirror-settings" title="网络与镜像">
        <template #extra>
          <Button
            v-if="hasAnyCustomMirror"
            size="small"
            type="text"
            :disabled="savingMirrors"
            @click="clearAllMirrors"
          >
            清空全部
          </Button>
        </template>

        <div class="divide-y divide-line-soft">
          <div
            v-for="(section, sectionIndex) in mirrorSections"
            :key="section.kind"
            :class="sectionIndex > 0 ? 'pt-4' : 'pb-4'"
          >
            <div class="flex items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="text-[14px] font-medium text-ink">{{ section.title }}</p>
                <p class="mt-0.5 text-[12px] text-faint">{{ section.summary }}</p>
              </div>
              <Tooltip :title="`添加${section.title}`">
                <Button
                  size="small"
                  shape="circle"
                  :aria-label="`添加${section.title}`"
                  :disabled="savingMirrors"
                  @click="openAddModal(section.kind)"
                >
                  <template #icon><PlusOutlined /></template>
                </Button>
              </Tooltip>
            </div>

            <ul v-if="section.items.length > 0" class="mt-2.5 space-y-1.5">
              <li
                v-for="(url, index) in section.items"
                :key="`${section.kind}-${url}-${index}`"
                class="flex items-center justify-between gap-2 rounded-lg bg-subtle px-3 py-1.5"
              >
                <span class="min-w-0 flex-1 break-all font-mono text-[13px] text-ink">{{ url }}</span>
                <Tooltip title="删除">
                  <Button
                    type="text"
                    size="small"
                    danger
                    :disabled="savingMirrors"
                    :aria-label="`删除镜像 ${url}`"
                    @click="removeMirror(section.kind, index)"
                  >
                    <template #icon><DeleteOutlined /></template>
                  </Button>
                </Tooltip>
              </li>
            </ul>
            <p v-else class="mt-2 text-[12px] text-faint">暂未添加自定义镜像</p>
          </div>
        </div>
      </Card>

      <Modal
        :open="addModalOpen"
        title="添加自定义镜像"
        :width="480"
        centered
        :destroy-on-hidden="true"
        :mask-closable="!savingMirrors"
        :closable="!savingMirrors"
        @cancel="closeAddModal"
      >
        <div class="space-y-3.5 pt-1">
          <div>
            <p class="mb-1.5 text-[13px] font-medium text-ink">镜像类型</p>
            <Segmented
              :value="addKind"
              block
              :options="kindOptions"
              @change="onKindChange"
            />
          </div>

          <div>
            <p class="mb-1.5 text-[13px] font-medium text-ink">镜像地址</p>
            <Input
              v-model:value="mirrorInput"
              class="font-mono"
              :placeholder="modalPlaceholder"
              spellcheck="false"
              allow-clear
              @input="modalError = ''"
              @press-enter="submitAdd"
            />
            <p class="mt-1.5 text-[12px] leading-relaxed text-faint">{{ modalHint }}</p>
            <p v-if="modalError" class="mt-1 text-[12px] text-danger" role="alert">
              {{ modalError }}
            </p>
          </div>
        </div>

        <template #footer>
          <div class="flex items-center justify-end gap-2">
            <Button :disabled="savingMirrors" @click="closeAddModal">取消</Button>
            <Button type="primary" :loading="savingMirrors" @click="submitAdd">添加</Button>
          </div>
        </template>
      </Modal>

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
