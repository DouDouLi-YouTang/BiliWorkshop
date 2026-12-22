<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  Button,
  Flex,
  FormItem,
  Input,
  InputNumber,
  Select,
  Switch,
  Table,
  Tag,
  Typography
} from 'antdv-next'
import { DeleteOutlined, PlusOutlined } from '@antdv-next/icons'
import type {
  ManagerSettingField,
  ManagerSettingMapField,
  ManagerSettingRecordsField
} from '../bridge'
import { isSettingDisabled } from '../lib/settings'

const props = defineProps<{
  field: ManagerSettingField
  modelValue: unknown
  values: Record<string, unknown>
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: unknown): void
}>()

const disabled = computed(() => isSettingDisabled(props.field, props.values))
const isWide = computed(() =>
  ['options', 'tags', 'map', 'records', 'textarea'].includes(props.field.type)
)

const tagDraft = ref('')
const tagError = ref('')

function asString(value: unknown): string {
  return value === undefined || value === null ? '' : String(value)
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function asStringRecord(value: unknown): Record<string, string> {
  const source = asRecord(value)
  const result: Record<string, string> = {}
  for (const [key, item] of Object.entries(source)) result[key] = asString(item)
  return result
}

function asArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object' && !Array.isArray(item)
      )
    : []
}

/* Options */
const optionsValue = computed<Record<string, string>>(() => {
  const field = props.field
  if (field.type !== 'options') return {}
  return { ...(field.default || {}), ...asStringRecord(props.modelValue) }
})

function setOption(itemKey: string, value: string): void {
  emit('update:modelValue', { ...optionsValue.value, [itemKey]: value })
}

/* Tags */
const tagsValue = computed<string[]>(() =>
  Array.isArray(props.modelValue) ? props.modelValue.map((item) => String(item)) : []
)

function addTag(): void {
  const field = props.field
  if (field.type !== 'tags') return
  const value = tagDraft.value.trim()
  tagError.value = ''
  if (!value) return
  if (field.pattern) {
    try {
      if (!new RegExp(field.pattern).test(value)) {
        tagError.value = field.patternMessage || '输入格式不正确'
        return
      }
    } catch {
      tagError.value = '设置项校验规则无效'
      return
    }
  }
  if (tagsValue.value.includes(value)) {
    tagDraft.value = ''
    return
  }
  emit('update:modelValue', [...tagsValue.value, value])
  tagDraft.value = ''
}

function removeTag(index: number): void {
  emit(
    'update:modelValue',
    tagsValue.value.filter((_, itemIndex) => itemIndex !== index)
  )
}

/* Map */
interface MapRow {
  id: number
  key: string
  value: string
}

const mapField = computed(() => props.field as ManagerSettingMapField)
let mapSeq = 0
let lastEmittedMap = ''

function mapToRows(value: Record<string, string>): MapRow[] {
  return Object.entries(value).map(([key, item]) => ({
    id: ++mapSeq,
    key,
    value: item
  }))
}

const mapRows = ref<MapRow[]>([])

watch(
  () => props.modelValue,
  (value) => {
    const next = asStringRecord(value)
    if (JSON.stringify(next) === lastEmittedMap) {
      lastEmittedMap = ''
      return
    }
    mapRows.value = mapToRows(next)
  },
  { immediate: true, deep: true }
)

const mapColumns = computed(() => [
  { title: mapField.value.keyLabel, key: 'key', dataIndex: 'key' },
  { title: mapField.value.valueLabel, key: 'value', dataIndex: 'value' },
  { title: '', key: 'actions', width: 48 }
])

function emitMapRows(): void {
  const output: Record<string, string> = {}
  for (const row of mapRows.value) {
    const key = row.key.trim()
    if (key) output[key] = row.value.trim()
  }
  lastEmittedMap = JSON.stringify(output)
  emit('update:modelValue', output)
}

function addMapRow(): void {
  mapRows.value = [...mapRows.value, { id: ++mapSeq, key: '', value: '' }]
}

function removeMapRow(index: number): void {
  mapRows.value = mapRows.value.filter((_, itemIndex) => itemIndex !== index)
  emitMapRows()
}

/* Records */
const recordField = computed(() => props.field as ManagerSettingRecordsField)
let recordSeq = 0

const recordRowKey = computed(() => recordField.value.rowKey || 'id')

const recordsValue = computed(() => {
  const key = recordRowKey.value
  return asArray(props.modelValue).map((item, index) =>
    item[key] === undefined || item[key] === null
      ? { ...item, [key]: `legacy-${index + 1}` }
      : item
  )
})

const recordColumns = computed(() => [
  ...recordField.value.columns.map((column) => ({
    title: column.label,
    key: column.key,
    dataIndex: column.key,
    width: column.width
  })),
  { title: '', key: '$actions', width: 48 }
])

function updateRecord(index: number, key: string, value: unknown): void {
  const next = recordsValue.value.map((item) => ({ ...item }))
  next[index] = { ...next[index], [key]: value }
  emit('update:modelValue', next)
}

function addRecord(): void {
  const field = recordField.value
  const nextItem: Record<string, unknown> = JSON.parse(JSON.stringify(field.defaultItem || {}))
  const key = field.rowKey || 'id'
  if (!nextItem[key]) {
    recordSeq += 1
    nextItem[key] = `row-${Date.now().toString(36)}-${recordSeq}`
  }
  emit('update:modelValue', [...recordsValue.value, nextItem])
}

function removeRecord(index: number): void {
  emit(
    'update:modelValue',
    recordsValue.value.filter((_, itemIndex) => itemIndex !== index)
  )
}

function recordRowKeyValue(record: Record<string, unknown>): string {
  const key = record[recordRowKey.value]
  return String(key ?? '')
}

function selectOptions(options: Array<{ label: string; value: string | number }> | undefined) {
  return (options || []).map((option) => ({ label: option.label, value: option.value }))
}

function recordColumn(key: unknown) {
  const id = String(key || '')
  return recordField.value.columns.find((column) => column.key === id)
}

function columnId(column: unknown): string {
  return String((column as { key?: unknown } | null)?.key || '')
}
</script>

<template>
  <FormItem
    v-if="isWide"
    class="bw-setting-field bw-setting-field--wide"
    :class="{ 'bw-setting-field--disabled': disabled }"
    :label="field.label"
    :extra="field.description"
  >
    <Input.TextArea
      v-if="field.type === 'textarea'"
      :value="asString(modelValue)"
      :placeholder="field.placeholder"
      :disabled="disabled"
      :auto-size="{ minRows: 3, maxRows: 8 }"
      @update:value="(value) => emit('update:modelValue', value)"
    />

    <div v-else-if="field.type === 'options'" class="bw-setting-options">
      <div v-for="item in field.items" :key="item.key" class="bw-setting-option-row">
        <div class="bw-setting-option-meta">
          <span
            v-if="item.color"
            class="bw-setting-option-dot"
            :style="{ backgroundColor: item.color }"
          ></span>
          <div class="bw-setting-option-copy">
            <div class="bw-setting-option-label">{{ item.label }}</div>
            <div v-if="item.description" class="bw-setting-option-desc">
              {{ item.description }}
            </div>
          </div>
        </div>
        <Select
          class="bw-setting-option-select"
          :value="optionsValue[item.key]"
          :options="selectOptions(item.options)"
          :disabled="disabled"
          @change="(value) => setOption(item.key, String(value))"
        />
      </div>
    </div>

    <div v-else-if="field.type === 'tags'" class="bw-setting-tags">
      <Flex v-if="tagsValue.length > 0" wrap="wrap" :gap="6">
        <Tag
          v-for="(tag, index) in tagsValue"
          :key="`${tag}-${index}`"
          :closable="!disabled"
          :bordered="false"
          @close="removeTag(index)"
        >
          {{ tag }}
        </Tag>
      </Flex>
      <Typography.Paragraph v-else type="secondary" class="!mb-0 !text-[12px]">
        暂无内容
      </Typography.Paragraph>
      <Flex :gap="8" align="center" class="mt-2">
        <Input
          v-model:value="tagDraft"
          class="max-w-[360px]"
          :placeholder="field.placeholder"
          :disabled="disabled"
          @press-enter="addTag"
        />
        <Button :disabled="disabled" @click="addTag">
          <template #icon><PlusOutlined /></template>
          {{ field.addLabel || '添加' }}
        </Button>
      </Flex>
      <Typography.Text v-if="tagError" type="danger" class="mt-1 block text-[12px]">
        {{ tagError }}
      </Typography.Text>
    </div>

    <div v-else-if="field.type === 'map'" class="bw-setting-table">
      <Table
        size="small"
        :columns="mapColumns"
        :data-source="mapRows"
        :pagination="false"
        :row-key="(row: MapRow) => row.id"
        :locale="{ emptyText: '暂无映射' }"
      >
        <template #bodyCell="{ column, record, index }">
          <template v-if="column.key === 'key'">
            <Input
              :value="record.key"
              :placeholder="mapField.keyPlaceholder"
              :disabled="disabled"
              @update:value="
                (value) => {
                  record.key = value
                  emitMapRows()
                }
              "
            />
          </template>
          <template v-else-if="column.key === 'value'">
            <Input
              :value="record.value"
              :placeholder="mapField.valuePlaceholder"
              :disabled="disabled"
              @update:value="
                (value) => {
                  record.value = value
                  emitMapRows()
                }
              "
            />
          </template>
          <template v-else>
            <Button
              type="text"
              size="small"
              danger
              :disabled="disabled"
              aria-label="删除"
              @click="removeMapRow(index)"
            >
              <template #icon><DeleteOutlined /></template>
            </Button>
          </template>
        </template>
      </Table>
      <Button class="mt-2" size="small" :disabled="disabled" @click="addMapRow">
        <template #icon><PlusOutlined /></template>
        添加映射
      </Button>
      <Typography.Text v-if="mapField.keyPattern" type="secondary" class="mt-1 block text-[12px]">
        {{ mapField.keyPatternMessage || '请按示例格式填写' }}
      </Typography.Text>
    </div>

    <div v-else-if="field.type === 'records'" class="bw-setting-table">
      <Table
        size="small"
        :columns="recordColumns"
        :data-source="recordsValue"
        :pagination="false"
        :row-key="recordRowKeyValue"
        :scroll="{ x: 560 }"
        :locale="{ emptyText: '暂无规则' }"
      >
        <template #bodyCell="{ column, record, index }">
          <template v-if="columnId(column) === '$actions'">
            <Button
              type="text"
              size="small"
              danger
              :disabled="disabled"
              aria-label="删除"
              @click="removeRecord(index)"
            >
              <template #icon><DeleteOutlined /></template>
            </Button>
          </template>
          <template v-else-if="recordColumn(columnId(column))">
            <Switch
              v-if="recordColumn(columnId(column))?.type === 'boolean'"
              size="small"
              :checked="Boolean(record[columnId(column)])"
              :disabled="disabled"
              @change="(checked) => updateRecord(index, columnId(column), Boolean(checked))"
            />
            <InputNumber
              v-else-if="recordColumn(columnId(column))?.type === 'number'"
              size="small"
              class="w-full"
              :value="
                typeof record[columnId(column)] === 'number'
                  ? Number(record[columnId(column)])
                  : undefined
              "
              :min="recordColumn(columnId(column))?.min"
              :max="recordColumn(columnId(column))?.max"
              :step="recordColumn(columnId(column))?.step"
              :disabled="disabled"
              @change="(value) => updateRecord(index, columnId(column), value)"
            />
            <Select
              v-else-if="recordColumn(columnId(column))?.type === 'select'"
              size="small"
              class="w-full"
              :value="record[columnId(column)]"
              :options="selectOptions(recordColumn(columnId(column))?.options)"
              :disabled="disabled"
              @change="(value) => updateRecord(index, columnId(column), value)"
            />
            <Input
              v-else
              size="small"
              :value="asString(record[columnId(column)])"
              :placeholder="recordColumn(columnId(column))?.placeholder"
              :disabled="disabled"
              @update:value="(value) => updateRecord(index, columnId(column), value)"
            />
          </template>
        </template>
      </Table>
      <Button class="mt-2" size="small" :disabled="disabled" @click="addRecord">
        <template #icon><PlusOutlined /></template>
        {{ recordField.addLabel || '添加一行' }}
      </Button>
    </div>
  </FormItem>

  <div
    v-else
    class="bw-setting-row"
    :class="[`bw-setting-row--${field.type}`, { 'bw-setting-row--disabled': disabled }]"
  >
    <div class="bw-setting-row-meta">
      <div class="bw-setting-row-label">{{ field.label }}</div>
      <div v-if="field.description" class="bw-setting-row-desc">
        {{ field.description }}
      </div>
    </div>
    <div class="bw-setting-row-control">
      <Switch
        v-if="field.type === 'boolean'"
        :checked="Boolean(modelValue)"
        :disabled="disabled"
        :aria-label="field.label"
        @change="(checked) => emit('update:modelValue', Boolean(checked))"
      />

      <InputNumber
        v-else-if="field.type === 'number'"
        :value="typeof modelValue === 'number' ? modelValue : undefined"
        :min="field.min"
        :max="field.max"
        :step="field.step"
        :disabled="disabled"
        :placeholder="field.placeholder"
        :aria-label="field.label"
        @change="(value) => emit('update:modelValue', value)"
      />

      <Input.Password
        v-else-if="field.type === 'password'"
        :value="asString(modelValue)"
        :placeholder="field.placeholder"
        :disabled="disabled"
        :aria-label="field.label"
        autocomplete="new-password"
        @update:value="(value) => emit('update:modelValue', value)"
      />

      <Select
        v-else-if="field.type === 'select'"
        :value="
          typeof modelValue === 'string' || typeof modelValue === 'number'
            ? modelValue
            : undefined
        "
        :options="selectOptions(field.options)"
        :disabled="disabled"
        :aria-label="field.label"
        @change="(value) => emit('update:modelValue', value)"
      />

      <Input
        v-else-if="field.type === 'text'"
        :value="asString(modelValue)"
        :placeholder="field.placeholder"
        :disabled="disabled"
        :aria-label="field.label"
        @update:value="(value) => emit('update:modelValue', value)"
      />
    </div>
  </div>
</template>
