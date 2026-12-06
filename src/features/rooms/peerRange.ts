import { record } from '../media/api'

const windowBytes = 256 * 1024
const packetBytes = 16 * 1024 - 4
function parse(data: unknown) {
  if (typeof data !== 'string' || data.length > 160) return
  try { const v: unknown = JSON.parse(data); if (record(v)) return v } catch { /* Invalid request. */ }
}
function integer(v: unknown): v is number { return typeof v === 'number' && Number.isSafeInteger(v) }

// Bounded per viewer. Backpressure on one channel cannot block another viewer.
export function serveFile(channel: RTCDataChannel, file: File) {
  const jobs = new Map<number, { start: number; end: number }>()
  let draining = false
  async function drain() {
    if (draining) return
    draining = true
    try {
      while (channel.readyState === 'open' && channel.bufferedAmount < windowBytes && jobs.size) {
        const [id, job] = jobs.entries().next().value!
        const end = Math.min(job.end, job.start + packetBytes)
        const bytes = await file.slice(job.start, end).arrayBuffer()
        if (jobs.get(id) !== job || channel.readyState !== 'open') continue
        const packet = new Uint8Array(4 + bytes.byteLength)
        new DataView(packet.buffer).setUint32(0, id)
        packet.set(new Uint8Array(bytes), 4)
        channel.send(packet)
        job.start = end
        if (end === job.end) jobs.delete(id)
      }
    } catch { channel.close() }
    finally { draining = false }
  }
  channel.bufferedAmountLowThreshold = windowBytes / 2
  channel.onbufferedamountlow = () => void drain()
  channel.onmessage = ({ data }) => {
    const v = parse(data)
    if (!v || !integer(v.id) || v.id < 1 || v.id > 0xffffffff) { channel.close(); return }
    if (v.cancel === true) { jobs.delete(v.id); return }
    if (!integer(v.start) || !integer(v.length) || v.start < 0 || v.length < 1 ||
      v.length > windowBytes || v.start + v.length > file.size || jobs.size >= 32 || jobs.has(v.id)) { channel.close(); return }
    jobs.set(v.id, { start: v.start, end: v.start + v.length })
    void drain()
  }
}

async function workerClientId(signal: AbortSignal) {
  await navigator.serviceWorker.register('/peer-media-sw.js', { scope: '/' })
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)])
  if (!navigator.serviceWorker.controller) {
    await new Promise<void>((resolve, reject) => {
      deadline.throwIfAborted()
      const ready = () => { if (navigator.serviceWorker.controller) { cleanup(); resolve() } }
      const abort = () => { cleanup(); reject(new Error('无法启用本地媒体读取，请重试')) }
      function cleanup() {
        navigator.serviceWorker.removeEventListener('controllerchange', ready)
        deadline.removeEventListener('abort', abort)
      }
      navigator.serviceWorker.addEventListener('controllerchange', ready)
      deadline.addEventListener('abort', abort, { once: true })
      ready()
    })
  }
  return new Promise<string>((resolve, reject) => {
    deadline.throwIfAborted()
    const { port1, port2 } = new MessageChannel()
    const abort = () => { port1.close(); reject(new Error('媒体会话未就绪')) }
    deadline.addEventListener('abort', abort, { once: true })
    port1.onmessage = ({ data }) => {
      port1.close()
      deadline.removeEventListener('abort', abort)
      if (typeof data === 'string' && data) resolve(data)
      else reject(new Error('媒体会话无效'))
    }
    navigator.serviceWorker.controller?.postMessage('peer.client', [port2])
  })
}

export async function receiveFile(channel: RTCDataChannel, size: number, signal: AbortSignal) {
  const client = await workerClientId(signal)
  signal.throwIfAborted()
  const token = crypto.randomUUID()
  let next = 0
  const ports = new Set<MessagePort>()
  const pending = new Map<number, { bytes: Uint8Array<ArrayBuffer>; used: number; port: MessagePort }>()
  navigator.serviceWorker.addEventListener('message', event => {
    const v: unknown = event.data
    const port = event.ports[0]
    if (!record(v) || v.type !== 'peer.range' || !port || v.token !== token) return
    if (ports.size >= 32) { port.postMessage(null); port.close(); return }
    ports.add(port)
    let id = 0
    port.onmessage = ({ data }) => {
      if (data?.cancel || channel.readyState !== 'open') {
        if (pending.delete(id) && channel.readyState === 'open') channel.send(JSON.stringify({ id, cancel: true }))
        port.close()
        ports.delete(port)
        return
      }
      const { start, length } = data
      if (!integer(start) || !integer(length) || length < 1 || length > windowBytes ||
          start < 0 || start + length > size || pending.has(id) || pending.size >= 32) {
        port.postMessage(null)
        return
      }
      next = next % 0xffffffff + 1
      id = next
      pending.set(id, { bytes: new Uint8Array(length), used: 0, port })
      try { channel.send(JSON.stringify({ id, start, length })) }
      catch { pending.delete(id); port.postMessage(null) }
    }
  }, { signal })
  channel.binaryType = 'arraybuffer'
  channel.onmessage = ({ data }) => {
    if (!(data instanceof ArrayBuffer) || data.byteLength <= 4 || data.byteLength > packetBytes + 4) { channel.close(); return }
    const id = new DataView(data).getUint32(0)
    const job = pending.get(id)
    if (!job) return
    const bytes = new Uint8Array(data, 4)
    if (job.used + bytes.length > job.bytes.length) { channel.close(); return }
    job.bytes.set(bytes, job.used)
    job.used += bytes.length
    if (job.used === job.bytes.length) {
      pending.delete(id)
      job.port.postMessage(job.bytes.buffer, [job.bytes.buffer])
    }
  }
  signal.addEventListener('abort', () => {
    for (const port of ports) { port.postMessage(null); port.close() }
    pending.clear()
    ports.clear()
  }, { once: true })
  return '/__peer_media/' + encodeURIComponent(client) + '/' + token + '?size=' + size
}
