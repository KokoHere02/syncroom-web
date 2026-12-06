<script setup lang="ts">
import AppButton from '../../components/ui/AppButton.vue'
defineProps<{ frame:string; alt:string; disabled?:boolean }>()
defineEmits<{ remove:[] }>()
</script>
<template>
  <div class="note-frame">
    <img :src="'data:image/jpeg;base64,'+frame" :alt="alt">
    <AppButton class="remove-frame" variant="bare" aria-label="移除截图" title="移除截图" :disabled="disabled" @click="$emit('remove')">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg>
    </AppButton>
  </div>
</template>
<style scoped>
.note-frame {position:relative;width:fit-content;max-width:100%;}
.note-frame img {display:block;max-width:min(120px,100%);max-height:80px;border-radius:8px;}
.note-frame .remove-frame {position:absolute;top:2px;right:2px;display:grid;place-items:center;width:28px;min-height:28px;padding:4px;border-radius:7px;color-scheme:dark;color:var(--text);background:var(--note-glass);}
.remove-frame svg {width:16px;height:16px;}
@media(hover:hover) and (pointer:fine) {
  .remove-frame {opacity:0;pointer-events:none;}
  .note-frame:hover .remove-frame,.note-frame:focus-within .remove-frame {opacity:1;pointer-events:auto;}
}
@media(pointer:coarse){.note-frame .remove-frame{min-height:44px;width:44px;}}
</style>
