<script setup lang="ts">
import { computed } from 'vue'
import { Button, Card, Tag, Tooltip } from 'antdv-next'
import {
  ArrowUpOutlined,
  StopOutlined,
  UserOutlined,
  WarningOutlined
} from '@antdv-next/icons'
import type { ManagerStorePlugin } from '../bridge'
import { formatStoreDate, storePermissionList, storeZoneLabel } from '../lib/store'
import PluginCover from './PluginCover.vue'

const props = defineProps<{
  plugin: ManagerStorePlugin
  busy: boolean
}>()

const emit = defineEmits<{
  (event: 'open'): void
  (event: 'install'): void
  (event: 'update'): void
  (event: 'rollback'): void
}>()

const permList = computed(() => storePermissionList(props.plugin))
const visiblePerms = computed(() => permList.value.slice(0, 3))
const hiddenPerms = computed(() => Math.max(0, permList.value.length - visiblePerms.value.length))
const disabled = computed(() => !props.plugin.compatible || props.plugin.blacklisted)
const disabledReason = computed(() => {
  if (props.plugin.blacklisted) return props.plugin.blacklistReason || '已被列入本地黑名单'
  if (!props.plugin.compatible) return props.plugin.incompatibleReason || '与当前 Host 不兼容'
  return ''
})
const isInstalled = computed(() => Boolean(props.plugin.installedVersion))
const canInstall = computed(() => !isInstalled.value && !disabled.value && !props.plugin.devConflict)
const updatedLabel = computed(() => formatStoreDate(props.plugin.updatedAt))

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    emit('open')
  }
}
</script>

<template>
  <Card
    class="bw-plugin-card bw-store-card"
    :class="{ 'is-disabled': disabled }"
    hoverable
    :tabindex="0"
    role="button"
    :aria-label="`查看商店插件 ${plugin.name} 详情`"
    @click="emit('open')"
    @keydown="onKeydown"
  >
    <template #cover>
      <div class="bw-cover">
        <PluginCover :plugin="{ id: plugin.id, name: plugin.name }" />
        <span class="bw-cover-badge left" :class="plugin.zone === 'community' ? 'zone-community' : 'zone-unreviewed'">
          {{ storeZoneLabel(plugin.zone) }}
        </span>
        <span v-if="plugin.updateAvailable" class="bw-cover-badge right update-badge">
          <ArrowUpOutlined />
          可更新
        </span>
        <span v-else-if="isInstalled" class="bw-cover-badge right">
          已安装 v{{ plugin.installedVersion }}
        </span>
      </div>
    </template>

    <div class="bw-plugin-meta">
      <h3 class="bw-plugin-name">{{ plugin.name }}</h3>
      <span class="bw-plugin-version">v{{ plugin.version }}</span>
    </div>

    <p class="bw-plugin-author">
      <UserOutlined />
      <span class="truncate">{{ plugin.author || '未知作者' }}</span>
      <span v-if="updatedLabel" class="ml-auto shrink-0 text-[12px] text-faint">{{ updatedLabel }}</span>
    </p>

    <p class="bw-plugin-desc">
      {{ plugin.description || '这个插件还没有填写描述。' }}
    </p>

    <div class="mt-3 flex flex-wrap items-center gap-1.5">
      <Tag v-for="perm in visiblePerms" :key="perm.key" class="bw-perm-tag" :bordered="false">
        {{ perm.short }}
      </Tag>
      <Tag v-if="hiddenPerms > 0" class="bw-perm-tag" :bordered="false">+{{ hiddenPerms }}</Tag>
      <span v-if="permList.length === 0" class="text-[13px] text-faint">无特殊权限</span>
    </div>

    <Tooltip v-if="disabled" :title="disabledReason">
      <div class="bw-store-disabled-reason">
        <StopOutlined />
        <span class="truncate">{{ disabledReason }}</span>
      </div>
    </Tooltip>

    <div class="bw-plugin-footer" @click.stop>
      <span class="bw-store-npm font-mono" :title="plugin.npmPackage">{{ plugin.npmPackage }}</span>

      <div class="flex shrink-0 items-center gap-0.5">
        <Button
          v-if="canInstall"
          class="bw-plugin-detail-btn"
          type="text"
          size="small"
          :loading="busy"
          :disabled="disabled"
          :aria-label="`安装 ${plugin.name}`"
          @click="emit('install')"
        >
          安装
        </Button>
        <Button
          v-else-if="plugin.updateAvailable && !disabled"
          class="bw-plugin-detail-btn"
          type="text"
          size="small"
          :loading="busy"
          :aria-label="`更新 ${plugin.name}`"
          @click="emit('update')"
        >
          <template #icon><ArrowUpOutlined /></template>
          更新
        </Button>
        <Tooltip v-else-if="plugin.rollbackVersion && !disabled" :title="`回滚到 v${plugin.rollbackVersion}`">
          <Button
            class="bw-plugin-detail-btn"
            type="text"
            size="small"
            :loading="busy"
            :aria-label="`回滚 ${plugin.name}`"
            @click="emit('rollback')"
          >
            回滚
          </Button>
        </Tooltip>
        <Tooltip v-else-if="plugin.devConflict" title="同 ID 的开发插件正在使用，先在已安装页移除开发插件">
          <span class="bw-store-dev-conflict">
            <WarningOutlined />
            开发插件占用
          </span>
        </Tooltip>
        <Button
          class="bw-plugin-detail-btn"
          type="text"
          size="small"
          @click="emit('open')"
        >
          详情
        </Button>
      </div>
    </div>
  </Card>
</template>
