import { csrfToken, useAccountStore } from '../auth/account'
import { record } from '../media/api'

export class SpaceError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

export async function spaceRequest(path: string, method = 'GET', body?: object, signal?: AbortSignal): Promise<unknown> {
  const headers = new Headers()
  const actor = useAccountStore().user?.id
  if (actor) headers.set('X-Account-ID', actor)
  if (method !== 'GET') headers.set('X-CSRF-Token', await csrfToken(signal))
  if (body) headers.set('Content-Type', 'application/json')
  const response = await fetch('/api/v1' + path, {
    method, headers, body: body && JSON.stringify(body), cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
  })
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null)
    if (response.status === 401 && actor && useAccountStore().user?.id === actor) {
      await useAccountStore().restore()
    }
    throw new SpaceError(record(data) && typeof data.message === 'string' ? data.message : '请求失败，请重试', response.status)
  }
  if (response.status === 202 || response.status === 204) return
  return response.json()
}

export interface Item {
  id: string
  title: string
  at_ms: number
  position_ms: number
  playback_resource_id?: string
  room_id?: string
  source?: string
  peer?: boolean
}
export function isItem(v: unknown): v is Item {
  return record(v) && typeof v.id === 'string' && typeof v.title === 'string'
    && Number.isSafeInteger(v.at_ms) && Number.isSafeInteger(v.position_ms)
    && ['playback_resource_id','room_id','source'].every(k => v[k] === undefined || typeof v[k] === 'string')
    && (v.peer === undefined || typeof v.peer === 'boolean')
}
export function parsePage(v: unknown) {
  if (!record(v) || !Array.isArray(v.items) || !v.items.every(isItem)
    || !(v.next_cursor === undefined || typeof v.next_cursor === 'string')) throw new Error('列表格式有误')
  return { items: v.items, next: v.next_cursor ?? '' }
}
export async function favorite(id: string, method: 'GET' | 'PUT' | 'DELETE', signal?: AbortSignal) {
  const v = await spaceRequest('/me/favorites/' + encodeURIComponent(id), method, undefined, signal)
  if (!record(v) || typeof v.favorite !== 'boolean') throw new Error('收藏状态无效')
  return v.favorite
}
