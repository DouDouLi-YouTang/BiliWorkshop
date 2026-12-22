<script setup lang="ts">
import { Card, Descriptions, DescriptionsItem } from 'antdv-next'
import type { ManagerVersions } from '../bridge'

defineProps<{ versions: ManagerVersions | null }>()
</script>

<template>
  <div class="bw-view !max-w-[1000px]">
    <div class="bw-about-banner bw-brand-gradient bw-rise px-7 py-7">
      <div class="pointer-events-none absolute -right-10 -top-16 h-52 w-52 rounded-full bg-white/10"></div>
      <div class="pointer-events-none absolute -bottom-24 right-24 h-48 w-48 rounded-full bg-white/10"></div>
      <div class="pointer-events-none absolute -bottom-16 -left-12 h-40 w-40 rounded-full bg-white/10"></div>
      <div class="relative flex items-center gap-4">
        <span class="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/20 text-white backdrop-blur-[2px]">
          <svg class="h-8 w-8" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M10 2.4 17.6 6.4 10 10.4 2.4 6.4 10 2.4Z" fill="currentColor" />
            <path
              d="m3.8 10 6.2 3.2 6.2-3.2"
              stroke="currentColor"
              stroke-opacity="0.7"
              stroke-width="1.9"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <path
              d="m3.8 13.4 6.2 3.2 6.2-3.2"
              stroke="currentColor"
              stroke-opacity="0.4"
              stroke-width="1.9"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
        <div class="min-w-0">
          <h1 class="text-[26px] font-extrabold leading-tight tracking-[-0.02em]">哔哩工坊</h1>
          <p class="mt-1 text-[14px] text-white/85">BiliWorkshop 插件市场</p>
        </div>
        <div class="ml-auto text-right text-[13px] leading-relaxed text-white/85">
          <div class="tabular-nums">Manager 0.1.0</div>
          <div v-if="versions?.host" class="tabular-nums">Host {{ versions.host }}</div>
        </div>
      </div>
      <p class="relative mt-5 max-w-[52ch] text-[14px] leading-relaxed text-white/90">
        为官方哔哩哔哩 Windows 客户端打造的插件平台，让插件安装、启停和权限管理都在客户端内完成。
      </p>
    </div>

    <div class="mt-4 grid grid-cols-2 gap-4">
      <Card title="关于工坊">
        <p class="text-[14px] leading-relaxed text-muted">
          插件运行在隔离世界中，只能通过受控的
          <code class="rounded bg-subtle px-1.5 py-0.5 font-mono text-[13px] text-ink">bili</code>
          API 使用 manifest 声明的权限；页面 DOM 之外的能力都经过工坊桥接。
        </p>
        <p class="mt-3 text-[13px] leading-relaxed text-muted">
          开源免费，MIT 许可 · 不收集遥测 · 商店只收录公开源码插件
        </p>
      </Card>

      <Card title="声明">
        <p class="text-[14px] leading-relaxed text-muted">
          非官方项目，与哔哩哔哩无隶属关系。修改官方客户端可能违反其用户协议，使用第三方插件也存在风险，请自行评估并承担后果。
        </p>
        <Descriptions class="mt-4" :column="1" size="small" :colon="false">
          <DescriptionsItem label="许可证">MIT</DescriptionsItem>
          <DescriptionsItem label="界面技术">Vue 3 · Antdv Next · Tailwind CSS</DescriptionsItem>
          <DescriptionsItem label="当前版本">
            <span class="tabular-nums">0.1.0</span>
          </DescriptionsItem>
        </Descriptions>
      </Card>
    </div>
  </div>
</template>
