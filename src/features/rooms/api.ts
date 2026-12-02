import { csrfToken } from '../auth/account'
import { record } from '../media/api'

export interface Settings {
  name: string
  description: string
  capacity: number
  join_policy: string
}
export interface Member { user_id: string; nickname: string; presence: string }
export interface Snapshot extends Settings {
  media_access: string
  media_version_id?: string
  share_target?: { asset_id: string; revision: number }
  id: string
  owner_id: string
  title: string
  status: string
  last_seq: number
  settings_version: number
  members: Member[]
  self: { role: string; can_watch: boolean; capabilities: Record<string, boolean>; reason: string }
}
export interface Ack { type: 'ack'; command_id: string; room_id: string; seq: number; settings_version: number; invite_id?: string }
export interface Invite { invite_id: string; token?: string; expires_at_ms: number; used_count: number; max_uses: number; status: string; revoked: boolean }
export interface Summary { id: string; name: string; status: string; owner_id: string; member_count: number; ended_at_ms?: number }
function fields(v: Record<string, unknown>, strings: string[], numbers: string[] = []) {
  return strings.every(k => typeof v[k] === 'string') && numbers.every(k => Number.isSafeInteger(v[k]))
}
export function isSnapshot(v: unknown): v is Snapshot {
  return record(v) && fields(v, ['id','name','description','join_policy','status','owner_id','title'], ['last_seq','settings_version','capacity'])
    && typeof v.media_access === 'string' && (v.media_version_id === undefined || typeof v.media_version_id === 'string')
    && (v.share_target === undefined || (record(v.share_target) && fields(v.share_target,['asset_id'],['revision'])))
    && Array.isArray(v.members) && v.members.every((m: unknown) => record(m) && fields(m,['user_id','nickname','presence']))
    && record(v.self) && fields(v.self,['role','reason']) && typeof v.self.can_watch === 'boolean' && record(v.self.capabilities)
    && Object.values(v.self.capabilities).every(x => typeof x === 'boolean')
}
export function isAck(v: unknown): v is Ack {
  return record(v) && v.type === 'ack' && fields(v,['command_id','room_id'],['seq','settings_version']) && (v.invite_id === undefined || typeof v.invite_id === 'string')
}
export class RoomError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}
export async function request(path: string, signal: AbortSignal, body?: object) {
  const headers = new Headers()
  if (body) {
    headers.set('Content-Type','application/json')
    headers.set('X-CSRF-Token', await csrfToken(signal))
  }
  const response = await fetch('/api/v1' + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers, signal: AbortSignal.any([signal,AbortSignal.timeout(15000)]), cache: 'no-store' })
  const data: unknown = await response.json()
  if (!response.ok) throw new RoomError(record(data) && typeof data.message === 'string' ? data.message : '房间服务暂时不可用', response.status)
  return data
}
// Keep the ID while the outcome is unknown. Editing the form starts a new intent.
export function commandAttempt() {
  let last = ''
  let id = ''
  return {
    prepare(path: string, payload: object) {
      const fingerprint = JSON.stringify([path,payload])
      if (last !== fingerprint) {
        last = fingerprint
        const bytes = crypto.getRandomValues(new Uint8Array(16))
        bytes[6] = (bytes[6] & 15) | 64
        bytes[8] = (bytes[8] & 63) | 128
        const hex = Array.from(bytes, x => x.toString(16).padStart(2,'0')).join('')
        id = [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')
      }
      return { ...payload, command_id: id }
    },
    clear() { last = '' },
  }
}
export function roomWriter() {
  const attempt = commandAttempt()
  return async (path: string, payload: object, signal: AbortSignal) => {
    try {
      const data = await request(path,signal,attempt.prepare(path,payload))
      if (!isAck(data)) throw new Error('回执格式有误，请重试')
      attempt.clear()
      return data
    } catch (err) {
      if (err instanceof RoomError && err.status < 500) attempt.clear()
      throw err
    }
  }
}
export async function invites(id: string, signal: AbortSignal): Promise<Invite[]> {
  const data = await request('/rooms/' + id + '/invites',signal)
  if (!Array.isArray(data) || !data.every((v: unknown): v is Invite => record(v) && fields(v,['invite_id','status'],['expires_at_ms','used_count','max_uses']) && typeof v.revoked === 'boolean' && (v.token === undefined || typeof v.token === 'string'))) throw new Error('邀请列表格式有误')
  return data
}
export async function myRooms(scope: string, cursor: string, signal: AbortSignal) {
  const data = await request('/me/rooms?' + new URLSearchParams({scope,cursor}),signal)
  if (!record(data) || !Array.isArray(data.items) || !data.items.every((v: unknown): v is Summary => record(v) && fields(v,['id','name','status','owner_id'],['member_count']) && (v.ended_at_ms === undefined || typeof v.ended_at_ms === 'number'))
    || typeof data.owned !== 'number' || typeof data.owner_limit !== 'number' || typeof data.next_cursor !== 'string') throw new Error('房间列表格式有误')
  return { items: data.items, owned: data.owned, limit: data.owner_limit, next: data.next_cursor }
}
