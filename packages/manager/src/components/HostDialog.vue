<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import { Button, Modal, Tooltip } from 'antdv-next'
import type { HostUiDialogState } from '../host-ui'
import HostNode, { resolveHostIcon } from './HostNode'

const props = defineProps<{
  dialog: HostUiDialogState
  overlayRoot: HTMLElement
}>()

const emit = defineEmits<{
  (event: 'action', actionId: string): void
  (event: 'close'): void
  (event: 'ready'): void
}>()

function iconFor(name?: string): Component | null {
  if (!name) return null
  return resolveHostIcon(name)
}

const PANEL_FOCUSABLE = { trap: false, focusTriggerAfterClose: false }
const MARGIN = 8
const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, option, label, [contenteditable="true"], [data-bw-host-drag-ignore], .ant-btn, .ant-modal-close'

const headerRef = ref<HTMLElement | null>(null)
const slotRef = ref<HTMLElement | null>(null)
const pos = ref<{ left: number; top: number } | null>(null)
const dragging = ref(false)

let resolved = false
let readyEmitted = false
let readyFrame = 0
let initTimer = 0
let resizeObserver: ResizeObserver | null = null
let observedEl: HTMLElement | null = null
let drag: {
  pointerId: number
  startX: number
  startY: number
  originLeft: number
  originTop: number
  width: number
  height: number
} | null = null

const panel = computed(() => props.dialog.variant === 'panel')

const hasPosition = computed(() => {
  const p = props.dialog.position
  return Boolean(
    p &&
      (p.left !== undefined ||
        p.top !== undefined ||
        p.right !== undefined ||
        p.bottom !== undefined)
  )
})

const positioned = computed(
  () => props.dialog.variant === 'panel' || props.dialog.draggable || hasPosition.value
)

const rootClass = computed(() => {
  const classes = ['bw-host-dialog-root', `bw-host-dialog-root--${props.dialog.variant}`]
  if (props.dialog.draggable) classes.push('bw-host-dialog-root--draggable')
  return classes.join(' ')
})

const modalClass = computed(() => {
  const classes = ['bw-host-dialog', `bw-host-dialog--${props.dialog.variant}`]
  if (positioned.value) classes.push('bw-host-dialog--positioned')
  return classes.join(' ')
})

const modalStyle = computed<Record<string, string>>(() => {
  if (!positioned.value) return {}
  const style: Record<string, string> = {}
  if (pos.value) {
    style.left = `${Math.round(pos.value.left)}px`
    style.top = `${Math.round(pos.value.top)}px`
    style.right = 'auto'
    style.bottom = 'auto'
    return style
  }
  const p = props.dialog.position
  if (p?.left !== undefined) {
    style.left = `${p.left}px`
    style.right = 'auto'
  } else if (p?.right !== undefined) {
    style.right = `${p.right}px`
    style.left = 'auto'
  } else if (props.dialog.variant === 'panel') {
    style.right = '22px'
    style.left = 'auto'
  } else {
    const vp = viewportSize()
    style.left = `${Math.max(MARGIN, Math.round((vp.width - (props.dialog.width || 520)) / 2))}px`
    style.right = 'auto'
  }
  if (p?.top !== undefined) {
    style.top = `${p.top}px`
    style.bottom = 'auto'
  } else if (p?.bottom !== undefined) {
    style.bottom = `${p.bottom}px`
    style.top = 'auto'
  } else if (props.dialog.variant === 'panel') {
    style.bottom = '138px'
    style.top = 'auto'
  } else {
    const vp = viewportSize()
    style.top = `${Math.max(MARGIN, Math.round((vp.height - 180) / 2))}px`
    style.bottom = 'auto'
  }
  return style
})

const footerJustify = computed(() => {
  switch (props.dialog.footerAlign) {
    case 'start':
      return 'flex-start'
    case 'center':
      return 'center'
    case 'between':
      return 'space-between'
    default:
      return 'flex-end'
  }
})

function getContainer(): HTMLElement {
  return props.overlayRoot
}

function viewportSize(): { width: number; height: number } {
  const html = document.documentElement
  return {
    width: html?.clientWidth || window.innerWidth || 0,
    height: html?.clientHeight || window.innerHeight || 0
  }
}

function getModalEl(): HTMLElement | null {
  const header = headerRef.value
  if (!header) return null
  return (header.closest('.ant-modal') as HTMLElement | null) ?? null
}

function measureModal(el: HTMLElement): { width: number; height: number } {
  const rect = el.getBoundingClientRect()
  const width = el.offsetWidth || rect.width || props.dialog.width || 0
  const height = el.offsetHeight || rect.height || 0
  return { width, height }
}

function clampPosition(x: number, y: number, width: number, height: number) {
  const vp = viewportSize()
  const maxX = Math.max(MARGIN, vp.width - width - MARGIN)
  const maxY = Math.max(MARGIN, vp.height - height - MARGIN)
  return {
    left: Math.min(Math.max(x, MARGIN), maxX),
    top: Math.min(Math.max(y, MARGIN), maxY)
  }
}

function anchorValues(): { left?: number; top?: number; right?: number; bottom?: number } {
  const p = props.dialog.position
  const anchor: { left?: number; top?: number; right?: number; bottom?: number } = {}
  if (p?.left !== undefined) anchor.left = p.left
  else if (p?.right !== undefined) anchor.right = p.right
  else if (props.dialog.variant === 'panel') anchor.right = 22
  if (p?.top !== undefined) anchor.top = p.top
  else if (p?.bottom !== undefined) anchor.bottom = p.bottom
  else if (props.dialog.variant === 'panel') anchor.bottom = 138
  return anchor
}

function anchoredPosition(size: { width: number; height: number }): { left: number; top: number } {
  const anchor = anchorValues()
  const vp = viewportSize()
  let x = anchor.left
  if (x === undefined) {
    x =
      anchor.right !== undefined
        ? vp.width - size.width - anchor.right
        : (vp.width - size.width) / 2
  }
  let y = anchor.top
  if (y === undefined) {
    y =
      anchor.bottom !== undefined
        ? vp.height - size.height - anchor.bottom
        : (vp.height - size.height) / 2
  }
  return clampPosition(x, y, size.width, size.height)
}

function readStoredPosition(): { left: number; top: number } | null {
  const key = props.dialog.storageKey
  if (!key) return null
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { left?: unknown; top?: unknown }
    if (
      parsed &&
      typeof parsed.left === 'number' &&
      typeof parsed.top === 'number' &&
      Number.isFinite(parsed.left) &&
      Number.isFinite(parsed.top)
    ) {
      return { left: parsed.left, top: parsed.top }
    }
  } catch {
    // Ignore unreadable/invalid storage.
  }
  return null
}

function persistPosition(next: { left: number; top: number }): void {
  const key = props.dialog.storageKey
  if (!key) return
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({ left: Math.round(next.left), top: Math.round(next.top) })
    )
  } catch {
    // Ignore storage failures (quota/disabled).
  }
}

function clearStoredPosition(): void {
  const key = props.dialog.storageKey
  if (!key) return
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Ignore.
  }
}

function attachResizeObserver(): void {
  if (typeof ResizeObserver === 'undefined') return
  const modalEl = getModalEl()
  if (!modalEl) return
  if (resizeObserver && observedEl === modalEl) return
  resizeObserver?.disconnect()
  observedEl = modalEl
  resizeObserver = new ResizeObserver(() => {
    checkBounds()
  })
  resizeObserver.observe(modalEl)
}

function resolveInitialPosition(): void {
  if (!props.dialog.open) return
  const modalEl = getModalEl()
  if (!modalEl) return
  const size = measureModal(modalEl)
  if (size.width <= 0 || size.height <= 0) return
  const stored = readStoredPosition()
  if (stored) {
    pos.value = clampPosition(stored.left, stored.top, size.width, size.height)
  } else if (
    props.dialog.variant !== 'panel' &&
    !hasPosition.value &&
    props.dialog.draggable
  ) {
    const vp = viewportSize()
    pos.value = clampPosition(
      (vp.width - size.width) / 2,
      (vp.height - size.height) / 2,
      size.width,
      size.height
    )
  }
  resolved = true
  attachResizeObserver()
}

function scheduleResolve(attempt = 0): void {
  void nextTick(() => {
    if (!props.dialog.open) return
    resolveInitialPosition()
    if (!resolved && attempt < 30) {
      window.clearTimeout(initTimer)
      initTimer = window.setTimeout(() => {
        initTimer = 0
        scheduleResolve(attempt + 1)
      }, 30)
    }
  })
}

function checkBounds(): void {
  if (!props.dialog.open) return
  const modalEl = getModalEl()
  if (!modalEl) return
  const size = measureModal(modalEl)
  if (size.width <= 0 || size.height <= 0) return
  if (pos.value) {
    const clamped = clampPosition(pos.value.left, pos.value.top, size.width, size.height)
    if (
      Math.abs(clamped.left - pos.value.left) > 0.5 ||
      Math.abs(clamped.top - pos.value.top) > 0.5
    ) {
      pos.value = clamped
    }
    return
  }
  if (!resolved) return
  const anchor = anchorValues()
  const vp = viewportSize()
  let x = anchor.left
  if (x === undefined) {
    x =
      anchor.right !== undefined
        ? vp.width - size.width - anchor.right
        : (vp.width - size.width) / 2
  }
  let y = anchor.top
  if (y === undefined) {
    y =
      anchor.bottom !== undefined
        ? vp.height - size.height - anchor.bottom
        : (vp.height - size.height) / 2
  }
  const clamped = clampPosition(x, y, size.width, size.height)
  if (Math.abs(clamped.left - x) > 0.5 || Math.abs(clamped.top - y) > 0.5) {
    // Only switch to an absolute position when the CSS-anchored layout would
    // leave the viewport; otherwise keep right/bottom anchoring responsive.
    pos.value = clamped
  }
}

function onWindowResize(): void {
  checkBounds()
}

function detachDragListeners(): void {
  window.removeEventListener('pointermove', onDragMove, true)
  window.removeEventListener('pointerup', onDragEnd, true)
  window.removeEventListener('pointercancel', onDragEnd, true)
  window.removeEventListener('blur', onDragEnd)
}

function onHeaderPointerDown(event: PointerEvent): void {
  if (!props.dialog.draggable) return
  if (event.button !== 0 || event.isPrimary === false) return
  const target = event.target as Element | null
  if (target && typeof target.closest === 'function' && target.closest(INTERACTIVE_SELECTOR)) {
    return
  }
  const modalEl = getModalEl()
  if (!modalEl) return
  const size = measureModal(modalEl)
  if (!pos.value) {
    const stored = readStoredPosition()
    pos.value = stored
      ? clampPosition(stored.left, stored.top, size.width, size.height)
      : anchoredPosition(size)
    resolved = true
    attachResizeObserver()
  }
  const origin = pos.value
  drag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    originLeft: origin.left,
    originTop: origin.top,
    width: size.width,
    height: size.height
  }
  dragging.value = true
  modalEl.classList.add('bw-host-dragging')
  event.preventDefault()
  event.stopPropagation()
  window.addEventListener('pointermove', onDragMove, true)
  window.addEventListener('pointerup', onDragEnd, true)
  window.addEventListener('pointercancel', onDragEnd, true)
  window.addEventListener('blur', onDragEnd)
}

function onDragMove(event: Event): void {
  if (!drag) return
  const pointer = event as PointerEvent
  if (pointer.pointerId !== drag.pointerId) return
  pointer.preventDefault()
  const next = clampPosition(
    drag.originLeft + (pointer.clientX - drag.startX),
    drag.originTop + (pointer.clientY - drag.startY),
    drag.width,
    drag.height
  )
  pos.value = next
}

function onDragEnd(event?: Event): void {
  if (!drag) return
  if (event && event.type !== 'blur') {
    const pointer = event as PointerEvent
    if (pointer.pointerId !== drag.pointerId) return
  }
  drag = null
  dragging.value = false
  detachDragListeners()
  const modalEl = getModalEl()
  modalEl?.classList.remove('bw-host-dragging')
  if (pos.value) persistPosition(pos.value)
}

function resetPosition(): void {
  clearStoredPosition()
  pos.value = null
  if (
    props.dialog.variant !== 'panel' &&
    !hasPosition.value &&
    props.dialog.draggable
  ) {
    const modalEl = getModalEl()
    if (modalEl) {
      const size = measureModal(modalEl)
      const vp = viewportSize()
      pos.value = clampPosition(
        (vp.width - size.width) / 2,
        (vp.height - size.height) / 2,
        size.width,
        size.height
      )
    }
  }
  resolved = true
  void nextTick(() => checkBounds())
}

function onHeaderDblClick(event: MouseEvent): void {
  if (!props.dialog.draggable) return
  const target = event.target as Element | null
  if (target && typeof target.closest === 'function' && target.closest(INTERACTIVE_SELECTOR)) {
    return
  }
  resetPosition()
  event.preventDefault()
  event.stopPropagation()
}

function checkReady(): void {
  if (readyEmitted || !props.dialog.open) return
  if (slotRef.value) {
    readyEmitted = true
    emit('ready')
    return
  }
  cancelAnimationFrame(readyFrame)
  readyFrame = requestAnimationFrame(() => {
    readyFrame = 0
    checkReady()
  })
}

function handleCancel(): void {
  emit('close')
}

function onAction(actionId: string): void {
  emit('action', actionId)
}

watch(
  () => props.dialog.open,
  (open) => {
    if (!open) return
    void nextTick(() => {
      if (!resolved) scheduleResolve()
      else checkBounds()
      attachResizeObserver()
      checkReady()
    })
  }
)

watch(positioned, (value) => {
  if (value && props.dialog.open) {
    resolved = false
    scheduleResolve()
  }
})

watch(
  () => props.dialog.position,
  () => {
    if (!positioned.value || !props.dialog.open) return
    pos.value = null
    clearStoredPosition()
    resolved = false
    scheduleResolve()
  },
  { deep: true }
)

onMounted(() => {
  window.addEventListener('resize', onWindowResize)
  void nextTick(() => {
    checkReady()
    scheduleResolve()
    attachResizeObserver()
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onWindowResize)
  detachDragListeners()
  window.clearTimeout(initTimer)
  cancelAnimationFrame(readyFrame)
  resizeObserver?.disconnect()
  resizeObserver = null
  observedEl = null
  drag = null
  const modalEl = getModalEl()
  modalEl?.classList.remove('bw-host-dragging')
})
</script>

<template>
  <Modal
    :open="dialog.open"
    :width="dialog.width"
    :mask="dialog.mask"
    :mask-closable="dialog.maskClosable"
    :closable="dialog.closable"
    :keyboard="dialog.keyboard"
    :centered="dialog.centered && !positioned"
    :z-index="dialog.zIndex"
    :focusable="panel ? PANEL_FOCUSABLE : undefined"
    :scroll-lock="false"
    :get-container="getContainer"
    :root-class="rootClass"
    :class="modalClass"
    :style="modalStyle"
    :footer="dialog.actions.length > 0 ? undefined : null"
    :destroy-on-hidden="false"
    @cancel="handleCancel"
  >
    <template #title>
      <div
        ref="headerRef"
        class="bw-host-dialog-head"
        :class="{
          'bw-host-dialog-head--draggable': dialog.draggable,
          'bw-host-dialog-head--dragging': dragging
        }"
        :title="dialog.draggable ? '拖动移动，双击复位' : undefined"
        @pointerdown="onHeaderPointerDown"
        @dblclick="onHeaderDblClick"
      >
        <img
          v-if="dialog.icon"
          class="bw-host-dialog-icon"
          :src="dialog.icon"
          alt=""
          draggable="false"
          @dragstart.prevent
        />
        <span class="bw-host-dialog-title">{{ dialog.title }}</span>
        <span v-if="dialog.subtitle" class="bw-host-dialog-subtitle">
          {{ dialog.subtitle }}
        </span>
        <span class="bw-host-dialog-spacer" />
        <span
          v-if="dialog.headerActions.length > 0"
          class="bw-host-dialog-head-actions"
          @pointerdown.stop
        >
          <Tooltip
            v-for="act in dialog.headerActions"
            :key="act.id"
            :title="act.title || act.label || undefined"
            :mouse-enter-delay="0.25"
          >
            <span class="bw-host-dialog-head-action">
              <Button
                :type="act.type || 'text'"
                :danger="act.danger"
                :disabled="act.disabled"
                :loading="act.loading"
                :shape="iconFor(act.icon) ? 'circle' : 'default'"
                size="small"
                :title="act.title || act.label || undefined"
                :aria-label="act.title || act.label || undefined"
                @click="onAction(act.id)"
              >
                <template v-if="iconFor(act.icon)" #icon>
                  <component :is="iconFor(act.icon)" />
                </template>
                <template v-if="!iconFor(act.icon)">{{ act.label }}</template>
              </Button>
            </span>
          </Tooltip>
        </span>
      </div>
    </template>

    <div v-if="dialog.content !== undefined" class="bw-host-dialog-content">
      <HostNode :node="dialog.content" />
    </div>

    <div
      ref="slotRef"
      class="bw-host-dialog-slot"
      :data-bw-host-dialog-slot="dialog.id"
    />

    <template v-if="dialog.actions.length > 0" #footer>
      <div class="bw-host-dialog-footer" :style="{ justifyContent: footerJustify }">
        <Button
          v-for="act in dialog.actions"
          :key="act.id"
          :type="act.type || 'default'"
          :danger="act.danger"
          :disabled="act.disabled"
          :loading="act.loading"
          :title="act.title || undefined"
          @click="onAction(act.id)"
        >
          <template v-if="iconFor(act.icon)" #icon>
            <component :is="iconFor(act.icon)" />
          </template>
          <template v-if="act.label || !iconFor(act.icon)">{{ act.label }}</template>
        </Button>
      </div>
    </template>
  </Modal>
</template>
