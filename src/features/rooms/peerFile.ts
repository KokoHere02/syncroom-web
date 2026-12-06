import { fingerprint } from '../media/upload'
import type { PeerSource } from './api'

export interface PeerSelection { file: File; metadata: PeerSource }

let handoff: { room: string; file: File } | undefined
export function stagePeerFile(room: string, file: File) { handoff = { room, file } }
export function takePeerFile(room: string) {
  if (handoff?.room !== room) return
  const file = handoff.file
  handoff = undefined
  return file
}
export function peerSupported() {
  return window.isSecureContext && typeof RTCPeerConnection !== 'undefined' && 'serviceWorker' in navigator
}
export async function inspectPeerFile(file: File, signal: AbortSignal, progress: (percent: number) => void): Promise<PeerSource> {
  if (!peerSupported()) throw new Error('请通过 HTTPS 在支持 WebRTC 的浏览器中打开房间')
  if (!file.size || !/\.mp4$/i.test(file.name)) throw new Error('请选择可播放的 MP4 文件')
  const video = document.createElement('video')
  const url = URL.createObjectURL(file)
  try {
    const duration = await new Promise<number>((resolve, reject) => {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)])
      deadline.throwIfAborted()
      const abort = () => reject(new Error('读取片长超时或已取消，请重新选择'))
      deadline.addEventListener('abort', abort, { once: true })
      video.onloadedmetadata = () => { deadline.removeEventListener('abort', abort); resolve(Math.round(video.duration * 1000)) }
      video.onerror = () => { deadline.removeEventListener('abort', abort); reject(new Error('浏览器无法读取这个 MP4 文件')) }
      video.preload = 'metadata'
      video.src = url
    })
    if (!Number.isSafeInteger(duration) || duration <= 0) throw new Error('无法读取影片时长')
    const sha256 = await fingerprint(file, signal, p => progress(p.percent))
    signal.throwIfAborted()
    return { title: Array.from(file.name).slice(0, 200).join(''), size_bytes: file.size, duration_ms: duration, sha256 }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
