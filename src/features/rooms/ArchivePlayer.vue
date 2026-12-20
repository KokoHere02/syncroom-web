<script setup lang="ts">
import { computed, defineAsyncComponent, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import RoomPlayer from '../media/RoomPlayer.vue'
import { message,record } from '../media/api'
import { timecode, type Anchor } from '../notes/api'
import { request, type Snapshot } from './api'
const RoomAnnotationTools = defineAsyncComponent(() => import('./RoomAnnotationTools.vue'))
import { useRoomAnnotations, type Mark } from './useRoomAnnotations'
import type { ChatAnchor } from './useRoomChat'
const props=defineProps<{ room:Snapshot; actor:string; noteCount?:number }>()
const emit=defineEmits<{ reference:[anchor:Anchor,title:string]; notesHost:[host:HTMLElement|undefined]; notesVisible:[visible:boolean]; chatHost:[host:HTMLElement|undefined]; openChat:[]; notesChanged:[] }>()
interface Segment {media_epoch:number; playback_resource_id:string; title:string}
function segment(v:unknown):v is Segment {
  return record(v) && Number.isSafeInteger(v.media_epoch) && typeof v.playback_resource_id==='string' && typeof v.title==='string'
}
const segments=ref<Segment[]>([])
const selected=ref(0)
const finalEpoch=ref(0)
const finalPosition=ref(0)
const start=ref(0)
const ended=ref('')
const error=ref('')
const player=ref<InstanceType<typeof RoomPlayer>>()
const selectedSegment=computed(() => segments.value.find(s => s.media_epoch===selected.value))
const view=computed(() => {
  const s=selectedSegment.value
  if(!s?.playback_resource_id)return undefined
  return {...props.room,title:s.title,playback_resource_id:s.playback_resource_id,media_epoch:s.media_epoch,
    self:{...props.room.self,can_watch:true}}
})
const annotations=useRoomAnnotations(props.room.id,view,ref('已归档'),() => {})
const ctrl=new AbortController()
const retry=ref(0)
watch(retry,async () => {
  error.value=''
  try {
    const v=await request('/rooms/'+props.room.id+'/archive',ctrl.signal)
    if(!record(v)||!Array.isArray(v.segments)||!v.segments.every(segment)||typeof v.final_epoch!=='number'
      || typeof v.position_ms!=='number'||typeof v.ended_at_ms!=='number'||!['admin','owner'].includes(String(v.end_kind))) throw new Error('归档数据有误')
    segments.value=v.segments; finalEpoch.value=v.final_epoch; finalPosition.value=v.position_ms
    selected.value=v.final_epoch;start.value=v.position_ms
    ended.value=new Date(v.ended_at_ms).toLocaleString()+' · '+(v.end_kind==='admin'?'管理员强制结束':'房主结束')
  } catch(e){if(!ctrl.signal.aborted)error.value=message(e)}
},{immediate:true})
onUnmounted(()=>ctrl.abort())
function choose(epoch:number,position?:number){
  start.value=position ?? (epoch===finalEpoch.value?finalPosition.value:0)
  selected.value=epoch
}
async function locate(a:ChatAnchor){
  const match=segments.value.find(s=>s.media_epoch===a.media_epoch && s.playback_resource_id===a.playback_resource_id)
  if(!match)throw new Error('该段片源不可观看')
  if(selected.value!==match.media_epoch) choose(match.media_epoch,a.position_ms)
  else if(player.value)player.value.locateLocal(a.position_ms)
}
function capture(){
  const s=selectedSegment.value
  const pos=player.value?.readPosition()
  if(!s?.playback_resource_id||pos===undefined)return
  return {anchor:{room_id:props.room.id,playback_resource_id:s.playback_resource_id,media_epoch:s.media_epoch,position_ms:Math.round(pos)},title:s.title}
}
function reference(m:Mark){
  const s=selectedSegment.value
  if(s && m.drawing)emit('reference',{room_id:props.room.id,media_epoch:s.media_epoch,playback_resource_id:s.playback_resource_id,position_ms:m.drawing.at_ms,annotation_id:m.annotation_id},s.title)
}
async function readOnly():Promise<never>{throw new Error('共学已结束')}
function snapshotFrame() {
  if (!player.value) throw new Error('请等待回顾片源就绪')
  return player.value.snapshotFrame()
}
defineExpose({capture,locate,selectedSegment,snapshotFrame})
</script>
<template><section aria-label="历史房间回顾">
  <p v-if="error" role="alert">{{ error }} <AppButton @click="retry++">重试</AppButton></p>
  <template v-else-if="ended"><p>{{ ended }} · 最终位置 {{ timecode(finalPosition) }}</p>
    <AppSelect :value="String(selected)" label="回顾片源" :options="segments.map(s=>({value:String(s.media_epoch),label:'#'+s.media_epoch+' '+s.title}))" @select="choose(Number($event))"/>
    <p v-if="segments.length < finalEpoch">部分历史片段的片源未记录。</p>
    <RoomPlayer v-if="view && selectedSegment" ref="player" :note-actor="actor" :capture-note="capture" @notes-changed="emit('notesChanged')" @chat-host="emit('chatHost',$event)" @open-chat="emit('openChat')" :key="selected" :room-id="room.id" :video="{title:view.title,playback_resource_id:selectedSegment.playback_resource_id}" :initial-ms="start">
      <template #annotations="{media,host,actionsHost}"><RoomAnnotationTools :session="annotations" :note-count="noteCount" :room="view" :actor="actor" :media="media" :host="host" :action-host="actionsHost" :live="false" :send="readOnly" :locate="locate" @reference="reference" @notes-host="emit('notesHost',$event)" @notes-visible="emit('notesVisible',$event)"/></template>
    </RoomPlayer><p v-else>当前无法播放此版本。</p>
  </template><p v-else role="status">正在读取房间归档…</p>
</section></template>
