<script setup lang="ts">
import { computed } from 'vue'
import CameraTile from './CameraTile.vue'
import type { RoomCamera } from './useRoomVideo'

const props = defineProps<{cameras:RoomCamera[]}>()
const ordered = computed(() => {
  const local = props.cameras.filter(camera => camera.local)
  return [...local,...props.cameras.filter(camera => !camera.local)]
})
</script>

<template>
  <section v-if="ordered.length" class="camera-strip" aria-label="房间摄像头">
    <div class="camera-row">
      <CameraTile v-for="camera in ordered" :key="camera.user_id" :camera="camera"/>
    </div>
    <span v-if="ordered.length > 6" class="camera-count">{{ ordered.length }} 路摄像头</span>
  </section>
</template>

<style scoped>
.camera-strip { display:flex; align-items:center; gap:10px; min-width:0; padding:10px 0 8px; }
.camera-row { display:flex; gap:9px; min-width:0; overflow-x:auto; overscroll-behavior-inline:contain; scrollbar-width:thin; padding:1px 0 4px; scroll-snap-type:x proximity; }
.camera-row :deep(.camera-tile) { scroll-snap-align:start; }
.camera-count { flex:none; color:var(--text-muted); font-size:11px; }
@media(max-width:767px) { .camera-strip { margin-inline:calc(-1 * clamp(15px,3vw,48px)); padding-inline:clamp(15px,3vw,48px); } }
@media(prefers-reduced-motion:reduce) { .camera-row { scroll-snap-type:none; } }
</style>
