<script setup lang="ts">
import { computed } from 'vue'
import { Button, Card, Switch, Tag, Tooltip } from 'antdv-next'
import { DeleteOutlined, SettingOutlined, UserOutlined } from '@antdv-next/icons'
import type { ManagerPlugin } from '../bridge'
import { authorName, shortPermissionLabels } from '../lib/permissions'
import PluginCover from './PluginCover.vue'

const props = defineProps<{
  plugin: ManagerPlugin
  busy: boolean
}>()

const emit = defineEmits<{
  (event: 'open'): void
  (event: 'settings'): void
  (event: 'toggle', enabled: boolean): void
  (event: 'uninstall'): void
}>()

const perms = computed(() => shortPermissionLabels(props.plugin.permissions))
const visiblePerms = computed(() => perms.value.slice(0, 3))
const hiddenPerms = computed(() => Math.max(0, perms.value.length - visiblePerms.value.length))
const author = computed(() => authorName(props.plugin.author))

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    emit('open')
  }
}
</script>

<template>
  <Card
    class="bw-plugin-card"
    hoverable
    :tabindex="0"
    role="button"
    :aria-label="`查看插件 ${plugin.name} 详情`"
    @click="emit('open')"
    @keydown="onKeydown"
  >
    <template #cover>
      <div class="bw-cover">
        <PluginCover :plugin="plugin" />
        <span class="bw-cover-badge left">
          {{ plugin.source === 'dev' ? '开发插件' : '已安装' }}
        </span>
        <span class="bw-cover-badge right">
          <span class="bw-cover-dot" :class="{ on: plugin.enabled }"></span>
          {{ plugin.enabled ? '已启用' : '已禁用' }}
        </span>
      </div>
    </template>

    <div class="bw-plugin-meta">
      <h3 class="bw-plugin-name">{{ plugin.name }}</h3>
      <span class="bw-plugin-version">v{{ plugin.version }}</span>
    </div>

    <p class="bw-plugin-author">
      <UserOutlined />
      <span class="truncate">{{ author }}</span>
    </p>

    <p class="bw-plugin-desc">
      {{ plugin.description || '这个插件还没有填写描述。' }}
    </p>

    <div class="mt-3 flex flex-wrap items-center gap-1.5">
      <Tag v-for="perm in visiblePerms" :key="perm" class="bw-perm-tag" :bordered="false">
        {{ perm }}
      </Tag>
      <Tag v-if="hiddenPerms > 0" class="bw-perm-tag" :bordered="false">+{{ hiddenPerms }}</Tag>
      <span v-if="perms.length === 0" class="text-[13px] text-faint">无特殊权限</span>
    </div>

    <div class="bw-plugin-footer" @click.stop>
      <div class="flex min-w-0 items-center gap-2">
        <Switch
          :checked="plugin.enabled"
          :loading="busy"
          size="small"
          :aria-label="`${plugin.enabled ? '禁用' : '启用'} ${plugin.name}`"
          @change="(checked) => emit('toggle', Boolean(checked))"
        />
        <span class="bw-enabled-text" :class="{ on: plugin.enabled }">
          {{ plugin.enabled ? '已启用' : '已禁用' }}
        </span>
      </div>

      <div class="flex shrink-0 items-center gap-0.5">
        <Button
          v-if="plugin.settings"
          class="bw-plugin-detail-btn"
          type="text"
          size="small"
          :aria-label="`设置 ${plugin.name}`"
          @click="emit('settings')"
        >
          <template #icon><SettingOutlined /></template>
          设置
        </Button>
        <Button
          class="bw-plugin-detail-btn"
          type="text"
          size="small"
          @click="emit('open')"
        >
          详情
        </Button>
        <Tooltip v-if="plugin.source === 'installed'" :title="`卸载 ${plugin.name}`">
          <Button
            type="text"
            shape="circle"
            size="small"
            danger
            :disabled="busy"
            :aria-label="`卸载 ${plugin.name}`"
            @click="emit('uninstall')"
          >
            <template #icon><DeleteOutlined /></template>
          </Button>
        </Tooltip>
      </div>
    </div>
  </Card>
</template>
