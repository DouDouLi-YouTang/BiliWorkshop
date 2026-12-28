<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Alert, Button, Checkbox, Modal, Tag } from 'antdv-next'
import { ExclamationCircleOutlined, WarningOutlined } from '@antdv-next/icons'
import type { ManagerStoreInstallPreview } from '../bridge'
import { permissionList } from '../lib/permissions'
import { permissionKeysFor } from '../lib/store'

const props = defineProps<{
  open: boolean
  preview: ManagerStoreInstallPreview | null
  busy: boolean
}>()

const emit = defineEmits<{
  (event: 'cancel'): void
  (event: 'confirm', confirmedPermissionKeys: string[]): void
}>()

const checked = ref<Record<string, boolean>>({})

const isUnreviewed = computed(() => props.preview?.zone === 'unreviewed')
const isUpdate = computed(() => props.preview?.mode === 'update')
const permissions = computed(() => permissionList(props.preview?.permissions))
const requiredKeys = computed(() =>
  props.preview ? permissionKeysFor(props.preview.permissions) : []
)
const allChecked = computed(
  () => requiredKeys.value.every((key) => checked.value[key] === true)
)
const checkedKeys = computed(() => requiredKeys.value.filter((key) => checked.value[key] === true))

const repoUrl = computed(() => {
  const raw = props.preview?.repository || ''
  return /^https?:\/\//i.test(raw) ? raw : ''
})

watch(
  () => [props.open, props.preview?.token] as const,
  ([isOpen]) => {
    if (!isOpen) return
    const next: Record<string, boolean> = {}
    for (const key of requiredKeys.value) next[key] = false
    checked.value = next
  },
  { immediate: true }
)

function setChecked(key: string, value: boolean): void {
  checked.value = { ...checked.value, [key]: value === true }
}

function confirm(): void {
  if (!props.preview || props.busy) return
  if (isUnreviewed.value && !allChecked.value) return
  emit('confirm', checkedKeys.value)
}

function cancel(): void {
  if (props.busy) return
  emit('cancel')
}
</script>

<template>
  <Modal
    class="bw-store-consent"
    :open="open && preview !== null"
    :title="isUpdate ? '确认更新未审核插件' : '安装插件'"
    :width="560"
    centered
    :destroy-on-hidden="true"
    :mask-closable="!busy"
    :closable="!busy"
    @cancel="cancel"
  >
    <template v-if="preview">
      <div class="bw-store-consent-head">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="truncate text-[17px] font-bold text-ink">{{ preview.name }}</span>
            <Tag :color="preview.zone === 'community' ? 'blue' : 'orange'" :bordered="false">
              {{ preview.zoneLabel }}
            </Tag>
            <Tag v-if="isUpdate" color="processing" :bordered="false">可更新</Tag>
          </div>
          <p class="mt-1 text-[13px] text-muted">
            <span class="font-mono">{{ preview.id }}</span> · v{{ preview.version }}
            <template v-if="isUpdate && preview.previousVersion">
              （当前 v{{ preview.previousVersion }}）
            </template>
          </p>
        </div>
      </div>

      <Alert
        v-if="isUnreviewed"
        class="mt-3"
        type="warning"
        show-icon
        :title="isUpdate ? '未审核插件由第三方作者维护，更新不会自动进行' : '未审核插件未经人工审核'"
      >
        <template #icon><WarningOutlined /></template>
        <p class="text-[13px] leading-relaxed">
          该插件由第三方作者自助发布，仅校验了开源身份与结构合法性，未审核代码内容。请逐条确认下方权限后再继续。
        </p>
      </Alert>

      <section class="mt-4">
        <h3 class="bw-section-title !mb-2">
          {{ isUnreviewed ? '请逐条确认以下权限' : '权限清单' }}
        </h3>
        <div v-if="permissions.length > 0" class="space-y-2">
          <div
            v-for="perm in permissions"
            :key="perm.key"
            class="bw-perm-card bw-store-perm-row"
            :class="{ 'is-checked': isUnreviewed && checked[perm.key] }"
          >
            <Checkbox
              v-if="isUnreviewed"
              :checked="checked[perm.key] === true"
              :aria-label="`确认权限 ${perm.label}`"
              @change="(event) => setChecked(perm.key, Boolean(event?.target?.checked))"
            />
            <div class="min-w-0 flex-1">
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
        </div>
        <p v-else class="text-[13px] text-muted">该插件未声明特殊权限。</p>
      </section>

      <section v-if="isUpdate" class="mt-4">
        <h3 class="bw-section-title !mb-2">更新信息</h3>
        <div class="bw-store-update-box">
          <div class="bw-store-kv">
            <span>新版本</span><code>v{{ preview.version }}</code>
          </div>
          <div class="bw-store-kv">
            <span>旧版本</span><code>v{{ preview.previousVersion || '未知' }}</code>
          </div>
          <div class="bw-store-kv">
            <span>来源仓库</span>
            <code class="break-all">{{ preview.repository || '未提供' }}</code>
          </div>
          <div class="bw-store-kv">
            <span>sha256</span>
            <code class="break-all">{{ preview.sha256 }}</code>
          </div>
          <div v-if="preview.previousSha256" class="bw-store-kv">
            <span>旧 sha256</span>
            <code class="break-all">{{ preview.previousSha256 }}</code>
          </div>
        </div>
      </section>

      <p v-if="repoUrl" class="mt-3 text-[12px] leading-relaxed text-faint">
        开源仓库：<span class="break-all font-mono">{{ repoUrl }}</span>
      </p>
      <p class="mt-2 text-[12px] leading-relaxed text-faint">
        安装包来自 npm 公共镜像（npmmirror 优先），已校验 sha256。sha256 只能防止下载损坏，不能防止镜像篡改。
      </p>
    </template>

    <template #footer>
      <div class="flex items-center justify-between gap-3">
        <span class="text-[12px] text-faint">
          <template v-if="isUnreviewed">
            已确认 {{ checkedKeys.length }} / {{ requiredKeys.length }} 项权限
          </template>
        </span>
        <div class="flex items-center gap-2">
          <Button :disabled="busy" @click="cancel">取消</Button>
          <Button
            :type="isUnreviewed ? 'primary' : 'primary'"
            :danger="isUnreviewed"
            :loading="busy"
            :disabled="isUnreviewed && !allChecked"
            @click="confirm"
          >
            <template v-if="isUnreviewed" #icon><ExclamationCircleOutlined /></template>
            {{ isUpdate ? '确认更新' : isUnreviewed ? '已确认全部权限，安装' : '安装' }}
          </Button>
        </div>
      </div>
    </template>
  </Modal>
</template>
