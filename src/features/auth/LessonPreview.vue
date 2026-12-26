<script setup lang="ts">
import { computed, ref } from 'vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'

const isAxial = ref(false)
const note = computed(() => isAxial.value ? '经过圆锥轴线的截面是等腰三角形。' : '平行于底面的截面是圆。')
const markerOptions = [
  { value: 'horizontal', label: '04:18　水平截面' },
  { value: 'axial', label: '06:32　轴截面' },
] as const
const markerValue = computed(() => isAxial.value ? 'axial' : 'horizontal')

function selectMarker(value: string) {
  isAxial.value = value === 'axial'
}
</script>

<template>
  <section class="preview" aria-labelledby="lesson-title">
    <h2 id="lesson-title">圆锥与截面</h2>
    <p class="lesson-meta">立体几何　/　第 03 讲</p>
    <figure>
      <svg viewBox="0 0 500 246" role="img" aria-labelledby="cone-title">
        <title id="cone-title">{{ note }}</title>
        <defs>
          <pattern id="cone-grid" width="22" height="22" patternUnits="userSpaceOnUse"><path d="M22 0H0v22" fill="none" stroke="#a7c8ff" stroke-opacity=".12" stroke-width=".8"/></pattern>
          <linearGradient id="cone-side" x1="0" y1=".2" x2="1" y2=".7"><stop stop-color="#adb1ff" stop-opacity=".4"/><stop offset=".55" stop-color="#456eab" stop-opacity=".11"/><stop offset="1" stop-color="#3e89ab" stop-opacity=".4"/></linearGradient>
        </defs>
        <rect width="500" height="246" fill="url(#cone-grid)"/>
        <g transform="translate(8 3)">
          <path d="M116 191 225 27l109 164c0 19-49 34-109 34s-109-15-109-34Z" fill="url(#cone-side)"/>
          <g fill="none" stroke-linecap="round"><path d="M116 191 225 27l109 164" stroke="#c8d9ff" stroke-width="1.8"/><path d="M116 191a109 34 0 0 0 218 0" stroke="#c8d9ff" stroke-width="1.8"/><path d="M116 191a109 34 0 0 1 218 0m-109-164v164" stroke="#99aeca" stroke-dasharray="4 5"/></g>
          <g v-show="!isAxial" fill="#69e6cd" stroke="#8af6de"><path d="m117 131 80-40 118 14-80 41Z" fill-opacity=".12" stroke-opacity=".48"/><ellipse cx="225" cy="118" rx="60" ry="18.5" fill-opacity=".30" stroke-width="2"/><path d="m276 125 40 15h32" fill="none"/><text x="354" y="144" fill="#b7ffeb" stroke="none" font-size="13">水平截面</text></g>
          <g v-show="isAxial" fill="#9de7ff" stroke="#a1dfff" ><path d="m225 27 109 164H116Z" fill-opacity=".28" stroke-width="2"/><path d="m277 128 32-25h36" fill="none"/><text x="350" y="106" fill="#c4eeff" stroke="none" font-size="13">轴截面</text></g>
          <g fill="#e9efff"><circle cx="225" cy="27" r="3.4"/><circle cx="116" cy="191" r="2.6"/><circle cx="334" cy="191" r="2.6"/></g>
        </g>
      </svg>
      <figcaption><time>{{ isAxial ? '06:32' : '04:18' }}</time>{{ note }}</figcaption>
    </figure>
    <div class="markers">
      <SlidingSegmented
        :model-value="markerValue"
        :options="markerOptions"
        label="切换课中批注"
        variant="underline"
        layout="auto"
        mode="toggle"
        @update:model-value="selectMarker"
      />
    </div>
  </section>
</template>

<style scoped>
.preview { min-width: 0; padding-top: 8px; }
h2 { margin: 0 0 4px; font-size: clamp(31px, 3.2vw, 47px); line-height: 1.25; letter-spacing: -.04em; }
.lesson-meta { margin: 0; color: var(--text-muted); font-size: 13px; }
figure {
  overflow: hidden; margin: 24px 0 12px; border-radius: 20px; border: 1px solid #425874;
  background: radial-gradient(ellipse at 37% 22%, #344262, #1e2b43 51%, #182536); color: #eef4fb;
}
figure svg { display: block; width: 100%; height: auto; }
figcaption { display: flex; align-items: baseline; gap: 12px; padding: 11px 16px; border-top: 1px solid #465871; background: #152336; font-size: 13px; }
time { color: #9de5d3; font: 600 12px/1.4 monospace; }
.markers :deep(.sliding-segments) { gap: 18px; }
.markers :deep(.segment-button) { min-height: 34px; padding: 2px 0 8px; border-radius: 0; font-size: 12px; }
@media (max-width: 760px) {
  h2 { font-size: 26px; margin: 6px 0 2px; }
  figure { margin-top: 12px; }
  figure svg { max-height: 175px; }
}
</style>
