<script setup lang="ts">
import { defineComponent, onBeforeUnmount, onMounted } from 'vue'
import { StyleProvider } from '@antdv-next/cssinjs'
import { App as AntApp, ConfigProvider } from 'antdv-next'
import zhCN from 'antdv-next/locale/zh_CN'
import HostDialog from './HostDialog.vue'
import { useHostTheme } from '../lib/theme'
import type { HostUiAntInstances, HostUiDialogState } from '../host-ui'

const props = defineProps<{
  dialogs: HostUiDialogState[]
  overlayRoot: HTMLElement
  shadowRoot: ShadowRoot
  handleAction: (id: string, actionId: string) => void
  handleUserClose: (id: string) => void
  handleReady: (id: string) => void
  registerAnt?: (instances: HostUiAntInstances | null) => void
}>()

/** Must live inside AntApp so useApp() resolves the app-scoped message/notification instances. */
const AntBridge = defineComponent({
  name: 'HostUiAntBridge',
  emits: ['register'],
  setup(_props, { emit }) {
    const { notification, message } = AntApp.useApp()
    onMounted(() => {
      emit('register', {
        notification: notification as unknown as HostUiAntInstances['notification'],
        message: message as unknown as HostUiAntInstances['message']
      })
    })
    onBeforeUnmount(() => {
      emit('register', null)
    })
    return () => null
  }
})

const hostTheme = useHostTheme(props.overlayRoot)

function getPopupContainer(): HTMLElement {
  return props.overlayRoot
}

function getMessageContainer(): HTMLElement {
  return props.overlayRoot
}

function getNotificationContainer(): HTMLElement {
  return props.overlayRoot
}

function handleRegister(instances: HostUiAntInstances | null): void {
  props.registerAnt?.(instances)
}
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
        class="bw-host-app"
        :message="{
          getContainer: getMessageContainer,
          top: 80,
          maxCount: 4,
          pauseOnHover: true
        }"
        :notification="{
          getContainer: getNotificationContainer,
          placement: 'bottomLeft',
          maxCount: 6,
          pauseOnHover: true
        }"
      >
        <HostDialog
          v-for="dialog in dialogs"
          :key="dialog.id"
          :dialog="dialog"
          :overlay-root="overlayRoot"
          @action="(actionId) => handleAction(dialog.id, actionId)"
          @close="handleUserClose(dialog.id)"
          @ready="handleReady(dialog.id)"
        />
        <AntBridge @register="handleRegister" />
      </AntApp>
    </ConfigProvider>
  </StyleProvider>
</template>
