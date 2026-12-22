<script setup lang="ts">
import { Button } from 'antdv-next'
import { BorderOutlined, CloseOutlined, MinusOutlined } from '@antdv-next/icons'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isTauri } from '../lib/api'

const appWindow = isTauri ? getCurrentWindow() : null

function minimize(): void {
  void appWindow?.minimize()
}

function toggleMaximize(): void {
  void appWindow?.toggleMaximize()
}

function close(): void {
  void appWindow?.close()
}
</script>

<template>
  <header
    class="flex h-11 shrink-0 select-none items-stretch border-b border-white/10 bg-ink text-white"
    data-tauri-drag-region
  >
    <div class="flex items-center gap-3 pl-4 pr-3" data-tauri-drag-region>
      <span class="grid h-6 w-6 place-items-center rounded-[7px] bg-flare" aria-hidden="true">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M1.8 5.1 7 2.3l5.2 2.8L7 7.9 1.8 5.1Z" fill="#fff" />
          <path
            d="m2.2 7.9 4.8 2.6 4.8-2.6"
            stroke="#fff"
            stroke-opacity="0.72"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </span>
      <span class="text-[14px] font-semibold tracking-[-0.01em]" data-tauri-drag-region>哔哩工坊</span>
      <span class="h-3.5 w-px bg-white/15" data-tauri-drag-region></span>
      <span
        class="text-[13px] font-medium tracking-[0.01em] text-white/45"
        data-tauri-drag-region
      >
        BiliWorkshop Installer
      </span>
    </div>

    <div class="flex-1" data-tauri-drag-region></div>

    <div class="flex items-stretch">
      <Button
        class="win-btn"
        type="text"
        :bordered="false"
        :aria-label="'最小化'"
        title="最小化"
        @click="minimize"
      >
        <template #icon><MinusOutlined /></template>
      </Button>
      <Button
        class="win-btn"
        type="text"
        :bordered="false"
        :aria-label="'最大化'"
        title="最大化"
        @click="toggleMaximize"
      >
        <template #icon><BorderOutlined /></template>
      </Button>
      <Button
        class="win-btn close"
        type="text"
        :bordered="false"
        :aria-label="'关闭'"
        title="关闭"
        @click="close"
      >
        <template #icon><CloseOutlined /></template>
      </Button>
    </div>
  </header>
</template>
