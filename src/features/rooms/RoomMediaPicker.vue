<script setup lang="ts">
import { ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import MediaPicker from './MediaPicker.vue'
import { RoomError, type Snapshot, type Ack } from './api'
import type { CatalogItem } from '../media/library'
import { message, publicationLabels } from '../media/api'

const props = defineProps<{room:Snapshot; live:boolean; send:(kind:string,data:object)=>Promise<Ack>}>()
const open = ref(false)
const selected = ref<CatalogItem>()
const busy = ref(false)
const notice = ref('')
const share = ref(false)
watch(selected,() => {notice.value=''; share.value=false})
watch(() => props.room.media_epoch,() => {open.value=false; selected.value=undefined; share.value=false})
async function change(allowShare=false) {
  if (!props.live || busy.value || !selected.value) return
  const target = selected.value.version_id
  const epoch = props.room.media_epoch
  busy.value=true
  notice.value=''
  try {
    await props.send('room.media.change',{media_epoch:epoch,media_version_id:target,share_room:allowShare})
    open.value=false
    notice.value='片源已切换'
  } catch(cause) {
    if (selected.value?.version_id !== target || props.room.media_epoch !== epoch) return
    notice.value=message(cause)
    share.value=cause instanceof RoomError && cause.code==='MEDIA_SHARE_REQUIRED'
  } finally {busy.value=false}
}
</script>
<template>
  <div class="media-switch">
    <AppButton variant="plain" :aria-expanded="open" :disabled="!live || busy" @click="open=!open; notice=''">更换片源</AppButton>
    <div v-if="open" class="room-form picker-row">
      <MediaPicker v-model="selected" :room-id="room.id" />
      <small v-if="selected">{{ publicationLabels[selected.publication_status] }}</small>
      <AppButton :busy="busy" :disabled="!live || !selected || selected.version_id===room.media_version_id" @click="change(share)">{{ share?'授权本房间并切换':'切换' }}</AppButton>
    </div>
    <p v-if="notice" role="status">{{ notice }}</p>
  </div>
</template>
<style scoped>
.media-switch { flex:auto; color:var(--text); }
.media-switch > button { color:var(--link); font-weight:600; }
.picker-row { max-width:360px; margin-top:6px; }.picker-row button { margin:4px 0; }.media-switch p { margin:4px 0; }
</style>
