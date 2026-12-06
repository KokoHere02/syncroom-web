<script setup lang="ts">
import { ref, watchEffect } from 'vue'

const props = defineProps<{ media?: HTMLVideoElement }>()
const canvas = ref<HTMLCanvasElement>()
watchEffect(cleanup => {
  const video = props.media
  const context = canvas.value?.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!video || !context) return
  // Blur only the miniature sample. A full-size CSS blur also processes every video repaint.
  context.filter = 'blur(2px) saturate(1.6)'
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let timer: number | undefined
  function paint() {
    window.clearTimeout(timer)
    if (!video || !context || document.hidden || video.seeking || video.readyState < 2) return
    context.drawImage(video, 0, 0, context.canvas.width, context.canvas.height)
    if (!motion.matches && !video.paused && !video.ended) timer = window.setTimeout(paint, 500)
  }
  function schedule() {
    window.clearTimeout(timer)
    // Give the newly decoded frame a chance to reach the player before sampling it for decoration.
    if (!video?.seeking && !document.hidden) timer = window.setTimeout(paint, 180)
  }
  const events = ['loadeddata', 'playing', 'seeking', 'seeked', 'pause', 'resize']
  for (const event of events) video.addEventListener(event, schedule)
  document.addEventListener('visibilitychange', schedule)
  motion.addEventListener('change', schedule)
  schedule()
  cleanup(() => {
    window.clearTimeout(timer)
    context.clearRect(0, 0, context.canvas.width, context.canvas.height)
    for (const event of events) video.removeEventListener(event, schedule)
    document.removeEventListener('visibilitychange', schedule)
    motion.removeEventListener('change', schedule)
  })
})
</script>
<template><canvas ref="canvas" class="ambient" width="24" height="24" aria-hidden="true"/></template>
<style scoped>
.ambient { position:absolute; inset:0; width:100%; height:100%; transform:scale(1.25); opacity:.45; pointer-events:none; }
</style>
