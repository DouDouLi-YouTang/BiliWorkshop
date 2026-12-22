// SPDX-License-Identifier: GPL-3.0-only
/// <reference types="@biliworkshop/sdk" />

import {
  Fragment,
  computed,
  defineComponent,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type PropType,
  type VNode
} from 'vue'
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Flex,
  Modal,
  Select,
  Slider,
  Tag,
  TextArea,
  TimePicker,
  Typography
} from 'antdv-next'
import { ReloadOutlined } from '@antdv-next/icons'
import dayjs from 'dayjs'
import { JUMP_LOGO_DATA_URL } from './icon'
import { CATEGORIES } from './catalog'
import type { Segment } from './sources'

export const LOGO = JUMP_LOGO_DATA_URL

export interface MousePoint {
  x: number
  y: number
}

export function fmt(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const hh = Math.floor(total / 3600)
  const mm = Math.floor((total % 3600) / 60)
  const ss = total % 60
  if (hh > 0) return `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
  return `${mm}:${String(ss).padStart(2, '0')}`
}

export interface PanelTag {
  key: string
  color?: string
  label: string
}

export interface PanelTimeline {
  max: number
  value: number
  disabled: boolean
}

export interface PanelRow {
  key: string
  kind: 'jump' | 'segment'
  color: string
  name: string
  meta: string
  current: boolean
  done: boolean
  actionLabel: string
  segment?: Segment
  jumpPoint?: number
  canVote: boolean
}

export interface PanelView {
  subtitle: string
  statusText: string
  sourceDetail: string
  tags: PanelTag[]
  timeline: PanelTimeline | null
  rows: PanelRow[]
  emptyText: string
  skipDisabled: boolean
  submitDisabled: boolean
}

export interface SubmitView {
  category: string
  startSeconds: number
  endSeconds: number
  description: string
  previewMsg: string
  errorMsg: string
  submitting: boolean
  actionText: string
}

export interface PlayerUiState {
  panelOpen: boolean
  panelMouse: MousePoint | null
  panelView: PanelView
  submitOpen: boolean
  submitMouse: MousePoint | null
  submitView: SubmitView
  resetKey: string
}

export interface PlayerUiActions {
  onPanelClose(): void
  onPanelRefresh(): void
  onPanelSkip(): void
  onPanelSubmit(event?: MouseEvent): void
  onTimelineChange(raw: unknown): void
  onTimelineComplete(raw: unknown): void
  onPanelVote(segment: Segment, type: 0 | 1): void
  onPanelJump(point: number): void
  onPanelRowAction(segment: Segment): void
  onSubmitClose(): void
  onSubmitConfirm(): void
  onSubmitCategory(value: string): void
  onSubmitStart(seconds: number): void
  onSubmitEnd(seconds: number): void
  onSubmitDescription(value: string): void
  onSubmitStartNow(): void
  onSubmitEndNow(): void
  onSubmitPreview(): void
}

export interface IndexUiState {
  panelOpen: boolean
  panelMouse: MousePoint | null
  stat: string
  resetKey: string
}

export interface IndexUiActions {
  onPanelClose(): void
  onRescan(): void
  onRefreshCache(): void
}

export interface LaunchButtonState {
  width: string
  height: string
  minHeight: string
  marginTop: string
  padding: string
  iconSize: number
  borderRadius: string
  background: string
  color: string
  border: string
  boxShadow: string
}

export interface CtrlButtonState {
  width: number
  height: number
  iconSize: number
  dot: string
  active: boolean
}

export const PANEL_STORAGE_KEY = 'biliworkshop.jump.host-panel-position'
export const INDEX_PANEL_STORAGE_KEY = 'biliworkshop.jump.index-panel-position'

const PANEL_FOCUSABLE = { trap: false, focusTriggerAfterClose: false }
const PANEL_MARGIN = 8
const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, option, label, [contenteditable="true"], [data-bw-jump-drag-ignore], .ant-btn, .ant-modal-close, .ant-picker, .ant-select'

const SHADOW_UI_CSS = `
:host { all: initial; }
.bw-jump-panel-root .ant-modal-wrap.bw-jump-panel-wrap {
  pointer-events: none !important;
  overflow: visible !important;
  background: transparent !important;
}
.bw-jump-panel-wrap .ant-modal.bw-jump-panel-modal {
  position: fixed !important;
  margin: 0 !important;
  padding-bottom: 0 !important;
  max-width: calc(100vw - 16px) !important;
  pointer-events: auto !important;
}
.bw-jump-panel-root .ant-modal-container {
  padding: 0 !important;
  border-radius: 14px !important;
  overflow: hidden !important;
  border: 1px solid var(--line_regular, rgba(0, 0, 0, 0.09));
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 16px);
}
.bw-jump-panel-root .ant-modal-header {
  padding: 10px 44px 10px 12px !important;
  margin-bottom: 0 !important;
  border-bottom: 1px solid var(--line_light, rgba(128, 128, 128, 0.16)) !important;
  background: transparent !important;
  flex: none;
}
.bw-jump-panel-root .ant-modal-title {
  font-size: 14px !important;
  line-height: 1.4 !important;
}
.bw-jump-panel-root .ant-modal-close {
  top: 10px !important;
  inset-inline-end: 10px !important;
  width: 26px !important;
  height: 26px !important;
}
.bw-jump-panel-root .ant-modal-close-x {
  width: 26px !important;
  height: 26px !important;
  font-size: 13px !important;
  line-height: 26px !important;
}
.bw-jump-panel-root .ant-modal-body {
  padding: 12px 14px !important;
  overflow: auto;
  flex: 1 1 auto;
  min-height: 0;
}
.bw-jump-panel-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  width: 100%;
  user-select: none;
  -webkit-user-select: none;
  cursor: grab;
  touch-action: none;
}
.bw-jump-panel-head--dragging,
.bw-jump-panel-head--dragging * {
  cursor: grabbing !important;
}
.bw-jump-panel-icon {
  width: 22px;
  height: 22px;
  flex: none;
  object-fit: contain;
  pointer-events: none;
  -webkit-user-drag: none;
}
.bw-jump-panel-title {
  flex: none;
  font-weight: 700;
  white-space: nowrap;
}
.bw-jump-panel-subtitle {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  font-weight: 400;
  color: var(--text3, #9499a0);
}
.bw-jump-panel-spacer {
  flex: 1 1 auto;
  min-width: 4px;
}
.bw-jump-panel-head-action {
  display: inline-flex;
  flex: none;
}
.bw-jump-panel-head-action .ant-btn {
  width: 26px !important;
  min-width: 26px !important;
  height: 26px !important;
  padding: 0 !important;
}
.bw-jump-panel-dragging,
.bw-jump-panel-dragging * {
  user-select: none !important;
  -webkit-user-select: none !important;
}
.bw-jump-submit-root .ant-modal-header {
  padding-inline-end: 48px !important;
}
.bw-jump-submit-root .ant-modal-close {
  top: 14px !important;
  inset-inline-end: 12px !important;
}
.bw-jump-submit-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.bw-jump-submit-icon {
  width: 22px;
  height: 22px;
  flex: none;
  object-fit: contain;
}
@media (prefers-reduced-motion: reduce) {
  .bw-jump-panel-root *, .bw-jump-submit-root * { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
}
`

const CTRL_BUTTON_CSS = `
:host { all: initial; }
.bw-jump-ctrl-ant-btn.ant-btn {
  padding: 0 !important;
  border: 0 !important;
  background: transparent !important;
  box-shadow: none !important;
  color: hsla(0, 0%, 100%, 0.8) !important;
  font-size: 0 !important;
  line-height: 0 !important;
  transition: color 0.15s ease;
}
.bw-jump-ctrl-ant-btn.ant-btn:hover,
.bw-jump-ctrl-ant-btn.ant-btn:focus-visible {
  background: transparent !important;
  border: 0 !important;
  color: #fff !important;
}
.bw-jump-ctrl-ant-btn.ant-btn:active {
  background: transparent !important;
  color: #fb7299 !important;
}
.bw-jump-ctrl-ant-btn.ant-btn.active,
.bw-jump-ctrl-ant-btn.ant-btn.active:hover,
.bw-jump-ctrl-ant-btn.ant-btn.active:active {
  background: transparent !important;
  color: #fb7299 !important;
}
.bw-jump-ctrl-ant-btn.ant-btn:focus-visible {
  box-shadow: 0 0 0 2px rgba(251, 114, 153, 0.85) !important;
}
.bw-jump-ctrl-ant-btn .ant-btn-icon {
  margin: 0 !important;
  display: inline-flex !important;
  align-items: center;
  justify-content: center;
  line-height: 1 !important;
}
@media (prefers-reduced-motion: reduce) {
  * { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
}
`

const FIXED_BUTTON_CSS = `
:host { all: initial; }
.bw-jump-fixed-ant-btn.ant-btn {
  box-sizing: border-box;
  padding: 0 !important;
  font-size: 0 !important;
  line-height: 0 !important;
}
.bw-jump-fixed-ant-btn .ant-btn-icon {
  margin: 0 !important;
  display: inline-flex !important;
  align-items: center;
  justify-content: center;
  line-height: 1 !important;
}
.bw-jump-fallback-ant-btn.ant-btn:hover {
  background: var(--bg2, #f6f7f8) !important;
  border-color: var(--line_regular, rgba(0, 0, 0, 0.14)) !important;
}
.bw-jump-fallback-ant-btn.ant-btn:active {
  transform: scale(0.96);
}
@media (prefers-reduced-motion: reduce) {
  * { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
}
`

function maskGlyphStyle(size: number): Record<string, string | number> {
  return {
    display: 'block',
    width: `${size}px`,
    height: `${size}px`,
    backgroundColor: 'currentColor',
    WebkitMaskImage: `url("${LOGO}")`,
    maskImage: `url("${LOGO}")`,
    WebkitMaskRepeat: 'no-repeat',
    maskRepeat: 'no-repeat',
    WebkitMaskPosition: 'center',
    maskPosition: 'center',
    WebkitMaskSize: 'contain',
    maskSize: 'contain',
    pointerEvents: 'none'
  }
}

function secondsToDayjs(seconds: number): any {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const hours = Math.min(23, Math.floor(safe / 3600))
  const minutes = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  return dayjs().startOf('day').hour(hours).minute(minutes).second(secs).millisecond(0)
}

function fromDayjs(value: any): number | null {
  if (!value || typeof value.hour !== 'function') return null
  const hours = Number(value.hour())
  const minutes = Number(value.minute())
  const seconds = Number(value.second())
  if (![hours, minutes, seconds].every((item) => Number.isFinite(item))) return null
  return Math.max(0, hours * 3600 + minutes * 60 + seconds)
}

/* ------------------------------------------------------------------ */
/* Draggable non-modal Ant panel                                       */
/* ------------------------------------------------------------------ */

interface ModalSize {
  width: number
  height: number
}

const DraggablePanelModal = defineComponent({
  name: 'BwJumpDraggablePanelModal',
  props: {
    open: { type: Boolean, required: true },
    mousePosition: { type: Object as PropType<MousePoint | null>, default: null },
    width: { type: Number, required: true },
    rootClass: { type: String, default: 'bw-jump-panel-root' },
    wrapClass: { type: String, default: 'bw-jump-panel-wrap' },
    modalClass: { type: String, default: 'bw-jump-panel-modal' },
    defaultRight: { type: Number, default: 22 },
    defaultBottom: { type: Number, default: 138 },
    storageKey: { type: String, default: '' },
    resetKey: { type: String, default: '' },
    keyboard: { type: Boolean, default: false },
    title: { type: String, required: true },
    subtitle: { type: String, default: '' },
    requestClose: { type: Function as PropType<() => void>, required: true }
  },
  setup(props, { slots }) {
    const headerRef = ref<HTMLElement | null>(null)
    const pos = ref<{ left: number; top: number } | null>(null)
    const dragging = ref(false)

    let resolved = false
    let drag: {
      pointerId: number
      startX: number
      startY: number
      originLeft: number
      originTop: number
      width: number
      height: number
    } | null = null
    let resizeObserver: ResizeObserver | null = null
    let observedEl: HTMLElement | null = null
    let initTimer = 0
    let disposed = false

    function viewportSize(): ModalSize {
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

    function measureModal(el: HTMLElement): ModalSize {
      const rect = el.getBoundingClientRect()
      return {
        width: el.offsetWidth || rect.width || props.width || 0,
        height: el.offsetHeight || rect.height || 0
      }
    }

    function clampPosition(x: number, y: number, width: number, height: number) {
      const vp = viewportSize()
      const maxX = Math.max(PANEL_MARGIN, vp.width - width - PANEL_MARGIN)
      const maxY = Math.max(PANEL_MARGIN, vp.height - height - PANEL_MARGIN)
      return {
        left: Math.min(Math.max(x, PANEL_MARGIN), maxX),
        top: Math.min(Math.max(y, PANEL_MARGIN), maxY)
      }
    }

    function anchoredPosition(size: ModalSize): { left: number; top: number } {
      const vp = viewportSize()
      const x = vp.width - size.width - props.defaultRight
      const y = vp.height - size.height - props.defaultBottom
      return clampPosition(x, y, size.width, size.height)
    }

    function readStoredPosition(): { left: number; top: number } | null {
      if (!props.storageKey) return null
      try {
        const raw = window.localStorage.getItem(props.storageKey)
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
      if (!props.storageKey) return
      try {
        window.localStorage.setItem(
          props.storageKey,
          JSON.stringify({ left: Math.round(next.left), top: Math.round(next.top) })
        )
      } catch {
        // Ignore storage failures.
      }
    }

    function clearStoredPosition(): void {
      if (!props.storageKey) return
      try {
        window.localStorage.removeItem(props.storageKey)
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
      if (!props.open) return
      const modalEl = getModalEl()
      if (!modalEl) return
      const size = measureModal(modalEl)
      if (size.width <= 0 || size.height <= 0) return
      if (!pos.value) {
        const stored = readStoredPosition()
        if (stored) pos.value = clampPosition(stored.left, stored.top, size.width, size.height)
      }
      resolved = true
      attachResizeObserver()
    }

    function scheduleResolve(attempt = 0): void {
      void nextTick(() => {
        if (disposed || !props.open) return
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
      if (!props.open) return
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
      const anchored = anchoredPosition(size)
      // Check whether the CSS right/bottom anchoring would overflow the viewport.
      const vp = viewportSize()
      const rawX = vp.width - size.width - props.defaultRight
      const rawY = vp.height - size.height - props.defaultBottom
      if (
        Math.abs(anchored.left - rawX) > 0.5 ||
        Math.abs(anchored.top - rawY) > 0.5
      ) {
        pos.value = anchored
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
      modalEl.classList.add('bw-jump-panel-dragging')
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
      pos.value = clampPosition(
        drag.originLeft + (pointer.clientX - drag.startX),
        drag.originTop + (pointer.clientY - drag.startY),
        drag.width,
        drag.height
      )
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
      modalEl?.classList.remove('bw-jump-panel-dragging')
      if (pos.value) persistPosition(pos.value)
    }

    function resetPosition(): void {
      clearStoredPosition()
      pos.value = null
      resolved = true
      void nextTick(() => checkBounds())
    }

    function onHeaderDblClick(event: MouseEvent): void {
      const target = event.target as Element | null
      if (target && typeof target.closest === 'function' && target.closest(INTERACTIVE_SELECTOR)) {
        return
      }
      resetPosition()
      event.preventDefault()
      event.stopPropagation()
    }

    const modalStyle = computed<Record<string, string>>(() => {
      if (pos.value) {
        return {
          position: 'fixed',
          left: `${Math.round(pos.value.left)}px`,
          top: `${Math.round(pos.value.top)}px`,
          right: 'auto',
          bottom: 'auto'
        }
      }
      return {
        position: 'fixed',
        right: `${props.defaultRight}px`,
        bottom: `${props.defaultBottom}px`,
        left: 'auto',
        top: 'auto'
      }
    })

    watch(
      () => props.open,
      (open) => {
        if (!open) {
          if (drag) onDragEnd()
          return
        }
        void nextTick(() => {
          if (disposed) return
          scheduleResolve()
          checkBounds()
          attachResizeObserver()
        })
      }
    )

    watch(
      () => props.resetKey,
      () => {
        if (drag) onDragEnd()
        clearStoredPosition()
        pos.value = null
        resolved = false
        dragging.value = false
        const modalEl = getModalEl()
        modalEl?.classList.remove('bw-jump-panel-dragging')
        if (props.open) {
          void nextTick(() => {
            if (disposed) return
            scheduleResolve()
            checkBounds()
            attachResizeObserver()
          })
        }
      }
    )

    onMounted(() => {
      window.addEventListener('resize', onWindowResize)
      if (props.open) {
        void nextTick(() => {
          scheduleResolve()
          checkBounds()
        })
      }
    })

    onBeforeUnmount(() => {
      disposed = true
      window.removeEventListener('resize', onWindowResize)
      detachDragListeners()
      window.clearTimeout(initTimer)
      resizeObserver?.disconnect()
      resizeObserver = null
      observedEl = null
      drag = null
      const modalEl = getModalEl()
      modalEl?.classList.remove('bw-jump-panel-dragging')
    })

    return () => {
      const header = h(
        'div',
        {
          ref: headerRef,
          class: ['bw-jump-panel-head', dragging.value ? 'bw-jump-panel-head--dragging' : ''],
          title: '拖动移动，双击复位',
          onPointerdown: onHeaderPointerDown,
          onDblclick: onHeaderDblClick
        },
        [
          h('img', {
            class: 'bw-jump-panel-icon',
            src: LOGO,
            alt: '',
            draggable: 'false',
            onDragstart: (event: Event) => event.preventDefault()
          }),
          h('span', { class: 'bw-jump-panel-title' }, props.title),
          props.subtitle
            ? h(
                'span',
                { class: 'bw-jump-panel-subtitle', title: props.subtitle },
                props.subtitle
              )
            : null,
          h('span', { class: 'bw-jump-panel-spacer' }),
          slots.headerAction
            ? h(
                'span',
                {
                  class: 'bw-jump-panel-head-action',
                  onPointerdown: (event: PointerEvent) => event.stopPropagation(),
                  onDblclick: (event: MouseEvent) => event.stopPropagation()
                },
                slots.headerAction()
              )
            : null
        ]
      )

      return h(
        Modal,
        {
          open: props.open,
          mousePosition: props.mousePosition,
          width: props.width,
          centered: false,
          mask: false,
          footer: null,
          closable: true,
          keyboard: props.keyboard,
          scrollLock: false,
          focusable: PANEL_FOCUSABLE,
          destroyOnHidden: false,
          rootClass: props.rootClass,
          wrapClassName: props.wrapClass,
          class: ['bw-jump-panel-modal', props.modalClass],
          style: modalStyle.value,
          onCancel: () => props.requestClose()
        },
        {
          title: () => header,
          default: () => slots.default?.()
        }
      )
    }
  }
})

/* ------------------------------------------------------------------ */
/* Player panel + submit dialog                                        */
/* ------------------------------------------------------------------ */

function renderPanelRow(row: PanelRow, actions: PlayerUiActions): VNode {
  const main = h(
    Flex,
    { vertical: true, gap: 0, style: { flex: '1', minWidth: 0 } },
    () => [
      h(Flex, { align: 'center', gap: 6, wrap: true }, () => {
        const nodes: VNode[] = [
          h(
            Typography.Text,
            {
              strong: !row.done,
              type: row.done ? 'secondary' : undefined,
              style: { fontSize: '13px', lineHeight: 1.4 }
            },
            () => row.name
          )
        ]
        if (row.current) {
          nodes.push(
            h(Tag, { color: 'processing', style: { fontSize: '11px', marginInlineEnd: 0 } }, () => '当前')
          )
        }
        if (row.done) {
          nodes.push(h(Tag, { color: 'default', style: { fontSize: '11px', marginInlineEnd: 0 } }, () => '已跳过'))
        }
        return nodes
      }),
      h(
        Typography.Text,
        { type: 'secondary', style: { fontSize: '12px', display: 'block' } },
        () => row.meta
      )
    ]
  )

  const right =
    row.kind === 'jump'
      ? h(
          Button,
          {
            size: 'small',
            type: row.current ? 'primary' : 'default',
            style: { fontSize: '12px' },
            onClick: () => {
              if (typeof row.jumpPoint === 'number') actions.onPanelJump(row.jumpPoint)
            }
          },
          () => '跳转'
        )
      : h(Flex, { gap: 4, align: 'center' }, () => [
          h(
            Button,
            {
              size: 'small',
              type: 'text',
              title: '顶',
              disabled: !row.canVote,
              style: { fontSize: '12px' },
              onClick: () => {
                if (row.segment) actions.onPanelVote(row.segment, 1)
              }
            },
            () => '顶'
          ),
          h(
            Button,
            {
              size: 'small',
              type: 'text',
              title: '踩',
              disabled: !row.canVote,
              style: { fontSize: '12px' },
              onClick: () => {
                if (row.segment) actions.onPanelVote(row.segment, 0)
              }
            },
            () => '踩'
          ),
          h(
            Button,
            {
              size: 'small',
              type: 'primary',
              style: { fontSize: '12px' },
              onClick: () => {
                if (row.segment) actions.onPanelRowAction(row.segment)
              }
            },
            () => row.actionLabel
          )
        ])

  return h(
    Flex,
    {
      key: row.key,
      align: 'center',
      gap: 8,
      style: { padding: '6px 2px', opacity: row.done ? 0.68 : 1 }
    },
    () => [h(Badge, { color: row.color }), main, right]
  )
}

function renderPanelContent(state: PlayerUiState, actions: PlayerUiActions): VNode {
  const view = state.panelView
  const children: VNode[] = []

  children.push(
    h(
      Typography.Text,
      {
        strong: true,
        style: { display: 'block', wordBreak: 'break-word', fontSize: '13px', lineHeight: 1.45 }
      },
      () => view.statusText
    )
  )
  children.push(
    h(
      Typography.Text,
      { type: 'secondary', style: { display: 'block', fontSize: '12px', lineHeight: 1.5 } },
      () => view.sourceDetail
    )
  )

  if (view.tags.length > 0) {
    children.push(
      h(Flex, { wrap: true, gap: 6 }, () =>
        view.tags.map((tag) =>
          h(
            Tag,
            {
              key: tag.key,
              color: tag.color,
              style: { fontSize: '12px', marginInlineEnd: 0 }
            },
            () => tag.label
          )
        )
      )
    )
  }

  if (view.timeline) {
    children.push(
      h(Slider, {
        key: 'timeline',
        min: 0,
        max: view.timeline.max,
        step: 0.1,
        value: view.timeline.value,
        disabled: view.timeline.disabled,
        tooltip: { formatter: (raw: unknown) => fmt(Number(raw) || 0) },
        onChange: (raw: unknown) => actions.onTimelineChange(raw),
        onChangeComplete: (raw: unknown) => actions.onTimelineComplete(raw)
      })
    )
  }

  if (view.rows.length === 0) {
    children.push(
      h(Alert, {
        key: 'empty',
        type: 'info',
        showIcon: true,
        title: view.emptyText,
        style: { fontSize: '12px' },
        styles: { root: { fontSize: '12px' }, title: { fontSize: '12px' } }
      })
    )
  } else {
    children.push(
      h(
        Flex,
        {
          key: 'segments',
          vertical: true,
          gap: 6,
          style: { maxHeight: '260px', overflowY: 'auto', paddingRight: '2px' }
        },
        () => view.rows.map((row) => renderPanelRow(row, actions))
      )
    )
  }

  children.push(
    h(
      Flex,
      {
        justify: 'space-between',
        gap: 8,
        style: { marginTop: '2px' }
      },
      () => [
        h(
          Button,
          {
            type: 'primary',
            disabled: view.skipDisabled,
            style: { fontSize: '12px' },
            onClick: () => actions.onPanelSkip()
          },
          () => '跳过当前'
        ),
        h(
          Button,
          {
            class: 'bw-jump-submit-trigger',
            disabled: view.submitDisabled,
            style: { fontSize: '12px' },
            onClick: (event: MouseEvent) => actions.onPanelSubmit(event)
          },
          () => '提交片段'
        )
      ]
    )
  )

  return h(
    Flex,
    { vertical: true, gap: 8, style: { minWidth: 0, fontSize: '12px' } },
    () => children
  )
}

const SubmitModal = defineComponent({
  name: 'BwJumpSubmitModal',
  props: {
    state: { type: Object as PropType<PlayerUiState>, required: true },
    actions: { type: Object as PropType<PlayerUiActions>, required: true }
  },
  setup(props) {
    const startValue = computed(() => secondsToDayjs(props.state.submitView.startSeconds))
    const endValue = computed(() => secondsToDayjs(props.state.submitView.endSeconds))

    // Keep the computed cache alive across renders; accessed inside the render fn.
    return () => {
      const view = props.state.submitView
      const actions = props.actions
      const categoryOptions = CATEGORIES.map((category) => ({
        value: category.id,
        label: `${category.label}（${category.support.join('/')}）`
      }))

      const body = h(
        Flex,
        { vertical: true, gap: 12, style: { minWidth: 0, fontSize: '13px' } },
        () => [
          h(Flex, { vertical: true, gap: 4 }, () => [
            h(Typography.Text, { strong: true, style: { fontSize: '13px' } }, () => '分类'),
            h(Select, {
              value: view.category,
              style: { width: '100%' },
              options: categoryOptions,
              'onUpdate:value': (value: unknown) => actions.onSubmitCategory(String(value ?? 'sponsor'))
            })
          ]),
          h(Flex, { align: 'center', gap: 8 }, () => [
            h(Typography.Text, { strong: true, style: { fontSize: '13px' } }, () => '操作类型'),
            h(
              Typography.Text,
              { type: 'secondary', style: { fontSize: '12px' } },
              () => view.actionText
            )
          ]),
          h(Flex, { gap: 8, wrap: true }, () => [
            h(Flex, { vertical: true, gap: 4, style: { flex: '1', minWidth: '140px' } }, () => [
              h(Typography.Text, { strong: true, style: { fontSize: '13px' } }, () => '起点'),
              h(TimePicker, {
                value: startValue.value,
                format: 'HH:mm:ss',
                allowClear: false,
                showNow: false,
                style: { width: '100%' },
                onChange: (date: unknown) => {
                  const seconds = fromDayjs(date)
                  if (seconds !== null) actions.onSubmitStart(seconds)
                }
              })
            ]),
            h(Flex, { vertical: true, gap: 4, style: { flex: '1', minWidth: '140px' } }, () => [
              h(Typography.Text, { strong: true, style: { fontSize: '13px' } }, () => '终点'),
              h(TimePicker, {
                value: endValue.value,
                format: 'HH:mm:ss',
                allowClear: false,
                showNow: false,
                style: { width: '100%' },
                onChange: (date: unknown) => {
                  const seconds = fromDayjs(date)
                  if (seconds !== null) actions.onSubmitEnd(seconds)
                }
              })
            ])
          ]),
          h(Flex, { vertical: true, gap: 4 }, () => [
            h(Typography.Text, { strong: true, style: { fontSize: '13px' } }, () => '描述'),
            h(TextArea, {
              value: view.description,
              rows: 2,
              placeholder: '可选：描述这个片段（例如“片头赞助口播”）',
              'onUpdate:value': (value: unknown) => actions.onSubmitDescription(String(value ?? ''))
            })
          ]),
          h(Flex, { gap: 8, wrap: true }, () => [
            h(
              Button,
              { size: 'small', style: { fontSize: '12px' }, onClick: () => actions.onSubmitStartNow() },
              () => '起点 = 当前时间'
            ),
            h(
              Button,
              { size: 'small', style: { fontSize: '12px' }, onClick: () => actions.onSubmitEndNow() },
              () => '终点 = 当前时间'
            ),
            h(
              Button,
              { size: 'small', style: { fontSize: '12px' }, onClick: () => actions.onSubmitPreview() },
              () => '预览'
            )
          ]),
          h(
            Typography.Text,
            { type: 'secondary', style: { fontSize: '12px', display: 'block' } },
            () => '提交前请先用“预览”确认时间点；选择整片类分类时会自动填满整个视频。'
          ),
          view.previewMsg
            ? h(
                Typography.Text,
                { type: 'success', style: { fontSize: '12px', display: 'block' } },
                () => view.previewMsg
              )
            : null,
          view.errorMsg
            ? h(Alert, {
                key: 'error-msg',
                type: 'error',
                showIcon: true,
                title: view.errorMsg,
                style: { fontSize: '12px' },
                styles: { root: { fontSize: '12px' }, title: { fontSize: '12px' } }
              })
            : null
        ]
      )

      const titleNode = h('div', { class: 'bw-jump-submit-head' }, [
        h('img', {
          class: 'bw-jump-submit-icon',
          src: LOGO,
          alt: '',
          draggable: 'false',
          onDragstart: (event: Event) => event.preventDefault()
        }),
        h('span', null, '提交片段')
      ])

      return h(
        Modal,
        {
          open: props.state.submitOpen,
          mousePosition: props.state.submitMouse,
          title: titleNode,
          width: 540,
          centered: true,
          mask: true,
          maskClosable: false,
          closable: true,
          keyboard: true,
          rootClass: 'bw-jump-submit-root',
          class: 'bw-jump-submit-modal',
          destroyOnHidden: false,
          onCancel: () => actions.onSubmitClose(),
          footer: () =>
            h(Flex, { justify: 'flex-end', gap: 8 }, () => [
              h(Button, { onClick: () => actions.onSubmitClose() }, () => '取消'),
              h(
                Button,
                {
                  type: 'primary',
                  loading: view.submitting,
                  disabled: view.submitting,
                  onClick: () => actions.onSubmitConfirm()
                },
                () => '提交到社区'
              )
            ])
        },
        { default: () => body }
      )
    }
  }
})

export const PlayerUiRoot = defineComponent({
  name: 'BwJumpPlayerUiRoot',
  props: {
    state: { type: Object as PropType<PlayerUiState>, required: true },
    actions: { type: Object as PropType<PlayerUiActions>, required: true }
  },
  setup(props) {
    return () =>
      h(Fragment, null, [
        h('style', { 'data-bw-jump-ui': 'player' }, SHADOW_UI_CSS),
        h(DraggablePanelModal, {
          open: props.state.panelOpen,
          mousePosition: props.state.panelMouse,
          width: 384,
          defaultRight: 22,
          defaultBottom: 138,
          storageKey: PANEL_STORAGE_KEY,
          resetKey: props.state.resetKey,
          rootClass: 'bw-jump-panel-root',
          wrapClass: 'bw-jump-panel-wrap',
          modalClass: 'bw-jump-panel-modal',
          title: '空降助手',
          subtitle: props.state.panelView.subtitle,
          requestClose: () => props.actions.onPanelClose()
        }, {
          headerAction: () =>
            h(Button, {
              type: 'text',
              size: 'small',
              icon: h(ReloadOutlined),
              title: '刷新数据',
              'aria-label': '刷新数据',
              class: 'bw-jump-panel-refresh',
              onClick: (event: MouseEvent) => {
                event.stopPropagation()
                props.actions.onPanelRefresh()
              }
            }),
          default: () => renderPanelContent(props.state, props.actions)
        }),
        h(SubmitModal, { state: props.state, actions: props.actions })
      ])
  }
})

/* ------------------------------------------------------------------ */
/* Index page panel                                                    */
/* ------------------------------------------------------------------ */

export const IndexUiRoot = defineComponent({
  name: 'BwJumpIndexUiRoot',
  props: {
    state: { type: Object as PropType<IndexUiState>, required: true },
    actions: { type: Object as PropType<IndexUiActions>, required: true }
  },
  setup(props) {
    return () =>
      h(Fragment, null, [
        h('style', { 'data-bw-jump-ui': 'index' }, SHADOW_UI_CSS),
        h(DraggablePanelModal, {
          open: props.state.panelOpen,
          mousePosition: props.state.panelMouse,
          width: 320,
          defaultRight: 22,
          defaultBottom: 194,
          storageKey: INDEX_PANEL_STORAGE_KEY,
          resetKey: props.state.resetKey,
          rootClass: 'bw-jump-panel-root',
          wrapClass: 'bw-jump-panel-wrap',
          modalClass: 'bw-jump-panel-modal bw-jump-index-modal',
          title: '空降助手',
          keyboard: true,
          requestClose: () => props.actions.onPanelClose()
        }, {
          default: () =>
            h(
              Flex,
              { vertical: true, gap: 8, style: { minWidth: 0, fontSize: '12px' } },
              () => [
                h(
                  Typography.Text,
                  { type: 'secondary', style: { fontSize: '12px', lineHeight: 1.55, display: 'block' } },
                  () => '已启用缩略图分类标签与搬运视频联动。精选或独立播放器播放视频时会显示完整工作台。'
                ),
                h(
                  Typography.Text,
                  { strong: true, style: { fontSize: '12px', lineHeight: 1.55, display: 'block' } },
                  () => props.state.stat || '等待扫描当前页视频卡片…'
                ),
                h(Flex, { gap: 8, wrap: true }, () => [
                  h(
                    Button,
                    {
                      size: 'small',
                      style: { fontSize: '12px' },
                      onClick: () => props.actions.onRescan()
                    },
                    () => '重新扫描缩略图'
                  ),
                  h(
                    Button,
                    {
                      size: 'small',
                      style: { fontSize: '12px' },
                      onClick: () => props.actions.onRefreshCache()
                    },
                    () => '刷新缓存'
                  )
                ])
              ]
            )
        })
      ])
  }
})

/* ------------------------------------------------------------------ */
/* Homepage fixed / fallback launch buttons                            */
/* ------------------------------------------------------------------ */

const LaunchButtonCore = defineComponent({
  name: 'BwJumpLaunchButtonCore',
  props: {
    state: { type: Object as PropType<LaunchButtonState>, required: true },
    fallback: { type: Boolean, default: false },
    onClick: { type: Function as PropType<(event: MouseEvent) => void>, required: true }
  },
  setup(props) {
    return () => {
      const state = props.state
      return h(Button, {
        class: [
          'bw-jump-fixed-ant-btn',
          props.fallback ? 'bw-jump-fallback-ant-btn' : 'bw-jump-index-fixed-ant-btn'
        ],
        type: 'default',
        title: '空降助手',
        'aria-label': '空降助手',
        icon: h('span', {
          class: props.fallback ? 'bw-jump-fallback-glyph' : 'bw-jump-fixed-glyph',
          style: maskGlyphStyle(state.iconSize)
        }),
        style: {
          width: state.width,
          height: state.height,
          minWidth: '0',
          minHeight: state.minHeight,
          margin: '0',
          padding: '0',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          border: state.border,
          borderRadius: state.borderRadius,
          backgroundColor: state.background,
          color: state.color,
          boxShadow: state.boxShadow,
          boxSizing: 'border-box',
          cursor: 'pointer',
          fontSize: '0',
          lineHeight: '0'
        },
        onClick: (event: MouseEvent) => {
          event.preventDefault()
          event.stopPropagation()
          props.onClick(event)
        }
      })
    }
  }
})

const LaunchButton = defineComponent({
  name: 'BwJumpLaunchButton',
  props: {
    state: { type: Object as PropType<LaunchButtonState>, required: true },
    fallback: { type: Boolean, default: false },
    onClick: { type: Function as PropType<(event: MouseEvent) => void>, required: true }
  },
  setup(props) {
    return () =>
      h(Fragment, null, [
        h('style', { 'data-bw-jump-ui': 'launch' }, FIXED_BUTTON_CSS),
        h(
          Badge,
          {
            dot: true,
            color: '#00c087',
            styles: {
              indicator: {
                position: 'absolute',
                top: props.fallback ? '7px' : '6px',
                insetInlineEnd: props.fallback ? '7px' : '6px',
                transform: 'none',
                width: '7px',
                height: '7px',
                minWidth: '7px',
                boxShadow: '0 0 0 2px var(--bg1, #fff)',
                pointerEvents: 'none'
              }
            }
          },
          () => h(LaunchButtonCore, { state: props.state, fallback: props.fallback, onClick: props.onClick })
        )
      ])
  }
})
export const FixedLaunchButton = defineComponent({
  name: 'BwJumpFixedLaunchButton',
  props: {
    state: { type: Object as PropType<LaunchButtonState>, required: true },
    onClick: { type: Function as PropType<(event: MouseEvent) => void>, required: true }
  },
  setup(props) {
    return () =>
      h(LaunchButton, {
        state: props.state,
        fallback: false,
        onClick: (event: MouseEvent) => props.onClick(event)
      })
  }
})

export const FallbackLaunchButton = defineComponent({
  name: 'BwJumpFallbackLaunchButton',
  props: {
    state: { type: Object as PropType<LaunchButtonState>, required: true },
    onClick: { type: Function as PropType<(event: MouseEvent) => void>, required: true }
  },
  setup(props) {
    return () =>
      h(LaunchButton, {
        state: props.state,
        fallback: true,
        onClick: (event: MouseEvent) => props.onClick(event)
      })
  }
})

/* ------------------------------------------------------------------ */
/* Player control bar button                                           */
/* ------------------------------------------------------------------ */

const CtrlButtonCore = defineComponent({
  name: 'BwJumpCtrlButtonCore',
  props: {
    state: { type: Object as PropType<CtrlButtonState>, required: true },
    onClick: { type: Function as PropType<(event: MouseEvent) => void>, required: true }
  },
  setup(props) {
    return () => {
      const state = props.state
      return h(Button, {
        class: ['bw-jump-ctrl-ant-btn', state.active ? 'active' : ''],
        type: 'text',
        title: '空降助手（Alt+J）',
        'aria-label': '空降助手',
        icon: h('span', {
          class: 'bw-jump-ctrl-glyph',
          style: maskGlyphStyle(state.iconSize)
        }),
        style: {
          width: `${state.width}px`,
          height: `${state.height}px`,
          minWidth: '0',
          minHeight: '0',
          padding: '0',
          margin: '0',
          border: '0',
          boxShadow: 'none',
          backgroundColor: 'transparent',
          color: state.active ? '#fb7299' : 'hsla(0, 0%, 100%, 0.8)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '0',
          lineHeight: '0'
        },
        onClick: (event: MouseEvent) => {
          event.preventDefault()
          event.stopPropagation()
          props.onClick(event)
        }
      })
    }
  }
})

export const CtrlButton = defineComponent({
  name: 'BwJumpCtrlButton',
  props: {
    state: { type: Object as PropType<CtrlButtonState>, required: true },
    onClick: { type: Function as PropType<(event: MouseEvent) => void>, required: true }
  },
  setup(props) {
    return () => {
      const state = props.state
      const dotColor =
        state.dot === 'ok'
          ? '#00c087'
          : state.dot === 'warn'
            ? '#f0a020'
            : state.dot === 'brand'
              ? '#fb7299'
              : 'rgba(255, 255, 255, 0.4)'
      return h(Fragment, null, [
        h('style', { 'data-bw-jump-ui': 'ctrl' }, CTRL_BUTTON_CSS),
        h(
          Badge,
          {
            dot: true,
            color: dotColor,
            styles: {
              indicator: {
                position: 'absolute',
                top: '1px',
                insetInlineEnd: '1px',
                transform: 'none',
                width: '4px',
                height: '4px',
                minWidth: '4px',
                boxShadow: '0 0 0 1.5px rgba(0, 0, 0, 0.45)',
                pointerEvents: 'none'
              }
            }
          },
          () => h(CtrlButtonCore, { state: props.state, onClick: props.onClick })
        )
      ])
    }
  }
})
/* ------------------------------------------------------------------ */
/* Notice cards & toast                                                */
/* ------------------------------------------------------------------ */

export type NoticeCardType = 'success' | 'info' | 'warning'

export interface NoticeCardAction {
  key?: string
  label: string
  type?: 'primary' | 'default'
  onClick: () => void
}

export interface NoticeCardOptions {
  key: string
  heading: string
  title: string
  type: NoticeCardType
  durationSeconds: number | false
  showProgress: boolean
  actions: NoticeCardAction[]
  onClose?: () => void
}

export function openNoticeCard(ui: any, options: NoticeCardOptions): boolean {
  const notification = ui?.notification
  if (!notification || typeof notification.open !== 'function') {
    try {
      ui?.message?.info?.(options.title)
    } catch {
      // Ignore fallback toast failures.
    }
    return false
  }
  const actions =
    options.actions.length > 0
      ? h(Flex, { gap: 8, wrap: true }, () =>
          options.actions.map((action, index) =>
            h(
              Button,
              {
                key: action.key || `a${index}`,
                size: 'small',
                type: action.type === 'primary' ? 'primary' : 'default',
                style: { fontSize: '12px' },
                onClick: () => {
                  try {
                    action.onClick()
                  } catch (error) {
                    console.error('[BiliWorkshop jump] notice action error', error)
                  }
                }
              },
              () => action.label
            )
          )
        )
      : undefined
  try {
    // antdv-next notification `duration` is in seconds (multiplied by 1000 internally).
    notification.open({
      key: options.key,
      title: options.heading,
      description: options.title,
      icon: h(Avatar, { src: LOGO, size: 20 }),
      type: options.type,
      placement: 'bottomLeft',
      duration: options.durationSeconds,
      showProgress: options.showProgress,
      pauseOnHover: true,
      closable: true,
      actions,
      onClose: options.onClose
    })
    return true
  } catch (error) {
    console.error('[BiliWorkshop jump] notification error', error)
    try {
      ui?.message?.info?.(options.title)
    } catch {
      // Ignore fallback toast failures.
    }
    return false
  }
}

export function showToast(
  ui: any,
  kind: 'success' | 'info' | 'error',
  message: string
): void {
  try {
    const fn = ui?.message?.[kind]
    if (typeof fn === 'function') fn.call(ui.message, message)
  } catch {
    // Toasts must never interrupt plugin logic.
  }
}
