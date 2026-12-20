import { computed, ref } from 'vue'
import { message, record } from '../media/api'
import { commandAttempt, request } from './api'

export interface ChatAnchor {
  media_epoch: number
  playback_resource_id: string
  position_ms: number
}
export interface ChatItem {
  quote?:{seq:number;body:string;actor_id:string;nickname:string}
  question_status?:string
  revision?:number
  seq: number
  kind: 'text' | 'question' | 'system'
  body: string
  created_at_ms: number
  actor_id?: string
  nickname?: string
  command_id?: string
  media_epoch?: number
  playback_resource_id?: string
  position_ms?: number
}
export interface Outgoing extends ChatItem {
  command_id: string
  reply_to_seq?:number
  status: '发送中' | '待确认' | '失败'
  reason: string
  retryable: boolean
}

function isItem(v: unknown): v is ChatItem {
  if (!record(v) || !Number.isSafeInteger(v.seq) || !Number.isSafeInteger(v.created_at_ms) || typeof v.body !== 'string') return false
  if (v.quote!==undefined && (!record(v.quote) || !Number.isSafeInteger(v.quote.seq) || typeof v.quote.body!=='string' || typeof v.quote.nickname!=='string' || typeof v.quote.actor_id!=='string'))return false
  if (v.question_status!==undefined && v.question_status!=='open' && v.question_status!=='answered')return false
  if (v.revision!==undefined && !Number.isSafeInteger(v.revision))return false
  if (v.kind === 'system') return true
  if (typeof v.command_id !== 'string' || typeof v.actor_id !== 'string' || typeof v.nickname !== 'string') return false
  return v.kind === 'text' || (v.kind === 'question' && typeof v.playback_resource_id === 'string' && Number.isSafeInteger(v.media_epoch) && Number.isSafeInteger(v.position_ms))
}
function parsePage(data: unknown) {
  if (!record(data) || !Array.isArray(data.items) || !data.items.every(isItem) || typeof data.more !== 'boolean'
    || typeof data.through_seq !== 'number' || !Number.isSafeInteger(data.through_seq)) throw new Error('讨论记录格式有误')
  return { items:data.items, more:data.more, through:data.through_seq }
}

export function useRoomChat(id: string, transmit: (command: object) => void) {
  const saved = ref(new Map<number, ChatItem>())
  const outgoing = ref(new Map<string, Outgoing>())
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const life = new AbortController()
  const error = ref('')
  const olderError = ref('')
  const ready = ref(false)
  const questionChanges = ref(0)
  const fetching = ref(false)
  const loadingOlder = ref(false)
  const hasOlder = ref(false)
  let through = 0
  let requested = 0
  let oldest = 0
  const items = computed(() => [...saved.value.values()].sort((a,b) => a.seq-b.seq))
  const pending = computed(() => [...outgoing.value.values()])

  function clearTimer(key: string) { clearTimeout(timers.get(key)); timers.delete(key) }
  function merge(item: ChatItem) {
    const old=saved.value.get(item.seq)
    if ((old?.revision ?? 0) <= (item.revision ?? 0)) {
      saved.value.set(item.seq, item)
      if (item.kind === 'question' && (!old || old.revision !== item.revision)) questionChanges.value++
    }
    const key = item.command_id
    if (key && outgoing.value.get(key)?.actor_id === item.actor_id) {
      clearTimer(key)
      outgoing.value.delete(key)
    }
  }
  async function sync(seq: number) {
    requested = Math.max(requested,seq)
    if (life.signal.aborted || fetching.value || (ready.value && through >= requested)) return
    fetching.value = true
    error.value = ''
    try {
      // A missing interval can contain a status change to an already loaded question.
      if (ready.value && through < requested) questionChanges.value++
      let cursor=through
      if(ready.value && through<requested && items.value.some(m=>m.kind==='question'))cursor=Math.max(0,(items.value[0]?.seq??1)-1)
      do {
        const query = ready.value ? '?after_seq=' + cursor : ''
        const page = parsePage(await request('/rooms/' + id + '/messages' + query, life.signal))
        if (life.signal.aborted) return
        if (!ready.value) {
          oldest = page.items[0]?.seq ?? 0
          hasOlder.value = page.more
        }
        page.items.forEach(merge)
        ready.value = true
        cursor=page.through
        through = Math.max(through,page.through)
      } while (cursor < requested)
    } catch (cause) { if (!life.signal.aborted) error.value = message(cause) }
    finally { fetching.value = false }
  }
  async function older() {
    if (!hasOlder.value || loadingOlder.value) return
    loadingOlder.value = true
    olderError.value = ''
    try {
      const page = parsePage(await request('/rooms/' + id + '/messages?before_seq=' + oldest, life.signal))
      if (life.signal.aborted) return
      page.items.forEach(merge)
      oldest = page.items[0]?.seq ?? oldest
      hasOlder.value = page.more
    } catch (cause) { if (!life.signal.aborted) olderError.value = message(cause) }
    finally { loadingOlder.value = false }
  }
  function event(frame: Record<string,unknown>) {
    if (typeof frame.seq !== 'number' || !Number.isSafeInteger(frame.seq) || frame.type === 'ack') return
    if(frame.type==='chat.question.changed' && record(frame.payload)){
      const p=frame.payload
      const m=typeof p.seq==='number'?saved.value.get(p.seq):undefined
      if (!m) questionChanges.value++
      if(m && (p.status==='open' || p.status==='answered') && typeof p.revision==='number')merge({...m,question_status:p.status,revision:p.revision})
    }
    if (frame.message !== undefined) {
      if (!isItem(frame.message) || frame.seq !== frame.message.seq) throw new Error('消息格式有误')
      merge(frame.message)
    }
    // Playback and membership events share this sequence with chat.
    if (ready.value && frame.seq === through+1) through = frame.seq
  }
  function receipt(frame: Record<string,unknown>) {
    if (typeof frame.command_id !== 'string') return false
    const item = outgoing.value.get(frame.command_id)
    if (!item) return false
    if (frame.type === 'ack' && frame.room_id === id && isItem(frame.message) && frame.message.command_id === item.command_id && frame.seq === frame.message.seq) {
      merge(frame.message)
    } else if (frame.type === 'error' && typeof frame.message === 'string') {
      clearTimer(item.command_id)
      item.reason = frame.message
      item.status = frame.code === 'ROOM_UNAVAILABLE' ? '待确认' : '失败'
      item.retryable = item.status === '待确认' || frame.code === 'CHAT_RATE_LIMIT'
    }
    return true
  }
  function uncertain(item: Outgoing) {
    clearTimer(item.command_id)
    item.status = '待确认'
    item.reason = '连接中断或确认超时'
    item.retryable = true
  }
  function deliver(key: string) {
    const item = outgoing.value.get(key)
    if (!item || timers.has(key)) return
    item.status = '发送中'
    item.reason = ''
    try {
      transmit({type:'chat.send',command_id:key,body:item.body,reply_to_seq:item.reply_to_seq,playback_resource_id:item.playback_resource_id,media_epoch:item.media_epoch,position_ms:item.position_ms})
      timers.set(key,setTimeout(() => uncertain(item),10000))
    } catch { uncertain(item) }
  }
  function send(body: string, actor: string, nickname: string, anchor?: ChatAnchor, reply?:ChatItem) {
    const key = commandAttempt().prepare(id,{}).command_id
    outgoing.value.set(key,{seq:0,kind:anchor?'question':'text',body,actor_id:actor,nickname,command_id:key,created_at_ms:Date.now(),status:'发送中',reason:'',retryable:true,reply_to_seq:reply?.seq,...anchor})
    deliver(key)
  }
  async function context(seq:number){
    if(saved.value.has(seq))return
    const page=parsePage(await request('/rooms/'+id+'/messages?around_seq='+seq,life.signal))
    if(!page.items.some(m=>m.seq===seq))throw new Error('原消息不可用')
    page.items.forEach(merge)
  }
  async function questions(state:string,before:number,signal:AbortSignal){
    const params=new URLSearchParams({questions:state})
    if(before)params.set('before_seq',String(before))
    return parsePage(await request('/rooms/'+id+'/messages?'+params,signal))
  }
  function disconnect() { for (const item of outgoing.value.values()) if (item.status === '发送中') uncertain(item) }
  function close() {
    life.abort()
    disconnect()
    outgoing.value.clear()
    saved.value.clear()
  }
  return {items,pending,ready,questionChanges,fetching,hasOlder,loadingOlder,error,olderError,older,context,questions,sync,event,receipt,send,deliver,disconnect,close}
}
export type RoomChat = ReturnType<typeof useRoomChat>
