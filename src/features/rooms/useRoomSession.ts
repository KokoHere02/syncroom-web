import { onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAccountStore } from '../auth/account'
import { message, record } from '../media/api'
import { useRoomAnnotations } from './useRoomAnnotations'
import { usePeerPlayback } from './usePeerPlayback'
import { useRoomCall } from './useRoomCall'
import { useRoomScreen } from './useRoomScreen'
import { useRoomVideo } from './useRoomVideo'
import { useRoomVoice } from './useRoomVoice'
import { useRoomChat } from './useRoomChat'
import {
  commandAttempt,
  isAck,
  isScreenShareChangedEvent,
  isSnapshot,
  request,
  RoomError,
  type Ack,
  type Snapshot,
} from './api'

export function useRoomSession(id: string) {
  const account = useAccountStore()
  const router = useRouter()
  const snapshot = ref<Snapshot>()
  const call = useRoomCall(id,snapshot,()=>account.user?.id)
  const voice = useRoomVoice(id,snapshot,()=>account.user?.id,call)
  const video = useRoomVideo(snapshot,()=>account.user?.id,call)
  const screen = useRoomScreen(snapshot,()=>account.user?.id,call,(command, allowed) =>
    send(command.type,command,undefined,{waitForIdle:true,allowed}))
  const connection = ref('正在连接')
  const error = ref('')
  const managementSeq = ref(0)
  const shareRevision = ref(0)
  let chatOnlyThrough = 0
  const life = new AbortController()
  const attempt = commandAttempt()
  const clock = ref({ offset: 0, rtt: -1 })
  const samples: {offset: number; rtt: number}[] = []
  let lastPing = 0
  let lastFrameAt = 0
  let clockTimer: ReturnType<typeof setInterval> | undefined
  function ping() {
    if (socket?.readyState !== WebSocket.OPEN) return
    if (Date.now() - lastFrameAt > 30000) {
      const expired = socket
      disconnected(expired)
      expired.close()
      return
    }
    lastPing = performance.now()
    socket.send(JSON.stringify({type:'clock.ping',client_ms:lastPing}))
  }
  function wake() {
    if (document.hidden) return
    samples.length = 0
    ping()
  }
  function sample(frame: Record<string, unknown>) {
    if (frame.client_ms !== lastPing || typeof frame.received_ms !== 'number' || typeof frame.sent_ms !== 'number') return
    const received = performance.now()
    const rtt = Math.max(0, received - lastPing - (frame.sent_ms - frame.received_ms))
    samples.push({ rtt, offset: ((frame.received_ms - lastPing) + (frame.sent_ms - received)) / 2 })
    if (samples.length > 6) samples.shift()
    if (samples.length < 3) ping()
    clock.value = samples.reduce((best,s) => s.rtt < best.rtt ? s : best)
  }
  let socket: WebSocket | undefined
  const peer = usePeerPlayback(id, snapshot, connection, frame => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame))
  })
  const annotations = useRoomAnnotations(id,snapshot,connection,frame => {
    if (connection.value === '已连接' && socket?.readyState === WebSocket.OPEN && socket.bufferedAmount < 8192) socket.send(JSON.stringify(frame))
  })
  const chat = useRoomChat(id, command => {
    if (connection.value !== '已连接' || socket?.readyState !== WebSocket.OPEN) throw new Error('等待重连')
    socket.send(JSON.stringify(command))
  })
  let retry: ReturnType<typeof setTimeout>
  let terminal = false
  let expiryTimer: ReturnType<typeof setTimeout> | undefined
  let seenVersion = 0
  function terminate(reason: string) {
    terminal = true
    chat.close()
    clearTimeout(retry)
    clearTimeout(expiryTimer)
    snapshot.value = undefined
    connection.value = '已离开'
    error.value = reason
  }
  function acceptSnapshot(data: Snapshot) {
    if (seenVersion && data.self.membership_version !== seenVersion) {
      terminate('原成员身份已结束，请从我的房间重新进入')
      return false
    }
    seenVersion = data.self.membership_version
    if (!samples.length) clock.value = { offset:data.server_time_ms - performance.now(), rtt:-1 }
    // A chat-only interval has no effect on invitations or permission history.
    if (data.last_seq > chatOnlyThrough) managementSeq.value = data.last_seq
    chatOnlyThrough = data.last_seq
    snapshot.value = data
    void chat.sync(data.last_seq)
    clearTimeout(expiryTimer)
    const start = performance.now()
    function expire() {
      if (life.signal.aborted || terminal || snapshot.value?.last_seq !== data.last_seq) return
      const now = data.server_time_ms + performance.now() - start
      let next = Infinity
      for (const [key, grant] of Object.entries(data.self.grants)) {
        if (!grant.expires_at_ms) continue
        if (grant.expires_at_ms <= now) snapshot.value.self.capabilities[key] = false
        else next = Math.min(next, grant.expires_at_ms)
      }
      if (Number.isFinite(next)) expiryTimer = setTimeout(expire, Math.min(2147483647, Math.ceil(next-now)))
    }
    expire()
    return true
  }
  let delay = 600
  let pending: { id: string; resolve: (ack: Ack) => void; reject: (err: Error) => void } | undefined
  const pendingWaiters = new Set<() => void>()
  function schedule() {
    if (life.signal.aborted || terminal || snapshot.value?.status === 'ended') return
    connection.value = '正在重连'
    retry = setTimeout(connect,delay)
    delay = Math.min(10000, delay * 2)
  }
  function disconnected(ws:WebSocket) {
    if (ws !== socket) return
    clearInterval(clockTimer)
    samples.length = 0
    socket = undefined
    chat.disconnect()
    pending?.reject(new Error('连接中断，请重试以确认结果'))
    schedule()
  }
  async function connect() {
    try {
      const data = await request('/rooms/' + id + '/snapshot', life.signal)
      if (life.signal.aborted) return
      if (!isSnapshot(data) || data.id !== id) throw new Error('房间快照格式有误')
      if (!acceptSnapshot(data)) return
      shareRevision.value++
      error.value = ''
      if (data.status === 'ended') { connection.value = '已归档'; return }
      const url = new URL('/ws/rooms/' + id,location.href)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('last_seq',String(data.last_seq))
      const ws = new WebSocket(url)
      socket = ws
      samples.length = 0
      ws.onopen = () => {
        if (ws !== socket || life.signal.aborted) return
        lastFrameAt = Date.now()
        ping()
        clearInterval(clockTimer)
        clockTimer = setInterval(ping, 10000)
      }
      ws.onmessage = event => {
        if (ws !== socket || life.signal.aborted) return
        try {
          const frame: unknown = JSON.parse(event.data)
          if (!record(frame)) throw new Error()
          lastFrameAt = Date.now()
          if (typeof frame.type === 'string' && frame.type.startsWith('peer.')) { peer.receive(frame); return }
          if (frame.type === 'clock.pong') { sample(frame); return }
          if (frame.type === 'annotation.pointer' || frame.type === 'annotation.preview' || frame.type === 'annotation.cancel') { annotations.receive(frame); return }
          if (typeof frame.type === 'string' && (frame.type.startsWith('member.') || frame.type === 'room.owner.transfer')) annotations.previews.value = []
          if (chat.receipt(frame)) return
          if (frame.type === 'screen_share.changed') {
            if (!isScreenShareChangedEvent(frame)) throw new Error('屏幕共享事件格式有误')
            screen.acceptEvent(frame)
            return
          }
          annotations.event(frame)
          chat.event(frame)
          if(frame.type==='note.shares.changed')shareRevision.value++
          if (frame.type === 'chat.message' && frame.seq === chatOnlyThrough+1) chatOnlyThrough++
          if (frame.type === 'membership.ended' && typeof frame.message === 'string') {
            terminate(frame.message)
            ws.close()
          } else if (frame.type === 'snapshot' && isSnapshot(frame.snapshot) && frame.snapshot.id === id) {
            if (frame.snapshot.last_seq < (snapshot.value?.last_seq ?? 0)) return
            if (!acceptSnapshot(frame.snapshot)) { ws.close(); return }
            connection.value = frame.snapshot.status === 'active' ? '已连接' : '已归档'
            if (ws.readyState === WebSocket.OPEN && frame.snapshot.status === 'active') ws.send(JSON.stringify({type:'room.seen',last_seq:snapshot.value?.last_seq ?? 0}))
            delay = 600
          } else if (pending && frame.command_id === pending.id) {
            if (isAck(frame)) { attempt.clear(); pending.resolve(frame) }
            else if (frame.type === 'error' && typeof frame.message === 'string') {
              if (frame.code !== 'ROOM_UNAVAILABLE') attempt.clear()
              pending.reject(new RoomError(frame.message, frame.code === 'ROOM_UNAVAILABLE' ? 503 : 409, typeof frame.code === 'string' ? frame.code : undefined))
            }
          }
        } catch { ws.close() }
      }
      ws.onclose = () => disconnected(ws)
    } catch (cause) {
      if (life.signal.aborted) return
      error.value = message(cause)
      if (cause instanceof RoomError && cause.status === 401) {
        snapshot.value = undefined
        await account.restore().catch(() => undefined)
        if (!life.signal.aborted && !account.user) await router.replace({ name:'login', query:{ redirect:'/rooms/'+id } })
        return
      }
      if (cause instanceof RoomError && cause.status < 500) { snapshot.value = undefined; connection.value = '无法连接' }
      else schedule()
    }
  }
  function waitForPending() {
    return new Promise<void>(resolve => pendingWaiters.add(resolve))
  }
  async function send(
    type: string,
    payload: object = {},
    commandId?: string,
    options?: { waitForIdle?: boolean; allowed?: () => boolean },
  ) {
    if (options?.waitForIdle) {
      while (pending) {
        if (options.allowed && !options.allowed()) throw new DOMException('屏幕共享操作已取消','AbortError')
        if (socket?.readyState !== WebSocket.OPEN) throw new Error('请等待房间重新连接')
        await waitForPending()
      }
      if (options.allowed && !options.allowed()) throw new DOMException('屏幕共享操作已取消','AbortError')
    }
    if (pending || socket?.readyState !== WebSocket.OPEN) throw new Error('请等待房间重新连接')
    const ws = socket
    const command = commandId ? {...payload,type,command_id:commandId} : attempt.prepare(id,{...payload,type})
    if (new TextEncoder().encode(JSON.stringify(command)).length > 8192) throw new Error('这一笔过长，请分笔绘制')
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await new Promise<Ack>((resolve,reject) => {
        pending = {id: command.command_id, resolve, reject}
        timer = setTimeout(() => reject(new Error('确认超时，可重试同一操作')), type === 'room.media.select' ? 120000 : 10000)
        ws.send(JSON.stringify(command))
      })
    } catch (cause) {
      if ((type.startsWith('annotation.') || type.startsWith('playback.') || type.startsWith('screen_share.') || ['room.media.change','room.media.select','room.end','member.leave','room.owner.transfer','member.chat.mute','member.chat.unmute','member.capability.grant','member.capability.revoke','capability.request.create','capability.request.cancel','capability.request.decide','chat.question.set_status'].includes(type)) && !life.signal.aborted
        && !(cause instanceof RoomError && cause.status < 500)) {
        try {
          const receipt = await request('/rooms/' + id + '/commands/' + command.command_id, life.signal)
          if (isAck(receipt) && receipt.room_id === id && receipt.command_id === command.command_id) { attempt.clear(); return receipt }
        } catch { /* The original error describes the submitted action. */ }
      }
      if (type.startsWith('playback.')) attempt.clear()
      throw cause
    } finally {
      clearTimeout(timer)
      pending = undefined
      for (const wake of pendingWaiters) wake()
      pendingWaiters.clear()
    }
  }
  // Keep the latest unsent seek within each consecutive group of drags.
  type Intent = { kind: string; payload: object; ws: WebSocket; epoch: number; resolve: (seq?: number) => void; reject: (cause: unknown) => void }
  const queue: Intent[] = []
  let draining = false
  async function drain() {
    if (draining) return
    draining = true
    try {
      while (queue.length) {
        const intent = queue.shift()!
        if (intent.ws !== socket || socket.readyState !== WebSocket.OPEN || snapshot.value?.media_epoch !== intent.epoch) {
          intent.reject(new Error('房间状态已变化，请重新操作'))
          continue
        }
        try { const ack = await send(intent.kind,intent.payload); intent.resolve(ack.seq) }
        catch (cause) { intent.reject(cause) }
      }
    } finally { draining = false }
  }
  function control(kind: string, payload: object = {}) {
    const room = snapshot.value
    if (!room?.playback || !socket || connection.value !== '已连接') return Promise.reject(new Error('请等待房间同步'))
    const ws = socket
    const epoch = room.playback.media_epoch
    return new Promise<number | undefined>((resolve,reject) => {
      const last = queue[queue.length-1]
      if (kind === 'playback.seek' && last?.kind === kind && last.epoch === epoch && last.ws === ws) queue.pop()?.resolve()
      queue.push({ws, epoch, kind, payload:{...payload, playback_resource_id:room.playback_resource_id, media_epoch:epoch}, resolve,reject})
      void drain()
    })
  }
  onMounted(() => { document.addEventListener('visibilitychange',wake); void connect() })
  onUnmounted(() => {
    document.removeEventListener('visibilitychange',wake)
    clearInterval(clockTimer)
    chat.close()
    life.abort()
    clearTimeout(expiryTimer)
    clearTimeout(retry)
    pending?.reject(new Error('已离开房间'))
    socket?.close()
    socket = undefined
  })
  return {snapshot,connection,error,call,voice,video,screen,peer,send,control,clock,chat,managementSeq,shareRevision,annotations}
}
