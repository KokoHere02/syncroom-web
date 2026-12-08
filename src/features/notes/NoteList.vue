<script setup lang="ts">
import { computed, defineAsyncComponent, onUnmounted, ref, watch } from 'vue'
import { annotationTimecode } from '../rooms/annotationGeometry'
import AppSelect from '../../components/ui/AppSelect.vue'
import AppButton from '../../components/ui/AppButton.vue'
import ShareNoteDialog from './ShareNoteDialog.vue'
import ReceivedShares from './ReceivedShares.vue'
import { exportNotes } from './sharing'
import { note as fetchNote } from './api'
import NoteFrame from './NoteFrame.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { notes, uuid, writeNote, timecode, type Anchor, type Note, type Option } from './api'
import { message } from '../media/api'
const props = defineProps<{ actor?: string; roomShareRevision?:number; flushNote?:(id:string)=>Promise<boolean>; removeDraftFrame?: (id:string) => boolean; publishAnchor?: (n:Note) => Anchor | undefined; publish?: (anchor:Anchor,text:string,command:string,mark:string) => Promise<void>; roomId?: string; currentVersion?: string; revision?: number; canJump?: (anchor: Anchor) => boolean; portalTarget?:HTMLElement }>()
const emit = defineEmits<{ edit:[note:Note]; changed:[id:string]; jump: [anchor: Anchor]; count: [total: number] }>()
const PersonalPlayer = defineAsyncComponent(() => import('../media/RoomPlayer.vue'))
const sharing=ref<Note>()
const shareRevision=ref(0)
const checking=ref(false)
const exporting=ref(false)
const exportFormat=ref('md')
const chosen=ref<Note[]>([])
const choosing=ref(false)
function toggle(n:Note){
  chosen.value=chosen.value.some(v=>v.id===n.id)?chosen.value.filter(v=>v.id!==n.id):[...chosen.value,n]
}
async function startShare(n:Note){
  if(checking.value)return
  checking.value=true
  try{
    if(props.flushNote && !await props.flushNote(n.id))throw new Error('请先完成保存并处理编辑冲突')
    sharing.value=await fetchNote(n.id,life.signal)
  }catch(e){notice.value=message(e)}finally{checking.value=false}
}
async function download(){
  if(exporting.value || !chosen.value.length)return
  exporting.value=true
  try{
    const selection=chosen.value.map(n=>({id:n.id,revision:n.revision}))
    for(const n of selection){if(props.flushNote && !await props.flushNote(n.id))throw new Error('所选笔记有未保存编辑')}
    const file=await exportNotes(selection,exportFormat.value,life.signal)
    const url=URL.createObjectURL(file),link=document.createElement('a')
    link.href=url;link.download='同幕笔记.'+exportFormat.value;link.click()
    window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    notice.value='已导出 '+selection.length+' 条笔记';choosing.value=false;chosen.value=[]
  }catch(e){notice.value=message(e);retry.value++}finally{exporting.value=false}
}
const reviewing = ref<Note>()
const action = ref<'删除'|'转为公开批注'>('删除')
const selected = ref<Note>()
const actionBody = ref('')
const actionError = ref('')
const actionBusy = ref(false)
const notice = ref('')
const life = new AbortController()
onUnmounted(() => life.abort())
let operation = '', mark = '', lastPayload = ''
let publishAt:Anchor | undefined
function openAction(n:Note,kind:typeof action.value) {
  action.value = kind
  actionBody.value = kind === '转为公开批注' ? [n.title,n.body].filter(Boolean).join('\n') : n.body
  publishAt = props.publishAnchor?.(n)
  operation = uuid(); mark = uuid(); lastPayload = ''
  actionError.value = ''; notice.value = ''; selected.value = n
}
async function confirmAction() {
  const n = selected.value
  if (!n || !props.actor || actionBusy.value) return
  if (action.value !== '删除' && !actionBody.value.trim()) { actionError.value = '请输入正文'; return }
  const signature = actionBody.value
  if (signature !== lastPayload) { operation = uuid(); lastPayload = signature }
  actionBusy.value = true
  actionError.value = ''
  try {
    if (action.value === '转为公开批注') {
      if (!publishAt || !props.publish) throw new Error('当前片源无法发布批注')
      if ([...actionBody.value].length > 200) throw new Error('请选择最多 200 字发布为批注')
      await props.publish(publishAt,actionBody.value,operation,mark)
      notice.value = '已发布到房间批注'
    } else {
      await writeNote({method:'DELETE', id:n.id, operation_id:operation, base_revision:n.revision,
        title:n.title,body:n.body},life.signal,props.actor)
      emit('changed',n.id)
      notice.value = '笔记已删除'
    }
    selected.value = undefined
  } catch (e) { actionError.value = message(e); retry.value++ }
  finally { actionBusy.value = false }
}
const removingFrames = ref(new Set<string>())
async function removeFrame(n:Note) {
  if (!props.actor || removingFrames.value.has(n.id) || props.removeDraftFrame?.(n.id)) return
  removingFrames.value.add(n.id)
  try {
    await writeNote({method:'PATCH',id:n.id,operation_id:uuid(),base_revision:n.revision,
      title:n.title,body:n.body,frame:''},life.signal,props.actor)
    notice.value = '截图已移除'
  } catch (e) { if (!life.signal.aborted) notice.value = message(e) }
  finally { removingFrames.value.delete(n.id); cursor.value = ''; retry.value++ }
}
const query = ref('')
const asset = ref('all')
const room = ref('all')
const scope = ref('current')
const version = computed(() => props.roomId && scope.value === 'current' ? props.currentVersion : undefined)
const cursor = ref('')
function updatedTime(timestamp: number) {
  const minutes = Math.floor((Date.now() - timestamp) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小时前`
  return new Date(timestamp).toLocaleDateString()
}
const next = ref('')
const items = ref<Note[]>([])
const rooms = ref<Option[]>([])
const assets = ref<Option[]>([])
const loading = ref(false)
const error = ref('')
const retry = ref(0)
function choices(values: Option[],label: string) {
  return [{value:'all',label},...values.map(v => ({value:v.id,label:v.label}))]
}
watch([query,room,asset,scope,version,() => props.revision],() => { cursor.value = '' },{flush:'sync'})
watch([query,room,asset,scope,version,cursor,() => props.revision,retry],(_,__,cleanup) => {
  const ctrl = new AbortController()
  const before = cursor.value
  loading.value = true; error.value = ''; next.value = ''
  if (!before) items.value = []
  const timer = setTimeout(async () => {
    const filter = new URLSearchParams({q:query.value,room_id:props.roomId ? (scope.value === 'all' ? '' : props.roomId) : (room.value === 'all' ? '' : room.value),
      asset_id:asset.value === 'all' ? '' : asset.value,cursor:before})
    if (props.roomId) filter.set('count_room_id',props.roomId)
    if (version.value) filter.set('media_version_id', version.value)
    try {
      const page = await notes(filter,ctrl.signal)
      ctrl.signal.throwIfAborted()
      if (page.roomTotal !== undefined) emit('count',page.roomTotal)
      const seen = new Set(items.value.map(n => n.id))
      items.value.push(...page.items.filter(n => !seen.has(n.id)))
      next.value = page.next; rooms.value = page.rooms; assets.value = page.assets
    } catch (e) { if (!ctrl.signal.aborted) error.value = message(e) }
    finally { if (!ctrl.signal.aborted) loading.value = false }
  },query.value ? 180 : 0)
  cleanup(() => { clearTimeout(timer); ctrl.abort() })
},{immediate:true})
</script>
<template>
  <section aria-label="笔记列表" :class="{records:roomId}">
    <div class="filters"><input v-model="query" type="search" aria-label="搜索笔记" placeholder="搜索标题或正文">
      <AppSelect v-if="!roomId" :value="room" :options="choices(rooms,'全部房间')" label="筛选房间" @select="room=$event"/>
      <AppSelect v-if="roomId && currentVersion" :value="scope" :menu-host="portalTarget" :options="[{value:'current',label:'当前视频'},{value:'all',label:'全部视频'}]" label="笔记范围" @select="scope=$event"/>
      <AppSelect v-else :value="asset" :options="choices(assets,'全部视频')" label="筛选视频" @select="asset=$event"/>
    </div>
    <ReceivedShares :room-id="roomId" :revision="shareRevision+(roomShareRevision??0)"/>
    <div v-if="!roomId && items.length" class="record-actions"><AppButton variant="plain" @click="choosing=!choosing;chosen=[]">{{ choosing?'取消选择':'导出笔记' }}</AppButton>
      <template v-if="choosing"><AppSelect label="导出格式" :value="exportFormat" :options="[{value:'md',label:'Markdown'},{value:'txt',label:'纯文本'}]" @select="exportFormat=$event"/>
        <AppButton :disabled="!chosen.length" :busy="exporting" @click="download">下载所选 {{ chosen.length }} 条</AppButton></template>
    </div>
    <ShareNoteDialog v-if="sharing" :key="sharing.id" :note="sharing" :portal-target="portalTarget" @close="sharing=undefined" @changed="shareRevision++"/>
    <ul><li v-for="n in items" :key="n.id">
      <label v-if="choosing"><input type="checkbox" :checked="chosen.some(v=>v.id===n.id)" :disabled="exporting" @change="toggle(n)"/>选择 {{ n.title || n.body.slice(0,20) }}</label>
      <div v-if="roomId" class="record-meta"><AppButton v-if="n.anchor" class="time-chip" variant="bare" :title="'个人复习 · '+n.media_title" @click="reviewing=n">◷ {{ annotationTimecode(n.anchor.position_ms) }}</AppButton><span v-else class="time-chip">全局随笔</span><small :title="new Date(n.updated_at_ms).toLocaleString()">{{ n.media_title }} · {{ updatedTime(n.updated_at_ms) }}</small></div>
      <template v-if="roomId"><AppButton class="note-content" variant="bare" @click="emit('edit',n)">
        <strong v-if="n.title">{{ n.title }}</strong><span class="body-copy">{{ n.body }}</span>
      </AppButton><NoteFrame v-if="n.frame" :frame="n.frame" alt="笔记截图" :disabled="removingFrames.has(n.id)" @remove="removeFrame(n)"/></template>
      <RouterLink v-else :to="'/me/notes/'+n.id+'/review'"><strong>{{ n.title || n.body.split('\n')[0] }}</strong>
      <small>{{ n.room_name }} {{ n.media_title }} <span v-if="n.anchor">{{ timecode(n.anchor.position_ms) }}</span> · {{ new Date(n.updated_at_ms).toLocaleString() }}</small>
      <span v-if="n.title" class="excerpt">{{ n.body }}</span></RouterLink>
      <AppButton variant="bare" :disabled="checking" @click="startShare(n)">分享笔记</AppButton>
      <div v-if="roomId" class="record-actions"><AppButton v-if="n.anchor" variant="bare" @click="reviewing=n">跳到此帧</AppButton>
        <AppButton variant="bare" @click="emit('edit',n)">编辑</AppButton>
        <AppButton variant="bare" :disabled="!publishAnchor?.(n)" @click="openAction(n,'转为公开批注')">转为公开批注</AppButton>
        <AppButton variant="bare" @click="openAction(n,'删除')">删除</AppButton>
      </div>
      <AppButton v-if="n.anchor && canJump?.(n.anchor)" variant="bare" :disabled="!canJump(n.anchor)" @click="emit('jump',n.anchor)">带全员跳到此处</AppButton></li></ul>
    <p v-if="notice" role="status">{{ notice }}</p>
    <ConfirmDialog :open="!!reviewing" :portal-target="portalTarget" title="个人帧复习" :description="(reviewing?.media_title ?? '')+' · '+annotationTimecode(reviewing?.anchor?.position_ms ?? 0)" :busy="false" confirm-label="返回房间" @update:open="open=>{if(!open)reviewing=undefined}" @confirm="reviewing=undefined">
      <PersonalPlayer v-if="reviewing?.anchor" :key="reviewing.id" :video="{title:reviewing.media_title,version_id:reviewing.anchor.media_version_id}" :personal-room="reviewing.anchor.room_id" :initial-ms="reviewing.anchor.position_ms" @close="reviewing=undefined"/>
    </ConfirmDialog>
    <ConfirmDialog :open="!!selected" :portal-target="portalTarget" :title="action==='转为公开批注' ? action : action+'笔记'" :busy="actionBusy"
      :description="action==='转为公开批注' ? '以下文字将对当前房间成员可见 · '+annotationTimecode(publishAt?.position_ms ?? 0) : '删除后无法恢复这条私人笔记。'"
      :confirm-label="action" :variant="action==='删除' ? 'danger' : 'primary'" @update:open="open=>{if(!open)selected=undefined}" @confirm="confirmAction">
      <div class="action-form" v-if="action==='转为公开批注'">
        <label>公开批注文字（最多 200 字）<textarea v-model="actionBody" rows="4" :disabled="actionBusy"/></label></div>
      <p v-if="actionError" role="alert">{{ actionError }}</p>
    </ConfirmDialog>
    <p v-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="retry++">重试</AppButton></p>
    <p v-else-if="loading" role="status">正在读取笔记…</p>
    <p v-else-if="!items.length">{{ query || room!=='all' || asset!=='all' ? '没有匹配的笔记。' : '还没有笔记。' }}</p>
    <AppButton v-if="next" variant="plain" @click="cursor=next">加载更多</AppButton>
  </section>
</template>
<style scoped>
.filters { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
input { min-width:0; flex:1 1 12em; padding:9px 12px; border:1px solid var(--divider); border-radius:13px; background:var(--surface); color:var(--text); }
ul { list-style:none; padding:0; } li { padding:12px 0; border-bottom:1px solid var(--divider); }
a { display:grid; gap:4px; color:var(--link); text-decoration:none; } strong,.excerpt { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
small,.excerpt { color:var(--text-muted); } small { overflow-wrap:anywhere; font-variant-numeric:tabular-nums; }
.records .filters { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:6px; }
.records ul { margin:6px 0 0; }
.records a { gap:5px; color:var(--text); }
.record-meta { display:flex; align-items:center; justify-content:space-between; gap:6px; }
.record-meta {margin-bottom:5px;}
.record-meta .time-chip {min-height:22px;border-radius:7px;padding:2px 6px;}
.record-meta small { min-width:0; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
.time-chip { flex:none; color:var(--note-anchor-text); background:var(--note-anchor-bg); border-radius:6px; padding:2px 6px; font:600 12px/1.35 Consolas,monospace; }
.body-copy { white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.55; font-size:14px; display:-webkit-box; -webkit-line-clamp:4; -webkit-box-orient:vertical; overflow:hidden; }
.review-link { color:var(--link); font-size:12px; }
.records li > button { font-size:12px; margin-top:5px; }
.records li > .note-content {display:grid;width:100%;gap:4px;text-align:start;justify-items:start;color:var(--text);font:inherit;padding:2px 0;margin:0 0 4px;min-height:0;}
.note-content .body-copy {font-weight:400;}
.record-actions {display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:6px;}
.record-actions > :is(a,button) {font-size:12px;color:var(--text-muted);padding:3px 0;min-height:26px;}
.action-form,.action-form label {display:grid;gap:6px;}
.action-form textarea {background:var(--input-bg);color:var(--text);border:1px solid var(--divider);padding:8px;border-radius:8px;}
@media(pointer:coarse){.record-actions > :is(a,button){min-height:44px;}}
</style>
