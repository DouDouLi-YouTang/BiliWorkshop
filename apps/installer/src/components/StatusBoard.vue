<script setup lang="ts">
import { computed } from 'vue'
import { isRuntimeNewer, isRuntimeOutdated } from '../lib/gating'
import type { ClientStatusResult } from '../types'

const props = defineProps<{
  status: ClientStatusResult | null
  clientPath: string
  busy: boolean
}>()

type Kind = 'idle' | 'not-installed' | 'patched' | 'needs-repair' | 'unknown' | 'running'

const kind = computed<Kind>(() => {
  if (!props.status) return 'idle'
  if (props.status.running) return 'running'
  return props.status.status
})

const view = computed<{ headline: string; message: string; tone: string }>(() => {
  switch (kind.value) {
    case 'running':
      return {
        headline: '客户端正在运行',
        message: '请先完全退出哔哩哔哩客户端，再安装、恢复补丁或更新运行时。',
        tone: '#FF5B86'
      }
    case 'not-installed':
      return {
        headline: '未安装补丁',
        message: '装上工坊补丁后，正常启动客户端即可自动加载插件。',
        tone: '#0A9BFF'
      }
    case 'patched':
      if (isRuntimeOutdated(props.status)) {
        const current = props.status?.runtimeVersion ? `v${props.status.runtimeVersion}` : '旧版本'
        return {
          headline: '运行时需要更新',
          message: `补丁已安装，但运行时文件还是 ${current}（最新 v${props.status?.embeddedVersion}）。点击“更新运行时”即可刷新，无需重新安装补丁。`,
          tone: '#0A9BFF'
        }
      }
      if (isRuntimeNewer(props.status)) {
        return {
          headline: '补丁已安装',
          message: `工坊运行时已是更新版本 v${props.status?.runtimeVersion}（高于安装器内置 v${props.status?.embeddedVersion}），正常启动客户端即可加载插件。`,
          tone: '#19A879'
        }
      }
      return {
        headline: '补丁已安装',
        message: '工坊运行时已就位，正常启动客户端即可加载插件。',
        tone: '#19A879'
      }
    case 'needs-repair':
      return {
        headline: '需要重新安装',
        message: props.status?.message ?? '客户端 app.asar 已更新，需要重新安装补丁。',
        tone: '#E09018'
      }
    case 'unknown':
      return {
        headline: '状态待确认',
        message: props.status?.message ?? '检测到补丁，但安装记录不匹配。',
        tone: '#E09018'
      }
    default:
      return {
        headline: '等待选择客户端',
        message: props.clientPath
          ? '正在读取客户端信息…'
          : '在右侧选择客户端，或点击自动查找定位本机安装。',
        tone: '#7E93AA'
      }
  }
})

const footnote = computed(() => {
  if (props.status?.backupPath && props.status.installedAt) {
    return '原始 app.asar 已备份到本机 BiliWorkshop 数据目录。'
  }
  return '补丁只改写客户端 resources/app.asar，修改前会先备份原文件。'
})
</script>

<template>
  <section
    class="relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-ink text-white"
  >
    <div class="pointer-events-none absolute inset-0 blueprint-grid" aria-hidden="true"></div>
    <div
      class="pointer-events-none absolute -bottom-28 -left-24 h-72 w-72 rounded-[48px] bg-ink-2/70"
      aria-hidden="true"
    ></div>

    <div class="relative flex min-h-0 flex-1 flex-col px-8 pb-6 pt-8">
      <div class="animate-rise">
        <h1
          class="text-balance text-[clamp(32px,3.8vw,44px)] font-bold leading-[1.05] tracking-[-0.035em] text-white"
        >
          {{ view.headline }}
        </h1>
        <p class="mt-4 max-w-[31ch] text-[15px] leading-[1.65] text-white/70">
          {{ view.message }}
        </p>
      </div>

      <div class="relative flex min-h-[160px] flex-1 items-center justify-center py-6">
        <svg
          viewBox="0 0 360 232"
          class="w-full max-w-[340px]"
          role="img"
          aria-label="app.asar 分层与补丁示意"
        >
          <defs>
            <clipPath id="bw-front-slab">
              <rect x="14" y="108" width="332" height="100" rx="20" />
            </clipPath>
          </defs>
          <rect x="58" y="30" width="248" height="98" rx="18" fill="#16344F" />
          <rect x="38" y="68" width="288" height="98" rx="18" fill="#214B6C" />
          <rect x="14" y="108" width="332" height="100" rx="20" fill="#F4F8FC" />
          <g clip-path="url(#bw-front-slab)">
            <rect x="14" y="108" width="58" height="100" :fill="view.tone" />
            <rect x="92" y="128" width="196" height="11" rx="5.5" fill="#0D1B2A" />
            <rect x="92" y="152" width="144" height="11" rx="5.5" fill="#0D1B2A" opacity="0.7" />
            <rect x="92" y="176" width="172" height="11" rx="5.5" fill="#0D1B2A" opacity="0.4" />
            <rect
              v-if="busy"
              class="animate-scan"
              x="14"
              y="110"
              width="332"
              height="3"
              rx="1.5"
              fill="#0D1B2A"
              opacity="0.55"
            />
          </g>
          <path
            d="M302 82v18"
            stroke="rgba(244,248,252,0.35)"
            stroke-width="2"
            stroke-dasharray="3 5"
            stroke-linecap="round"
          />
          <circle cx="302" cy="44" r="32" :fill="view.tone" stroke="#0D1B2A" stroke-width="6" />
          <path
            d="m286 45 11 11 21-24"
            fill="none"
            stroke="#F4F8FC"
            stroke-width="8"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <span
          class="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[13px] text-white/40"
        >
          resources/app.asar
        </span>
      </div>

      <div class="border-t border-white/10 pt-4">
        <p class="text-[13px] font-medium text-white/45">客户端目录</p>
        <p
          class="mt-1.5 line-clamp-2 break-all font-mono text-[13px] leading-relaxed text-white/80"
          :title="clientPath || undefined"
        >
          {{ clientPath || '尚未选择客户端' }}
        </p>
        <p class="mt-2 text-[13px] leading-relaxed text-white/45">{{ footnote }}</p>
      </div>
    </div>
  </section>
</template>
