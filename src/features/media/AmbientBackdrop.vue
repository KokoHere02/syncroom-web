<script setup lang="ts">
import { ref, watchEffect } from 'vue'

const props = defineProps<{ media?: HTMLVideoElement }>()
const canvas = ref<HTMLCanvasElement>()
watchEffect(cleanup => {
  const video = props.media
  const context = canvas.value?.getContext('2d', { alpha: false })
  if (!video || !context) return
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let timer: number | undefined
  function paint() {
    window.clearTimeout(timer)
    if (!video || !context || document.hidden || video.readyState < 2) return
    context.drawImage(video, 0, 0, context.canvas.width, context.canvas.height)
    if (!motion.matches && !video.paused && !video.ended) timer = window.setTimeout(paint, 180)
  }
  const events = ['loadeddata', 'playing', 'seeked', 'pause', 'resize']
  for (const event of events) video.addEventListener(event, paint)
  document.addEventListener('visibilitychange', paint)
  motion.addEventListener('change', paint)
  paint()
  cleanup(() => {
    window.clearTimeout(timer)
    context.clearRect(0, 0, context.canvas.width, context.canvas.height)
    for (const event of events) video.removeEventListener(event, paint)
    document.removeEventListener('visibilitychange', paint)
    motion.removeEventListener('change', paint)
  })
})
</script>
<template><canvas ref="canvas" class="ambient" width="64" height="64" aria-hidden="true"/></template>
<style scoped>
.ambient { position:absolute; inset:0; width:100%; height:100%; transform:scale(1.25); filter:blur(80px) saturate(160%) brightness(.45); pointer-events:none; }
</style>
