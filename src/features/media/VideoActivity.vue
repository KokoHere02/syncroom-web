<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import { notes, type Note } from '../notes/api'
import { annotationTimecode } from '../rooms/annotationGeometry'
import { myRooms, RoomError } from '../rooms/api'
import { annotationPreview, type Kind } from '../rooms/useRoomAnnotations'
import { message } from './api'
import type { CatalogItem } from './library'

const props = defineProps<{ item: CatalogItem; actorId?: string; canCreate: boolean; canPlay: boolean }>()
const emit = defineEmits<{ create: [event: MouseEvent]; play: [positionMs: number]; count: [value: number | undefined] }>()
const rooms = ref<Awaited<ReturnType<typeof myRooms>>>()
const privateNotes = ref<Awaited<ReturnType<typeof notes>>>()
const marks = ref<{ id: string; room: string; positionMs: number; text: string; isWarm: boolean }[]>([])
const roomsError = ref('')
const notesError = ref('')
const marksError = ref('')
const loadingMarks = ref(false)
const expandedRooms = ref(false)
const expandedRecords = ref(false)
const retry = ref(0)
const kindLabels: Record<Kind, string> = {
  pen: '画笔标记', line: '直线标记', arrow: '箭头标记', rect: '矩形标记', text: '文字批注', pointer: '指示标记',
}
const shownRooms = computed(() => expandedRooms.value ? rooms.value?.items : rooms.value?.items.slice(0, 3))
const records = computed(() => {
  const shared = marks.value.map(mark => ({ ...mark, note: undefined }))
  const personal = privateNotes.value?.items.map(noteRecord) ?? []
  return [...shared.slice(0, 2), ...personal.slice(0, 1), ...shared.slice(2), ...personal.slice(1)]
})
const shownRecords = computed(() => expandedRecords.value ? records.value : records.value.slice(0, 3))
watch([records, loadingMarks, privateNotes, roomsError, marksError], () => {
  const hasOverview = privateNotes.value && !loadingMarks.value && !roomsError.value && !marksError.value
  emit('count', hasOverview ? records.value.length : undefined)
}, { immediate: true })

function noteRecord(note: Note) {
  return {
    id: note.id, room: note.room_name, positionMs: note.anchor?.position_ms,
    text: [note.title, note.body].filter(Boolean).join('：'), note, isWarm: false,
  }
}

watch([() => props.item, () => props.actorId, retry], async ([item, actorId], _, cleanup) => {
  const controller = new AbortController()
  const signal = controller.signal
  cleanup(() => controller.abort())
  rooms.value = undefined
  privateNotes.value = undefined
  marks.value = []
  roomsError.value = ''
  notesError.value = ''
  marksError.value = ''
  loadingMarks.value = !!actorId
  if (!actorId) return

  const notesTask = notes(new URLSearchParams({ asset_id: item.id }), signal)
    .then(page => { if (!signal.aborted) privateNotes.value = page })
    .catch(cause => { if (!signal.aborted) notesError.value = message(cause) })
  try {
    const page = await myRooms('all', '', signal, item.id)
    signal.throwIfAborted()
    rooms.value = page
    const results = await Promise.allSettled(page.items.slice(0, 4).map(async room => {
      const annotations = await annotationPreview(room.id, item.playback_resource_id, signal)
      return annotations.map(({ id, drawing }) => ({
        id: room.id + '/' + id, room: room.name, positionMs: drawing.at_ms, text: drawing.text || kindLabels[drawing.kind],
        isWarm: drawing.color === '#ffcf40',
      }))
    }))
    signal.throwIfAborted()
    marks.value = results.flatMap(result => result.status === 'fulfilled' ? result.value : [])
    if (results.some(result => result.status === 'rejected'
      && !(result.reason instanceof RoomError && [403, 404, 409].includes(result.reason.status)))) {
      marksError.value = '部分房间批注暂时无法读取'
    }
  } catch (cause) {
    if (!signal.aborted) roomsError.value = message(cause)
  } finally {
    if (!signal.aborted) loadingMarks.value = false
    await notesTask
  }
}, { immediate: true })
</script>

<template>
  <div class="activity">
    <section class="activity-panel" aria-label="关联共学房间">
      <header class="panel-heading">
        <h2>关联共学房间 <span v-if="rooms" class="count">{{ rooms.items.length }}{{ rooms.next ? '+' : '' }}</span></h2>
        <AppButton v-if="canCreate" class="new-room" variant="plain" @click="emit('create', $event)">＋ 新建房间</AppButton>
      </header>
      <p v-if="!actorId" class="empty">登录后查看你参与的共学房间。</p>
      <p v-else-if="roomsError" class="empty" role="alert">{{ roomsError }} <AppButton variant="bare" class="text-control" @click="retry++">重试</AppButton></p>
      <p v-else-if="!rooms" class="empty" role="status">正在读取房间…</p>
      <p v-else-if="!rooms.items.length" class="empty">你参与的房间尚未使用过这部视频。</p>
      <ul v-else class="room-list">
        <li v-for="room in shownRooms" :key="room.id">
          <span class="room-dot" :class="{ active: room.status === 'active' }" aria-hidden="true"></span>
          <div class="room-copy">
            <strong>{{ room.name }}</strong>
            <small>
              {{ room.status === 'active' ? '进行中' : '已结束' }} · {{ room.member_count }} 人
              <template v-if="room.owner_id === actorId"> · 你是房主</template>
              <template v-if="room.status === 'active'"> · 房间号 {{ room.id.slice(0, 8) }}</template>
            </small>
          </div>
          <RouterLink class="app-button room-link" :class="{ 'active-link': room.status === 'active' }" :to="{ name: 'room', params: { id: room.id } }">
            {{ room.status === 'active' ? '进入房间' : '查看记录' }}
          </RouterLink>
        </li>
      </ul>
      <AppButton v-if="rooms && rooms.items.length > 3" variant="bare" class="text-control more" :aria-expanded="expandedRooms" @click="expandedRooms = !expandedRooms">
        {{ expandedRooms ? '收起房间' : '展开房间' }}
      </AppButton>
      <RouterLink v-if="rooms?.next" :to="{ name: 'my-rooms' }">我的房间</RouterLink>
    </section>

    <section class="activity-panel" aria-label="已沉淀批注与笔记">
      <header class="panel-heading">
        <h2>已沉淀批注与笔记 <span v-if="records.length" class="count">{{ records.length }}</span></h2>
        <span v-if="records.some(entry => entry.positionMs !== undefined && (entry.note || canPlay))" class="panel-hint">点击时间记录可播放定位</span>
      </header>
      <p v-if="!actorId" class="empty">登录后查看房间批注和你的私人笔记。</p>
      <p v-else-if="(!privateNotes && !notesError) || loadingMarks" class="empty" role="status">正在读取批注与笔记…</p>
      <template v-else>
        <p v-if="notesError || marksError || roomsError" class="empty" role="alert">
          {{ notesError || marksError || '房间批注暂时无法读取' }} <AppButton variant="bare" class="text-control" @click="retry++">重试</AppButton>
        </p>
        <p v-if="!records.length && !notesError && !marksError && !roomsError" class="empty">暂无可查看的批注或笔记。</p>
        <ul v-if="records.length" class="record-list">
          <li v-for="entry in shownRecords" :key="entry.id">
            <component :is="entry.note ? RouterLink : entry.positionMs !== undefined && canPlay ? AppButton : 'div'"
              :to="entry.note ? { name: 'note-review', params: { id: entry.note.id } } : undefined"
              :variant="entry.note ? undefined : 'bare'"
              class="record" @click="!entry.note && canPlay && entry.positionMs !== undefined && emit('play', entry.positionMs)">
              <span class="time-chip" :class="{ 'note-chip': entry.note, 'warm-chip': entry.isWarm }">
                <template v-if="entry.note">笔记<span v-if="entry.positionMs !== undefined"> · </span></template>
                <template v-if="entry.positionMs !== undefined">{{ annotationTimecode(entry.positionMs) }}</template>
              </span>
              <span class="record-copy">
                <strong>{{ entry.text }}</strong>
                <small>{{ entry.note ? '仅自己可见 · 私人笔记' : entry.room + ' · 画面批注' }}</small>
              </span>
            </component>
          </li>
        </ul>
        <AppButton v-if="records.length > 3" variant="bare" class="text-control more" :aria-expanded="expandedRecords" @click="expandedRecords = !expandedRecords">
          {{ expandedRecords ? '收起记录' : '展开记录' }}
        </AppButton>
        <RouterLink v-if="privateNotes?.next" :to="{ name: 'notes' }">我的笔记</RouterLink>
      </template>
    </section>
  </div>
</template>

<style scoped>
.activity { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 22px; margin-top: 24px; }
.activity-panel {
  min-width: 0;
  padding: 20px clamp(16px, 2.5vw, 24px);
  border: 1px solid var(--divider);
  border-radius: 20px;
  background: color-mix(in srgb, var(--surface) 32%, var(--page-bg));
}
.panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; min-height: 34px; }
h2 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 16px; }
.count {
  padding: 0 7px;
  border-radius: 10px;
  background: var(--selection);
  color: var(--link);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.panel-hint, small, .empty { color: var(--text-muted); font-size: 12px; }
.panel-heading .new-room, .room-link { min-height: 34px; padding-inline: 12px; font-size: 12px; }
.panel-heading .new-room, .active-link { color: var(--link); }
.room-list, .record-list { margin: 12px 0 0; padding: 0; list-style: none; }
.room-list { display: grid; gap: 10px; }
.room-list li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--divider);
  border-radius: 14px;
  background: color-mix(in srgb, var(--surface) 72%, var(--page-bg));
}
.room-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--text-muted); }
.room-dot.active { background: var(--ink); }
.record-list li + li { border-top: 1px solid var(--divider); }
.record {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  width: 100%;
  padding: 10px 0;
  color: var(--text);
  text-align: start;
  text-decoration: none;
}
.record strong, .room-copy strong { font-size: 14px; line-height: 1.4; }
.record-copy strong { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.record small, .room-copy small { display: block; margin-top: 2px; }
.room-copy, .record-copy, .empty { min-width: 0; overflow-wrap: anywhere; }
.time-chip {
  flex: none;
  padding: 1px 6px;
  border: 1px solid color-mix(in srgb, var(--link) 42%, transparent);
  border-radius: 6px;
  background: var(--selection);
  color: var(--link);
  font: 11px/1.4 ui-monospace, monospace;
}
.note-chip { border-color: var(--note-edge); background: var(--note-anchor-bg); color: var(--note-anchor-text); }
.warm-chip { border-color: var(--caution-edge); background: var(--review-bg); color: var(--review-label); }
.more { margin-top: 8px; margin-inline-end: 10px; font-size: 13px; }
@media (max-width: 760px) { .activity { grid-template-columns: minmax(0, 1fr); gap: 16px; margin-top: 16px; } }
@media (max-width: 385px) {
  .room-list li { grid-template-columns: auto minmax(0, 1fr); }
  .room-link { grid-column: 2; justify-self: start; }
}
</style>
