<script setup lang="ts">
import { ref } from 'vue'
import { StyleProvider } from '@antdv-next/cssinjs'
import { App as AntApp, ConfigProvider } from 'antdv-next'
import zhCN from 'antdv-next/locale/zh_CN'
import type { ManagerBridge, ManagerThemeGate } from './bridge'
import ManagerShell from './ManagerShell.vue'
import { useHostTheme } from './lib/theme'

const props = defineProps<{
  bridge: ManagerBridge
  shadowRoot: ShadowRoot
  overlayRoot: HTMLElement
  themeGate?: ManagerThemeGate
}>()

const shell = ref<InstanceType<typeof ManagerShell> | null>(null)
const hostTheme = useHostTheme(props.overlayRoot, props.themeGate)

function getPopupContainer(): HTMLElement {
  return props.overlayRoot
}

function getMessageContainer(): HTMLElement {
  return props.overlayRoot
}

defineExpose({
  refresh: () => {
    hostTheme.refresh()
    shell.value?.refresh()
  }
})
</script>

<template>
  <StyleProvider :container="shadowRoot">
    <ConfigProvider
      :locale="zhCN"
      :theme="hostTheme.themeConfig.value"
      :get-popup-container="getPopupContainer"
      :button="{ autoInsertSpace: false }"
    >
      <AntApp
        class="bw-app"
        :message="{
          getContainer: getMessageContainer,
          top: 80,
          maxCount: 4,
          pauseOnHover: true
        }"
      >
        <div class="bw-theme-scope" :style="hostTheme.scopeStyle.value">
          <ManagerShell ref="shell" :bridge="bridge" />
        </div>
      </AntApp>
    </ConfigProvider>
  </StyleProvider>
</template>
