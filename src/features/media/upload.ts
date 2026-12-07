import { createSHA256, md5 } from 'hash-wasm'
import { csrfToken } from '../auth/account'
import { MediaError, mediaPost, record, signedUrl, type Video } from './api'

interface Progress { step: string; percent: number }
type Report = (progress: Progress) => void

export async function fingerprint(file: File, signal: AbortSignal, report: Report) {
  const hash = await createSHA256()
  const batch = 8 * 1024 * 1024
  for (let start = 0; start < file.size; start += batch) {
    signal.throwIfAborted()
    hash.update(new Uint8Array(await file.slice(start, start + batch).arrayBuffer()))
    report({ step: '核对原文件', percent: Math.floor(Math.min(file.size, start + batch) / file.size * 100) })
  }
  return hash.digest()
}
function base64Digest(hex: string) {
  return btoa(String.fromCharCode(...Array.from({ length: 16 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))))
}
async function putPart(id: string, number: number, blob: Blob, token: string, signal: AbortSignal) {
  const sum = base64Digest(await md5(new Uint8Array(await blob.arrayBuffer())))
  for (let attempt = 0; ; attempt++) {
    try {
      const url = signedUrl(await mediaPost(id + '/part-url', { part_number: number, content_md5: sum }, signal, token))
      const res = await fetch(url, {
        method: 'PUT', headers: { 'Content-MD5': sum }, body: blob, credentials: 'omit',
        referrerPolicy: 'no-referrer', signal: AbortSignal.any([signal, AbortSignal.timeout(600000)]),
      })
      if (!res.ok) throw new Error('分块上传失败，请检查网络或 COS 跨域设置')
      return
    } catch (error) {
      signal.throwIfAborted()
      if (attempt >= 2 || error instanceof MediaError && error.status < 500) throw error
      await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt))
    }
  }
}
export async function uploadVideo(file: File, target: Pick<Video, 'version_id' | 'expected_size_bytes' | 'file_sha256'> | null, signal: AbortSignal, report: Report, created: () => Promise<void>, replacement?: { id:string; expected_revision:number; operation_id:string }) {
  if (!file.size || !file.name.toLowerCase().endsWith('.mp4')) throw new Error('请选择非空的 MP4 文件')
  if (target && target.expected_size_bytes !== file.size) throw new Error('文件大小不同，请选择上次上传的原文件')
  const hash = await fingerprint(file, signal, report)
  if (target && target.file_sha256 !== hash) throw new Error('文件内容不同，请选择上次上传的原文件')
  const token = await csrfToken(signal)
  let id = target?.version_id
  if (!id) {
    const result = await mediaPost(replacement ? replacement.id + '/versions' : 'uploads', replacement ? {
      expected_revision:replacement.expected_revision, operation_id:replacement.operation_id, size_bytes:file.size, file_sha256:hash,
    } : {
      title: Array.from(file.name.slice(0, -4)).slice(0, 200).join('') || '未命名视频', description: '', category: '',
      size_bytes: file.size, file_sha256: hash,
    }, signal, token)
    if (!record(result) || typeof result.version_id !== 'string') throw new Error('无法读取上传任务')
    id = result.version_id
    await created()
  }
  const state = await mediaPost(id + '/parts', {}, signal, token)
  if (!record(state) || typeof state.part_size !== 'number' || !Number.isSafeInteger(state.part_size) || state.part_size <= 0
    || !Array.isArray(state.completed) || !state.completed.every(Number.isSafeInteger)) throw new Error('无法核对已上传的分块')
  const done = new Set<number>(state.completed)
  const size = state.part_size
  const count = Math.ceil(file.size / size)
  let bytes = 0
  for (const n of done) if (n > 0 && n <= count) bytes += Math.min(size, file.size - (n - 1) * size)
  function progress() { report({ step: '上传中', percent: Math.floor(bytes / file.size * 100) }) }
  progress()
  for (let n = 1; n <= count; n++) {
    if (done.has(n)) continue
    signal.throwIfAborted()
    const part = file.slice((n - 1) * size, n * size)
    await putPart(id, n, part, token, signal)
    bytes += part.size
    progress()
  }
  report({ step: '正在校验视频', percent: 100 })
  await mediaPost(id + '/complete', {}, signal, token)
}
