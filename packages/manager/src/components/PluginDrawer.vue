<script setup lang="ts">
import { computed } from 'vue'
import { Button, Descriptions, DescriptionsItem, Drawer, Empty, Spin, Switch, Tag, Tooltip } from 'antdv-next'
import { DeleteOutlined, ReloadOutlined } from '@antdv-next/icons'
import type { ManagerPlugin } from '../bridge'
import { authorName, pageLabel, permissionList } from '../lib/permissions'
import PluginCover from './PluginCover.vue'

const props = defineProps<{
  plugin: ManagerPlugin | null
  busy: boolean
  logText: string
  logLoading: boolean
  logError: string
}>()

const emit = defineEmits<{
  (event: 'close'): void
  (event: 'toggle', enabled: boolean): void
  (event: 'uninstall'): void
  (event: 'refresh-log'): void
}>()

const permissions = computed(() => permissionList(props.plugin?.permissions))
const author = computed(() => authorName(props.plugin?.author))
</script>

<template>
  <Drawer
    class="bw-drawer"
    :open="plugin !== null"
    placement="right"
    :size="480"
    :destroy-on-hidden="true"
    :closable="{ placement: 'end' }"
    title="插件详情"
    @close="emit('close')"
  >
    <template v-if="plugin">
      <div class="bw-drawer-cover -mx-5 -mt-[18px] mb-4">
        <PluginCover :plugin="plugin" />
      </div>

      <div class="flex items-center gap-2 text-[13px]">
        <Tag
          :color="plugin.source === 'dev' ? 'blue' : 'default'"
          :bordered="false"
        >
          {{ plugin.source === 'dev' ? '开发插件' : '已安装' }}
        </Tag>
        <span class="inline-flex items-center gap-1.5 text-muted">
          <span
            class="h-1.5 w-1.5 rounded-full"
            :class="plugin.enabled ? 'bg-success' : 'bg-faint'"
          ></span>
          {{ plugin.enabled ? '已启用' : '已禁用' }}
        </span>
      </div>

      <h2 class="mt-2 text-[22px] font-extrabold leading-tight tracking-[-0.02em] text-ink">
        {{ plugin.name }}
      </h2>
      <p class="mt-1.5 text-[13px] text-muted">
        v{{ plugin.version }} · {{ author }} · {{ plugin.license || '未声明许可' }}
      </p>
      <p class="mt-3 text-[14px] leading-relaxed text-muted">
        {{ plugin.description || '这个插件还没有填写描述。' }}
      </p>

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

      <section class="mt-6">
        <h3 class="bw-section-title">适用页面</h3>
        <div class="flex flex-wrap gap-1.5">
          <Tag v-for="page in plugin.pages" :key="page" :bordered="false">
            <span class="font-medium">{{ pageLabel(page) }}</span>
            <span class="ml-1.5 font-mono text-faint">{{ page }}</span>
          </Tag>
          <span v-if="!plugin.pages || plugin.pages.length === 0" class="text-[13px] text-muted">
            未声明页面限制
          </span>
        </div>
      </section>

      <section class="mt-6">
        <h3 class="bw-section-title">详情</h3>
        <Descriptions :column="1" size="small" :colon="false">
          <DescriptionsItem label="插件 ID">
            <span class="break-all font-mono">{{ plugin.id }}</span>
          </DescriptionsItem>
          <DescriptionsItem label="入口">
            <span class="break-all font-mono">{{ plugin.entry }}</span>
          </DescriptionsItem>
          <DescriptionsItem label="目录">
            <span class="break-all font-mono">{{ plugin.dir }}</span>
          </DescriptionsItem>
          <DescriptionsItem label="作者">{{ author }}</DescriptionsItem>
          <DescriptionsItem label="许可">{{ plugin.license || '未声明' }}</DescriptionsItem>
        </Descriptions>
      </section>

      <section class="mt-6">
        <div class="flex items-center justify-between gap-3">
          <h3 class="bw-section-title !mb-0">最近日志</h3>
          <Button
            type="text"
            size="small"
            :loading="logLoading"
            @click="emit('refresh-log')"
          >
            <template #icon><ReloadOutlined /></template>
            刷新
          </Button>
        </div>
        <div class="bw-log-panel">
          <div v-if="logLoading && !logText" class="flex items-center gap-2 text-white/50">
            <Spin size="small" />
            <span>读取日志中…</span>
          </div>
          <p v-else-if="logError" class="text-[#ff8f99]">{{ logError }}</p>
          <Empty
            v-else-if="!logText"
            :image="Empty.PRESENTED_IMAGE_SIMPLE"
            :description="false"
          >
            <p class="text-[13px] leading-relaxed text-white/45">
              暂无日志记录。插件调用 bili.host.log() 后会出现在这里。
            </p>
          </Empty>
          <pre v-else class="whitespace-pre-wrap break-all font-mono">{{ logText }}</pre>
        </div>
      </section>
    </template>

    <template v-if="plugin" #footer>
      <div class="flex items-center gap-3">
        <div class="flex items-center gap-2">
          <Switch
            :checked="plugin.enabled"
            :loading="busy"
            :aria-label="`${plugin.enabled ? '禁用' : '启用'} ${plugin.name}`"
            @change="(checked) => emit('toggle', Boolean(checked))"
          />
          <span class="text-[14px] font-medium text-ink">
            {{ plugin.enabled ? '已启用' : '已禁用' }}
          </span>
        </div>
        <div class="flex-1"></div>
        <span v-if="plugin.source === 'dev'" class="text-[13px] text-faint">开发插件需在目录中移除</span>
        <Tooltip v-else title="删除插件安装目录，不可撤销">
          <Button danger :disabled="busy" @click="emit('uninstall')">
            <template #icon><DeleteOutlined /></template>
            卸载插件
          </Button>
        </Tooltip>
      </div>
    </template>
  </Drawer>
</template>
