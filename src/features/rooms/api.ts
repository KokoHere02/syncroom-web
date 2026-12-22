import { csrfToken } from '../auth/account'
import { record } from '../media/api'
import { isPlaybackSelection, type PlaybackSelection } from '../media/catalog'

export interface Settings {
  name: string
  description: string
  capacity: number
  join_policy: string
}
export const capabilities = [
  { key: 'play_pause', label: '播放与暂停' }, { key: 'seek', label: '拖动进度' },
  { key: 'rate', label: '修改倍速' }, { key: 'annotate', label: '画面批注' },
] as const
export const roomCapabilities = [
  ...capabilities,
  { key: 'publish_audio', label: '语音发言' },
  { key: 'publish_video', label: '摄像头' },
  { key: 'publish_screen', label: '屏幕共享' },
] as const
export interface VoiceMember {
  connected:boolean
  allowed:boolean
  applied:boolean
  microphone_on:boolean
  camera_on?:boolean
  camera_track_sid?:string
  screen_sharing?:boolean
  session_id?:string
}
export interface VoiceScreenShare {
  share_id:string
  revision:number
  share_revision?:number
  state:'starting'|'live'|'stopping'|'suspended'|'ended'
  sharer_id:string
  track_sid?:string
  started_at_ms?:number
  end_reason?:string
}
export interface VoiceSnapshot {
  enabled:boolean
  epoch:number
  closing:boolean
  can_join:boolean
  can_publish:boolean
  can_publish_video?:boolean
  can_publish_screen?:boolean
  media_revision?:number
  permission_synced:boolean
  self_session?:string
  screen_share?:VoiceScreenShare
  members:Record<string,VoiceMember>
}
function isScreenShare(v:unknown):v is VoiceScreenShare {
  return record(v) && fields(v,['share_id','state','sharer_id'],['revision'])
    && ['starting','live','stopping','suspended','ended'].includes(String(v.state))
    && (v.share_revision===undefined || Number.isSafeInteger(v.share_revision) && v.share_revision===v.revision)
    && (v.track_sid===undefined || typeof v.track_sid==='string')
    && (v.started_at_ms===undefined || Number.isSafeInteger(v.started_at_ms))
    && (v.end_reason===undefined || typeof v.end_reason==='string')
}
export type MediaCapability = 'publish_audio'|'publish_video'|'publish_screen'
export interface ScreenShareStartCommand {
  type:'screen_share.start'
  expected_share_revision:number
}
export interface ScreenShareStopCommand {
  type:'screen_share.stop'
  share_id:string
  expected_share_revision:number
}
export type ScreenShareCommand = ScreenShareStartCommand|ScreenShareStopCommand
export interface ScreenShareChangedEvent {
  type:'screen_share.changed'
  seq:number
  payload:VoiceScreenShare
}
export function isScreenShareChangedEvent(v:unknown):v is ScreenShareChangedEvent {
  return record(v) && v.type==='screen_share.changed' && Number.isSafeInteger(v.seq)
    && isScreenShare(v.payload)
}
function isVoice(v:unknown):v is VoiceSnapshot {
  return record(v) && ['enabled','closing','can_join','can_publish','permission_synced'].every(k=>typeof v[k]==='boolean')
    && Number.isSafeInteger(v.epoch)
    && (v.self_session===undefined || typeof v.self_session==='string') && record(v.members)
    && (v.can_publish_video===undefined || typeof v.can_publish_video==='boolean')
    && (v.can_publish_screen===undefined || typeof v.can_publish_screen==='boolean')
    && (v.media_revision===undefined || Number.isSafeInteger(v.media_revision))
    && (v.screen_share===undefined || isScreenShare(v.screen_share))
    && Object.values(v.members).every(m=>record(m) && ['connected','allowed','applied','microphone_on'].every(k=>typeof m[k]==='boolean')
      && (m.camera_on===undefined || typeof m.camera_on==='boolean')
      && (m.screen_sharing===undefined || typeof m.screen_sharing==='boolean')
      && (m.camera_track_sid===undefined || typeof m.camera_track_sid==='string')
      && (m.session_id===undefined || typeof m.session_id==='string'))
}
export interface Grant { grant_seq: number; expires_at_ms?: number }
export interface Member {
  user_id: string; nickname: string; presence: string; membership_version: number
  muted?:boolean; mute_revision?:number
  grants?: Record<string, Grant>
}
function isGrants(v: unknown): v is Record<string, Grant> {
  return record(v) && Object.values(v).every(g => record(g) && fields(g, [], ['grant_seq'])
    && (g.expires_at_ms === undefined || Number.isSafeInteger(g.expires_at_ms)))
}
function isMember(v: unknown): v is Member {
  return record(v) && fields(v, ['user_id','nickname','presence'], ['membership_version'])
    && (v.muted===undefined || typeof v.muted==="boolean") && (v.mute_revision===undefined || Number.isSafeInteger(v.mute_revision))
    && (v.grants === undefined || isGrants(v.grants))
}
export interface InviteRules { valid_hours: number; max_uses: number }
export interface Playback {
  playback_resource_id: string
  media_epoch: number
  playback_version: number
  position_ms: number
  anchor_server_ms: number
  duration_ms: number
  playing: boolean
  rate: number
}
function isPlayback(v: unknown): v is Playback {
  return record(v) && fields(v, ['playback_resource_id'], ['media_epoch','playback_version','position_ms','anchor_server_ms','duration_ms'])
    && typeof v.playing === 'boolean' && typeof v.rate === 'number' && Number.isFinite(v.rate) && v.rate > 0
}
export interface PeerSource { title: string; size_bytes: number; duration_ms: number; sha256: string }
function isPeerSource(v: unknown): v is PeerSource {
  return record(v) && typeof v.title === 'string' && typeof v.sha256 === 'string' && /^[a-f0-9]{64}$/.test(v.sha256)
    && fields(v, [], ['size_bytes','duration_ms']) && Number(v.size_bytes) > 0 && Number(v.duration_ms) > 0
}
interface HistoryStep { seq:number; revision:number; kind:string; conflict:boolean }
function isStep(v:unknown):v is HistoryStep {
  return record(v) && fields(v,['kind'],['seq','revision']) && typeof v.conflict==='boolean'
}
export interface Snapshot extends Settings {
  voice?:VoiceSnapshot
  undo?:HistoryStep
  redo?:HistoryStep
  capability_requests?:{id:string;user_id:string;capability:string;state:string}[]
  asset_id?: string
  peer_source?: PeerSource
  playback_selection?: PlaybackSelection
  media_epoch?: number
  playback?: Playback
  invite_rules?: InviteRules
  media_access: string
  playback_resource_id?: string
  share_target?: { asset_id: string; revision: number }
  id: string
  owner_id: string
  title: string
  status: string
  last_seq: number
  settings_version: number
  server_time_ms: number
  members: Member[]
  banned?: Member[]
  self: { membership_version: number; grants: Record<string, Grant>; role: string; can_watch: boolean; capabilities: Record<string, boolean>; reason: string }
}
export interface Ack {
  type:'ack'
  command_id:string
  room_id:string
  seq:number
  settings_version:number
  invite_id?:string
  share_id?:string
  share_revision?:number
}
export interface Invite { invite_id: string; token?: string; expires_at_ms: number; used_count: number; max_uses: number; status: string; revoked: boolean }
export interface Summary { id: string; name: string; status: string; owner_id: string; member_count: number; ended_at_ms?: number }
function fields(v: Record<string, unknown>, strings: string[], numbers: string[] = []) {
  return strings.every(k => typeof v[k] === 'string') && numbers.every(k => Number.isSafeInteger(v[k]))
}
export function isSnapshot(v: unknown): v is Snapshot {
  return record(v) && fields(v, ['id','name','description','join_policy','status','owner_id','title'], ['last_seq','settings_version','capacity','server_time_ms'])
    && (v.voice===undefined || isVoice(v.voice))
    && (v.media_access === 'peer' ? isPeerSource(v.peer_source) : v.peer_source === undefined)
    && (v.playback_selection === undefined || isPlaybackSelection(v.playback_selection))
    && (v.media_epoch === undefined || Number.isSafeInteger(v.media_epoch))
    && (v.playback === undefined || (isPlayback(v.playback) && v.playback.media_epoch === v.media_epoch && v.playback.playback_resource_id === v.playback_resource_id))
    && (v.invite_rules === undefined || (record(v.invite_rules) && fields(v.invite_rules, [], ['valid_hours','max_uses'])))
    && (v.asset_id === undefined || typeof v.asset_id === 'string')
    && typeof v.media_access === 'string' && (v.playback_resource_id === undefined || typeof v.playback_resource_id === 'string')
    && (v.share_target === undefined || (record(v.share_target) && fields(v.share_target,['asset_id'],['revision'])))
    && (v.undo===undefined || isStep(v.undo)) && (v.redo===undefined || isStep(v.redo))
    && (v.capability_requests===undefined || Array.isArray(v.capability_requests) && v.capability_requests.every(r=>record(r) && fields(r,['id','user_id','capability','state'])))
    && Array.isArray(v.members) && v.members.every(isMember) && (v.banned === undefined || (Array.isArray(v.banned) && v.banned.every(isMember)))
    && record(v.self) && fields(v.self,['role','reason'],['membership_version']) && isGrants(v.self.grants) && typeof v.self.can_watch === 'boolean' && record(v.self.capabilities)
    && Object.values(v.self.capabilities).every(x => typeof x === 'boolean')
}
export function isAck(v: unknown): v is Ack {
  return record(v) && v.type === 'ack' && fields(v,['command_id','room_id'],['seq','settings_version']) && (v.invite_id === undefined || typeof v.invite_id === 'string')
    && (v.share_id===undefined || typeof v.share_id==='string')
    && (v.share_revision===undefined || Number.isSafeInteger(v.share_revision))
}
export interface Change {
  seq: number; actor_name: string; target_name: string; action: string; capability?: string
  effective_at_ms: number; after: unknown
}
export async function permissionHistory(id: string, before: number, signal: AbortSignal) {
  const data = await request('/rooms/' + id + '/permission-changes' + (before ? '?before=' + before : ''), signal)
  if (!record(data) || !Array.isArray(data.items) || !data.items.every((c: unknown): c is Change =>
    record(c) && fields(c, ['actor_name','target_name','action'], ['seq','effective_at_ms'])
    && (c.capability === undefined || typeof c.capability === 'string'))
    || (data.next_cursor !== undefined && typeof data.next_cursor !== 'number')) throw new Error('变更记录格式有误')
  return {items: data.items, next: data.next_cursor ?? 0}
}
export class RoomError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message) }
}
export async function request(
  path: string,
  signal: AbortSignal,
  body?: object,
  method = body ? 'POST' : 'GET',
  timeoutMs = 15000,
) {
  const headers = new Headers()
  if (body) {
    headers.set('Content-Type','application/json')
    headers.set('X-CSRF-Token', await csrfToken(signal))
  }
  const response = await fetch('/api/v1' + path, { method, body: body && JSON.stringify(body), headers, signal: AbortSignal.any([signal,AbortSignal.timeout(timeoutMs)]), cache: 'no-store' })
  const data: unknown = await response.json()
  if (!response.ok) throw new RoomError(record(data) && typeof data.message === 'string' ? data.message : '房间服务暂时不可用', response.status, record(data) && typeof data.code === 'string' ? data.code : undefined)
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
export function roomWriter(timeoutMs = 15000) {
  const attempt = commandAttempt()
  return async (path: string, payload: object, signal: AbortSignal) => {
    try {
      const data = await request(path,signal,attempt.prepare(path,payload),'POST',timeoutMs)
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
export async function myRooms(scope: string, cursor: string, signal: AbortSignal, assetId?: string) {
  const params = new URLSearchParams({ scope, cursor })
  if (assetId) params.set('asset_id', assetId)
  const data = await request('/me/rooms?' + params, signal)
  if (!record(data) || !Array.isArray(data.items) || !data.items.every((v: unknown): v is Summary => record(v) && fields(v,['id','name','status','owner_id'],['member_count']) && (v.ended_at_ms === undefined || typeof v.ended_at_ms === 'number'))
    || typeof data.owned !== 'number' || typeof data.owner_limit !== 'number' || typeof data.next_cursor !== 'string') throw new Error('房间列表格式有误')
  return { items: data.items, owned: data.owned, limit: data.owner_limit, next: data.next_cursor }
}
