<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { message, publicationLabels } from './api'
import { reviewSummary, type Summary } from './library'
const emit = defineEmits<{ filter: [scope: string] }>()
const data = ref<Summary>()
const error = ref('')
const refresh = ref(0)
const states = ['pending','published','rejected','offline'] as const
watch(refresh, async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  error.value = ''
  try { const result = await reviewSummary(controller.signal); if (!controller.signal.aborted) data.value = result }
  catch (cause) { if (!controller.signal.aborted) error.value = message(cause) }
}, { immediate: true })
const trend = computed(() => {
  if (!data.value) return ''
  const max = Math.max(1, ...data.value.days)
  return data.value.days.map((n, i) => (i * 100) + ',' + (65 - 60 * n / max)).join(' ')
})
function dateAt(index: number) {
  return new Date((data.value?.start_ms ?? 0) + index * 86400000).toISOString().slice(5,10)
}
</script>
<template>
  <section v-if="data" aria-label="公共片库审核概况">
    <div class="metrics"><AppButton v-for="state in states" :key="state" variant="plain" @click="emit('filter',state)"><span>{{ publicationLabels[state] }}</span><strong>{{ data.counts[state] }}</strong></AppButton></div>
    <div class="overview"><figure><figcaption>投稿趋势 <small>近 7 天 · UTC</small></figcaption>
      <svg viewBox="0 0 600 72" preserveAspectRatio="none" role="img" :aria-label="'近七天每日投稿量：' + data.days.join('、')"><path d="M0 5H600 M0 35H600 M0 65H600" fill="none" stroke="var(--divider)" stroke-dasharray="3 4"/><polyline :points="trend" fill="none" stroke="var(--ink)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
      <div class="dates"><small>{{ dateAt(0) }}</small><small>{{ dateAt(6) }}</small></div></figure>
      <aside><h2>待办事项</h2><AppButton variant="plain" @click="emit('filter','pending')">待审片源 <b>{{ data.counts.pending }} ›</b></AppButton></aside>
    </div>
  </section>
  <p v-else-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="refresh++">重试概况</AppButton></p>
</template>
<style scoped>
.metrics { margin: 20px 0; padding: 12px 0; border-block: 1px solid var(--divider); display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); }
.metrics button { text-align: left; padding-inline: clamp(8px,2vw,24px); border-left: 1px solid var(--divider); }
.metrics button:first-child { border: 0; }
.metrics span, small { font-size: 12px; color: var(--text-muted); }
.metrics strong { display: block; font-size: clamp(22px,3vw,34px); line-height: 1.3; font-variant-numeric: tabular-nums; }
.overview { display: grid; grid-template-columns: 3fr 2fr; gap: 24px; margin: 16px 0 24px; }
figure { margin: 0; padding: 14px; background: var(--surface); border: 1px solid var(--divider); border-radius: 15px; }
figcaption, h2 { font-size: 15px; font-weight: 650; margin: 0 0 8px; }
figcaption, .dates, aside button { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
svg { width: 100%; height: 68px; }
aside { padding: 12px 0; } aside button { width: 100%; padding-block: 8px; border-bottom: 1px solid var(--divider); font-size: 14px; }
@media(max-width:600px) { .overview { grid-template-columns: 1fr; gap: 6px; } }
</style>
