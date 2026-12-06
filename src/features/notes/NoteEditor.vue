<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { annotationTimecode } from '../rooms/annotationGeometry'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import NoteFrame from './NoteFrame.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { message } from '../media/api'
import { RoomError } from '../rooms/api'
import { note, timecode, uuid, writeNote, type Anchor, type Mutation, type Note } from './api'
import { activeDrafts, loadDraft, persistDraft, type Draft } from './drafts'

const props = defineProps<{ actor: string; context: string; initial?: Note; editing?: boolean; active?: boolean; quick?: boolean; snapshotFrame?: () => Promise<string>; portalTarget?: HTMLElement; capture?: () => { anchor: Anchor; title: string } | undefined }>()
const emit = defineEmits<{ saved: [id: string, title: string]; deleted: []; finished: [] }>()
const key = props.actor + '/' + props.context
const life = new AbortController()
function fresh(n?: Note): Draft {
  return { id: n?.id ?? uuid(), revision: n?.revision ?? 0, title: n?.title ?? '', body: n?.body ?? '',
    frame: n?.frame, global: n?.global, anchor: n?.anchor ?? null, mediaTitle: n?.media_title ?? '', needsAnchor: false }
}
const draft = ref<Draft>(fresh(props.initial))
const ready = ref(false)
const busy = ref(false)
const dirty = ref(false)
const status = ref(props.initial ? '已保存' : '')
const failure = ref('')
const localWarning = ref('')
const deleting = ref(false)
const conflict = ref<Note | null>()
const conflictMode = ref(false)
const needsLogin = ref(false)
const detached = ref(false)
let timer: number | undefined
let retries = 0
let generation = 0
const locked = computed(() => !ready.value || draft.value.pending?.method === 'DELETE')
async function cache(remove = false) {
  try { await persistDraft(key,remove ? undefined : draft.value); localWarning.value = '' }
  catch { localWarning.value = '草稿仅在本页，请在离开前确认保存。' }
}
function schedule(delay = 800) {
  clearTimeout(timer)
  timer = window.setTimeout(() => void save(),delay)
}
function capture() {
  const value = props.capture?.()
  if (value) { draft.value.anchor = value.anchor; draft.value.mediaTitle = value.title }
  draft.value.needsAnchor = !value && !draft.value.global
}
function change() {
  if (!draft.value.revision && !draft.value.anchor && !draft.value.needsAnchor && props.capture && !detached.value && (draft.value.title.trim() || draft.value.body.trim())) capture()
  bodyError.value = false
  generation++
  dirty.value = true
  retries = 0
  status.value = '待保存'
  failure.value = ''
  void cache()
  if (!conflictMode.value && !props.quick && draft.value.body.trim()) schedule()
}
const bodyField = ref<HTMLTextAreaElement>()
const quickField = ref<HTMLInputElement>()
const takingFrame = ref(false)
const bodyError = ref(false)
function focusBody() { (props.quick ? quickField.value : bodyField.value)?.focus() }
watch(() => props.quick && props.active && ready.value, async visible => {
  if (visible) { await nextTick(); focusBody() }
},{immediate:true})
const preview = ref<ReturnType<NonNullable<typeof props.capture>>>()
watch(() => props.active && !!props.capture, (enabled, _, cleanup) => {
  if (!enabled) { preview.value = undefined; return }
  function update() { preview.value = props.capture?.() }
  update()
  const interval = window.setInterval(update,250)
  cleanup(() => window.clearInterval(interval))
},{ immediate:true })
const displayAnchor = computed(() => draft.value.anchor ?? preview.value?.anchor)
let finishGeneration: number | undefined
async function advanceAfterSave() {
  if (finishGeneration !== generation || dirty.value || !draft.value.revision || life.signal.aborted) return
  finishGeneration = undefined
  if (props.editing) {
    emit('finished')
    if (props.initial) return
  }
  newNote()
  status.value = '上一条已保存'
  await nextTick()
  if (props.active !== false) focusBody()
}
function finishNote() {
  if (locked.value || takingFrame.value || conflictMode.value) return
  if (!draft.value.body.trim()) {
    bodyError.value = true
    focusBody()
    return
  }
  if (draft.value.needsAnchor) { capture(); if (draft.value.needsAnchor) return }
  finishGeneration = generation
  if (busy.value) return
  clearTimeout(timer)
  if (dirty.value) void save()
  else void advanceAfterSave()
}
function enterNote(event: KeyboardEvent) {
  if (!props.capture || event.isComposing || event.keyCode === 229 || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
  event.preventDefault()
  void finishNote()
}
function toggleBinding() {
  const d = draft.value
  if (!d.global) {
    if (!d.anchor) capture()
    d.global = true
    d.needsAnchor = false
  } else {
    const current = props.capture?.()
    if (!current) { failure.value = '请等待视频就绪后绑定'; return }
    d.anchor = current.anchor
    d.mediaTitle = current.title
    d.global = false
  }
  d.bindingChanged = true
  if (d.body || d.title) change()
}
async function insertTime() {
  const current = props.capture?.()
  const input = bodyField.value
  if (!current || !input) return
  const stamp = annotationTimecode(current.anchor.position_ms)
  const start = input.selectionStart, end = input.selectionEnd
  draft.value.body = draft.value.body.slice(0,start) + stamp + draft.value.body.slice(end)
  change()
  await nextTick()
  input.focus()
  input.setSelectionRange(start + stamp.length,start + stamp.length)
}
function removeFrame() {
  if (!draft.value.frame || locked.value) return
  draft.value.frame = ''
  change()
}
async function toggleFrame() {
  const d = draft.value
  if (d.frame) { removeFrame(); return }
  if (!props.snapshotFrame || takingFrame.value) return
  const at = props.capture?.()
  if (!at) { failure.value = '请等待视频就绪'; return }
  takingFrame.value = true
  try {
    const frame = await props.snapshotFrame()
    if (life.signal.aborted || draft.value !== d) return
    d.frame = frame
    if (!d.revision && !d.anchor) { d.anchor = at.anchor; d.mediaTitle = at.title }
    change()
  } catch (e) { if (!life.signal.aborted) failure.value = message(e) }
  finally { takingFrame.value = false }
}
function attach() {
  capture()
  if (draft.value.body || draft.value.title) change()
  else bodyField.value?.focus()
}
function detach() {
  draft.value.anchor = null
  draft.value.mediaTitle = ''
  draft.value.needsAnchor = false
  detached.value = true
  draft.value.pending = undefined
  change()
}
function removeReference() {
  if (!draft.value.anchor) return
  delete draft.value.anchor.annotation_id
  change()
}
function reference(anchor: Anchor,title: string) {
  if (dirty.value || busy.value) { failure.value = '请先保存当前草稿，再引用批注。'; return }
  draft.value = fresh()
  draft.value.anchor = anchor
  draft.value.mediaTitle = title
  status.value = ''
  failure.value = ''
}
function syncRecord(id:string,n?:Note) {
  if (draft.value.id !== id || dirty.value || busy.value) return
  draft.value = fresh(n)
  status.value = n ? '已保存' : ''
}
async function flushEdit() {
  if (busy.value) await new Promise<void>(resolve => {
    const stop = watch(busy,value => { if (!value) { stop(); resolve() } })
  })
  if (dirty.value && !conflictMode.value) { clearTimeout(timer); await save() }
  return !dirty.value && !takingFrame.value && !life.signal.aborted
}
async function focusEditor() {
  if (!ready.value) await new Promise<void>(resolve => watch(ready,() => resolve(),{once:true}))
  if (life.signal.aborted) return
  bodyField.value?.scrollIntoView({block:'nearest'})
  focusBody()
}
function removeRecordFrame(id:string) {
  if (id !== draft.value.id) return false
  removeFrame()
  return true
}
defineExpose({ reference, syncRecord, focusEditor, flushEdit, removeRecordFrame, recordId:computed(()=>draft.value.id) })
async function save(method?: 'DELETE') {
  if (busy.value || !ready.value || conflictMode.value || life.signal.aborted) return
  const d = draft.value
  if (!method && !d.pending && (!dirty.value || d.needsAnchor)) return
  if (!method && !d.pending && !d.body.trim()) { failure.value = '请输入笔记正文'; return }
  const original = generation
  const pending: Mutation = d.pending ?? {
    method: method ?? (d.revision ? 'PATCH' : 'POST'), id: d.id, operation_id: uuid(), base_revision: d.revision,
    title: d.title, body: d.body,
    ...(method === 'DELETE' ? {} : { frame: d.frame, global: d.global,
      ...((!d.revision || d.bindingChanged) && d.anchor ? {anchor:d.anchor} : {}) }),
  }
  d.pending = pending
  dirty.value = true
  busy.value = true
  status.value = '保存中'
  failure.value = ''
  await cache()
  try {
    const revision = await writeNote(pending,life.signal,props.actor)
    life.signal.throwIfAborted()
    d.pending = undefined
    d.revision = revision
    if (pending.method === 'DELETE') {
      dirty.value = false
      await cache(true)
      draft.value = fresh()
      status.value = '已删除'
      emit('deleted')
    } else {
      dirty.value = original !== generation || d.body !== pending.body || d.title !== pending.title || d.frame !== pending.frame || !!d.global !== !!pending.global
      if (!dirty.value) d.bindingChanged = false
      status.value = dirty.value ? '待保存' : '已保存'
      await cache(!dirty.value)
      needsLogin.value = false
      emit('saved',d.id,pending.title)
      if (dirty.value) schedule()
    }
  } catch (cause) {
    if (life.signal.aborted) return
    status.value = '保存失败'
    failure.value = message(cause)
    if (cause instanceof RoomError && (cause.code === 'NOTE_CONFLICT' || cause.code === 'NOTE_NOT_FOUND')) {
      conflictMode.value = true
      try { conflict.value = await note(d.id,life.signal) }
      catch (e) { if (e instanceof RoomError && e.status === 404) conflict.value = null; else { conflictMode.value = false; failure.value = message(e) } }
    } else if (cause instanceof RoomError && cause.status >= 400 && cause.status < 500) {
      needsLogin.value = cause.status === 401
      if (!needsLogin.value) { d.pending = undefined; await cache() }
    } else if (++retries <= 2) schedule(retries * 1500)
  } finally {
    busy.value = false
    deleting.value = false
    if (pending.method !== 'DELETE') await advanceAfterSave()
  }
}
function resolve(choice: 'server' | 'merge' | 'copy') {
  const server = conflict.value
  conflictMode.value = false
  draft.value.pending = undefined
  if (choice === 'server' && server) {
    draft.value = fresh(server); dirty.value = false; void cache(true); status.value = '已保存'; failure.value = ''; return
  }
  if (choice === 'merge' && server) draft.value.revision = server.revision
  else { draft.value.id = uuid(); draft.value.revision = 0 }
  change()
}
function newNote() {
  if (dirty.value || busy.value) return
  draft.value = fresh()
  detached.value = false
  status.value = ''; failure.value = ''
}
function warn(e: BeforeUnloadEvent) { if (dirty.value) e.preventDefault() }
function confirmLeave() { return !dirty.value || window.confirm('笔记尚未保存到服务器，确定离开？') }
onBeforeRouteLeave(confirmLeave)
onBeforeRouteUpdate((to,from) => to.path === from.path || confirmLeave())
watch(dirty,value => {
  if (value) activeDrafts.add(key)
  else activeDrafts.delete(key)
},{flush:'sync'})
onMounted(async () => {
  window.addEventListener('beforeunload',warn)
  try {
    const restored = await loadDraft(key)
    if (restored && !life.signal.aborted) { draft.value = restored; dirty.value = true; status.value = '待保存'; if (!props.quick || restored.pending) schedule(100) }
  } catch { localWarning.value = '草稿仅在本页，请在离开前确认保存。' }
  finally { ready.value = true }
})
onUnmounted(() => { life.abort(); clearTimeout(timer); activeDrafts.delete(key); window.removeEventListener('beforeunload',warn) })
</script>
<template>
  <section class="note-editor" :class="{compact:!!props.capture,quick}" :aria-label="quick ? '快捷私人笔记' : '私人笔记编辑'">
    <div v-if="quick" class="quick-row"><span class="time-chip">{{ displayAnchor ? '@ '+annotationTimecode(displayAnchor.position_ms) : '随手记' }}</span>
      <input ref="quickField" v-model="draft.body" :disabled="locked" aria-label="随手记正文" placeholder="随手记，Enter 保存…" @input="change" @keydown.enter="enterNote">
      <span v-if="status" class="quick-status" role="status" :title="status">{{ status.includes('已保存') ? '已存' : status }}</span>
      <AppButton variant="bare" :disabled="locked || busy" @click="finishNote">保存 ↵</AppButton>
    </div>
    <header v-else><span class="privacy"><svg v-if="props.capture" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>仅自己可见<span v-if="portalTarget?.matches(':fullscreen,.theater')"> · 全屏同步</span></span><span role="status" :class="{synced:status.includes('已保存')}">{{ status }}</span></header>
    <div v-if="!quick" class="compose-fields">
      <div v-if="props.capture" class="note-meta"><AppButton variant="bare" class="time-chip" :aria-pressed="!draft.global" :title="draft.global ? '绑定当前秒数' : '改为全局随笔'" :disabled="locked || busy || !!draft.pending" @click="toggleBinding">{{ draft.global ? '全局随笔' : displayAnchor ? '@ ' + annotationTimecode(displayAnchor.position_ms) : '绑定当前秒数' }}</AppButton><small>{{ draft.mediaTitle || preview?.title }}</small></div>
      <p v-else-if="draft.anchor" class="anchor">{{ draft.mediaTitle }} · {{ timecode(draft.anchor.position_ms) }}</p>
      <small v-if="draft.anchor?.annotation_id">{{ initial?.reference_state === 'deleted' ? '原批注已删除' : '引用批注' }}</small>
      <label><span :class="{'visually-hidden':props.capture}">标题（可选）</span><input v-model="draft.title" :disabled="locked" maxlength="120" :placeholder="props.capture ? '标题（可选）' : undefined" @input="change" @keydown.enter="enterNote"></label>
      <label><span :class="{'visually-hidden':props.capture}">笔记正文</span><textarea ref="bodyField" v-model="draft.body" :aria-invalid="bodyError" required :disabled="locked" :rows="props.capture ? 3 : 5" :placeholder="props.capture ? '正文（必填）：只写正文即可保存，Enter 保存并开始下一条…' : '记下此刻的想法…'" @keydown.enter="enterNote" @input="change"/></label>
      <NoteFrame v-if="draft.frame" :frame="draft.frame" alt="此条笔记的截图" :disabled="locked" @remove="removeFrame"/>
      <div v-if="props.capture" class="compose-actions">
        <AppButton variant="plain" :disabled="locked || !preview" title="在正文光标处插入时间戳" @click="insertTime">+ {{ timecode(preview?.anchor.position_ms ?? 0) }}</AppButton>
        <AppButton variant="plain" :aria-pressed="!!draft.frame" :busy="takingFrame" :disabled="locked || (!draft.frame && !preview)" @click="toggleFrame">截图</AppButton>
        <AppButton :disabled="locked || takingFrame || conflictMode" @click="finishNote">{{ editing ? '保存修改 ↵' : '保存笔记 ↵' }}</AppButton></div>
    </div>
    <p v-if="bodyError" role="alert">请输入正文，标题可留空。</p>
    <p v-if="draft.needsAnchor">当前画面尚未就绪。<AppButton variant="plain" @click="attach">绑定当前画面</AppButton></p>
    <AppButton v-if="!draft.revision && !draft.pending && draft.anchor?.annotation_id && failure" variant="bare" @click="removeReference">移除批注引用并保留时间点</AppButton>
    <AppButton v-if="!draft.revision && !draft.pending && (draft.needsAnchor || (draft.anchor && failure))" variant="bare" @click="detach">仅保存文字</AppButton>
    <p v-if="localWarning" role="alert">{{ localWarning }}</p>
    <p v-if="failure" role="alert">{{ failure }} <RouterLink v-if="needsLogin" :to="{name:'login',query:{redirect:$route.fullPath}}">重新登录</RouterLink></p>
    <section v-if="conflictMode"><strong>{{ conflict ? '服务器上的版本' : '原笔记已删除' }}</strong>
      <p class="server-text">{{ conflict?.title }} {{ conflict?.body }}</p>
      <AppButton v-if="conflict" variant="plain" @click="resolve('server')">采用服务器版本</AppButton>
      <AppButton v-if="conflict" variant="plain" @click="resolve('merge')">保存上方编辑内容</AppButton>
      <AppButton variant="plain" @click="resolve('copy')">另存为新笔记</AppButton>
    </section>
    <footer v-else>
      <AppButton v-if="dirty && (!props.capture || failure)" :busy="busy" :disabled="draft.needsAnchor" @click="save()">{{ failure ? '重试保存' : '立即保存' }}</AppButton>
      <AppButton v-if="draft.revision && !initial && !props.capture" variant="plain" :disabled="dirty || busy" @click="newNote">写下一条</AppButton>
      <AppButton v-if="draft.revision && !props.capture" variant="bare" :disabled="dirty || busy" @click="deleting=true">删除笔记</AppButton>
    </footer>
    <ConfirmDialog v-model:open="deleting" :portal-target="portalTarget" title="删除笔记" description="这条私人笔记将从你的账号中删除。" variant="danger" :busy="busy" @confirm="save('DELETE')"/>
  </section>
</template>
<style scoped>
.note-editor { display:grid; gap:10px; padding-block:16px; }
header,footer { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
header { justify-content:space-between; }
header span,.anchor { color:var(--text-muted); font-size:13px; }
.anchor { font-variant-numeric:tabular-nums; }
label { display:grid; gap:4px; font-size:14px; }
input,textarea { width:100%; min-width:0; padding:10px; border:1px solid var(--divider); border-radius:13px; background:var(--surface); color:var(--text); font:inherit; }
textarea { resize:vertical; }
p { margin:0; }
.server-text { white-space:pre-wrap; overflow-wrap:anywhere; }
[role=alert] { color:var(--error); }
.compose-fields { display:grid; gap:10px; min-width:0; }
.privacy,.compose-actions,.note-meta { display:flex; align-items:center; gap:6px; }
.privacy svg { width:14px; height:14px; fill:none; stroke:currentColor; stroke-width:1.5; }
.compact { padding:0; gap:8px; }
.compact header span { font-size:12px; }
.compact .compose-fields { gap:6px; border:1px solid var(--divider); border-radius:13px; background:var(--surface); padding:12px; }
.note-meta,.compose-actions { justify-content:space-between; }
.note-meta small { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-muted); }
.time-chip { flex:none; padding:2px 8px; border-radius:20px; background:var(--note-anchor-bg); color:var(--note-anchor-text); font:600 12px/1.35 Consolas,monospace; }
.compact input,.compact textarea { padding:3px 1px; background:transparent; border:0; border-radius:3px; }
.compact textarea { line-height:1.6; }
.compact input::placeholder,.compact textarea::placeholder { color:var(--text-muted); opacity:1; }
.compose-actions { flex-wrap:wrap; justify-content:flex-start; padding-top:8px; border-top:1px solid var(--divider); }
.compose-actions button { min-height:30px; padding:3px 9px; font-size:12px; }
.compact header .synced { color:var(--ink); }
.compose-actions button[data-variant=primary] {margin-inline-start:auto;background:var(--note-anchor-bg);color:var(--note-anchor-text);border-color:var(--note-anchor-text);border-radius:8px;}
.synced::before { content:'●'; margin-right:4px; }
.compact footer:empty { display:none; }
.visually-hidden { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
@media(pointer:coarse){ .compose-actions button { min-height:44px; } }
.compact .compose-fields {background:linear-gradient(145deg,var(--note-sheen),transparent 70%),var(--note-paper);border-color:var(--note-edge);box-shadow:inset 0 1px 0 var(--note-edge);}
.compact .note-meta .time-chip {min-height:24px;border-radius:20px;padding:2px 8px;}
.compact textarea {field-sizing:content;min-height:4.5em;max-height:min(26dvh,12em);resize:none;}
.quick-row {display:flex;gap:8px;align-items:center;}
.quick-row input {flex:1;min-width:0;border:0;background:transparent;color:inherit;}
.quick-row button {flex:none;color:var(--note-anchor-text);}
.quick-status {flex:none;color:var(--ink);font-size:12px;}
.quick-row input:focus-visible,.compact .compose-fields :is(textarea,input):focus-visible {outline:0;box-shadow:inset 0 -1px var(--note-anchor-text);}
.compact .compose-fields:focus-within {border-color:var(--note-anchor-text);}
.quick-row input {border-radius:0;}
@media(max-width:420px){.quick-row {gap:4px}.quick-row .time-chip {font-size:10px;}}
</style>
