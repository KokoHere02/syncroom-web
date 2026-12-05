<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'

const props = defineProps<{ host?: HTMLElement; theater: boolean }>()
const emit = defineEmits<{ 'update:theater': [value:boolean] }>()
const viewer = computed(() => props.host?.closest<HTMLElement>('.viewer'))
const native = ref(false)
const label = computed(() => props.theater || native.value ? '退出全屏' : '全屏')
function track() { native.value = !!viewer.value && document.fullscreenElement === viewer.value }
async function toggle() {
  const element = viewer.value
  if (!element) return
  if (native.value) { await document.exitFullscreen(); return }
  // Page fullscreen keeps the on-screen keyboard available on touch devices.
  if (document.fullscreenEnabled && !matchMedia('(pointer: coarse)').matches && !props.theater) {
    try { await element.requestFullscreen(); return } catch { /* Fall back to the page theater. */ }
  }
  emit('update:theater',!props.theater)
}
onMounted(() => document.addEventListener('fullscreenchange',track))
onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange',track)
})
</script>
<template>
  <AppButton variant="bare" class="fullscreen-button" :aria-label="label" :title="label" @click="toggle">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="theater || native?'M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5':'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
  </AppButton>
</template>
<style scoped>
.fullscreen-button {display:grid;place-items:center;width:34px;min-height:34px;padding:0;}
svg {width:17px;height:17px;}
@media(pointer:coarse){.fullscreen-button {min-height:44px;}}
</style>
