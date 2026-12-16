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
}>()
const hasShare = computed(() => !!props.screen.share.value)
</script>

<template>
  <section class="media-area" :class="{ sharing:hasShare }" aria-label="房间媒体画面">
    <ScreenShareStage v-if="hasShare" class="stage-screen" :screen="screen" :owner="owner"
      fill :allow-fullscreen="!embedded" :player-fullscreen="fullscreen"/>
    <CameraStrip class="stage-cameras" :cameras="cameras" overlay :docked="hasShare" :fullscreen="fullscreen"/>
  </section>
</template>

<style scoped>
.media-area { margin:0; pointer-events:none; }
.stage-screen { z-index:0; margin:0; pointer-events:auto; }
@container (min-width:720px) {
  .media-area.sharing .stage-screen { right:calc(var(--screen-dock,280px) + 18px); }
}
</style>
