<script setup lang="ts">
import { computed,onUnmounted,ref,watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { message,record } from '../media/api'
import { commandAttempt,request } from '../rooms/api'
import { timecode,type Note } from './api'
import { shares,sharedText,type Share } from './sharing'

const props=defineProps<{note:Note;portalTarget?:HTMLElement}>()
const emit=defineEmits<{close:[];changed:[]}>()
const scope=ref('')
const recipient=ref('')
const busy=ref(false)
const feedback=ref('')
const current=ref<Share[]>([])
const next=ref('')
const life=new AbortController()
onUnmounted(()=>life.abort())
const attempt=commandAttempt()
const options=computed(()=>[{value:'user',label:'指定用户'},...(props.note.source_room?[{value:'room',label:'来源房间 · '+props.note.room_name}]:[])])
const previewTitle=computed(()=>{
  if(props.note.title.trim())return sharedText(props.note.title)
  const chars=Array.from(sharedText(props.note.body.trim().split('\n')[0]))
  return chars.length>120?chars.slice(0,119).join('')+'…':chars.join('')
})
const target=computed(()=>scope.value==='room'?props.note.source_room:recipient.value.trim())
async function load(cursor=''){
  const page=await shares(props.note.id,'',cursor,life.signal)
  current.value=cursor?[...current.value,...page.items]:page.items
  next.value=page.next
}
async function list(cursor=''){try{await load(cursor)}catch(e){feedback.value=message(e)}}
watch(()=>props.note.id,()=>void list(),{immediate:true})
async function submit(){
  if(!target.value || !scope.value || busy.value)return
  busy.value=true
  try{
    const payload={scope:scope.value,target:target.value,revision:props.note.revision}
    const path='/me/notes/'+props.note.id+'/shares'
    const data=await request(path,life.signal,{...payload,operation_id:attempt.prepare(path,payload).command_id})
    if(!record(data) || typeof data.id!=='string')throw new Error('无法确认分享')
    attempt.clear();emit('changed');feedback.value='已分享所预览的版本';scope.value='';recipient.value='';await load()
  }catch(e){feedback.value=message(e)}finally{busy.value=false}
}
async function revoke(id:string){
  if(busy.value)return
  busy.value=true
  try{await request('/me/notes/'+props.note.id+'/shares/'+id,life.signal,{},'DELETE');emit('changed');feedback.value='已撤回分享';await load()}
  catch(e){feedback.value=message(e)}finally{busy.value=false}
}
</script>
<template>
  <ConfirmDialog open title="分享笔记" description="接收方可以复制已读文字。撤回后将停止后续访问。" confirm-label="确认分享" :portal-target="portalTarget" :busy="busy" :disabled="!scope || !target" @confirm="submit" @update:open="open=>{if(!open)emit('close')}">
    <section class="preview"><strong>{{ previewTitle }}</strong>
      <small v-if="note.anchor">{{ sharedText(note.media_title) }} · {{ timecode(note.anchor.position_ms) }}</small><p>{{ sharedText(note.body) }}</p></section>
    <fieldset><legend>分享范围</legend><label v-for="option in options" :key="option.value"><input v-model="scope" type="radio" name="note-share-scope" :value="option.value" :disabled="busy"/> {{ option.label }}</label></fieldset>
    <label v-if="scope==='user'">接收人用户名或用户 ID<input v-model="recipient" autocomplete="off"/></label>
    <p v-if="scope==='room'">本房间当前及之后加入的有效成员都可查看。</p>
    <ul v-if="current.length" aria-label="已分享范围"><li v-for="item in current" :key="item.id">{{ item.target }} · {{ new Date(item.created_at_ms).toLocaleString() }}
      <AppButton variant="bare" :disabled="busy" @click="revoke(item.id)">撤回分享</AppButton></li></ul>
    <AppButton v-if="next" variant="bare" @click="list(next)">更多分享范围</AppButton>
    <p v-if="feedback" role="status">{{ feedback }}</p>
  </ConfirmDialog>
</template>
<style scoped>.preview{max-height:28vh;overflow:auto}.preview p{white-space:pre-wrap;overflow-wrap:anywhere}label,.preview small{display:block;margin-block:8px}fieldset{border:0;padding:0;margin-block:10px}input:not([type=radio]){width:100%;background:var(--surface);color:var(--text);border:1px solid var(--divider);border-radius:13px;padding:8px}</style>
