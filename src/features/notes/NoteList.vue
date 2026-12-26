<script setup lang="ts">
import { computed, defineAsyncComponent, onUnmounted, ref, watch } from 'vue'
import { annotationTimecode } from '../rooms/annotationGeometry'
import AppSelect from '../../components/ui/AppSelect.vue'
import AppButton from '../../components/ui/AppButton.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import ShareNoteDialog from './ShareNoteDialog.vue'
import ReceivedShares from './ReceivedShares.vue'
import { exportNotes } from './sharing'
import { note as fetchNote } from './api'
import NoteFrame from './NoteFrame.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { notes, uuid, writeNote, timecode, type Anchor, type Note, type Option } from './api'
import { message } from '../media/api'
import './noteTheme.css'

const props = defineProps<{
  actor?: string
  workspace?: boolean
  showCreate?: boolean
  roomShareRevision?: number
  flushNote?: (id: string) => Promise<boolean>
  removeDraftFrame?: (id: string) => boolean
  publishAnchor?: (n: Note) => Anchor | undefined
  publish?: (anchor: Anchor, text: string, command: string, mark: string) => Promise<void>
  roomId?: string
  currentResource?: string
  revision?: number
  canJump?: (anchor: Anchor) => boolean
  portalTarget?: HTMLElement
}>()
const emit = defineEmits<{
  edit: [note: Note]
  changed: [id: string]
  jump: [anchor: Anchor]
  count: [total: number]
  create: []
}>()
const PersonalPlayer = defineAsyncComponent(() => import('../media/RoomPlayer.vue'))
const sharing = ref<Note>()
const shareRevision = ref(0)
const checking = ref(false)
const exporting = ref(false)
const exportFormat = ref('md')
const chosen = ref<Note[]>([])
const choosing = ref(false)
function toggle(n: Note) {
  chosen.value = chosen.value.some(v => v.id === n.id) ? chosen.value.filter(v => v.id !== n.id) : [...chosen.value, n]
}
async function startShare(n: Note) {
  if (checking.value) return
  checking.value = true
  try {
    if (props.flushNote && !await props.flushNote(n.id)) throw new Error('请先完成保存并处理编辑冲突')
    sharing.value = await fetchNote(n.id, life.signal)
  } catch (e) { notice.value = message(e) } finally { checking.value = false }
}
async function download() {
  if (exporting.value || !chosen.value.length) return
  exporting.value = true
  try {
    const selection = chosen.value.map(n => ({ id: n.id, revision: n.revision }))
    for (const n of selection) {
      if (props.flushNote && !await props.flushNote(n.id)) throw new Error('所选笔记有未保存编辑')
    }
    const file = await exportNotes(selection, exportFormat.value, life.signal)
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = '同幕笔记.' + exportFormat.value
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    notice.value = '已导出 ' + selection.length + ' 条笔记'
    choosing.value = false
    chosen.value = []
  } catch (e) { notice.value = message(e); retry.value++ } finally { exporting.value = false }
}
const reviewing = ref<Note>()
const action = ref<'删除' | '转为公开批注'>('删除')
const selected = ref<Note>()
const actionBody = ref('')
const actionLength = computed(() => Array.from(actionBody.value).length)
const actionError = ref('')
const actionBusy = ref(false)
const notice = ref('')
const life = new AbortController()
onUnmounted(() => life.abort())
let operation = '', mark = '', lastPayload = ''
let publishAt: Anchor | undefined
function openAction(n: Note, kind: typeof action.value) {
  action.value = kind
  actionBody.value = kind === '转为公开批注' ? (n.body.trim() || n.title) : n.body
  publishAt = props.publishAnchor?.(n)
  operation = uuid(); mark = uuid(); lastPayload = ''
  actionError.value = ''; notice.value = ''; selected.value = n
}
async function confirmAction() {
  const n = selected.value
  if (!n || !props.actor || actionBusy.value) return
  if (action.value !== '删除' && !actionBody.value.trim()) { actionError.value = '请输入正文'; return }
  const signature = actionBody.value
  if (signature !== lastPayload) { operation = uuid(); lastPayload = signature }
  actionBusy.value = true
  actionError.value = ''
  try {
    if (action.value === '转为公开批注') {
      if (!publishAt || !props.publish) throw new Error('当前片源无法发布批注')
      if ([...actionBody.value].length > 200) throw new Error('请选择最多 200 字发布为批注')
      await props.publish(publishAt, actionBody.value, operation, mark)
      notice.value = '已发布到房间批注'
    } else {
      await writeNote({
        method: 'DELETE', id: n.id, operation_id: operation, base_revision: n.revision,
        title: n.title, body: n.body,
      }, life.signal, props.actor)
      emit('changed', n.id)
      notice.value = '笔记已删除'
    }
    selected.value = undefined
  } catch (e) { actionError.value = message(e); retry.value++ } finally { actionBusy.value = false }
}
const removingFrames = ref(new Set<string>())
async function removeFrame(n: Note) {
  if (!props.actor || removingFrames.value.has(n.id) || props.removeDraftFrame?.(n.id)) return
  removingFrames.value.add(n.id)
  try {
    await writeNote({
      method: 'PATCH', id: n.id, operation_id: uuid(), base_revision: n.revision,
      title: n.title, body: n.body, frame: '',
    }, life.signal, props.actor)
    notice.value = '截图已移除'
  } catch (e) { if (!life.signal.aborted) notice.value = message(e) } finally { removingFrames.value.delete(n.id); cursor.value = ''; retry.value++ }
}
const query = ref('')
const asset = ref('all')
const room = ref('all')
const scope = ref('current')
const view = ref('all')
const viewTabs = [
  { value: 'all', label: '全部笔记' },
  { value: 'mine', label: '我的记录' },
  { value: 'shared', label: '收到的分享' },
]
const showingShares = computed(() => !!props.workspace && view.value === 'shared')
const resource = computed(() => props.roomId && scope.value === 'current' ? props.currentResource : undefined)
const cursor = ref('')
function updatedTime(timestamp: number) {
  const minutes = Math.floor((Date.now() - timestamp) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小时前`
  return new Date(timestamp).toLocaleDateString()
}
const next = ref('')
const items = ref<Note[]>([])
const rooms = ref<Option[]>([])
const assets = ref<Option[]>([])
const loading = ref(false)
const error = ref('')
const retry = ref(0)
function choices(values: Option[], label: string) {
  return [{ value: 'all', label }, ...values.map(v => ({ value: v.id, label: v.label }))]
}
watch([query, room, asset, scope, resource, () => props.revision], () => { cursor.value = '' }, { flush: 'sync' })
watch([query, room, asset, scope, resource, cursor, () => props.revision, retry], (_, __, cleanup) => {
  const ctrl = new AbortController()
  const before = cursor.value
  loading.value = true; error.value = ''; next.value = ''
  if (!before) items.value = []
  const timer = setTimeout(async () => {
    const filter = new URLSearchParams({
      q: query.value,
      room_id: props.roomId ? (scope.value === 'all' ? '' : props.roomId) : (room.value === 'all' ? '' : room.value),
      asset_id: asset.value === 'all' ? '' : asset.value,
      cursor: before,
    })
    if (props.roomId) filter.set('count_room_id', props.roomId)
    if (resource.value) filter.set('playback_resource_id', resource.value)
    try {
      const page = await notes(filter, ctrl.signal)
      ctrl.signal.throwIfAborted()
      if (page.roomTotal !== undefined) emit('count', page.roomTotal)
      const seen = new Set(items.value.map(n => n.id))
      items.value.push(...page.items.filter(n => !seen.has(n.id)))
      next.value = page.next; rooms.value = page.rooms; assets.value = page.assets
    } catch (e) { if (!ctrl.signal.aborted) error.value = message(e) } finally { if (!ctrl.signal.aborted) loading.value = false }
  }, query.value ? 180 : 0)
  cleanup(() => { clearTimeout(timer); ctrl.abort() })
}, { immediate: true })
</script>

<template>
  <section
    aria-label="笔记列表"
    class="note-theme-scope"
    :class="{ records: roomId, 'workspace-list': workspace }"
  >
    <header v-if="roomId" class="library-head">
      <div><strong>我的笔记</strong><small>私人记录，仅自己可见</small></div>
    </header>

    <div v-if="workspace" class="workspace-filters">
      <div class="workspace-filter-row">
        <label class="search-field">
          <svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="7.7" cy="7.7" r="4.7"/><path d="m11.2 11.2 3.3 3.3"/></svg>
          <input v-model="query" type="search" aria-label="搜索笔记" placeholder="搜索笔记标题或正文...">
        </label>
        <span class="note-filter note-filter--room">
          <AppSelect compact :value="room" :options="choices(rooms, '全部房间')" label="筛选房间" @select="room = $event" />
        </span>
        <span class="note-filter note-filter--asset">
          <AppSelect compact :value="asset" :options="choices(assets, '全部视频')" label="筛选视频" @select="asset = $event" />
        </span>
      </div>
      <div class="workspace-filter-row workspace-filter-row--nav">
        <SlidingSegmented
          v-model="view"
          :options="viewTabs"
          label="笔记范围"
        />
        <div v-if="!showingShares && items.length" class="record-actions">
          <AppButton
            class="export-toggle"
            variant="plain"
            @click="choosing = !choosing; chosen = []"
          >{{ choosing ? '取消选择' : '导出笔记' }}</AppButton>
          <template v-if="choosing">
            <AppSelect
              label="导出格式"
              :value="exportFormat"
              :options="[{ value: 'md', label: 'Markdown' }, { value: 'txt', label: '纯文本' }]"
              @select="exportFormat = $event"
            />
            <AppButton :disabled="!chosen.length" :busy="exporting" @click="download">
              下载所选 {{ chosen.length }} 条
            </AppButton>
          </template>
        </div>
        <AppButton
          v-if="showCreate !== false"
          class="compose-control"
          variant="plain"
          aria-label="写笔记"
          title="写笔记"
          @click="emit('create')"
        >
          <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M9 3v12M3 9h12"/></svg>
          写笔记
        </AppButton>
      </div>
    </div>
    <div v-else class="filters">
      <label class="search-field">
        <svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="7.7" cy="7.7" r="4.7"/><path d="m11.2 11.2 3.3 3.3"/></svg>
        <input v-model="query" type="search" aria-label="搜索笔记" placeholder="搜索标题或正文">
      </label>
      <AppSelect v-if="!roomId" compact :value="room" :options="choices(rooms, '全部房间')" label="筛选房间" @select="room = $event" />
      <AppSelect v-if="roomId && currentResource" compact :value="scope" :menu-host="portalTarget" :options="[{ value: 'current', label: '当前视频' }, { value: 'all', label: '全部视频' }]" label="笔记范围" @select="scope = $event" />
      <AppSelect v-else compact :value="asset" :options="choices(assets, '全部视频')" label="筛选视频" @select="asset = $event" />
    </div>

    <div v-if="!roomId && !showingShares && items.length && !workspace" class="record-actions">
      <AppButton variant="plain" @click="choosing = !choosing; chosen = []">{{ choosing ? '取消选择' : '导出笔记' }}</AppButton>
      <template v-if="choosing">
        <AppSelect label="导出格式" :value="exportFormat" :options="[{ value: 'md', label: 'Markdown' }, { value: 'txt', label: '纯文本' }]" @select="exportFormat = $event" />
        <AppButton :disabled="!chosen.length" :busy="exporting" @click="download">下载所选 {{ chosen.length }} 条</AppButton>
      </template>
    </div>

    <ShareNoteDialog v-if="sharing" :key="sharing.id" :note="sharing" :portal-target="portalTarget" @close="sharing = undefined" @changed="shareRevision++" />

    <ul
      v-if="!showingShares && items.length"
      class="note-records"
      :class="{ 'workspace-note-grid': workspace && !roomId }"
    >
      <li
        v-for="(n, index) in items"
        :key="n.id"
        :class="{ 'workspace-stagger-item': workspace && !roomId }"
        :style="workspace && !roomId ? { '--stagger-index': Math.min(index, 8) } : undefined"
      >
        <template v-if="roomId">
          <label v-if="choosing"><input type="checkbox" :checked="chosen.some(v => v.id === n.id)" :disabled="exporting" @change="toggle(n)">选择 {{ n.title || n.body.slice(0, 20) }}</label>
          <div class="record-meta">
            <AppButton v-if="n.anchor" class="time-chip" variant="bare" :title="'个人回看 · ' + n.media_title" @click="reviewing = n">◷ {{ annotationTimecode(n.anchor.position_ms) }}</AppButton>
            <span v-else class="time-chip">全局随笔</span>
            <small :title="new Date(n.updated_at_ms).toLocaleString()">{{ n.media_title }} · {{ updatedTime(n.updated_at_ms) }}</small>
          </div>
          <AppButton class="note-content" variant="bare" @click="emit('edit', n)">
            <strong v-if="n.title">{{ n.title }}</strong><span class="body-copy">{{ n.body }}</span>
          </AppButton>
          <NoteFrame v-if="n.frame" :frame="n.frame" alt="笔记截图" :disabled="removingFrames.has(n.id)" @remove="removeFrame(n)" />
          <AppButton variant="bare" :disabled="checking" @click="startShare(n)">分享笔记</AppButton>
          <div class="record-actions">
            <AppButton v-if="n.anchor" variant="bare" @click="reviewing = n">跳到此帧</AppButton>
            <AppButton variant="bare" @click="emit('edit', n)">编辑</AppButton>
            <AppButton variant="bare" :disabled="!publishAnchor?.(n)" @click="openAction(n, '转为公开批注')">转为公开批注</AppButton>
            <AppButton variant="bare" @click="openAction(n, '删除')">删除</AppButton>
          </div>
          <AppButton v-if="n.anchor && canJump?.(n.anchor)" variant="bare" :disabled="!canJump(n.anchor)" @click="emit('jump', n.anchor)">带全员跳到此处</AppButton>
        </template>
        <template v-else>
          <label v-if="choosing" class="note-select">
            <input type="checkbox" :checked="chosen.some(v => v.id === n.id)" :disabled="exporting" @change="toggle(n)">
            选择 {{ n.title || n.body.slice(0, 20) }}
          </label>
          <RouterLink class="note-card-main" :to="'/me/notes/' + n.id + '/review'">
            <span class="note-card-head">
              <strong>{{ n.title || n.body.split('\n')[0] || '未命名笔记' }}</strong>
              <span v-if="n.anchor" class="note-anchor" :title="'个人回看 · ' + n.media_title">◷ {{ timecode(n.anchor.position_ms) }}</span>
            </span>
            <span class="note-meta">
              <span class="note-source">{{ n.room_name || '个人笔记' }}<template v-if="n.media_title"> · {{ n.media_title }}</template></span>
              <span>{{ new Date(n.updated_at_ms).toLocaleString() }}</span>
            </span>
            <span v-if="n.body" class="note-excerpt">{{ n.body }}</span>
          </RouterLink>
          <footer class="note-card-foot">
            <AppButton class="share-button" variant="bare" :disabled="checking" @click="startShare(n)">
              <svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="4.5" cy="9" r="2"/><circle cx="13.5" cy="4.5" r="2"/><circle cx="13.5" cy="13.5" r="2"/><path d="m6.3 8 5.4-2.6M6.3 10l5.4 2.6"/></svg>
              分享笔记
            </AppButton>
            <RouterLink class="locate-link" :to="'/me/notes/' + n.id + '/review'">
              {{ n.anchor ? '定位时间点' : '查看笔记' }} <span aria-hidden="true">↗</span>
            </RouterLink>
          </footer>
        </template>
      </li>
    </ul>

    <p v-if="notice" class="note-notice" role="status">{{ notice }}</p>

    <ConfirmDialog
      :open="!!reviewing"
      :portal-target="portalTarget"
      title="个人画面回看"
      :description="(reviewing?.media_title ?? '') + ' · ' + annotationTimecode(reviewing?.anchor?.position_ms ?? 0)"
      :busy="false"
      confirm-label="返回房间"
      @update:open="open => { if (!open) reviewing = undefined }"
      @confirm="reviewing = undefined"
    >
      <PersonalPlayer
        v-if="reviewing?.anchor"
        :key="reviewing.id"
        :video="{ title: reviewing.media_title, playback_resource_id: reviewing.anchor.playback_resource_id }"
        :personal-room="reviewing.anchor.room_id"
        :initial-ms="reviewing.anchor.position_ms"
        @close="reviewing = undefined"
      />
    </ConfirmDialog>

    <ConfirmDialog
      :open="!!selected"
      :portal-target="portalTarget"
      :title="action === '转为公开批注' ? '公开批注' : action + '笔记'"
      :busy="actionBusy"
      :description="action === '转为公开批注' ? '房间可见 · ' + annotationTimecode(publishAt?.position_ms ?? 0) : '删除后无法恢复这条私人笔记。'"
      :confirm-label="action === '删除' ? '删除' : '发布'"
      :variant="action === '删除' ? 'danger' : 'primary'"
      @update:open="open => { if (!open) selected = undefined }"
      @confirm="confirmAction"
    >
      <div v-if="action === '转为公开批注'" class="action-form">
        <div v-if="selected?.title" class="annotation-source"><span>来自笔记</span><b>{{ selected.title }}</b></div>
        <label class="annotation-field">
          <span class="visually-hidden">批注内容</span>
          <textarea v-model="actionBody" rows="4" :disabled="actionBusy" aria-label="批注内容" placeholder="输入批注内容…" />
        </label>
        <div class="field-foot"><span :class="{ over: actionLength > 200 }">{{ actionLength }} / 200</span></div>
      </div>
      <p v-if="actionError" role="alert">{{ actionError }}</p>
    </ConfirmDialog>

    <div v-if="!showingShares && error" class="workspace-state workspace-state--error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="retry++">重试</AppButton>
    </div>
    <div v-else-if="!showingShares && loading && !items.length" class="workspace-state" role="status">正在读取笔记…</div>
    <div v-else-if="!showingShares && !items.length" class="empty-state" :class="{ 'workspace-empty': workspace }">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 3.8h9l4 4v12.4h-13zM14.5 3.8v4h4M8.5 12h7M8.5 15.5h5"/></svg>
      <span>
        <strong>{{ query || room !== 'all' || asset !== 'all' ? '没有匹配的笔记' : workspace ? (view === 'mine' ? '还没有个人记录' : '还没有时间点笔记') : '还没有笔记' }}</strong>
        <small>{{ query || room !== 'all' || asset !== 'all' ? '换个关键词或筛选范围试试' : workspace ? '在共享房间播放画面时记录的想法，将自动归集于此' : '在上方记录此刻的想法，保存后会显示在这里' }}</small>
      </span>
    </div>

    <ReceivedShares
      v-if="!workspace || showingShares"
      class="received-shares"
      :room-id="roomId"
      :revision="shareRevision + (roomShareRevision ?? 0)"
      :start-expanded="workspace && showingShares"
      :embedded="!!roomId || workspace"
      :workspace-mode="!!workspace"
    />

    <AppButton
      v-if="!showingShares && next"
      variant="plain"
      class="load-more"
      :busy="loading"
      @click="cursor = next"
    >
      加载更多笔记
    </AppButton>
  </section>
</template>

<style scoped>
.library-head { display: flex; align-items: center; justify-content: space-between; padding-top: 2px; }
.library-head > div { display: grid; gap: 1px; }
.library-head strong { color: var(--text); font-size: 14px; }
.library-head small { color: var(--text-muted); font-size: 11px; }

.filters { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.search-field {
  display: flex;
  flex: 1 1 13em;
  align-items: center;
  gap: 7px;
  min-width: 0;
  padding: 0 10px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: var(--input-bg);
}
.search-field:focus-within {
  border-color: var(--link);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--link) 16%, transparent);
}
.search-field svg {
  flex: none;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.6;
  stroke-linecap: round;
}
input { min-width: 0; flex: 1; padding: 9px 0; border: 0; outline: 0; background: transparent; color: var(--text); }

.note-records { list-style: none; margin: 0; padding: 0; }
.note-records > li { padding: 13px 0; border-bottom: 1px solid var(--divider); }
.note-records > li:last-child { border-bottom: 0; }
.note-records:not(.workspace-note-grid) a { display: grid; gap: 4px; color: var(--link); text-decoration: none; }
.note-records strong, .note-records .excerpt { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.note-records small, .note-records .excerpt { color: var(--text-muted); }
.note-records small { overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }

.records { display: grid; align-content: start; gap: 10px; }
.records .library-head { margin-top: 4px; padding-top: 12px; border-top: 1px solid var(--divider); }
.records .filters { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 7px; }
.records .note-records { margin-top: 2px; }
.records a { gap: 5px; color: var(--text); }
.record-meta { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 5px; }
.record-meta .time-chip { min-height: 22px; border-radius: 7px; padding: 2px 6px; }
.record-meta small { min-width: 0; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.time-chip { flex: none; color: var(--note-anchor-text); background: var(--note-anchor-bg); border-radius: 6px; padding: 2px 6px; font: 600 12px/1.35 Consolas, monospace; }
.body-copy { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.55; font-size: 14px; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.records li > button { font-size: 12px; margin-top: 5px; }
.records li > .note-content { display: grid; width: 100%; gap: 4px; text-align: start; justify-items: start; color: var(--text); font: inherit; padding: 2px 0; margin: 0 0 4px; min-height: 0; }
.note-content .body-copy { font-weight: 400; }
.record-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; }
.record-actions > :is(a, button) { font-size: 12px; color: var(--text-muted); padding: 3px 0; min-height: 26px; }

.action-form { display: grid; gap: 8px; }
.annotation-source { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 2px 0 4px; color: var(--text-muted); font-size: 11px; }
.annotation-source span { flex: none; }
.annotation-source b { overflow: hidden; color: var(--text); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.annotation-field { display: grid; gap: 7px; }
.annotation-field > span { color: var(--text); font-size: 13px; font-weight: 650; }
.annotation-field textarea { width: 100%; min-height: 112px; resize: vertical; padding: 11px 12px; border: 1px solid var(--divider); border-radius: 12px; outline: 0; background: var(--input-bg); color: var(--text); font: inherit; font-size: 14px; line-height: 1.65; }
.annotation-field textarea:focus { border-color: var(--link); box-shadow: 0 0 0 2px color-mix(in srgb, var(--link) 15%, transparent); }
.field-foot { display: flex; align-items: center; justify-content: flex-end; gap: 12px; margin-top: -2px; }
.field-foot span { flex: none; color: var(--text-muted); font: 600 11px/1.4 Consolas, monospace; }
.field-foot span.over { color: var(--error); }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

.empty-state { display: flex; align-items: flex-start; gap: 11px; padding: 18px 13px; border: 1px dashed var(--divider); border-radius: 12px; color: var(--text-muted); background: color-mix(in srgb, var(--surface) 58%, transparent); }
.empty-state svg { flex: none; width: 24px; height: 24px; fill: none; stroke: var(--text-muted); stroke-width: 1.35; stroke-linecap: round; stroke-linejoin: round; }
.empty-state span { display: grid; gap: 2px; }
.empty-state strong { color: var(--text); font-size: 13px; }
.empty-state small { font-size: 11px; line-height: 1.55; }

@media (pointer: coarse) {
  .record-actions > :is(a, button) { min-height: 44px; }
}
@media (max-width: 420px) {
  .library-head small { display: none; }
}

.workspace-list {
  display: block;
  container-type: inline-size;
  min-width: 0;
}

.workspace-filters {
  display: grid;
  gap: 9px;
  min-width: 0;
  margin-bottom: 13px;
}

.workspace-filter-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.workspace-filters .search-field {
  flex: 1 1 200px;
  max-width: 310px;
  min-height: 36px;
  padding: 0 11px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 999px;
  background: var(--ws-card-soft, transparent);
  transition: border-color 180ms ease, background-color 180ms ease;
}

.workspace-filters .search-field:focus-within {
  border-color: var(--link);
  background: var(--surface);
  box-shadow: none;
}

.workspace-filters .search-field svg { width: 14px; height: 14px; }
.workspace-filters input { padding: 0; font-size: 12px; }
.workspace-filters input::placeholder { color: var(--text-muted); }

.note-filter { display: flex; min-width: 0; }
.note-filter--room { flex: 0 1 150px; }
.note-filter--asset { flex: 0 1 176px; }
.note-filter :deep(.select-control) {
  width: 100%;
  min-width: 0;
  min-height: 36px;
  padding-inline: 12px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 999px;
  background: var(--ws-card-soft, transparent);
  color: var(--text-muted);
  font-size: 12px;
}
.note-filter :deep(.chevron) { width: 7px; height: 7px; }

.workspace-filter-row--nav {
  justify-content: flex-start;
}

.workspace-list .record-actions {
  gap: 7px;
  margin: 0 0 0 auto;
  padding: 0;
  border: 0;
}

.workspace-list .record-actions :deep(.app-button) {
  min-height: 34px;
  padding: 4px 12px;
  font-size: 11.5px;
}

.workspace-list .compose-control {
  min-height: 34px;
  padding: 4px 12px;
  font-size: 11.5px;
}

.workspace-list .compose-control svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
}

.workspace-list .record-actions :deep(.select-control) {
  min-height: 34px;
  font-size: 11.5px;
}

.workspace-note-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin: 0;
  padding: 0;
}

.workspace-note-grid > li {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 16px 16px 12px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 15px;
  background: var(--ws-card, var(--surface));
  box-shadow: var(--ws-shadow, none);
  transition: border-color 180ms ease, box-shadow 220ms var(--ease);
}

.workspace-note-grid > li:last-child { border-bottom: 1px solid var(--ws-border, var(--divider)); }

.note-card-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
  color: var(--text);
  text-decoration: none;
}

.note-card-main:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: 3px;
  border-radius: 8px;
}

.note-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 9px;
  min-width: 0;
}

.note-card-head strong {
  display: -webkit-box;
  overflow: hidden;
  color: var(--text);
  font-size: 13.5px;
  font-weight: 680;
  line-height: 1.45;
  letter-spacing: -.01em;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.note-anchor {
  flex: none;
  padding: 2px 7px;
  border-radius: 7px;
  background: var(--note-anchor-bg);
  color: var(--note-anchor-text);
  font: 600 10px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  white-space: nowrap;
}

.note-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 1px 7px;
  min-width: 0;
  color: var(--text-muted);
  font-size: 10.5px;
  line-height: 1.55;
  font-variant-numeric: tabular-nums;
}

.note-source {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-excerpt {
  display: -webkit-box;
  margin-top: 1px;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  white-space: pre-line;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.note-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
  padding-top: 9px;
  border-top: 1px solid color-mix(in srgb, var(--divider) 64%, transparent);
}

.note-card-foot .share-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 28px;
  margin-left: -6px;
  padding: 3px 6px;
  border-radius: 8px;
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 550;
  line-height: 1;
  transition: color 160ms ease, background-color 160ms ease;
}

.share-button svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.locate-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 4px 2px;
  color: var(--link);
  font-size: 11px;
  font-weight: 620;
  line-height: 1;
  text-decoration: none;
  white-space: nowrap;
}

.note-select {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 0 9px;
  color: var(--text-muted);
  font-size: 11.5px;
}

.note-select input { flex: none; accent-color: var(--link); }

.workspace-state {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 48px;
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 13px;
  background: var(--ws-card-soft, transparent);
  color: var(--text-muted);
  font-size: 12px;
}

.workspace-state--error {
  border-color: color-mix(in srgb, var(--error) 24%, var(--ws-border, var(--divider)));
  color: var(--error);
}

.workspace-state :deep(.app-button) {
  min-height: 30px;
  padding: 3px 10px;
  font-size: 11.5px;
}

.workspace-empty {
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 260px;
  padding: 36px 16px;
  border: 1px dashed var(--ws-border, var(--divider));
  border-radius: 16px;
  background: color-mix(in srgb, var(--surface) 60%, transparent);
  text-align: center;
}

.workspace-empty svg {
  width: 36px;
  height: 36px;
  padding: 7px;
  border-radius: 11px;
  background: color-mix(in srgb, var(--selection) 72%, transparent);
  stroke-width: 1.35;
}

.workspace-empty span {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}

.workspace-empty strong { color: var(--text); font-size: 13px; }
.workspace-empty small { max-width: 380px; font-size: 11.5px; line-height: 1.6; }

.note-notice {
  margin: 8px 0 0;
  color: var(--text-muted);
  font-size: 11.5px;
}

.load-more {
  display: flex;
  margin: 14px auto 0;
  font-size: 12px;
}

.received-shares { margin-top: 2px; }
.workspace-list :deep(.received-shares.workspace-mode) {
  border-top: 0;
  padding-top: 0;
}

@media (hover: hover) {
  .workspace-note-grid > li:hover {
    border-color: var(--ws-border-strong, var(--divider));
  }
  .note-card-main:hover strong { color: var(--link); }
  .note-card-foot .share-button:hover:enabled {
    color: var(--link);
    background: color-mix(in srgb, var(--selection) 62%, transparent);
  }
}

@container (max-width: 590px) {
  .workspace-note-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .workspace-filters .search-field {
    flex-basis: 100%;
    max-width: none;
  }
  .note-filter--room { flex: 1 1 140px; }
  .note-filter--asset { flex: 1 1 160px; }
}

@container (max-width: 420px) {
  .workspace-filter-row--nav .record-actions {
    width: 100%;
    margin-left: 0;
  }
  .workspace-filter-row--nav .compose-control { width: 100%; }
}

@media (max-width: 620px) {
  .workspace-filters input { font-size: 13px; }
  .workspace-filters .search-field { min-height: 40px; }
  .workspace-filter-row--nav > :first-child {
    max-width: 100%;
    overflow-x: auto;
  }
  .note-card-foot .share-button { min-height: 38px; }
  .locate-link { min-height: 38px; }
}

@media (prefers-reduced-motion: reduce) {
  .workspace-note-grid > li,
  .note-card-foot .share-button { transition: none; }
}
</style>
