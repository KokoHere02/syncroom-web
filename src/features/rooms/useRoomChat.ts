import { computed, ref } from 'vue'
import { message, record } from '../media/api'
import { commandAttempt, request } from './api'

export interface ChatAnchor {
  media_epoch: number
  media_version_id: string
  position_ms: number
}
export interface ChatItem {
  seq: number
  kind: 'text' | 'question' | 'system'
  body: string
  created_at_ms: number
  actor_id?: string
  nickname?: string
  command_id?: string
  media_epoch?: number
  media_version_id?: string
  position_ms?: number
}
export interface Outgoing extends ChatItem {
  command_id: string
  status: '发送中' | '待确认' | '失败'
  reason: string
  retryable: boolean
}

function isItem(v: unknown): v is ChatItem {
  if (!record(v) || !Number.isSafeInteger(v.seq) || !Number.isSafeInteger(v.created_at_ms) || typeof v.body !== 'string') return false
  if (v.kind === 'system') return true
  if (typeof v.command_id !== 'string' || typeof v.actor_id !== 'string' || typeof v.nickname !== 'string') return false
  return v.kind === 'text' || (v.kind === 'question' && typeof v.media_version_id === 'string' && Number.isSafeInteger(v.media_epoch) && Number.isSafeInteger(v.position_ms))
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
    saved.value.set(item.seq,item)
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
      do {
        const query = ready.value ? '?after_seq=' + through : ''
        const page = parsePage(await request('/rooms/' + id + '/messages' + query, life.signal))
        if (life.signal.aborted) return
        if (!ready.value) {
          oldest = page.items[0]?.seq ?? 0
          hasOlder.value = page.more
        }
        page.items.forEach(merge)
        ready.value = true
        through = Math.max(through,page.through)
      } while (through < requested)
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
      transmit({type:'chat.send',command_id:key,body:item.body,media_version_id:item.media_version_id,media_epoch:item.media_epoch,position_ms:item.position_ms})
      timers.set(key,setTimeout(() => uncertain(item),10000))
    } catch { uncertain(item) }
  }
  function send(body: string, actor: string, nickname: string, anchor?: ChatAnchor) {
    const key = commandAttempt().prepare(id,{}).command_id
    outgoing.value.set(key,{seq:0,kind:anchor?'question':'text',body,actor_id:actor,nickname,command_id:key,created_at_ms:Date.now(),status:'发送中',reason:'',retryable:true,...anchor})
    deliver(key)
  }
  function disconnect() { for (const item of outgoing.value.values()) if (item.status === '发送中') uncertain(item) }
  function close() {
    life.abort()
    disconnect()
    outgoing.value.clear()
    saved.value.clear()
  }
  return {items,pending,ready,fetching,hasOlder,loadingOlder,error,olderError,older,sync,event,receipt,send,deliver,disconnect,close}
}
export type RoomChat = ReturnType<typeof useRoomChat>
