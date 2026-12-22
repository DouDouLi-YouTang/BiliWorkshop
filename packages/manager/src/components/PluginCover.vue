<script setup lang="ts">
import { computed } from 'vue'
import { coverSpec } from '../lib/covers'

const props = defineProps<{
  plugin: { id: string; name: string; icon?: string }
}>()

const spec = computed(() => coverSpec({ id: props.plugin.id, name: props.plugin.name }))
const iconUrl = computed(() => {
  const icon = props.plugin.icon
  return typeof icon === 'string' && /^data:image\//i.test(icon) ? icon : undefined
})
const background = computed(
  () =>
    `linear-gradient(135deg, ${spec.value.palette.from} 0%, ${spec.value.palette.via} 55%, ${spec.value.palette.to} 100%)`
)
</script>

<template>
  <div
    class="relative h-full w-full overflow-hidden"
    :style="{ background }"
    aria-hidden="true"
  >
    <template v-if="iconUrl">
      <div class="bw-cover-grid absolute inset-0 opacity-50"></div>
      <div class="absolute inset-0 flex items-center justify-center">
        <img
          :src="iconUrl"
          alt=""
          class="h-[72%] w-auto max-w-[48%] object-contain drop-shadow-[0_10px_24px_rgba(0,0,0,0.22)]"
        />
      </div>
    </template>

    <template v-else-if="spec.variant === 'jump'">
      <div class="bw-dot-pattern absolute inset-0 opacity-55"></div>
      <svg
        class="absolute inset-0 h-full w-full"
        viewBox="0 0 400 225"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <circle cx="340" cy="32" r="88" fill="white" fill-opacity="0.1" />
        <circle cx="356" cy="50" r="52" fill="white" fill-opacity="0.12" />
        <circle cx="44" cy="196" r="72" fill="white" fill-opacity="0.08" />
        <rect
          x="46"
          y="40"
          width="236"
          height="132"
          rx="20"
          fill="white"
          fill-opacity="0.16"
          stroke="white"
          stroke-opacity="0.34"
          stroke-width="2"
        />
        <rect x="66" y="60" width="156" height="56" rx="12" fill="white" fill-opacity="0.14" />
        <rect x="66" y="82" width="96" height="9" rx="4.5" fill="white" fill-opacity="0.55" />
        <rect x="66" y="98" width="64" height="9" rx="4.5" fill="white" fill-opacity="0.34" />
        <circle cx="226" cy="88" r="16" fill="white" fill-opacity="0.9" />
        <path d="M222 80.5 234 88l-12 7.5v-15Z" fill="#0a8fd6" />
        <rect x="66" y="148" width="190" height="10" rx="5" fill="white" fill-opacity="0.26" />
        <rect x="116" y="148" width="58" height="10" rx="5" fill="#ff7899" />
        <circle cx="116" cy="153" r="7" fill="white" />
        <circle cx="174" cy="153" r="7" fill="white" />
        <path
          d="M122 138C138 96 194 88 224 122"
          stroke="white"
          stroke-width="5"
          stroke-linecap="round"
        />
        <path
          d="M224 122l-16-3M224 122l-3-15"
          stroke="white"
          stroke-width="5"
          stroke-linecap="round"
        />
        <g transform="translate(310 144)">
          <rect x="-32" y="-32" width="64" height="64" rx="20" fill="white" fill-opacity="0.94" />
          <path
            d="M-15 2l11 11 21-25"
            stroke="#0a8fd6"
            stroke-width="6.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </g>
        <path
          d="M300 40l4 10 10 4-10 4-4 10-4-10-10-4 10-4 4-10Z"
          fill="white"
          fill-opacity="0.9"
        />
        <circle cx="72" cy="26" r="3.5" fill="white" fill-opacity="0.7" />
      </svg>
    </template>

    <template v-else-if="spec.variant === 'hello'">
      <div class="bw-dot-pattern absolute inset-0 opacity-45"></div>
      <svg
        class="absolute inset-0 h-full w-full"
        viewBox="0 0 400 225"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <circle cx="342" cy="30" r="82" fill="white" fill-opacity="0.12" />
        <circle cx="38" cy="200" r="70" fill="white" fill-opacity="0.1" />
        <g transform="translate(58 46)">
          <rect width="172" height="112" rx="28" fill="white" fill-opacity="0.95" />
          <path d="M42 110l-6 28 32-28H42Z" fill="white" fill-opacity="0.95" />
          <text
            x="86"
            y="74"
            text-anchor="middle"
            font-size="46"
            font-weight="800"
            fill="#fb5d8a"
            font-family="Segoe UI, Microsoft YaHei, sans-serif"
          >
            Hi!
          </text>
        </g>
        <g transform="translate(266 96)">
          <rect
            width="92"
            height="66"
            rx="20"
            fill="white"
            fill-opacity="0.2"
            stroke="white"
            stroke-opacity="0.5"
            stroke-width="2"
          />
          <circle cx="28" cy="33" r="6" fill="white" fill-opacity="0.92" />
          <circle cx="46" cy="33" r="6" fill="white" fill-opacity="0.72" />
          <circle cx="64" cy="33" r="6" fill="white" fill-opacity="0.52" />
        </g>
        <path
          d="M300 38l4.5 11 11 4.5-11 4.5-4.5 11-4.5-11-11-4.5 11-4.5 4.5-11Z"
          fill="white"
          fill-opacity="0.9"
        />
        <circle cx="54" cy="30" r="4" fill="white" fill-opacity="0.75" />
      </svg>
    </template>

    <template v-else>
      <div class="bw-cover-grid absolute inset-0 opacity-60"></div>
      <svg
        class="absolute inset-0 h-full w-full"
        viewBox="0 0 400 225"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <circle cx="342" cy="26" r="98" fill="white" fill-opacity="0.1" />
        <circle cx="40" cy="214" r="84" fill="white" fill-opacity="0.1" />
        <rect
          x="296"
          y="132"
          width="70"
          height="70"
          rx="20"
          transform="rotate(18 296 132)"
          fill="white"
          fill-opacity="0.13"
        />
        <path
          d="M316 42l6 14 14 6-14 6-6 14-6-14-14-6 14-6 6-14Z"
          fill="white"
          fill-opacity="0.5"
        />
      </svg>
      <div class="absolute inset-0 flex items-center justify-center">
        <span
          class="select-none text-[68px] font-extrabold leading-none tracking-[-0.04em] text-white drop-shadow-[0_8px_20px_rgba(0,0,0,0.18)]"
        >
          {{ spec.glyph }}
        </span>
      </div>
    </template>
  </div>
</template>
