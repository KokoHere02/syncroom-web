<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { PopoverRoot, PopoverTrigger, PopoverPortal, PopoverContent } from 'reka-ui'
import AppButton from '../../components/ui/AppButton.vue'
import PeerFilePicker from './PeerFilePicker.vue'
import type { PeerSelection } from './peerFile'
import MediaPicker from './MediaPicker.vue'
import { RoomError, type Snapshot, type Ack } from './api'
import { message, publicationLabels, type AvailablePlaybackResource } from '../media/api'

const props = defineProps<{room:Snapshot; live:boolean; changePeer:(selection:PeerSelection)=>Promise<void>; menuHost?:HTMLElement; send:(kind:string,data:object)=>Promise<Ack>}>()
const open = ref(false)
const local = ref(false)
const picked = shallowRef<PeerSelection>()
watch(local, () => { picked.value = undefined; notice.value = ''; share.value = false })
watch(open, value => { if (!value) { picked.value = undefined; local.value = false } })
const selected = ref<AvailablePlaybackResource>()
const busy = ref(false)
const notice = ref('')
const share = ref(false)
const publicationNote = computed(() => {
  const item = selected.value
  if (!item || item.kind !== 'upload' || !item.publication_status) return ''
  return publicationLabels[item.publication_status]
})
watch(selected,() => {notice.value=''; share.value=false})
watch(() => props.room.media_epoch,() => {open.value=false; selected.value=undefined; share.value=false})
async function change(allowShare=false) {
  if (!props.live || busy.value) return
  if (local.value && picked.value) {
    busy.value = true
    try { await props.changePeer(picked.value); open.value = false }
    catch (cause) { notice.value = message(cause) }
    finally { busy.value = false }
    return
  }
  if (!selected.value || local.value) return
  const target = selected.value.id
  const epoch = props.room.media_epoch
  busy.value=true
  notice.value=''
  try {
    await props.send('room.media.change',{media_epoch:epoch,playback_resource_id:target,asset_revision:selected.value.asset_revision ?? 0,share_room:allowShare})
    open.value=false
    notice.value='片源已切换'
  } catch(cause) {
    if (selected.value?.id !== target || props.room.media_epoch !== epoch) return
    notice.value=message(cause)
    share.value=selected.value?.kind === 'upload' && cause instanceof RoomError && cause.code === 'MEDIA_SHARE_REQUIRED'
  } finally {busy.value=false}
}
</script>
<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger class="select-control pick" :disabled="!live || busy" title="更换房间片源" @click="notice=''">选片<i aria-hidden="true"/></PopoverTrigger>
    <PopoverPortal :to="menuHost || 'body'" :disabled="!menuHost">
    <PopoverContent class="room-form room-source-menu review-menu" side="top" align="end" :side-offset="5" :collision-padding="10" aria-label="更换房间片源">
      <label class="local-choice"><input v-model="local" type="checkbox" :disabled="busy" /> 使用本地视频 · P2P 直连</label>
      <PeerFilePicker v-if="local" v-model="picked" :disabled="busy"/>
      <MediaPicker v-else :player-menu="!!menuHost" v-model="selected" :room-id="room.id" />
      <div class="choice"><small v-if="!local && publicationNote">{{ publicationNote }}</small>
        <AppButton :variant="share ? 'allow' : 'primary'" :busy="busy" :disabled="!live || (local ? !picked : !selected || selected.id===room.playback_resource_id)" @click="change(share)">{{ !local && share?'授权本房间并切换':'切换' }}</AppButton>
      </div>
      <p v-if="notice" role="status">{{ notice }}</p>
    </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
<style scoped>
.local-choice { display:flex; align-items:center; gap:6px; }
.local-choice input { width:auto; }
.pick { gap:9px; min-height:32px; padding:0 10px; font-size:13px; }
.pick i { width:7px; height:7px; border:solid var(--text-muted); border-width:0 1.5px 1.5px 0; transform:translateY(-2px) rotate(45deg); }.pick[data-state=open] i { transform:translateY(2px) rotate(225deg); }
:global(.room-source-menu) { width:min(290px,calc(100vw - 32px)); padding:12px; background:var(--surface); color:var(--text); border:1px solid var(--divider); border-radius:10px; box-shadow:0 8px 24px #0003; z-index:20; }
.choice { display:flex; align-items:center; gap:8px; margin-top:8px; }.choice button { margin-left:auto; }.room-source-menu p { margin:6px 0 0; }
@media(pointer:coarse){ .pick {min-height:44px;} }
</style>
