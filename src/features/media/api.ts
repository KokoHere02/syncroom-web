import { csrfToken } from '../auth/account'

export interface Metadata {
  title: string
  description: string
  category: string
}
export type MediaStatus = 'uploading' | 'processing' | 'ready' | 'failed'
export type Publication = 'private' | 'pending' | 'published' | 'rejected' | 'offline'
export const publicationLabels: Record<Publication, string> = { private: '私有', pending: '待审核', published: '已发布', rejected: '已退回', offline: '已下架' }
export type PlaybackKind = 'external' | 'upload' | 'peer'
export type PlaybackDelivery = 'mp4' | 'hls'
export interface PlaybackResource {
  id: string
  kind: PlaybackKind
  title: string
  description?: string
  cover_url?: string
  duration_ms: number
  status: string
  visibility: string
  rights_status: string
  license_code?: string
  license_url?: string
  attribution?: string
  source_page_url?: string
  provider?: string
  delivery?: PlaybackDelivery
  revision: number
}
export interface AvailablePlaybackResource extends PlaybackResource {
  version_id?: string
  asset_id?: string
  asset_revision?: number
  publication_status?: Publication
  has_cover?: boolean
}
export interface PlaybackSession {
  playback_resource_id: string
  kind: PlaybackKind
  provider: string
  delivery: PlaybackDelivery
  url: string
  expires_at_ms: number
}
const playbackKinds: readonly string[] = ['external', 'upload', 'peer']
const playbackDeliveries: readonly string[] = ['mp4', 'hls']
export const providerLabels: Record<string, string> = {
  cs50: 'CS50',
  mit_ocw: 'MIT OCW',
  internet_archive: 'Internet Archive',
  blender: 'Blender Open Movies',
  cos: '同幕 COS',
}
export function providerLabel(provider?: string) {
  if (!provider) return '外部来源'
  return providerLabels[provider] ?? provider
}
export function deliveryLabel(delivery?: string) {
  if (delivery === 'mp4') return 'MP4'
  if (delivery === 'hls') return 'HLS'
  return ''
}
export interface Video extends Metadata {
  grant_count?: number
  tags: string
  revision: number
  publication_status: Publication
  playback_blocked: boolean
  id: string
  version_id: string
  playback_resource_id: string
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
    && ['title', 'description', 'category', 'id', 'version_id', 'playback_resource_id', 'error_code', 'file_sha256'].every(key => typeof value[key] === 'string')
    && ['size_bytes', 'expected_size_bytes', 'duration_ms'].every(key => typeof value[key] === 'number')
    && typeof value.has_cover === 'boolean' && typeof value.playback_blocked === 'boolean'
    && (value.grant_count === undefined || typeof value.grant_count === 'number')
    && typeof value.tags === 'string' && Number.isSafeInteger(value.revision)
    && Object.keys(publicationLabels).includes(String(value.publication_status))
    && ['uploading', 'processing', 'ready', 'failed'].includes(String(value.status))
}
export function isPlaybackResource(value: unknown): value is PlaybackResource {
  return record(value)
    && ['id', 'kind', 'title', 'status', 'visibility', 'rights_status'].every(key => typeof value[key] === 'string')
    && playbackKinds.includes(String(value.kind))
    && ['description', 'cover_url', 'license_code', 'license_url', 'attribution', 'source_page_url', 'provider'].every(key => value[key] === undefined || typeof value[key] === 'string')
    && (value.delivery === undefined || playbackDeliveries.includes(String(value.delivery)))
    && Number.isSafeInteger(value.duration_ms) && Number(value.duration_ms) >= 0
    && Number.isSafeInteger(value.revision)
}
export function isAvailablePlaybackResource(value: unknown): value is AvailablePlaybackResource {
  if (!record(value)) return false
  const extras = ['version_id', 'asset_id'].every(key => value[key] === undefined || typeof value[key] === 'string')
    && (value.asset_revision === undefined || Number.isSafeInteger(value.asset_revision))
    && (value.publication_status === undefined || Object.keys(publicationLabels).includes(String(value.publication_status)))
    && (value.has_cover === undefined || typeof value.has_cover === 'boolean')
  return extras && isPlaybackResource(value)
}
function isPlaybackSession(value: unknown): value is PlaybackSession {
  return record(value)
    && typeof value.playback_resource_id === 'string' && typeof value.kind === 'string' && playbackKinds.includes(value.kind)
    && typeof value.provider === 'string' && typeof value.delivery === 'string' && playbackDeliveries.includes(value.delivery)
    && typeof value.url === 'string' && value.url.startsWith('https://')
    && Number.isSafeInteger(value.expires_at_ms) && Number(value.expires_at_ms) > 0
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
export async function playbackSession(
  resourceId: string,
  context: { room_id?: string; personal?: boolean; review?: boolean },
  signal: AbortSignal,
) {
  const response = await fetch('/api/v1/playback-resources/' + encodeURIComponent(resourceId) + '/session', {
    method: 'POST',
    headers: new Headers({
      'Content-Type': 'application/json',
      'X-CSRF-Token': await csrfToken(signal),
    }),
    body: JSON.stringify(context),
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    cache: 'no-store',
  })
  const session = await read(response)
  if (!isPlaybackSession(session) || session.playback_resource_id !== resourceId) throw new Error('无法读取播放会话')
  return session
}
export async function availablePlaybackResources(
  filter: { room_id?: string; q?: string; cursor?: string; provider?: string },
  signal: AbortSignal,
) {
  const params = new URLSearchParams()
  if (filter.room_id) params.set('room_id', filter.room_id)
  if (filter.q?.trim()) params.set('q', filter.q.trim())
  if (filter.cursor) params.set('cursor', filter.cursor)
  if (filter.provider) params.set('provider', filter.provider)
  const serialized = params.toString()
  const query = serialized ? '?' + serialized : ''
  const data = await read(await fetch('/api/v1/playback-resources/available' + query, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    cache: 'no-store',
  }))
  if (!record(data) || !Array.isArray(data.items) || !data.items.every(isAvailablePlaybackResource)
    || !(data.next_cursor === undefined || typeof data.next_cursor === 'string')) throw new Error('无法读取播放资源')
  return { items: data.items, next_cursor: data.next_cursor ?? '' }
}
export function playbackCoverUrl(resource: { cover_url?: string; asset_id?: string; has_cover?: boolean }) {
  if (resource.cover_url?.startsWith('https://')) return resource.cover_url
  if (resource.has_cover && resource.asset_id) return '/api/v1/media/' + encodeURIComponent(resource.asset_id) + '/cover'
  return ''
}
export function signedUrl(value: unknown) {
  if (!record(value) || typeof value.url !== 'string' || !value.url.startsWith('https://')) throw new Error('无法读取媒体地址')
  return value.url
}
export function message(cause: unknown) {
  return cause instanceof Error && !(cause instanceof TypeError) ? cause.message : '连接失败，请检查网络后重试'
}
