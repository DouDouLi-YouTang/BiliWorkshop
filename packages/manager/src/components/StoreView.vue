<script setup lang="ts">
import { Button, Card } from 'antdv-next'
import { ImportOutlined } from '@antdv-next/icons'

const emit = defineEmits<{ (event: 'install'): void }>()
</script>

<template>
  <div class="bw-view">
    <div class="bw-store-panel bw-rise flex items-center gap-10 px-9 py-9">
      <div class="min-w-0 flex-1">
        <h1 class="bw-page-title !text-[26px]">插件商店正在筹备中</h1>
        <p class="mt-3 max-w-[48ch] text-[14px] leading-relaxed text-muted">
          之后可以在这里浏览、一键安装并更新社区插件。现在可以先安装本地 zip 插件包，或继续使用
          plugins-dev 开发目录。
        </p>

        <div class="mt-5">
          <Button type="primary" size="large" @click="emit('install')">
            <template #icon><ImportOutlined /></template>
            安装本地 zip
          </Button>
        </div>

        <div class="mt-8 grid grid-cols-3 gap-5">
          <div>
            <p class="text-[14px] font-semibold text-ink">审核与签名</p>
            <p class="mt-1 text-[13px] leading-relaxed text-muted">计划由 CI 校验并签名每个上架版本</p>
          </div>
          <div>
            <p class="text-[14px] font-semibold text-ink">权限透明</p>
            <p class="mt-1 text-[13px] leading-relaxed text-muted">安装前展示域名与能力权限</p>
          </div>
          <div>
            <p class="text-[14px] font-semibold text-ink">一键更新</p>
            <p class="mt-1 text-[13px] leading-relaxed text-muted">支持更新、回滚与撤销提示</p>
          </div>
        </div>
      </div>

      <div class="relative w-[320px] shrink-0">
        <svg class="h-auto w-full" viewBox="0 0 340 230" fill="none" aria-hidden="true">
          <circle cx="170" cy="118" r="96" fill="#00aeec" fill-opacity="0.08" />
          <circle cx="272" cy="52" r="26" fill="#fb7299" fill-opacity="0.16" />
          <circle cx="62" cy="186" r="34" fill="#fb7299" fill-opacity="0.1" />
          <rect x="68" y="76" width="204" height="112" rx="22" fill="var(--bw-card)" stroke="#00aeec" stroke-opacity="0.25" stroke-width="2.5" />
          <path d="M68 100c0-13.3 10.7-24 24-24h156c13.3 0 24 10.7 24 24v12H68v-12Z" fill="#00aeec" fill-opacity="0.16" />
          <path d="M96 76h34l-10 36H68V100c0-13.3 10.7-24 24-24h4Z" fill="#00aeec" fill-opacity="0.3" />
          <path d="M130 76h36l-10 36h-36l10-36Z" fill="#fb7299" fill-opacity="0.35" />
          <path d="M166 76h34l-10 36h-34l10-36Z" fill="#00aeec" fill-opacity="0.3" />
          <path d="M200 76h32l14 0c13.3 0 24 10.7 24 24v12h-46l-10-36Z" fill="#fb7299" fill-opacity="0.28" />
          <rect x="98" y="132" width="72" height="10" rx="5" fill="#00aeec" fill-opacity="0.44" />
          <rect x="98" y="150" width="48" height="10" rx="5" fill="#00aeec" fill-opacity="0.24" />
          <g transform="translate(212 124)">
            <rect width="48" height="48" rx="14" fill="#fb7299" fill-opacity="0.16" />
            <path d="M24 34V15m0 0-7 7m7-7 7 7" stroke="#fb7299" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M14 34v5.5c0 2.5 2 4.5 4.5 4.5h11c2.5 0 4.5-2 4.5-4.5V34" stroke="#fb7299" stroke-width="2.6" stroke-linecap="round" />
          </g>
          <path d="M60 48l4 10 10 4-10 4-4 10-4-10-10-4 10-4 4-10Z" fill="#fb7299" fill-opacity="0.55" />
          <path d="M292 142l3 7.5 7.5 3-7.5 3-3 7.5-3-7.5-7.5-3 7.5-3 3-7.5Z" fill="#00aeec" fill-opacity="0.5" />
        </svg>
      </div>
    </div>

    <Card class="mt-4">
      <div class="flex items-center justify-between gap-6">
        <div class="min-w-0">
          <p class="text-[14px] font-semibold text-ink">分享你的插件</p>
          <p class="mt-1 text-[13px] leading-relaxed text-muted">
            使用工坊 CLI 校验并打包为 zip，即可先通过“安装 zip”分发；商店上架流程将在后续版本开放。
          </p>
        </div>
        <code class="shrink-0 rounded-lg bg-subtle px-3 py-1.5 font-mono text-[13px] text-muted">
          bw-plugin pack &lt;plugin-dir&gt;
        </code>
      </div>
    </Card>
  </div>
</template>
