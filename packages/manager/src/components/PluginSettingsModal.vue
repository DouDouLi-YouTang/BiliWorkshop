<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import {
  Alert,
  App as AntApp,
  Button,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Popconfirm,
  Spin,
  TabPane,
  Tabs,
  Tooltip,
  Typography
} from 'antdv-next'
import { CopyOutlined, ReloadOutlined, SettingOutlined } from '@antdv-next/icons'
import type {
  ManagerBridge,
  ManagerPlugin,
  ManagerPluginSettings,
  ManagerSettingAction,
  ManagerSettingGroup,
  ManagerSettingSection
} from '../bridge'
import { getSettingValue, setSettingValue, settingRootKey } from '../lib/settings'
import SettingFieldControl from './SettingFieldControl.vue'

const props = defineProps<{
  bridge: ManagerBridge
  plugin: ManagerPlugin | null
  open: boolean
}>()

const emit = defineEmits<{
  (event: 'close'): void
}>()

const { message } = AntApp.useApp()

const loading = ref(false)
const saving = ref(false)
const error = ref('')
const snapshot = ref<ManagerPluginSettings | null>(null)
const values = ref<Record<string, unknown>>({})
const activeGroup = ref('')
const lastPluginId = ref('')
const runningActions = ref<string[]>([])
const hasPending = ref(false)
const actionInputs = reactive<Record<string, string>>({})
const actionResults = reactive<
  Record<string, { type: 'success' | 'error' | 'info'; text: string }>
>({})

const groups = computed<ManagerSettingGroup[]>(() => snapshot.value?.schema.groups || [])
const hasRuntimeActions = computed(() => (snapshot.value?.availableActions.length || 0) > 0)

function isStackedSection(section: ManagerSettingSection): boolean {
  const fields = section.fields || []
  if (fields.length <= 1) return true
  return fields.some((item) => {
    if (item.type === 'info') return true
    return ['text', 'password', 'options', 'tags', 'map', 'records', 'textarea'].includes(
      item.type
    )
  })
}

const pendingRoots = new Set<string>()
let saveTimer = 0
let activeFlush: Promise<void> | null = null
let actionRefreshTimer = 0
let actionRefreshAttempts = 0

function errorMessage(cause: unknown): string {
  if (cause instanceof Error) return cause.message
  return String(cause || '未知错误')
}

function cloneValues<T>(value: T): T {
  if (value === undefined) return value
  return JSON.parse(JSON.stringify(value)) as T
}

function initializeActionInputs(schemaGroups: ManagerSettingGroup[]): void {
  for (const key of Object.keys(actionInputs)) delete actionInputs[key]
  for (const group of schemaGroups) {
    for (const section of group.sections) {
      for (const action of section.actions || []) {
        if (action.input) actionInputs[action.id] = action.input.defaultValue || ''
      }
    }
  }
}

function clearActionResults(): void {
  for (const key of Object.keys(actionResults)) delete actionResults[key]
}

async function loadSettings(showSpinner = true): Promise<void> {
  const plugin = props.plugin
  if (!props.open || !plugin?.settings) return
  if (showSpinner) loading.value = true
  error.value = ''
  try {
    const next = await props.bridge.getPluginSettings(plugin.id)
    snapshot.value = next
    if (pendingRoots.size === 0) values.value = cloneValues(next.values)
    if (!activeGroup.value || !next.schema.groups.some((group) => group.id === activeGroup.value)) {
      activeGroup.value = next.schema.groups[0]?.id || ''
    }
    if (next.enabled && next.availableActions.length === 0 && actionRefreshAttempts < 3) {
      actionRefreshAttempts += 1
      window.clearTimeout(actionRefreshTimer)
      actionRefreshTimer = window.setTimeout(() => {
        if (props.open && props.plugin?.id === next.pluginId) {
          void loadSettings(false).then(() => runAutoActions(activeGroup.value))
        }
      }, 600)
    }
  } catch (cause) {
    error.value = `读取插件设置失败：${errorMessage(cause)}`
  } finally {
    if (showSpinner) loading.value = false
  }
}

function actionAvailable(actionId: string): boolean {
  return Boolean(snapshot.value?.availableActions.includes(actionId))
}

function actionButtonType(
  action: ManagerSettingAction
): 'default' | 'primary' | 'dashed' | 'text' | 'link' {
  return action.variant || 'default'
}

function actionResultType(
  action: ManagerSettingAction
): 'success' | 'info' | 'error' | 'warning' {
  if (actionResults[action.id]?.type === 'error') return 'error'
  return actionResults[action.id]?.type || 'info'
}

function updateField(path: string, value: unknown): void {
  values.value = setSettingValue(values.value, path, value)
  pendingRoots.add(settingRootKey(path))
  hasPending.value = true
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    void flushSaves()
  }, 360)
}

async function flushSaves(): Promise<void> {
  window.clearTimeout(saveTimer)
  saveTimer = 0
  const pluginId = props.plugin?.id || lastPluginId.value
  if (!pluginId) return
  if (activeFlush) {
    await activeFlush
    if (pendingRoots.size > 0) return flushSaves()
    return
  }
  if (pendingRoots.size === 0) return

  const patch: Record<string, unknown> = {}
  for (const root of [...pendingRoots]) {
    patch[root] = cloneValues(values.value[root])
  }
  pendingRoots.clear()
  hasPending.value = true
  saving.value = true
  error.value = ''
  activeFlush = (async () => {
    try {
      const next = await props.bridge.updatePluginSettings(pluginId, patch)
      if (pendingRoots.size === 0) values.value = cloneValues(next.values)
      snapshot.value = {
        ...next,
        values: pendingRoots.size === 0 ? next.values : snapshot.value?.values || next.values
      }
    } catch (cause) {
      error.value = `保存设置失败：${errorMessage(cause)}`
    }
  })()
  try {
    await activeFlush
  } finally {
    activeFlush = null
    saving.value = pendingRoots.size > 0
    hasPending.value = pendingRoots.size > 0
  }
  if (pendingRoots.size > 0) return flushSaves()
}

async function runAutoActions(groupId: string, skipId = ''): Promise<void> {
  const group = groups.value.find((item) => item.id === groupId)
  if (!group) return
  for (const section of group.sections) {
    for (const action of section.actions || []) {
      if (!action.autoRun || action.id === skipId) continue
      await runAction(action, true)
    }
  }
}

async function runAction(action: ManagerSettingAction, silent = false): Promise<void> {
  const plugin = props.plugin
  if (!plugin || runningActions.value.includes(action.id)) return
  if (!actionAvailable(action.id)) {
    if (!silent) {
      actionResults[action.id] = {
        type: 'info',
        text: '请先启用插件并刷新客户端页面，此操作才能执行。'
      }
    }
    return
  }
  const input = action.input ? (actionInputs[action.id] || '').trim() : undefined
  if (action.input?.required && !input) {
    actionResults[action.id] = {
      type: 'error',
      text: `请先填写${action.input.label || '操作内容'}。`
    }
    return
  }

  runningActions.value = [...runningActions.value, action.id]
  await flushSaves()
  try {
    const result = await props.bridge.runPluginSettingAction(plugin.id, action.id, input)
    actionResults[action.id] = {
      type: 'success',
      text: typeof result === 'string' && result.trim() ? result : `${action.label}完成`
    }
    await loadSettings(false)
    await runAutoActions(activeGroup.value, action.autoRun ? action.id : '')
  } catch (cause) {
    actionResults[action.id] = {
      type: 'error',
      text: `${action.label}失败：${errorMessage(cause)}`
    }
  } finally {
    runningActions.value = runningActions.value.filter((id) => id !== action.id)
  }
}

async function copyActionResult(action: ManagerSettingAction): Promise<void> {
  const text = actionResults[action.id]?.text || ''
  if (!text) return
  try {
    await props.bridge.copyText(text)
    message.success('已复制')
  } catch (cause) {
    message.error(`复制失败：${errorMessage(cause)}`)
  }
}

async function onGroupChange(groupId: string): Promise<void> {
  activeGroup.value = groupId
  await flushSaves()
  await runAutoActions(groupId)
}

async function handleClose(): Promise<void> {
  await flushSaves()
  emit('close')
}

watch(
  () => [props.open, props.plugin?.id] as const,
  ([isOpen], previous) => {
    const wasOpen = Boolean(previous?.[0])
    if (isOpen && props.plugin?.settings) {
      activeGroup.value = ''
      lastPluginId.value = props.plugin.id
      actionRefreshAttempts = 0
      window.clearTimeout(actionRefreshTimer)
      clearActionResults()
      initializeActionInputs(props.plugin.settings.groups)
      void loadSettings(true).then(() => {
        if (props.open) void runAutoActions(activeGroup.value)
      })
    } else if (wasOpen && !isOpen) {
      void flushSaves()
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  window.clearTimeout(actionRefreshTimer)
  window.clearTimeout(saveTimer)
  actionRefreshTimer = 0
  saveTimer = 0
  void flushSaves()
})
</script>

<template>
  <Modal
    class="bw-settings-modal"
    :open="open && Boolean(plugin)"
    :title="
      plugin ? `插件设置 · ${plugin.name}` : '插件设置'
    "
    :width="780"
    centered
    :destroy-on-hidden="true"
    :mask-closable="runningActions.length === 0"
    @cancel="handleClose"
  >
    <template #title>
      <Flex align="center" :gap="8">
        <SettingOutlined />
        <span>插件设置 · {{ plugin?.name || '' }}</span>
      </Flex>
    </template>

    <div class="bw-settings-modal-body">
      <Alert
        v-if="error"
        class="mb-3"
        type="error"
        show-icon
        :title="error"
      />

      <Spin :spinning="loading">
        <div v-if="snapshot && groups.length > 0" class="min-h-[280px]">
          <Tabs
            :active-key="activeGroup"
            @change="(key) => onGroupChange(String(key))"
          >
            <TabPane v-for="group in groups" :key="group.id" :tab="group.label">
              <div class="bw-settings-pane">
                <section
                  v-for="(section, sectionIndex) in group.sections"
                  :key="`${group.id}-${sectionIndex}`"
                  class="bw-settings-section"
                >
                  <header
                    v-if="section.title || section.description"
                    class="bw-settings-section-head"
                  >
                    <Typography.Title v-if="section.title" :level="5" class="bw-settings-section-title">
                      {{ section.title }}
                    </Typography.Title>
                    <Typography.Paragraph
                      v-if="section.description"
                      type="secondary"
                      class="bw-settings-section-desc"
                    >
                      {{ section.description }}
                    </Typography.Paragraph>
                  </header>

                  <Form
                    v-if="section.fields && section.fields.length > 0"
                    layout="vertical"
                    class="bw-settings-form"
                    @submit.prevent
                  >
                    <div
                      class="bw-settings-grid"
                      :class="{ 'bw-settings-grid--stacked': isStackedSection(section) }"
                    >
                      <template v-for="item in section.fields" :key="item.type === 'info' ? `info-${item.title || ''}` : item.key">
                        <Alert
                          v-if="item.type === 'info'"
                          class="bw-setting-info"
                          :type="item.tone || 'info'"
                          show-icon
                          :title="item.title || '说明'"
                          :description="item.content"
                        />
                        <SettingFieldControl
                          v-else
                          :field="item"
                          :model-value="getSettingValue(values, item.key)"
                          :values="values"
                          @update:model-value="(value) => updateField(item.key, value)"
                        />
                      </template>
                    </div>
                  </Form>

                  <div
                    v-if="section.actions && section.actions.length > 0"
                    class="bw-settings-actions"
                  >
                    <div
                      v-for="action in section.actions"
                      :key="action.id"
                      class="bw-settings-action"
                      :class="{
                        'bw-settings-action--block': Boolean(action.description || action.input)
                      }"
                    >
                      <div v-if="action.description" class="bw-settings-action-desc">
                        {{ action.description }}
                      </div>
                      <div v-if="action.input" class="bw-settings-action-input">
                        <div v-if="action.input.label" class="bw-settings-action-input-label">
                          {{ action.input.label }}
                        </div>
                        <Input.TextArea
                          v-model:value="actionInputs[action.id]"
                          :rows="action.input.type === 'textarea' ? 5 : 1"
                          :placeholder="action.input.placeholder"
                          :disabled="!actionAvailable(action.id)"
                        />
                      </div>

                      <Flex wrap="wrap" align="center" :gap="8">
                        <Tooltip
                          :title="
                            !actionAvailable(action.id)
                              ? '启用插件并刷新客户端页面后可用'
                              : ''
                          "
                        >
                          <span>
                            <Popconfirm
                              v-if="action.confirm"
                              :title="action.confirm"
                              :disabled="!actionAvailable(action.id)"
                              @confirm="runAction(action)"
                            >
                              <Button
                                :type="actionButtonType(action)"
                                :danger="action.danger"
                                :loading="runningActions.includes(action.id)"
                                :disabled="!actionAvailable(action.id)"
                                @click="
                                  (!action.confirm || !actionAvailable(action.id)) &&
                                    runAction(action)
                                "
                              >
                                <template v-if="action.autoRun" #icon>
                                  <ReloadOutlined />
                                </template>
                                {{ action.label }}
                              </Button>
                            </Popconfirm>
                            <Button
                              v-else
                              :type="actionButtonType(action)"
                              :danger="action.danger"
                              :loading="runningActions.includes(action.id)"
                              :disabled="!actionAvailable(action.id)"
                              @click="runAction(action)"
                            >
                              <template v-if="action.autoRun" #icon>
                                <ReloadOutlined />
                              </template>
                              {{ action.label }}
                            </Button>
                          </span>
                        </Tooltip>
                        <Button
                          v-if="action.copyable && actionResults[action.id]?.text"
                          type="text"
                          @click="copyActionResult(action)"
                        >
                          <template #icon><CopyOutlined /></template>
                          复制
                        </Button>
                      </Flex>
                    </div>

                    <template v-for="action in section.actions" :key="`result-${action.id}`">
                      <Input.TextArea
                        v-if="action.copyable && actionResults[action.id]?.text"
                        class="bw-settings-action-result font-mono"
                        :value="actionResults[action.id]?.text || ''"
                        :auto-size="{ minRows: 5, maxRows: 10 }"
                        readonly
                      />
                      <Alert
                        v-else-if="actionResults[action.id]"
                        class="bw-settings-action-result"
                        :type="actionResultType(action)"
                        show-icon
                        :title="actionResults[action.id]?.text || ''"
                      />
                    </template>
                  </div>
                </section>
              </div>
            </TabPane>
          </Tabs>
        </div>
        <Empty
          v-else-if="!loading"
          description="这个插件没有声明可显示的设置。"
        />
      </Spin>
    </div>

    <template #footer>
      <Flex align="center" justify="space-between">
        <Typography.Text type="secondary" class="text-[12px]">
          {{
            saving || hasPending
              ? '正在保存…'
              : hasRuntimeActions
                ? '设置会自动保存并立即生效'
                : '可编辑本地设置；插件启用后操作按钮才会生效'
          }}
        </Typography.Text>
        <Button @click="handleClose">关闭</Button>
      </Flex>
    </template>
  </Modal>
</template>
