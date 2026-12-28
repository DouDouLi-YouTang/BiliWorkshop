<script setup lang="ts">
import { computed } from 'vue'
import {
  Alert,
  Button,
  Descriptions,
  DescriptionsItem,
  Drawer,
  Tag,
  Tooltip
} from 'antdv-next'
import {
  ArrowUpOutlined,
  ExportOutlined,
  FlagOutlined,
  LinkOutlined,
  RollbackOutlined,
  WarningOutlined
} from '@antdv-next/icons'
import type { ManagerStorePlugin } from '../bridge'
import { formatStoreDate, storePermissionList, storeZoneLabel } from '../lib/store'
import PluginCover from './PluginCover.vue'

const props = defineProps<{
  plugin: ManagerStorePlugin | null
  busy: boolean
  hostVersion: string
  supportedApiVersions: number[]
}>()

const emit = defineEmits<{
  (event: 'close'): void
  (event: 'install'): void
  (event: 'update'): void
  (event: 'rollback'): void
  (event: 'report'): void
  (event: 'open-external', url: string): void
}>()

const permissions = computed(() => (props.plugin ? storePermissionList(props.plugin) : []))
const disabled = computed(
  () => Boolean(props.plugin && (!props.plugin.compatible || props.plugin.blacklisted))
)
const disabledReason = computed(() => {
  if (!props.plugin) return ''
  if (props.plugin.blacklisted) return props.plugin.blacklistReason || '已被列入本地黑名单'
  if (!props.plugin.compatible) return props.plugin.incompatibleReason || '与当前 Host 不兼容'
  return ''
})
const isInstalled = computed(() => Boolean(props.plugin?.installedVersion))
const canInstall = computed(
  () => Boolean(props.plugin) && !isInstalled.value && !disabled.value && !props.plugin?.devConflict
)
const repoUrl = computed(() => {
  const raw = props.plugin?.repository || ''
  return /^https?:\/\//i.test(raw) ? raw : ''
})
const npmUrl = computed(() => {
  const name = props.plugin?.npmPackage || ''
  return name ? `https://www.npmjs.com/package/${encodeURIComponent(name)}` : ''
})
</script>

<template>
  <Drawer
    class="bw-drawer"
    :open="plugin !== null"
    placement="right"
    :size="480"
    :destroy-on-hidden="true"
    :closable="{ placement: 'end' }"
    title="商店详情"
    @close="emit('close')"
  >
    <template v-if="plugin">
      <div class="bw-drawer-cover -mx-5 -mt-[18px] mb-4">
        <PluginCover :plugin="{ id: plugin.id, name: plugin.name }" />
      </div>

      <div class="flex flex-wrap items-center gap-2 text-[13px]">
        <Tag :color="plugin.zone === 'community' ? 'blue' : 'orange'" :bordered="false">
          {{ storeZoneLabel(plugin.zone) }}
        </Tag>
        <Tag v-if="plugin.updateAvailable" color="processing" :bordered="false">可更新</Tag>
        <Tag v-else-if="isInstalled" color="success" :bordered="false">
          已安装 v{{ plugin.installedVersion }}
        </Tag>
        <Tag v-if="plugin.blacklisted" color="error" :bordered="false">本地黑名单</Tag>
        <Tag v-else-if="!plugin.compatible" color="warning" :bordered="false">不兼容</Tag>
      </div>

      <h2 class="mt-2 text-[22px] font-extrabold leading-tight tracking-[-0.02em] text-ink">
        {{ plugin.name }}
      </h2>
      <p class="mt-1.5 text-[13px] text-muted">
        v{{ plugin.version }} · {{ plugin.author || '未知作者' }}
        <template v-if="plugin.updatedAt"> · 更新于 {{ formatStoreDate(plugin.updatedAt) }}</template>
      </p>
      <p class="mt-3 text-[14px] leading-relaxed text-muted">
        {{ plugin.description || '这个插件还没有填写描述。' }}
      </p>

      <Alert
        v-if="disabledReason"
        class="mt-4"
        type="error"
        show-icon
        :title="disabledReason"
      >
        <template #icon><WarningOutlined /></template>
      </Alert>
      <Alert
        v-else-if="plugin.devConflict"
        class="mt-4"
        type="warning"
        show-icon
        title="同 ID 的开发插件正在使用，先在已安装页移除开发插件后再安装。"
      />
      <Alert
        v-else-if="plugin.zone === 'unreviewed'"
        class="mt-4"
        type="warning"
        show-icon
        title="未审核插件由第三方作者自助发布，仅校验开源身份与结构合法性，未审核代码内容。"
      />

      <section class="mt-6">
        <h3 class="bw-section-title">权限</h3>
        <div v-if="permissions.length > 0" class="space-y-2">
          <div v-for="perm in permissions" :key="perm.key" class="bw-perm-card">
            <div class="flex items-center gap-2">
              <span class="text-[14px] font-semibold text-ink">{{ perm.label }}</span>
              <Tag v-if="perm.risky" color="error" :bordered="false">高风险</Tag>
            </div>
            <p class="mt-1 text-[13px] leading-relaxed text-muted">{{ perm.description }}</p>
            <div v-if="perm.domains && perm.domains.length" class="mt-2 flex flex-wrap gap-1.5">
              <Tag
                v-for="domain in perm.domains"
                :key="domain"
                class="font-mono"
                :bordered="false"
              >
                {{ domain === '*' ? '* 任意域名' : domain }}
              </Tag>
            </div>
          </div>
        </div>
        <p v-else class="text-[13px] text-muted">未声明特殊权限。</p>
      </section>

      <section v-if="plugin.updateAvailable || plugin.rollbackVersion" class="mt-6">
        <h3 class="bw-section-title">版本</h3>
        <div class="bw-store-update-box">
          <div class="bw-store-kv">
            <span>当前版本</span><code>v{{ plugin.installedVersion || '未知' }}</code>
          </div>
          <div class="bw-store-kv">
            <span>商店版本</span><code>v{{ plugin.version }}</code>
          </div>
          <div v-if="plugin.rollbackVersion" class="bw-store-kv">
            <span>可回滚到</span><code>v{{ plugin.rollbackVersion }}</code>
          </div>
          <div v-if="plugin.updateAvailable" class="bw-store-kv">
            <span>更新方式</span>
            <span class="text-[13px] text-muted">
              {{ plugin.zone === 'community' ? '社区插件自动更新' : '未审核插件需手动确认更新' }}
            </span>
          </div>
        </div>
      </section>

      <section class="mt-6">
        <h3 class="bw-section-title">详情</h3>
        <Descriptions :column="1" size="small" :colon="false">
          <DescriptionsItem label="插件 ID">
            <span class="break-all font-mono">{{ plugin.id }}</span>
          </DescriptionsItem>
          <DescriptionsItem label="npm 包">
            <span class="break-all font-mono">{{ plugin.npmPackage }}</span>
          </DescriptionsItem>
          <DescriptionsItem label="apiVersion">
            <span class="font-mono">{{ plugin.apiVersion ?? '未声明' }}</span>
            <span class="ml-2 text-[12px] text-faint">
              Host {{ hostVersion }} 支持 {{ supportedApiVersions.join('、') || '—' }}
            </span>
          </DescriptionsItem>
          <DescriptionsItem label="来源仓库">
            <Button
              v-if="repoUrl"
              type="link"
              size="small"
              class="!h-auto !p-0"
              @click="emit('open-external', repoUrl)"
            >
              <template #icon><LinkOutlined /></template>
              <span class="break-all font-mono text-[13px]">{{ plugin.repository }}</span>
            </Button>
            <span v-else class="text-muted">未提供</span>
          </DescriptionsItem>
          <DescriptionsItem label="sha256">
            <span class="break-all font-mono text-[12px]">{{ plugin.sha256 }}</span>
          </DescriptionsItem>
          <DescriptionsItem v-if="plugin.keywords.length" label="关键词">
            <div class="flex flex-wrap gap-1.5">
              <Tag v-for="keyword in plugin.keywords" :key="keyword" :bordered="false">
                {{ keyword }}
              </Tag>
            </div>
          </DescriptionsItem>
        </Descriptions>
      </section>
    </template>

    <template v-if="plugin" #footer>
      <div class="flex items-center gap-2">
        <Tooltip title="跳转到 GitHub 新建 issue，附插件 ID、版本与来源仓库">
          <Button type="text" danger size="small" @click="emit('report')">
            <template #icon><FlagOutlined /></template>
            举报
          </Button>
        </Tooltip>
        <Button
          v-if="npmUrl"
          type="text"
          size="small"
          @click="emit('open-external', npmUrl)"
        >
          <template #icon><ExportOutlined /></template>
          在 npm 查看
        </Button>
        <div class="flex-1"></div>
        <Button
          v-if="plugin.rollbackVersion && !disabled"
          :disabled="busy"
          @click="emit('rollback')"
        >
          <template #icon><RollbackOutlined /></template>
          回滚
        </Button>
        <Button
          v-if="canInstall"
          type="primary"
          :loading="busy"
          :disabled="disabled"
          @click="emit('install')"
        >
          安装
        </Button>
        <Button
          v-else-if="plugin.updateAvailable && !disabled"
          type="primary"
          :loading="busy"
          @click="emit('update')"
        >
          <template #icon><ArrowUpOutlined /></template>
          更新到 v{{ plugin.version }}
        </Button>
        <Tooltip v-else-if="disabled" :title="disabledReason">
          <span>
            <Button type="primary" disabled>不可安装</Button>
          </span>
        </Tooltip>
      </div>
    </template>
  </Drawer>
</template>
