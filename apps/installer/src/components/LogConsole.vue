<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { Button, Empty } from 'antdv-next'
import type { LogEvent } from '../types'

const props = defineProps<{ logs: LogEvent[] }>()
const emit = defineEmits<{ (event: 'clear'): void }>()

const body = ref<HTMLElement | null>(null)

function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso.slice(11, 19)
  return date.toLocaleTimeString('zh-CN', { hour12: false })
}

function levelClass(level: LogEvent['level']): string {
  if (level === 'error') return 'text-[#ff8f99]'
  if (level === 'warn') return 'text-[#ffc56b]'
  return 'text-white/75'
}

watch(
  () => props.logs.length,
  async () => {
    await nextTick()
    if (body.value) body.value.scrollTop = body.value.scrollHeight
  }
)
</script>

<template>
  <section class="bw-log-console flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-ink text-white" aria-label="运行日志">
    <div class="flex h-11 shrink-0 items-center justify-between border-b border-white/10 px-4">
      <h2 class="text-[14px] font-semibold tracking-[-0.01em] text-white/90">运行日志</h2>
      <Button
        type="text"
        size="small"
        class="bw-log-clear"
        :disabled="logs.length === 0"
        @click="emit('clear')"
      >
        清空
      </Button>
    </div>
    <div
      ref="body"
      class="scroll-slim min-h-0 flex-1 overflow-y-auto px-4 py-3 font-mono text-[13px] leading-[1.65]"
      aria-live="polite"
    >
      <template v-if="logs.length > 0">
        <div v-for="(entry, index) in logs" :key="index" class="flex gap-2.5">
          <span class="shrink-0 select-none text-white/30 tabular-nums">{{ formatTime(entry.time) }}</span>
          <span class="min-w-0 break-all" :class="levelClass(entry.level)">{{ entry.message }}</span>
        </div>
      </template>
      <Empty
        v-else
        :image="Empty.PRESENTED_IMAGE_SIMPLE"
        :description="false"
      >
        <p class="font-sans text-[13px] leading-relaxed text-white/40">
          等待操作。安装、恢复和状态检查的过程会记录在这里。
        </p>
      </Empty>
    </div>
  </section>
</template>
