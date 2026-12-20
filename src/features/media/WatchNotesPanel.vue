<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import NoteEditor from '../notes/NoteEditor.vue'
import { notes, timecode, uuid, writeNote, type Anchor, type Note } from '../notes/api'
import { message } from './api'

const props = withDefaults(defineProps<{
  actor: string
  resourceId: string
  active?: boolean
  canLocate?: boolean
  capture?: () => { anchor: Anchor; title: string } | undefined
  snapshotFrame?: () => Promise<string>
  portalTarget?: HTMLElement
}>(), {
  active: true,
  canLocate: false,
})

const emit = defineEmits<{ locate: [positionMs: number] }>()

const editor = ref<InstanceType<typeof NoteEditor>>()
const editForm = ref<InstanceType<typeof NoteEditor>>()
const editingNote = ref<Note>()
const items = ref<Note[]>([])
const nextCursor = ref('')
const loading = ref(false)
const error = ref('')
const deleteTarget = ref<Note>()
const deleteBusy = ref(false)
const deleteError = ref('')
const life = new AbortController()
let listController: AbortController | undefined
let deleteOperation = ''

async function fetchNotes(first: boolean, quiet = false) {
  if (!props.resourceId) {
    listController?.abort()
    items.value = []
    nextCursor.value = ''
    loading.value = false
    error.value = ''
    return
  }
  listController?.abort()
  const controller = new AbortController()
  listController = controller
  const resourceId = props.resourceId
  if (!quiet) loading.value = true
  error.value = ''
  const params = new URLSearchParams({
    q: '',
    room_id: '',
    asset_id: '',
    cursor: first ? '' : nextCursor.value,
    playback_resource_id: resourceId,
  })
  try {
    const page = await notes(params, controller.signal)
    if (controller.signal.aborted || resourceId !== props.resourceId) return
    if (first) {
      items.value = page.items
    } else {
      const seen = new Set(items.value.map(item => item.id))
      items.value.push(...page.items.filter(item => !seen.has(item.id)))
    }
    nextCursor.value = page.next
  } catch (cause) {
    if (!controller.signal.aborted && resourceId === props.resourceId) {
      error.value = message(cause)
    }
  } finally {
    if (resourceId === props.resourceId && listController === controller) {
      loading.value = false
      listController = undefined
    }
  }
}

function refreshQuiet() {
  void fetchNotes(true, true)
}

function loadMore() {
  if (loading.value || !nextCursor.value) return
  void fetchNotes(false)
}

async function startEdit(note: Note) {
  if (editingNote.value?.id === note.id) {
    await nextTick()
    await editForm.value?.focusEditor()
    return
  }
  if (editForm.value && !await editForm.value.flushEdit()) {
    await editForm.value.focusEditor()
    return
  }
  if (!editingNote.value && editor.value && !await editor.value.flushEdit()) {
    await editor.value.focusEditor()
    return
  }
  editingNote.value = note
  await nextTick()
  await editForm.value?.focusEditor()
}

function finishEditing() {
  editingNote.value = undefined
  void nextTick(() => {
    if (props.active) void editor.value?.focusEditor()
  })
}

function handleDeleted() {
  finishEditing()
  refreshQuiet()
}

function askDelete(note: Note) {
  deleteTarget.value = note
  deleteError.value = ''
  deleteOperation = uuid()
}

async function confirmDelete() {
  const target = deleteTarget.value
  if (!target || deleteBusy.value || !props.actor) return
  deleteBusy.value = true
  deleteError.value = ''
  try {
    await writeNote({
      method: 'DELETE',
      id: target.id,
      operation_id: deleteOperation,
      base_revision: target.revision,
      title: target.title,
      body: target.body,
    }, life.signal, props.actor)
    if (editingNote.value?.id === target.id) finishEditing()
    deleteTarget.value = undefined
    await fetchNotes(true, true)
  } catch (cause) {
    if (!life.signal.aborted) deleteError.value = message(cause)
  } finally {
    deleteBusy.value = false
  }
}

watch(() => props.resourceId, () => {
  editingNote.value = undefined
  items.value = []
  nextCursor.value = ''
  void fetchNotes(true)
}, { immediate: true })

onUnmounted(() => {
  life.abort()
  listController?.abort()
})
</script>

<template>
  <section class="watch-notes note-theme-scope" aria-label="本集笔记">
    <template v-if="resourceId">
      <div v-if="editingNote" class="edit-bar">
        <span>正在编辑这条笔记</span>
        <AppButton variant="bare" @click="finishEditing">取消编辑</AppButton>
      </div>
      <NoteEditor
        v-if="!editingNote"
        ref="editor"
        :key="'watch:' + actor + ':' + resourceId"
        :actor="actor"
        :context="'watch/' + resourceId"
        :capture="capture"
        :snapshot-frame="snapshotFrame"
        :active="active && !editingNote"
        :portal-target="portalTarget"
        @saved="refreshQuiet"
      />
      <NoteEditor
        v-else
        ref="editForm"
        :key="'edit:' + actor + ':' + editingNote.id"
        editing
        :initial="editingNote"
        :actor="actor"
        :context="'note/' + editingNote.id"
        :capture="capture"
        :snapshot-frame="snapshotFrame"
        :active="active"
        :portal-target="portalTarget"
        @saved="refreshQuiet"
        @deleted="handleDeleted"
        @finished="finishEditing"
      />
    </template>
    <p v-else class="notes-empty">选择剧集并开始播放后，即可记录当前时间点的笔记。</p>

    <header class="notes-list-head">
      <div>
        <strong>本集笔记</strong>
        <small>私人记录，仅自己可见</small>
      </div>
      <AppButton
        v-if="resourceId"
        variant="bare"
        :busy="loading && !items.length"
        @click="refreshQuiet"
      >
        刷新
      </AppButton>
    </header>

    <p v-if="error" class="notes-error" role="alert">
      {{ error }}
      <AppButton variant="plain" @click="refreshQuiet">重试</AppButton>
    </p>
    <p v-else-if="loading && !items.length" class="notes-empty" role="status">正在读取笔记…</p>
    <div v-else-if="!items.length" class="notes-empty">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5.5 3.8h9l4 4v12.4h-13zM14.5 3.8v4h4M8.5 12h7M8.5 15.5h5" />
      </svg>
      <strong>还没有这一集的笔记</strong>
      <small>在上方写下想法，会自动绑定到当前播放秒数。</small>
    </div>
    <ul v-else class="note-list">
      <li v-for="note in items" :key="note.id" class="note-row">
        <div class="note-row-head">
          <AppButton
            v-if="note.anchor"
            variant="bare"
            class="note-time"
            :disabled="!canLocate"
            :title="canLocate ? '跳转到笔记记录的时间点' : '请等待播放器就绪'"
            @click="note.anchor && emit('locate', note.anchor.position_ms)"
          >
            ◷ {{ timecode(note.anchor.position_ms) }}
          </AppButton>
          <span v-else class="note-time">全局随笔</span>
          <small>{{ note.room_name ? '来自房间 · ' + note.room_name : '在线观看' }}</small>
        </div>
        <AppButton variant="bare" class="note-copy" @click="startEdit(note)">
          <strong v-if="note.title">{{ note.title }}</strong>
          <span class="note-body">{{ note.body }}</span>
        </AppButton>
        <img
          v-if="note.frame"
          class="note-thumb"
          :src="'data:image/jpeg;base64,' + note.frame"
          alt="笔记截图"
          loading="lazy"
        >
        <div class="note-actions">
          <AppButton
            v-if="note.anchor"
            variant="bare"
            :disabled="!canLocate"
            @click="note.anchor && emit('locate', note.anchor.position_ms)"
          >
            定位
          </AppButton>
          <AppButton variant="bare" @click="startEdit(note)">编辑</AppButton>
          <AppButton variant="bare" @click="askDelete(note)">删除</AppButton>
        </div>
      </li>
    </ul>

    <AppButton
      v-if="nextCursor"
      variant="plain"
      class="load-more"
      :busy="loading"
      :disabled="loading"
      @click="loadMore"
    >
      加载更多笔记
    </AppButton>

    <ConfirmDialog
      :open="!!deleteTarget"
      :portal-target="portalTarget"
      title="删除笔记"
      :description="deleteTarget?.body || '删除后无法恢复这条私人笔记。'"
      :busy="deleteBusy"
      confirm-label="删除"
      variant="danger"
      @update:open="open => { if (!open && !deleteBusy) deleteTarget = undefined }"
      @confirm="confirmDelete"
    >
      <p v-if="deleteError" class="delete-error" role="alert">{{ deleteError }}</p>
    </ConfirmDialog>
  </section>
</template>

<style scoped>
.watch-notes {
  display: grid;
  align-content: start;
  gap: 11px;
  min-width: 0;
}

.edit-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 0 6px 9px;
  border-left: 2px solid var(--note-anchor-text);
  color: var(--note-anchor-text);
  font-size: 12px;
}

.edit-bar :deep(.bare-control) {
  min-height: 28px;
  padding: 3px 6px;
  font-size: 11.5px;
  color: var(--note-anchor-text);
}

.notes-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-top: 2px;
  padding-top: 11px;
  border-top: 1px solid var(--divider);
}

.notes-list-head > div {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.notes-list-head strong {
  color: var(--text);
  font-size: 14px;
}

.notes-list-head small {
  color: var(--text-muted);
  font-size: 11px;
}

.notes-list-head :deep(.bare-control) {
  min-height: 28px;
  padding: 3px 5px;
  color: var(--text-muted);
  font-size: 11.5px;
}

.notes-error,
.delete-error {
  margin: 0;
  padding: 6px 0 6px 9px;
  border-left: 2px solid var(--danger-text);
  color: var(--danger-text);
  font-size: 12px;
  line-height: 1.6;
}

.notes-empty {
  display: grid;
  justify-items: center;
  gap: 5px;
  margin: 0;
  padding: 24px 12px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.65;
  text-align: center;
}

.notes-empty svg {
  width: 30px;
  height: 30px;
  padding: 6px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--selection) 76%, transparent);
  fill: none;
  stroke: var(--link);
  stroke-width: 1.35;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.notes-empty strong {
  color: var(--text);
  font-size: 13px;
}

.note-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.note-row {
  padding: 11px 0;
  border-bottom: 1px solid var(--divider);
}

.note-row:last-child {
  border-bottom: 0;
}

.note-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.note-time {
  flex: none;
  min-height: 24px;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--note-anchor-bg);
  color: var(--note-anchor-text);
  font: 600 11px/1.5 Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

button.note-time:disabled {
  opacity: .72;
}

.note-row-head small {
  min-width: 0;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-copy {
  display: grid;
  justify-items: start;
  gap: 4px;
  width: 100%;
  margin-top: 5px;
  padding: 0;
  color: var(--text);
  font: inherit;
  text-align: left;
  white-space: normal;
}

.note-copy strong {
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.note-body {
  display: -webkit-box;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
}

.note-thumb {
  display: block;
  max-width: min(120px, 100%);
  max-height: 80px;
  margin-top: 7px;
  border-radius: 8px;
}

.note-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}

.note-actions :deep(.bare-control) {
  min-height: 28px;
  padding: 3px 4px;
  border-radius: 7px;
  color: var(--text-muted);
  font-size: 11.5px;
}

@media (hover: hover) {
  .note-actions :deep(.bare-control:enabled:hover),
  .notes-list-head :deep(.bare-control:enabled:hover),
  .edit-bar :deep(.bare-control:enabled:hover) {
    color: var(--link);
    background: color-mix(in srgb, var(--selection) 58%, transparent);
  }

  .note-copy:hover strong,
  .note-copy:hover .note-body {
    color: var(--link);
  }
}

.load-more {
  justify-self: center;
  font-size: 12px;
}

@media (pointer: coarse) {
  .note-actions :deep(.bare-control),
  .notes-list-head :deep(.bare-control),
  .edit-bar :deep(.bare-control),
  .note-time {
    min-height: 40px;
  }
}
</style>
