import { csrfToken } from '../auth/account'

export interface Metadata {
  title: string
  description: string
  category: string
}
export type MediaStatus = 'uploading' | 'processing' | 'ready' | 'failed'
export type Publication = 'private' | 'pending' | 'published' | 'rejected' | 'offline'
export const publicationLabels: Record<Publication, string> = { private: '私有', pending: '待审核', published: '已发布', rejected: '已退回', offline: '已下架' }
export interface Video extends Metadata {
  grant_count?: number
  tags: string
  revision: number
  publication_status: Publication
  playback_blocked: boolean
  id: string
  version_id: string
  status: MediaStatus
  size_bytes: number
  expected_size_bytes: number
  duration_ms: number
  has_cover: boolean
  error_code: string
  file_sha256: string
}
export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
export function isVideo(value: unknown): value is Video {
  return record(value)
    && ['title', 'description', 'category', 'id', 'version_id', 'error_code', 'file_sha256'].every(key => typeof value[key] === 'string')
    && ['size_bytes', 'expected_size_bytes', 'duration_ms'].every(key => typeof value[key] === 'number')
    && typeof value.has_cover === 'boolean' && typeof value.playback_blocked === 'boolean'
    && (value.grant_count === undefined || typeof value.grant_count === 'number')
    && typeof value.tags === 'string' && Number.isSafeInteger(value.revision)
    && Object.keys(publicationLabels).includes(String(value.publication_status))
    && ['uploading', 'processing', 'ready', 'failed'].includes(String(value.status))
}
export class MediaError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}
export async function read(response: Response): Promise<unknown> {
  if (response.status === 204) return null
  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw new MediaError(record(data) && typeof data.message === 'string' ? data.message : '视频服务暂时不可用', response.status)
  }
  return data
}
export async function listVideos(library: boolean, signal: AbortSignal) {
  const data = await read(await fetch('/api/v1/media?scope=' + (library ? 'library' : 'mine'), {
    signal, cache: 'no-store',
  }))
  if (!Array.isArray(data) || !data.every(isVideo)) throw new Error('无法读取片库数据')
  return data
}
export async function mediaPost(path: string, payload: unknown, signal: AbortSignal, token?: string) {
  const headers = new Headers({ 'X-CSRF-Token': token ?? await csrfToken(signal) })
  const binary = payload instanceof Blob
  if (!binary) headers.set('Content-Type', 'application/json')
  return read(await fetch('/api/v1/media/' + path, {
    method: 'POST', headers, body: binary ? payload : JSON.stringify(payload),
    signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]), cache: 'no-store',
  }))
}
export function signedUrl(value: unknown) {
  if (!record(value) || typeof value.url !== 'string' || !value.url.startsWith('https://')) throw new Error('无法读取媒体地址')
  return value.url
}
export function message(cause: unknown) {
  return cause instanceof Error && !(cause instanceof TypeError) ? cause.message : '连接失败，请检查网络后重试'
}
