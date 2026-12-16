<script setup lang="ts">
import { computed } from 'vue'
import CameraTile from './CameraTile.vue'
import type { RoomCamera } from './useRoomVideo'

const props = withDefaults(defineProps<{
  cameras:RoomCamera[]
  overlay?:boolean
  docked?:boolean
  fullscreen?:boolean
}>(), { overlay:false, docked:false, fullscreen:false })
const ordered = computed(() => {
  const local = props.cameras.filter(camera => camera.local)
  return [...local,...props.cameras.filter(camera => !camera.local)]
})
</script>

<template>
  <section v-if="ordered.length" class="camera-strip" :class="{ overlay, docked, fullscreen }" aria-label="房间摄像头">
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
.camera-strip.overlay {
  --camera-overlay-bottom:10px;
  position:absolute;
  z-index:4;
  right:max(10px,env(safe-area-inset-right));
  bottom:var(--camera-overlay-bottom);
  display:block;
  width:clamp(112px,24cqw,200px);
  max-height:calc(100% - 58px - var(--camera-overlay-bottom));
  margin:0;
  padding:0;
  pointer-events:auto;
}
.camera-strip.overlay .camera-row {
  flex-direction:column;
  align-items:flex-end;
  gap:7px;
  width:100%;
  max-height:100%;
  padding:1px;
  overflow-x:hidden;
  overflow-y:auto;
  scroll-snap-type:y proximity;
  overscroll-behavior:contain;
}
.camera-strip.overlay .camera-row :deep(.camera-tile) { flex:none; width:100%; border-radius:11px; }
.camera-strip.overlay .camera-count {
  position:absolute;
  top:4px;
  right:4px;
  z-index:1;
  padding:1px 5px;
  border-radius:6px;
  color:#edf5fd;
  background:rgba(3,12,20,.82);
  font-size:10px;
  pointer-events:none;
}
@media(hover:hover) {
  .camera-strip.overlay:not(.fullscreen) {
    --camera-overlay-bottom:calc(var(--controls-height,0px) + 10px);
  }
}
.camera-strip.overlay.fullscreen {
  --camera-overlay-bottom:var(--stage-bottom-clearance,10px);
  max-height:calc(100% - 58px - var(--camera-overlay-bottom));
}
@container (min-width:720px) {
  .camera-strip.overlay.docked {
    top:calc(46px + var(--screen-dock-height,158px) + 8px);
    bottom:var(--camera-overlay-bottom);
    width:var(--screen-dock,280px);
    max-width:40%;
    max-height:none;
  }
  .camera-strip.overlay.docked .camera-row { height:100%; max-height:100%; justify-content:flex-start; }
}
@container (max-width:719.98px) {
  .camera-strip.overlay.docked {
    top:auto;
    bottom:var(--camera-overlay-bottom);
    width:clamp(92px,28cqw,140px);
    max-width:none;
    max-height:calc(100% - 58px - var(--camera-overlay-bottom));
  }
  .camera-strip.overlay.docked .camera-row { height:auto; max-height:100%; }
}
@media(max-width:767px) { .camera-strip { margin-inline:calc(-1 * clamp(15px,3vw,48px)); padding-inline:clamp(15px,3vw,48px); } }
@media(max-width:767px) { .camera-strip.overlay { margin-inline:0; padding-inline:0; } }
@media(prefers-reduced-motion:reduce) { .camera-row { scroll-snap-type:none; } }
</style>
