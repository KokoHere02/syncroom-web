import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import type { Point } from './annotationGeometry'
import { message, record } from '../media/api'
import { request, RoomError, type Snapshot } from './api'

export const colors = ['#ffcf40', '#ff6275', '#5fcfff', '#ffffff'] as const
export type Kind = 'pen' | 'line' | 'arrow' | 'rect' | 'text' | 'pointer'
export interface Drawing {
  kind: Kind
  color: string
  caption_color?: string
  caption_position?: Point
  paths: number[][]
  at_ms: number
  end_ms?: number
  text?: string
}
export interface Mark { annotation_id: string; author_id: string; revision: number; drawing?: Drawing }
interface Preview { actor: string; gesture: string; frame: number; expires: number; drawing: Drawing }
export function isDrawing(value: unknown): value is Drawing {
  if (!record(value) || !['pen','line','arrow','rect','text','pointer'].includes(String(value.kind))
    || !colors.some(c => c === value.color) || !Number.isSafeInteger(value.at_ms)
    || !(value.end_ms === undefined || Number.isSafeInteger(value.end_ms))
    || !Array.isArray(value.paths) || !value.paths.length) return false
  if (!value.paths.every((p: unknown) => Array.isArray(p) && p.length >= 2 && p.length % 2 === 0
    && p.every((n: unknown) => typeof n === 'number' && n >= 0 && n <= 1))) return false
  if (value.caption_color !== undefined && !colors.some(c => c === value.caption_color)) return false
  const position = value.caption_position
  if (position !== undefined && (!Array.isArray(position) || position.length !== 2
    || !position.every(n => typeof n === 'number' && n >= 0 && n <= 1))) return false
  const paths = value.paths
  if (value.text !== undefined && (typeof value.text !== 'string' || [...value.text].length > 200)) return false
  if (paths.reduce((n,p) => n + p.length,0) > 1024) return false
  if (value.kind === 'pen') return true
  if (paths.length !== 1) return false
  if (value.kind === 'pointer') return paths[0].length === 2
  if (value.kind === 'text') return paths[0].length === 2 && typeof value.text === 'string' && [...value.text].length <= 200
  return paths[0].length === 4
}
export function isMark(value: unknown): value is Mark {
  return record(value) && typeof value.annotation_id === 'string' && typeof value.author_id === 'string'
    && Number.isSafeInteger(value.revision) && (value.drawing === undefined || isDrawing(value.drawing))
}

export async function annotationPreview(id: string, resource: string, signal: AbortSignal) {
  const params = new URLSearchParams({ playback_resource_id: resource, mode: 'baseline' })
  const data = await request('/rooms/' + encodeURIComponent(id) + '/annotations?' + params, signal)
  if (!record(data) || !Array.isArray(data.items) || !data.items.every(isMark)) throw new Error('无法读取房间批注')
  return data.items.flatMap(mark => mark.drawing ? [{ id: mark.annotation_id, drawing: mark.drawing }] : [])
}
export function visibleAt(d: Drawing, ms: number) {
  return ms >= d.at_ms && ms < (d.end_ms ?? d.at_ms + 2000)
}
export function useRoomAnnotations(id: string, room: Ref<Snapshot | undefined>, connection: Ref<string>,
  transient: (frame: object) => void) {
  const shown = ref(true)
  const marks = shallowRef(new Map<string, Mark>())
  const previews = ref<Preview[]>([])
  const error = ref('')
  const loading = ref(false)
  const key = computed(() => {
    const s = room.value
    return s?.self.can_watch && s.playback_resource_id ? [id,s.playback_resource_id,s.media_epoch,s.self.membership_version].join('/') : ''
  })
  let life = new AbortController()
  let watermark = -1
  let target = 0
  let inFlight: Promise<void> | undefined
  function sync(seq: number) {
    const resource = room.value?.playback_resource_id
    if (!key.value || !resource) return
    target = Math.max(target, seq)
    if (inFlight || watermark >= target) return inFlight
    const signal = life.signal
    loading.value = true
    inFlight = readPages(resource,signal).finally(() => {
      if (!signal.aborted) { inFlight = undefined; loading.value = false }
    })
    return inFlight
  }
  async function readPages(resource: string, signal: AbortSignal) {
    try {
      while (!signal.aborted && watermark < target) {
        const through = target
        const baseline = watermark < 0
        const updated = new Map(marks.value)
        let cursor = Math.max(0, watermark)
        do {
          const query = new URLSearchParams({playback_resource_id:resource, mode:baseline ? 'baseline' : 'delta',
            after_seq:String(cursor), through_seq:String(through)})
          const data = await request('/rooms/' + id + '/annotations?' + query, signal)
          signal.throwIfAborted()
          if (!record(data) || data.through_seq !== through || !Array.isArray(data.items) || !data.items.every(isMark)
            || (data.next_seq !== undefined && !(typeof data.next_seq === 'number' && Number.isSafeInteger(data.next_seq)
              && data.next_seq > cursor && data.next_seq < through))) throw new Error('批注分页数据有误')
          for (const mark of data.items) {
            if (mark.drawing) updated.set(mark.annotation_id,mark)
            else updated.delete(mark.annotation_id)
          }
          cursor = typeof data.next_seq === 'number' ? data.next_seq : 0
        } while (cursor)
        marks.value = updated
        previews.value = previews.value.filter(p => !updated.has(p.gesture))
        watermark = through
        error.value = ''
      }
    } catch (cause) {
      if (!signal.aborted) {
        error.value = message(cause)
        if (cause instanceof RoomError && [403,404,409].includes(cause.status)) {
          marks.value = new Map()
          previews.value = []
          watermark = -1
        }
      }
    }
  }
  watch(key, () => {
    life.abort()
    life = new AbortController()
    watermark = -1
    target = 0
    inFlight = undefined
    loading.value = false
    marks.value = new Map()
    previews.value = []
    error.value = ''
  }, {flush:'sync'})
  watch(room, s => { if (s) void sync(s.last_seq) }, {immediate:true})
  watch(connection, () => { previews.value = [] })
  function event(frame: Record<string,unknown>) {
    if (!key.value || inFlight || watermark < 0 || frame.seq !== watermark+1 || !('payload' in frame)) return
    if (frame.type === 'annotation.changed') {
      if (frame.playback_resource_id !== room.value?.playback_resource_id || frame.media_epoch !== room.value?.media_epoch
        || !isMark(frame.annotation)) return
      const mark = frame.annotation
      const updated = new Map(marks.value)
      if (mark.drawing) updated.set(mark.annotation_id, mark)
      else updated.delete(mark.annotation_id)
      marks.value = updated
      previews.value = previews.value.filter(p => p.gesture !== mark.annotation_id)
    }
    watermark++
  }
  function receive(frame: Record<string,unknown>) {
    const s = room.value
    if (frame.type === 'annotation.cancel') {
      previews.value = previews.value.filter(p => p.actor !== frame.actor_id || p.gesture !== frame.gesture_id)
      return
    }
    if (!s?.self.can_watch || !key.value || frame.media_epoch !== s.media_epoch || frame.playback_resource_id !== s.playback_resource_id
      || typeof frame.actor_id !== 'string' || typeof frame.gesture_id !== 'string' || typeof frame.frame !== 'number'
      || !isDrawing(frame.drawing) || marks.value.has(frame.gesture_id)) return
    const old = previews.value.find(p => p.actor === frame.actor_id)
    if (old?.gesture === frame.gesture_id && old.frame >= frame.frame) return
    previews.value = [...previews.value.filter(p => p.actor !== frame.actor_id), {actor:frame.actor_id,gesture:frame.gesture_id,
      frame:frame.frame, expires:performance.now() + (frame.type === 'annotation.pointer' ? 1500 : 3000), drawing:frame.drawing}]
  }
  const timer = setInterval(() => {
    if (previews.value.some(p => p.expires <= performance.now())) previews.value = previews.value.filter(p => p.expires > performance.now())
  }, 120)
  onScopeDispose(() => { life.abort(); clearInterval(timer) })
  return {shown, marks, previews, loading, error, sync, event, receive, transient}
}
export type RoomAnnotations = ReturnType<typeof useRoomAnnotations>
