<script setup lang="ts">
import { onUnmounted,ref,watch } from 'vue'
import AppButton from '../components/ui/AppButton.vue'
import AppSelect from '../components/ui/AppSelect.vue'
import ConfirmDialog from '../components/ui/ConfirmDialog.vue'
import { message,record } from '../features/media/api'
import { commandAttempt,isAck,request,RoomError } from '../features/rooms/api'

interface ManagedRoom { id:string; name:string; status:string; owner_name:string; member_count:number; created_at_ms:number; ended_at_ms?:number; reason:string; operator_id:string }
function isRoom(v:unknown):v is ManagedRoom {
  return record(v) && ['id','name','status','owner_name','reason','operator_id'].every(k=>typeof v[k]==='string')
    && Number.isSafeInteger(v.member_count) && Number.isSafeInteger(v.created_at_ms) && (v.ended_at_ms===undefined || Number.isSafeInteger(v.ended_at_ms))
}
const items=ref<ManagedRoom[]>([])
const q=ref(''),state=ref('all'),cursor=ref(''),next=ref(''),retry=ref(0)
const loading=ref(false),failure=ref(''),notice=ref('')
const target=ref<ManagedRoom>(),reason=ref(''),busy=ref(false),problem=ref('')
const attempt=commandAttempt()
const life=new AbortController()
onUnmounted(()=>life.abort())
watch([q,state],()=>{cursor.value=''},{flush:'sync'})
watch([q,state,cursor,retry],(_,__,cleanup)=>{
  const ctrl=new AbortController()
  if(!cursor.value)items.value=[]
  next.value='';loading.value=true;failure.value=''
  const params=new URLSearchParams({q:q.value,status:state.value==='all'?'':state.value,cursor:cursor.value})
  const timer=setTimeout(async()=>{
    try{
      const v=await request('/admin/rooms?'+params,ctrl.signal)
      if(!record(v)||!Array.isArray(v.items)||!v.items.every(isRoom)||typeof v.next_cursor!=='string')throw new Error('房间列表数据有误')
      if(!ctrl.signal.aborted){items.value.push(...v.items);next.value=v.next_cursor}
    }catch(e){if(!ctrl.signal.aborted)failure.value=message(e)}
    finally{if(!ctrl.signal.aborted)loading.value=false}
  },q.value?180:0)
  cleanup(()=>{clearTimeout(timer);ctrl.abort()})
},{immediate:true})
function choose(r:ManagedRoom){target.value=r;reason.value='';problem.value='';attempt.clear()}
async function end(){
  const r=target.value
  if(!r||!reason.value.trim()||busy.value)return
  busy.value=true;problem.value=''
  try{
    const path='/admin/rooms/'+r.id+'/force-end'
    const result=await request(path,life.signal,attempt.prepare(path,{reason:reason.value.trim()}))
    if(!isAck(result)||result.room_id!==r.id)throw new Error('无法确认结束结果，请重试')
    notice.value='已强制结束「'+r.name+'」'
  }catch(e){
    if(e instanceof RoomError && e.code==='ROOM_CLOSED')notice.value='「'+r.name+'」已经结束'
    else {problem.value=message(e);return}
  }finally{busy.value=false}
  target.value=undefined;cursor.value='';retry.value++
}
</script>
<template><main class="admin-rooms"><h1>房间管理</h1>
  <div class="filters"><input type="search" v-model="q" aria-label="查找房间" placeholder="房间名或 ID">
    <AppSelect :value="state" label="房间状态" :options="[{value:'all',label:'全部状态'},{value:'active',label:'进行中'},{value:'ended',label:'已结束'}]" @select="state=$event"/>
  </div>
  <p v-if="notice" role="status">{{ notice }}</p>
  <ul><li v-for="r in items" :key="r.id"><div><strong>{{ r.name }}</strong> · {{ r.status==='active'?'进行中':'已结束' }}
    <p>{{ r.owner_name }} · {{ r.member_count }} 人 · {{ new Date(r.created_at_ms).toLocaleString() }} 开始</p>
    <p v-if="r.ended_at_ms">{{ new Date(r.ended_at_ms).toLocaleString() }} 结束</p>
    <p v-if="r.reason">强制结束原因：{{ r.reason }} · 操作人 {{ r.operator_id }}</p></div>
    <AppButton v-if="r.status==='active'" variant="danger" @click="choose(r)">强制结束</AppButton></li></ul>
  <p v-if="loading" role="status">正在读取房间…</p><p v-else-if="failure" role="alert">{{ failure }} <AppButton @click="retry++">重试</AppButton></p>
  <p v-else-if="!items.length">没有匹配的房间。</p><AppButton v-if="next" variant="plain" @click="cursor=next">加载更多</AppButton>
  <ConfirmDialog :open="!!target" title="强制结束房间" :description="'「'+target?.name+'」将立即结束，所有成员转入只读回顾。'" :busy="busy" :disabled="!reason.trim()" variant="danger" @confirm="end" @update:open="v=>{if(!v)target=undefined}">
    <label>结束原因<textarea v-model="reason" rows="3" maxlength="500" :disabled="busy"/></label><p v-if="problem" role="alert">{{ problem }}</p>
  </ConfirmDialog></main></template>
<style scoped>
.admin-rooms { max-width:1000px; margin:auto; padding:20px clamp(12px,4vw,48px); }
.filters,li { display:flex; align-items:center; flex-wrap:wrap; gap:10px; }
input,textarea { max-width:100%; padding:9px; font:inherit; background:var(--surface); color:var(--text); border:1px solid var(--divider); border-radius:13px; }
textarea { display:block; width:100%; } ul { list-style:none; padding:0; }
li { justify-content:space-between; border-bottom:1px solid var(--divider); padding:12px 0; overflow-wrap:anywhere; }
li p { color:var(--text-muted); margin:4px 0; font-size:14px; }
</style>
