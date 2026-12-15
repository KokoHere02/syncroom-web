<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ScreenShareStage from './ScreenShareStage.vue'
import type { useRoomScreen } from './useRoomScreen'

const props = defineProps<{
  screen:ReturnType<typeof useRoomScreen>
  owner:boolean
}>()
const tab = ref<'screen' | 'film'>('screen')
const hasShare = computed(() => !!props.screen.share.value)
watch(hasShare, value => {if (value) tab.value = 'screen'})
</script>

<template>
  <section class="media-area" :class="{ sharing:hasShare }" aria-label="房间媒体画面">
    <nav v-if="hasShare" class="media-tabs" aria-label="切换共享画面和课程视频">
      <AppButton variant="bare" :aria-pressed="tab==='screen'" @click="tab='screen'">共享画面</AppButton>
      <AppButton variant="bare" :aria-pressed="tab==='film'" @click="tab='film'">课程视频</AppButton>
    </nav>
    <div class="media-grid" :class="{ sharing:hasShare, 'show-film':tab==='film', 'show-screen':tab==='screen' }">
      <ScreenShareStage v-if="hasShare" key="screen" class="screen-panel" :screen="screen" :owner="owner"/>
      <div key="film" class="film-panel">
        <slot/>
      </div>
    </div>
  </section>
</template>

<style scoped>
.media-area { min-width:0; }
.media-tabs { display:none; align-items:center; gap:4px; margin:0 0 7px; padding:3px; border:1px solid var(--divider); border-radius:10px; background:color-mix(in srgb,var(--surface) 76%,transparent); }
.media-tabs :deep(button) { flex:1; min-height:36px; border-radius:7px; color:var(--text-muted); }
.media-tabs :deep(button[aria-pressed=true]) { color:var(--text); background:var(--selection); }
.media-grid { display:block; min-width:0; }
.film-panel { min-width:0; }
@media(min-width:1024px) {
  .media-grid.sharing { display:grid; grid-template-columns:minmax(0,2fr) minmax(230px,1fr); align-items:start; gap:10px; }
  .media-grid.sharing .film-panel,
  .media-grid.sharing .screen-panel { display:block; }
}
@media(max-width:1023px) {
  .media-tabs { display:flex; }
  .media-grid.sharing.show-screen .film-panel { display:none; }
  .media-grid.sharing.show-film .screen-panel { display:none; }
}
@media(prefers-reduced-motion:no-preference) {
  .media-tabs :deep(button) { transition:background-color 160ms,color 160ms; }
}
@media(pointer:coarse) { .media-tabs :deep(button) { min-height:44px; } }
</style>
