import { onMounted, onUnmounted, ref } from 'vue'
import { message, record } from '../media/api'
import { commandAttempt, isAck, isSnapshot, request, RoomError, type Ack, type Snapshot } from './api'

export function useRoomSession(id: string) {
  const snapshot = ref<Snapshot>()
  const connection = ref('正在连接')
  const error = ref('')
  const life = new AbortController()
  const attempt = commandAttempt()
  let socket: WebSocket | undefined
  let retry: ReturnType<typeof setTimeout>
  let delay = 600
  let pending: { id: string; resolve: (ack: Ack) => void; reject: (err: Error) => void } | undefined
  function schedule() {
    if (life.signal.aborted || snapshot.value?.status === 'ended') return
    connection.value = '正在重连'
    retry = setTimeout(connect,delay)
    delay = Math.min(10000, delay * 2)
  }
  async function connect() {
    try {
      const data = await request('/rooms/' + id + '/snapshot', life.signal)
      if (life.signal.aborted) return
      if (!isSnapshot(data) || data.id !== id) throw new Error('房间快照格式有误')
      snapshot.value = data
      error.value = ''
      if (data.status === 'ended') { connection.value = '已归档'; return }
      const url = new URL('/ws/rooms/' + id,location.href)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('last_seq',String(data.last_seq))
      const ws = new WebSocket(url)
      socket = ws
      ws.onmessage = event => {
        if (ws !== socket || life.signal.aborted) return
        try {
          const frame: unknown = JSON.parse(event.data)
          if (!record(frame)) throw new Error()
          if (frame.type === 'snapshot' && isSnapshot(frame.snapshot) && frame.snapshot.id === id) {
            if (frame.snapshot.last_seq >= (snapshot.value?.last_seq ?? 0)) snapshot.value = frame.snapshot
            connection.value = frame.snapshot.status === 'active' ? '已连接' : '已归档'
            if (ws.readyState === WebSocket.OPEN && frame.snapshot.status === 'active') ws.send(JSON.stringify({type:'room.seen',last_seq:snapshot.value?.last_seq ?? 0}))
            delay = 600
          } else if (pending && frame.command_id === pending.id) {
            if (isAck(frame)) { attempt.clear(); pending.resolve(frame) }
            else if (frame.type === 'error' && typeof frame.message === 'string') {
              if (frame.code !== 'ROOM_UNAVAILABLE') attempt.clear()
              pending.reject(new Error(frame.message))
            }
          }
        } catch { ws.close() }
      }
      ws.onclose = () => {
        if (ws !== socket) return
        socket = undefined
        pending?.reject(new Error('连接中断，请重试以确认结果'))
        schedule()
      }
    } catch (cause) {
      if (life.signal.aborted) return
      error.value = message(cause)
      if (cause instanceof RoomError && cause.status < 500) { snapshot.value = undefined; connection.value = '无法连接' }
      else schedule()
    }
  }
  async function send(type: string, payload: object = {}) {
    if (pending || socket?.readyState !== WebSocket.OPEN) throw new Error('请等待房间重新连接')
    const ws = socket
    const command = attempt.prepare(id,{...payload,type})
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await new Promise<Ack>((resolve,reject) => {
        pending = {id: command.command_id, resolve, reject}
        timer = setTimeout(() => reject(new Error('确认超时，可重试同一操作')),10000)
        ws.send(JSON.stringify(command))
      })
    } finally { clearTimeout(timer); pending = undefined }
  }
  onMounted(connect)
  onUnmounted(() => {
    life.abort()
    clearTimeout(retry)
    pending?.reject(new Error('已离开房间'))
    socket?.close()
    socket = undefined
  })
  return {snapshot,connection,error,send}
}
