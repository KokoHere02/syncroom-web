import { onUnmounted, ref, shallowRef, watch, type Ref } from 'vue'
import { message, record } from '../media/api'
import type { Snapshot } from './api'
import { inspectPeerFile, type PeerSelection, peerSupported, takePeerFile } from './peerFile'
import { receiveFile, serveFile } from './peerRange'

interface Link {
  pc: RTCPeerConnection
  life: AbortController
  attempt: string
  user: string
  membership: number
  opened: boolean
  relayBytes: number
  readingStats: boolean
  timeout: number
}

function iceServers(v: unknown): RTCIceServer[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((s: unknown) => {
    if (!record(s) || typeof s.urls !== 'string' || !/^(stun|turn|turns):/.test(s.urls)) return []
    return [{ urls: s.urls, username: typeof s.username === 'string' ? s.username : undefined,
      credential: typeof s.credential === 'string' ? s.credential : undefined }]
  })
}

// Send the full description, including gathered ICE candidates, in one targeted signal.
async function describe(pc: RTCPeerConnection, type: 'offer' | 'answer', signal: AbortSignal) {
  const desc = type === 'offer' ? await pc.createOffer() : await pc.createAnswer()
  await pc.setLocalDescription(desc)
  signal.throwIfAborted()
  if (pc.iceGatheringState !== 'complete') {
    await new Promise<void>(resolve => {
      const done = () => { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', changed); signal.removeEventListener('abort', done); resolve() }
      const changed = () => { if (pc.iceGatheringState === 'complete') done() }
      const timer = window.setTimeout(done, 5500)
      pc.addEventListener('icegatheringstatechange', changed)
      signal.addEventListener('abort', done, { once: true })
      changed()
    })
  }
  signal.throwIfAborted()
  return pc.localDescription?.sdp
}

export function usePeerPlayback(roomId: string, room: Ref<Snapshot | undefined>, connection: Ref<string>, send: (v: object) => void) {
  const url = ref('')
  const status = ref('')
  const viewers = ref(0)
  const relayBytes = ref(0)
  const checking = ref(false)
  const file = shallowRef(takePeerFile(roomId))
  const links = new Map<string, Link>()
  let epoch = 0
  let isOwner = false
  let isProvider = false
  let attempt = ''
  let requestedAt = 0
  let interval: number | undefined
  let selection: AbortController | undefined
  let boundResource: string | undefined
  let nextSource: { selection: PeerSelection; epoch: number } | undefined
  function prepare(selection: PeerSelection, epoch: number) { nextSource = { selection, epoch } }

  function emit(type: string, extra: object = {}) { send({ type, media_epoch: epoch, ...extra }) }
  function drop(id: string) {
    const link = links.get(id)
    if (!link) return
    links.delete(id)
    clearTimeout(link.timeout)
    link.life.abort()
    link.pc.close()
    if (isProvider) viewers.value = [...links.values()].filter(v => v.opened).length
    else { url.value = ''; attempt = ''; status.value = '连接已断开，正在重连…' }
  }
  function reset() {
    clearInterval(interval)
    for (const id of links.keys()) drop(id)
    if (url.value.startsWith('blob:')) URL.revokeObjectURL(url.value)
    isProvider = false
    viewers.value = 0
    relayBytes.value = 0
    epoch = 0
    attempt = ''
    url.value = ''
  }
  async function measureRelay(link: Link) {
    if (!link.opened || link.readingStats) return
    link.readingStats = true
    try {
      const report = await link.pc.getStats()
      if (link.life.signal.aborted) return
      let total = 0
      report.forEach((pair: unknown) => {
        if (!record(pair) || pair.type !== 'candidate-pair' || typeof pair.bytesSent !== 'number') return
        const local: unknown = typeof pair.localCandidateId === 'string' && report.get(pair.localCandidateId)
        const remote: unknown = typeof pair.remoteCandidateId === 'string' && report.get(pair.remoteCandidateId)
        if ((record(local) && local.candidateType === 'relay') || (record(remote) && remote.candidateType === 'relay')) total += pair.bytesSent
      })
      relayBytes.value += Math.max(0, total - link.relayBytes)
      link.relayBytes = Math.max(total, link.relayBytes)
    } catch { /* Counters can disappear as the connection closes. */ }
    finally { link.readingStats = false }
  }
  function tick() {
    if (!epoch) return
    if (isOwner && file.value) {
      if (!isProvider) emit('peer.ready')
      else for (const link of links.values()) void measureRelay(link)
    } else if (!links.size) {
      if (!attempt || Date.now() - requestedAt > 20000) {
        attempt = crypto.randomUUID()
        requestedAt = Date.now()
      }
      emit('peer.join', { attempt })
    }
  }
  function restart() {
    reset()
    const s = room.value
    if (!s) return
    if (boundResource && boundResource !== s.playback_resource_id) file.value = undefined
    if (nextSource && s.media_epoch && s.media_epoch >= nextSource.epoch) {
      if (s.peer_source?.sha256 === nextSource.selection.metadata.sha256 && s.media_epoch === nextSource.epoch && s.self.role === 'owner') file.value = nextSource.selection.file
      nextSource = undefined
    }
    if (!s.peer_source || !s.self.can_watch || s.status !== 'active') { file.value = undefined; return }
    boundResource = s.playback_resource_id
    if (connection.value !== '已连接') { status.value = '正在连接房间…'; return }
    if (!peerSupported()) { status.value = '当前浏览器无法直连，请使用支持 WebRTC 的 HTTPS 页面'; return }
    epoch = s.media_epoch ?? 0
    isOwner = s.self.role === 'owner'
    if (!isOwner) file.value = undefined
    status.value = isOwner && file.value ? '正在开始供片…' : '等待连接供片设备…'
    tick()
    interval = window.setInterval(tick, 2000)
  }

  // Read the shallow file ref through a getter so unchanged heartbeat snapshots don't force a restart.
  watch([() => room.value?.peer_source && room.value.playback_resource_id, () => room.value?.media_epoch,
    () => room.value?.self.role, () => room.value?.self.can_watch, () => room.value?.status, connection, () => file.value], restart)
  watch(() => room.value?.members, members => {
    if (!members || !isProvider) return
    for (const [id, link] of links) {
      if (!members.some(m => m.user_id === link.user && m.membership_version === link.membership)) drop(id)
    }
  })

  async function restore(selected?: File) {
    const s = room.value
    if (!selected || !s?.peer_source || s.self.role !== 'owner') return
    selection?.abort()
    const job = new AbortController()
    selection = job
    checking.value = true
    try {
      const metadata = await inspectPeerFile(selected, job.signal, percent => { status.value = '正在核对原文件 ' + percent + '%' })
      if (room.value?.playback_resource_id !== s.playback_resource_id || room.value?.self.role !== 'owner') return
      if (metadata.sha256 !== s.peer_source.sha256) throw new Error('文件内容不同，请选择建房时使用的原文件')
      file.value = selected
    } catch (err) { if (!job.signal.aborted) status.value = message(err) }
    finally { if (selection === job) checking.value = false }
  }

  async function negotiate(frame: Record<string, unknown>, id: string, token: string) {
    const host = frame.type === 'peer.join'
    if (host ? !isProvider || !file.value : isProvider || token !== attempt || typeof frame.sdp !== 'string') return
    if (typeof frame.user_id !== 'string' || typeof frame.membership_version !== 'number') return
    if (host && !room.value?.members.some(m => m.user_id === frame.user_id && m.membership_version === frame.membership_version)) return
    if (links.get(id)?.attempt === token) return
    if (!host && links.size) return
    drop(id)
    const pc = new RTCPeerConnection({ iceServers: iceServers(frame.ice_servers) })
    const link: Link = { pc, attempt: token, life: new AbortController(), opened: false, relayBytes: 0, readingStats: false,
      user: frame.user_id, membership: frame.membership_version, timeout: window.setTimeout(() => failed(), 25000) }
    links.set(id, link)
    const signal = link.life.signal
    function failed() {
      if (links.get(id) !== link) return
      emit('peer.leave', { to: id, attempt: token })
      drop(id)
      if (!host) status.value = '直连失败，正在重试。也可以请房主在片库选片。'
    }
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') failed() }
    const attach = (channel: RTCDataChannel) => {
      channel.onclose = failed
      channel.onerror = failed
      channel.onopen = async () => {
        if (signal.aborted) return
        clearTimeout(link.timeout)
        link.opened = true
        if (host && file.value) {
          serveFile(channel, file.value)
          viewers.value = [...links.values()].filter(v => v.opened).length
        } else {
          try {
            const size = room.value?.peer_source?.size_bytes
            if (!size) throw new Error()
            const source = await receiveFile(channel, size, signal)
            if (!signal.aborted) { url.value = source; status.value = '已连接供片设备' }
          } catch { failed() }
        }
      }
    }
    try {
      if (host) attach(pc.createDataChannel('media'))
      else {
        pc.ondatachannel = e => attach(e.channel)
        await pc.setRemoteDescription({ type: 'offer', sdp: String(frame.sdp) })
      }
      const sdp = await describe(pc, host ? 'offer' : 'answer', signal)
      if (sdp) emit(host ? 'peer.offer' : 'peer.answer', { to: id, sdp, attempt: token })
    } catch { failed() }
  }

  function receive(frame: Record<string, unknown>) {
    if (!epoch || frame.media_epoch !== epoch) return
    if (frame.type === 'peer.occupied' && isOwner && !isProvider) { file.value = undefined; return }
    if (frame.type === 'peer.ready' && isOwner && file.value && !isProvider) {
      isProvider = true
      url.value = URL.createObjectURL(file.value)
      status.value = '本机正在供片'
      return
    }
    const id = frame.from
    if (typeof id !== 'string') return
    const link = links.get(id)
    if (frame.type === 'peer.gone' || (frame.type === 'peer.leave' && link?.attempt === frame.attempt)) { drop(id); return }
    if (typeof frame.attempt !== 'string') return
    if (frame.type === 'peer.join' || frame.type === 'peer.offer') {
      void negotiate(frame, id, frame.attempt).catch(() => { drop(id) })
    } else if (frame.type === 'peer.answer' && isProvider && link?.attempt === frame.attempt && typeof frame.sdp === 'string') {
      void link.pc.setRemoteDescription({ type: 'answer', sdp: frame.sdp }).catch(() => { if (links.get(id) === link) drop(id) })
    }
  }
  onUnmounted(() => { selection?.abort(); reset(); file.value = undefined })
  return { prepare, url, status, viewers, relayBytes, checking, file, restore, receive, retry: restart }
}
