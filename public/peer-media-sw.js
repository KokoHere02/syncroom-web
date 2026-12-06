// The room page owns WebRTC. A fresh port bridges each video Range request to that page.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('message', event => {
  if (event.data === 'peer.client' && event.source && event.ports[0]) {
    event.ports[0].postMessage(event.source.id)
  }
})

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/__peer_media/')) return
  event.respondWith(serve(event, url))
})

async function serve(event, url) {
  const [, , clientId, token] = url.pathname.split('/')
  const size = Number(url.searchParams.get('size'))
  if (!token || !Number.isSafeInteger(size) || size <= 0 || (event.clientId && event.clientId !== clientId)) {
    return new Response(null, { status: 403 })
  }
  const client = await self.clients.get(clientId)
  if (!client) return new Response(null, { status: 410 })
  const range = event.request.headers.get('Range')
  const match = range && /^bytes=(\d*)-(\d*)$/.exec(range)
  let start = 0
  let end = size - 1
  if (range) {
    if (!match || (!match[1] && !match[2])) return invalidRange(size)
    if (match[1]) {
      start = Number(match[1])
      if (match[2]) end = Math.min(end, Number(match[2]))
    } else start = Math.max(0, size - Number(match[2]))
    if (!Number.isSafeInteger(start) || start > end) return invalidRange(size)
  }
  const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes',
    'Content-Length': String(end - start + 1), 'Cache-Control': 'no-store' }
  if (range) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size
  const options = { headers, status: range ? 206 : 200 }
  if (event.request.method === 'HEAD') return new Response(null, options)
  if (event.request.method !== 'GET') return new Response(null, { status: 405 })
  const { port1, port2 } = new MessageChannel()
  client.postMessage({ type: 'peer.range', token }, [port2])
  let timer
  let finishPull
  const close = () => {
    clearTimeout(timer)
    port1.onmessage = null
    port1.postMessage({ cancel: true })
    port1.close()
    finishPull?.()
    finishPull = undefined
  }
  const stream = new ReadableStream({
    pull(controller) {
      return new Promise(resolve => {
        finishPull = resolve
        const length = Math.min(256 * 1024, end - start + 1)
        const fail = () => { close(); controller.error(new Error('P2P read failed')); resolve() }
        timer = setTimeout(fail, 20000)
        port1.onmessage = ({ data }) => {
          clearTimeout(timer)
          if (!(data instanceof ArrayBuffer) || data.byteLength !== length) { fail(); return }
          controller.enqueue(new Uint8Array(data))
          start += length
          if (start > end) { controller.close(); close() }
          resolve()
        }
        port1.postMessage({ start, length })
      })
    },
    cancel: close,
  })
  return new Response(stream, options)
}
function invalidRange(size) {
  return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
}
