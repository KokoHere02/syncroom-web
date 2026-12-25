<script setup lang="ts">
import { computed } from 'vue'
import CameraStrip from './CameraStrip.vue'
import ScreenShareStage from './ScreenShareStage.vue'
import type { useRoomScreen } from './useRoomScreen'
import type { RoomCamera } from './useRoomVideo'

const props = defineProps<{
  screen:ReturnType<typeof useRoomScreen>
  owner:boolean
  cameras:RoomCamera[]
  embedded?:boolean
  fullscreen?:boolean
  canSwapVideo?:boolean
  screenDocked?:boolean
  cameraMainId?:string
}>()
const emit = defineEmits<{ toggleScreenDock:[]; toggleCamera:[userId:string] }>()
const hasShare = computed(() => !!props.screen.share.value)
const screenIsDocked = computed(() => !!props.screenDocked && hasShare.value)
const cameraIsMain = computed(() => props.cameras.some(camera => camera.user_id === props.cameraMainId))
const screenCanSwap = computed(() => screenIsDocked.value || !!props.canSwapVideo)
</script>

<template>
  <section class="media-area" :class="{ sharing:hasShare, 'screen-docked':screenIsDocked, 'camera-main':cameraIsMain }" aria-label="房间媒体画面">
    <ScreenShareStage v-if="hasShare" class="stage-screen" :screen="screen" :owner="owner"
      :fill="!screenIsDocked" :docked="screenIsDocked" :can-swap="screenCanSwap"
      @toggle-dock="emit('toggleScreenDock')" :allow-fullscreen="!embedded" :player-fullscreen="fullscreen"/>
    <CameraStrip class="stage-cameras" :cameras="cameras" overlay :docked="hasShare || cameraIsMain" :fullscreen="fullscreen"
      :main-camera-id="cameraMainId || ''" @toggle-main="emit('toggleCamera', $event)"/>
  </section>
</template>

<style scoped>
.media-area { margin:0; pointer-events:none; }
.stage-screen { z-index:0; margin:0; pointer-events:auto; }
@container (min-width:720px) {
  .media-area.sharing:not(.screen-docked) .stage-screen { right:calc(var(--screen-dock,280px) + 18px); }
}
</style>
