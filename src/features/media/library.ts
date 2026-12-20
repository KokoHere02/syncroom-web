import { isVideo, mediaPost, read, record, type AvailablePlaybackResource, type Video } from './api'

export interface CatalogItem extends Video { provider: string; rights_source?: string; created_at_ms?: number }
export function playbackResourceFromCatalog(item: CatalogItem): AvailablePlaybackResource {
  return {
    id: item.playback_resource_id,
    kind: 'upload',
    title: item.title,
    description: item.description,
    duration_ms: item.duration_ms,
    status: item.status,
    visibility: item.publication_status === 'published' ? 'public' : 'private',
    rights_status: '',
    provider: item.provider || 'cos',
    delivery: 'mp4',
    revision: item.revision,
    asset_id: item.id,
    asset_revision: item.revision,
    publication_status: item.publication_status,
    has_cover: item.has_cover,
  }
}
export interface Person { id: string; nickname: string }
export interface MediaEvent { id: number; action: string; note: string; actor: string; at_ms: number }
export interface RoomGrant { id: string; name: string }
export interface Management { grants: Person[]; roomGrants: RoomGrant[]; events: MediaEvent[]; revision: number }
function isRoomGrant(v: unknown): v is RoomGrant { return record(v) && typeof v.id === 'string' && typeof v.name === 'string' }
export async function grantTarget(asset: string, id: string, signal: AbortSignal) {
  const data = await get(encodeURIComponent(asset) + '/grant-room/' + encodeURIComponent(id),signal)
  if (!isRoomGrant(data)) throw new Error('无法确认目标房间')
  return data
}

function isItem(value: unknown): value is CatalogItem {
  return record(value) && typeof value.provider === 'string'
    && (value.rights_source === undefined || typeof value.rights_source === 'string')
    && (value.created_at_ms === undefined || Number.isSafeInteger(value.created_at_ms)) && isVideo(value)
}
function isPerson(value: unknown): value is Person {
  return record(value) && typeof value.id === 'string' && typeof value.nickname === 'string'
}
function isEvent(value: unknown): value is MediaEvent {
  return record(value) && typeof value.id === 'number' && typeof value.at_ms === 'number'
    && typeof value.action === 'string' && typeof value.note === 'string' && typeof value.actor === 'string'
}
async function get(path: string, signal: AbortSignal) {
  return read(await fetch('/api/v1/media/' + path, { signal, cache: 'no-store' }))
}
export async function catalog(params: URLSearchParams, signal: AbortSignal) {
  const data = await get('catalog?' + params, signal)
  if (!record(data) || !Array.isArray(data.items) || !data.items.every(isItem) || typeof data.more !== 'boolean') throw new Error('无法读取片库')
  return { items: data.items, more: data.more }
}
export async function detail(id: string, review: boolean, signal: AbortSignal) {
  const data = await get(encodeURIComponent(id) + '/detail' + (review ? '?review=1' : ''), signal)
  if (!isItem(data)) throw new Error('无法读取视频详情')
  return data
}
export async function management(id: string, review: boolean, signal: AbortSignal): Promise<Management> {
  const data = await get(encodeURIComponent(id) + '/management' + (review ? '?review=1' : ''), signal)
  if (!record(data) || !Array.isArray(data.grants) || !data.grants.every(isPerson) || typeof data.revision !== 'number'
    || !Array.isArray(data.events) || !data.events.every(isEvent)) throw new Error('无法读取管理信息')
  const rooms: unknown = data.room_grants ?? []
  if (!Array.isArray(rooms) || !rooms.every(isRoomGrant)) throw new Error('无法读取房间授权')
  return { grants: data.grants, roomGrants: rooms, events: data.events, revision: data.revision }
}
export async function findRecipient(id: string, identifier: string, signal: AbortSignal) {
  const data = await mediaPost(encodeURIComponent(id) + '/recipient', { identifier }, signal)
  if (!isPerson(data)) throw new Error('无法确认接收用户')
  return data
}
export const actionLabels: Record<string, string> = {
  grant_room: '授权房间观看', revoke_room: '撤销房间授权',
  submit: '提交审核', withdraw: '撤回公开申请或发布', publish: '通过并发布', reject: '退回投稿',
  takedown: '下架视频', grant: '授权观看', revoke: '撤销授权', delete: '删除视频', edit_withdraw: '编辑后撤回',
}
export function duration(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

export interface Summary { counts: Record<string, number>; days: number[]; start_ms: number }
export async function reviewSummary(signal: AbortSignal): Promise<Summary> {
  const data = await get('review-summary', signal)
  if (!record(data) || !record(data.counts) || !Array.isArray(data.days) || data.days.length !== 7
    || !data.days.every((value: unknown): value is number => typeof value === 'number' && value >= 0)
    || typeof data.start_ms !== 'number') throw new Error('无法读取审核概况')
  const counts: Record<string, number> = {}
  for (const state of ['pending', 'published', 'rejected', 'offline']) {
    const value = data.counts[state]
    if (typeof value !== 'number') throw new Error('无法读取审核数量')
    counts[state] = value
  }
  return { counts, days: data.days, start_ms: data.start_ms }
}
