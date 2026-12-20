<script setup lang="ts">
import { usePreferences } from '../personal/preferences'
import { computed, nextTick, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import { message } from '../media/api'
import { timecode } from '../notes/api'
import RoomPermissionRequests from './RoomPermissionRequests.vue'
import type { ChatAnchor } from './useRoomChat'
import type { Ack, Snapshot } from './api'
import type { ChatItem, Outgoing, RoomChat } from './useRoomChat'

const props = defineProps<{
  capture:()=>{anchor:ChatAnchor}|undefined; locate:(a:ChatAnchor)=>Promise<void>; sendCommand:(type:string,body:object)=>Promise<Ack>;
  chat: RoomChat; room: Snapshot; actor: string; nickname: string; live: boolean; active: boolean
}>()
const {items,pending,ready,hasOlder,loadingOlder,error,olderError} = props.chat
const draft = ref('')
const notice = ref('')
const list = ref<HTMLElement>()
const unread = ref(0)
const preferences = usePreferences()
const follow = ref(true)
const archived = computed(() => props.room.status === 'ended')
const muted=computed(()=>props.room.members.find(m=>m.user_id===props.actor)?.muted)
const reply=ref<ChatItem>()
const anchor=ref<ChatAnchor>()
const filter=ref('discussion')
const filtered=ref<ChatItem[]>([])
const moreQuestions=ref(false)
const update=ref(0)
const working=ref(false)
const questionBusy=ref(false)
let queryAbort:AbortController|undefined
watch([filter,props.chat.questionChanges,update,()=>props.active],async([state],previous,cleanup)=>{
  queryAbort?.abort()
  const ctrl=new AbortController()
  queryAbort=ctrl;cleanup(()=>ctrl.abort())
  if(filter.value==='discussion' || !props.active)return
  try{
    const count = previous?.[0] === state ? Math.max(30,filtered.value.length) : 30
    let page = await props.chat.questions(filter.value,0,ctrl.signal)
    let result = page.items
    while (page.more && result.length < count) {
      page = await props.chat.questions(filter.value,result[0].seq,ctrl.signal)
      result = [...page.items,...result]
    }
    if (!ctrl.signal.aborted) { filtered.value=result; moreQuestions.value=page.more }
  }catch(e){if(!ctrl.signal.aborted)notice.value=message(e)}
},{immediate:true})
async function earlierQuestions(){
  if(questionBusy.value || !queryAbort)return
  const ctrl=queryAbort
  questionBusy.value=true
  try{
    const page=await props.chat.questions(filter.value,filtered.value[0]?.seq??0,ctrl.signal)
    if(!ctrl.signal.aborted){filtered.value=[...page.items,...filtered.value];moreQuestions.value=page.more}
  }catch(e){if(!ctrl.signal.aborted)notice.value=message(e)}
  finally{questionBusy.value=false}
}
const rows = computed(() => filter.value==='discussion'?[...items.value,...pending.value]:filtered.value)
async function original(seq:number){
  try{follow.value=false;await props.chat.context(seq);filter.value='discussion';await nextTick();list.value?.querySelector<HTMLElement>('[data-seq="'+seq+'"]')?.scrollIntoView({block:'center'})}
  catch(e){notice.value=message(e)}
}
async function changeStatus(row:ChatItem){
  if(working.value)return
  working.value=true
  try{await props.sendCommand('chat.question.set_status',{message_seq:row.seq,expected_revision:row.revision??0,decision:row.question_status==='answered'?'open':'answered'});update.value++}
  catch(e){notice.value=message(e)}finally{working.value=false}
}
function attach(){
  if(anchor.value){anchor.value=undefined;return}
  anchor.value=props.capture()?.anchor
  notice.value=anchor.value?'':'请等待当前视频就绪'
}
async function jump(row:ChatItem){
  if(row.position_ms===undefined || !row.playback_resource_id || !row.media_epoch)return
  try{await props.locate({media_epoch:row.media_epoch,playback_resource_id:row.playback_resource_id,position_ms:row.position_ms})}
  catch(e){notice.value=message(e)}
}
function isOutgoing(item: ChatItem): item is Outgoing { return 'status' in item }
const timeFmt = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
function bottom() {
  if (list.value) list.value.scrollTop = list.value.scrollHeight
  follow.value = true
  unread.value = 0
}
function scrolled() {
  const el = list.value
  if (!el || !props.active) return
  follow.value = el.scrollHeight-el.clientHeight-el.scrollTop < 32
  if (follow.value) unread.value = 0
}
watch(rows, async (now,old) => {
  const previousSeq = itemsMax(old)
  const oldPending = new Set(old.filter(row => !row.seq).map(row=>row.command_id))
  const added = now.filter(row=>row.seq>previousSeq && !(row.actor_id===props.actor && oldPending.has(row.command_id))).length
  if (!props.active || !follow.value) { if (old.length) unread.value += added; return }
  await nextTick()
  if (follow.value && props.active) bottom()
})
function itemsMax(rows: {seq:number}[]) { return rows.reduce((max,row)=>Math.max(max,row.seq),0) }
watch(() => props.active, async active => { if (active && follow.value) { await nextTick(); bottom() } })
async function earlier() {
  const el = list.value
  if (!el) return
  const first = Array.from(el.querySelectorAll<HTMLElement>('[data-seq]')).find(node=>node.getBoundingClientRect().bottom>el.getBoundingClientRect().top)
  const top = first?.getBoundingClientRect().top
  const scroll = el.scrollTop
  follow.value = false
  await props.chat.older()
  await nextTick()
  if (first && top !== undefined && el.scrollTop===scroll) el.scrollTop += first.getBoundingClientRect().top-top
  scrolled()
}
function send() {
  const body = draft.value.trim()
  if (!body || !props.live || archived.value || muted.value) return
  if (Array.from(body).length>1000) { notice.value='每条消息最多 1000 字'; return }
  if(anchor.value && (anchor.value.media_epoch!==props.room.media_epoch || anchor.value.playback_resource_id!==props.room.playback_resource_id)){notice.value='片源已变化，请重新选择时间点';return}
  props.chat.send(body,props.actor,props.nickname,anchor.value,reply.value)
  reply.value=undefined;anchor.value=undefined;filter.value='discussion'
  draft.value = ''; notice.value = ''
  void nextTick(bottom)
}
function enter(event:KeyboardEvent) {
  if (event.isComposing || event.keyCode===229 || event.shiftKey) return
  event.preventDefault()
  if (!event.repeat) send()
}
</script>

<template>
  <section class="discussion" aria-label="房间讨论">
    <div class="discussion-top">
      <RoomPermissionRequests v-if="!archived" :room="room" :actor="actor" :live="live" :send="sendCommand"/>
      <div class="discussion-toolbar">
        <span><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3.2 4.2h11.6v8.2H8.1L4.6 15v-2.6h-1.4z"/></svg><small>筛选</small></span>
        <AppSelect compact side="bottom" align="start" label="筛选讨论" :value="filter" :options="[{value:'discussion',label:'全部讨论'},{value:'all',label:'全部问题'},{value:'open',label:'待继续'},{value:'answered',label:'已解答'}]" @select="filter=$event;filtered=[]"/>
      </div>
    </div>
    <div class="chat-list" ref="list" role="log" aria-label="消息列表" aria-live="off" tabindex="0" @scroll="scrolled">
      <AppButton v-if="hasOlder && filter==='discussion'" class="older text-control" variant="bare" :busy="loadingOlder" @click="earlier">加载更早消息</AppButton>
      <AppButton v-if="filter!=='discussion' && moreQuestions" variant="bare" :busy="questionBusy" @click="earlierQuestions">加载更早问题</AppButton>
      <p v-if="olderError" role="alert">{{ olderError }}</p>
      <p v-if="error" role="alert">{{ error }} <AppButton variant="bare" class="text-control" @click="chat.sync(room.last_seq)">重试</AppButton></p>
      <p v-else-if="!ready" class="empty">正在读取讨论…</p>
      <p v-else-if="!rows.length" class="empty">{{ filter==='discussion'?'还没有讨论消息':'暂无匹配的问题' }}</p>
      <article v-for="row in rows" :key="row.command_id ? row.actor_id + '/' + row.command_id : row.seq" :data-seq="row.seq"
        :class="row.kind==='system' ? 'system' : row.actor_id===actor ? 'mine' : 'other'">
        <template v-if="row.kind==='system'">{{ row.body }} · {{ timeFmt.format(row.created_at_ms) }}</template>
        <template v-else>
          <span class="initial" aria-hidden="true">{{ Array.from(row.nickname || '我')[0] }}</span>
          <div class="post">
            <div class="byline">
              <strong :title="row.nickname">{{ row.actor_id===actor ? '我' : row.nickname }}</strong>
              <time :datetime="new Date(row.created_at_ms).toISOString()" :title="new Date(row.created_at_ms).toLocaleString()">{{ timeFmt.format(row.created_at_ms) }}</time>
            </div>
            <AppButton v-if="row.quote" variant="bare" class="quote" @click="original(row.quote.seq)">↳ {{ row.quote.nickname }} · {{ row.quote.body }}</AppButton>
            <AppButton v-if="row.kind==='question' && row.position_ms!==undefined" variant="bare" class="question-chip" :class="{answered:row.question_status==='answered'}" @click="jump(row)">
              <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5.2v3.2l2 1.2"/></svg><span>{{ timecode(row.position_ms) }}</span><b>{{ row.question_status==='answered'?'已解答':'待继续' }}</b>
            </AppButton>
            <p class="message-body">{{ row.body }}</p>
            <div v-if="row.seq && !archived" class="chat-actions"><AppButton variant="bare" :disabled="!live || muted" @click="reply=row"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4 2.8 7.2 6 10.4M3 7.2h5.2c3 0 4.8 1.4 4.8 4.3"/></svg><span>引用</span></AppButton>
              <AppButton v-if="row.kind==='question' && (actor===row.actor_id || room.self.role==='owner')" variant="bare" :disabled="!live || working" @click="changeStatus(row)"><svg viewBox="0 0 16 16" aria-hidden="true"><path :d="row.question_status==='answered'?'M5 8h6M8 5v6':'m4 8 2.3 2.3L11 6'"/></svg><span>{{ row.question_status==='answered'?'重新打开':'标记解答' }}</span></AppButton></div>
            <small v-if="row.actor_id===actor && isOutgoing(row) && (row.status!=='发送中' || row.reason)" class="delivery">
              {{ row.status }} {{ row.reason }}
                <AppButton v-if="row.status!=='发送中' && row.retryable && !archived" variant="bare" class="text-control" :disabled="!live || muted" @click="chat.deliver(row.command_id)">重试</AppButton>
            </small>
          </div>
        </template>
      </article>
      <AppButton v-if="unread && preferences.settings.message_notifications" class="new-messages text-control" variant="bare" @click="bottom">{{ unread }} 条新消息 ↓</AppButton>
    </div>
    <div class="composer-region">
      <form v-if="!archived" class="composer-card" @submit.prevent="send">
        <div v-if="reply" class="reply-preview">
          <span><b>回复 {{ reply.nickname }}</b><small>{{ Array.from(reply.body).slice(0,80).join('') }}</small></span>
          <AppButton variant="bare" aria-label="取消引用" @click="reply=undefined">×</AppButton>
        </div>
        <div v-if="room.self.can_watch || muted" class="compose-tools">
          <AppButton v-if="room.self.can_watch" variant="bare" class="time-button" :aria-pressed="!!anchor" :disabled="!live || muted" @click="attach">
            <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5.2v3.2l2 1.2"/></svg><span>{{ anchor?'取消时间点':'附时间点' }}</span>
          </AppButton>
          <small v-if="muted" role="status">当前仅可旁听</small>
        </div>
        <div class="compose"><textarea v-model="draft" aria-label="讨论消息" placeholder="发送消息…" rows="1" @keydown.enter="enter"/><AppButton type="submit" :disabled="!live || muted || !draft.trim()">发送</AppButton></div>
        <small v-if="!live" class="connection-hint">连接恢复后可发送，草稿已保留</small>
      </form>
      <small v-else>房间已归档，讨论只读。</small>
      <p v-if="notice" role="status">{{ notice }}</p>
    </div>
  </section>
</template>

<style scoped>
.discussion { display:grid; grid-template-rows:auto minmax(0,1fr) auto; align-content:stretch; gap:8px; min-width:0; min-height:0; height:100%; font-size:14px; }
.discussion-top { display:grid; gap:8px; min-width:0; }
.discussion-toolbar { display:flex; align-items:center; justify-content:flex-start; gap:8px; flex:none; min-width:0; padding:7px 8px 7px 11px; border:1px solid var(--divider); border-radius:12px; background:color-mix(in srgb,var(--surface) 66%,transparent); }
.discussion-toolbar>span { display:flex; align-items:center; gap:7px; min-width:0; color:var(--text-muted); }
.discussion-toolbar svg { flex:none; width:17px; height:17px; fill:none; stroke:currentColor; stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; }
.discussion-toolbar small { font-size:12px; white-space:nowrap; }
.discussion-toolbar :deep(.trigger) { flex:none; width:118px; min-width:118px; }
.quote{max-width:100%;white-space:normal;overflow-wrap:anywhere;text-align:start;color:var(--text-muted)}
.chat-list { display:flex; flex-direction:column; gap:10px; min-height:0; padding:8px 4px; overflow:auto; overflow-anchor:none; }
article { display:flex; align-items:flex-start; gap:8px; align-self:flex-start; max-width:94%; min-width:0; }
.mine { align-self:flex-end; flex-direction:row-reverse; }
.post { display:flex; flex-direction:column; align-items:flex-start; gap:3px; min-width:0; }
.mine .post { align-items:flex-end; }
.initial { flex:none; width:28px; height:28px; display:grid; place-items:center; border-radius:50%; background:var(--avatar-peer-bg); color:var(--avatar-peer-text); font-size:12px; }
.mine .initial { background:var(--avatar-self-bg); color:var(--avatar-self-text); }
.byline { display:flex; align-items:baseline; gap:8px; font-size:12px; }
.byline strong { overflow-wrap:anywhere; }
.byline time { flex:none; font:10px/1.5 Consolas,monospace; color:var(--text-muted); }
.mine .byline { justify-content:flex-end; }
.mine .byline strong { color:var(--link); }
.mine .message-body { margin-inline-start:auto; border-radius:13px 3px 13px 13px; border-color:var(--allow-edge); background:var(--allow-bottom); color:var(--allow-text); }
.message-body { width:fit-content; max-width:100%; margin:0; padding:7px 11px; border:1px solid var(--divider); border-radius:3px 13px 13px; background:var(--surface); white-space:pre-wrap; overflow-wrap:anywhere; font-size:14px; line-height:1.7; }
.question-chip { display:inline-flex; align-items:center; gap:5px; width:fit-content; min-height:24px; padding:2px 7px; border:1px solid color-mix(in srgb,var(--caution-edge) 55%,var(--divider)); border-radius:999px; color:var(--caution-text); background:var(--caution-top); font:600 11px/1.4 inherit; }
.question-chip svg,.time-button svg { width:13px; height:13px; fill:none; stroke:currentColor; stroke-width:1.4; stroke-linecap:round; stroke-linejoin:round; }
.question-chip span { font-family:Consolas,monospace; }
.question-chip b { padding-left:5px; border-left:1px solid currentColor; font-weight:600; opacity:.82; }
.question-chip.answered { border-color:var(--allow-edge); color:var(--allow-text); background:var(--allow-top); }
.chat-actions { display:flex; flex-wrap:wrap; align-items:center; gap:5px; margin-top:2px; }
.mine .chat-actions { justify-content:flex-end; }
.chat-actions button { min-height:27px; padding:2px 8px; border:1px solid color-mix(in srgb,var(--divider) 84%,transparent); border-radius:8px; color:var(--text-muted); background:color-mix(in srgb,var(--surface) 66%,transparent); font-size:11px; }
.chat-actions button svg { width:13px; height:13px; fill:none; stroke:currentColor; stroke-width:1.45; stroke-linecap:round; stroke-linejoin:round; }
.chat-actions button:hover:enabled { border-color:var(--link); color:var(--link); background:var(--selection); }
.system,.empty,.older,.new-messages { align-self:center; margin-inline:auto; }
.system,.empty,small { color:var(--text-muted); font-size:12px; }
.system { display:block; text-align:center; }
.delivery { text-align:end; display:block; margin-top:2px; font-size:10px; }
.new-messages { display:flex; margin-block:4px; }
.composer-region { position:relative; z-index:2; display:grid; gap:6px; min-width:0; }
.composer-card { position:relative; z-index:2; display:grid; gap:7px; padding-top:9px; border-top:1px solid var(--divider); background:var(--page-bg); }
.reply-preview { display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:0; padding:7px 8px 7px 10px; border:1px solid var(--divider); border-radius:10px; background:var(--selection); }
.reply-preview>span { display:grid; min-width:0; gap:1px; }
.reply-preview b { color:var(--text); font-size:11px; }
.reply-preview small { overflow:hidden; font-size:11px; text-overflow:ellipsis; white-space:nowrap; }
.reply-preview button { flex:none; width:28px; min-height:28px; border-radius:7px; color:var(--text-muted); font-size:18px; line-height:1; }
.compose-tools { display:flex; align-items:center; justify-content:flex-start; gap:8px; min-height:24px; }
.time-button { display:inline-flex; align-items:center; gap:5px; min-height:25px; padding:2px 8px; border:1px solid var(--divider); border-radius:8px; color:var(--text-muted); font-size:11px; }
.time-button[aria-pressed=true] { border-color:var(--link); color:var(--link); background:var(--selection); }
.compose-tools small { font-size:11px; }
.compose { display:flex; gap:7px; align-items:end; }
textarea { min-width:0; flex:1; resize:none; field-sizing:content; max-height:6em; padding:8px 11px; border-radius:13px; border:1px solid var(--divider); background:var(--surface); color:var(--text); font:inherit; }
.compose > :deep(.app-button) { flex:none; min-width:58px; }
.connection-hint { font-size:11px; }
[role=alert] { color:var(--error); }
@media(pointer:coarse) { textarea { font-size:16px; } .delivery button,.chat-actions button,.time-button { min-height:44px; } }
@media(max-width:360px){.discussion-toolbar{padding-left:9px}.discussion-toolbar small{display:none}.discussion-toolbar :deep(.trigger){width:112px;min-width:112px}.compose{gap:5px}.compose>:deep(.app-button){min-width:54px;padding-inline:10px}}
</style>
