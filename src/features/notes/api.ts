import { record } from '../media/api'
import { commandAttempt, request } from '../rooms/api'

export interface Anchor {
  room_id: string
  playback_resource_id: string
  media_epoch: number
  position_ms: number
  annotation_id?: string
}
export interface Note {
  source_room?:string
  frame?: string
  global?: boolean
  id: string
  title: string
  body: string
  anchor: Anchor | null
  room_name: string
  media_title: string
  asset_id: string
  updated_at_ms: number
  revision: number
  reference_state?: string
}
export interface Option { id: string; label: string }
export interface Mutation {
  frame?: string
  global?: boolean
  method: 'POST' | 'PATCH' | 'DELETE'
  id: string
  operation_id: string
  base_revision: number
  title: string
  body: string
  anchor?: Anchor
}
export function uuid() { return commandAttempt().prepare('', {}).command_id }
export function timecode(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const pad = (v: number) => String(v).padStart(2, '0')
  return (seconds >= 3600 ? Math.floor(seconds / 3600) + ':' : '') + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60)
}
export function isAnchor(v: unknown): v is Anchor {
  return record(v) && typeof v.room_id === 'string' && typeof v.playback_resource_id === 'string'
    && Number.isSafeInteger(v.media_epoch) && Number.isSafeInteger(v.position_ms)
    && (v.annotation_id === undefined || typeof v.annotation_id === 'string')
}
function isNote(v: unknown): v is Note {
  return record(v) && (v.source_room===undefined || typeof v.source_room==='string') && (v.frame === undefined || typeof v.frame === 'string') && (v.global === undefined || typeof v.global === 'boolean') && ['id','title','body','media_title','room_name','asset_id'].every(k => typeof v[k] === 'string')
    && Number.isSafeInteger(v.revision) && Number.isSafeInteger(v.updated_at_ms) && (v.anchor === null || isAnchor(v.anchor))
    && (v.reference_state === undefined || typeof v.reference_state === 'string')
}
function options(v: unknown): v is Option[] {
  return Array.isArray(v) && v.every(item => record(item) && typeof item.id === 'string' && typeof item.label === 'string')
}
export async function notes(query: URLSearchParams, signal: AbortSignal) {
  const v = await request('/me/notes?' + query, signal)
  if (!record(v) || !Array.isArray(v.items) || !v.items.every(isNote) || typeof v.next_cursor !== 'string'
    || !options(v.rooms) || !options(v.assets)) throw new Error('笔记列表数据有误')
  return { items: v.items, next: v.next_cursor, rooms: v.rooms, assets: v.assets,
    roomTotal: typeof v.room_total === 'number' && Number.isSafeInteger(v.room_total) ? v.room_total : undefined }
}
export async function note(id: string, signal: AbortSignal) {
  const v = await request('/me/notes/' + encodeURIComponent(id), signal)
  if (!isNote(v)) throw new Error('无法读取笔记')
  return v
}
export async function writeNote(input: Mutation, signal: AbortSignal, actor: string) {
  const { method, ...body } = input
  const v = await request('/me/notes' + (method === 'POST' ? '' : '/' + body.id), signal, { ...body, expected_actor: actor }, method)
  if (!record(v) || v.id !== input.id || typeof v.revision !== 'number' || !Number.isSafeInteger(v.revision)) throw new Error('无法确认保存结果')
  return v.revision
}
