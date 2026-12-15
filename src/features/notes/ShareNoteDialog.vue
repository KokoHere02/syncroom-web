<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { message, record } from '../media/api'
import { commandAttempt, request, RoomError } from '../rooms/api'
import { timecode, type Note } from './api'
import { shares, sharedText, type Share } from './sharing'

type ShareScope = 'user' | 'room'
type FeedbackTone = 'success' | 'error' | ''

const props = defineProps<{ note: Note; portalTarget?: HTMLElement }>()
const emit = defineEmits<{ close: []; changed: [] }>()

const current = ref<Share[]>([])
const next = ref('')
const scope = ref<ShareScope | ''>(props.note.source_room ? 'room' : 'user')
const recipient = ref('')
const submitting = ref(false)
const listLoading = ref(false)
const loadingMore = ref(false)
const listError = ref('')
const retryCursor = ref('')
const feedback = ref('')
const feedbackTone = ref<FeedbackTone>('')
const recipientInvalid = ref(false)
const revokingIds = ref<Set<string>>(new Set())
const attempt = commandAttempt()
const life = new AbortController()
let listToken = 0
onUnmounted(() => life.abort())

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

function initialScope(): ShareScope {
  return props.note.source_room ? 'room' : 'user'
}
function normalize(value: string) {
  return value.replace(/\s+/g, ' ').trim()
}
const cleanTitle = computed(() => sharedText(props.note.title.trim()))
const cleanBody = computed(() => sharedText(props.note.body.trim()))
const displayTitle = computed(() => cleanTitle.value)
const displayBody = computed(() => {
  if (cleanTitle.value && normalize(cleanTitle.value) === normalize(cleanBody.value)) return ''
  return cleanBody.value
})
const sourceLabel = computed(() => {
  const media = sharedText(props.note.media_title || '')
  if (props.note.anchor) return (media || '视频时间点') + ' · ' + timecode(props.note.anchor.position_ms)
  if (props.note.room_name) return '来自 ' + sharedText(props.note.room_name)
  return '私人笔记'
})
const options = computed<{ value: ShareScope; label: string; description: string }[]>(() => [
  { value: 'user', label: '指定用户', description: '通过用户名或用户 ID 单独分享' },
  ...(props.note.source_room
    ? [{
        value: 'room' as const,
        label: '来源房间' + (props.note.room_name ? ' · ' + sharedText(props.note.room_name) : ''),
        description: '来源房间当前及之后加入的有效成员均可查看',
      }]
    : []),
])
const target = computed(() => scope.value === 'room' ? props.note.source_room ?? '' : recipient.value.trim())
const canConfirm = computed(() => !!scope.value && !!target.value)

function clearFeedback() {
  feedback.value = ''
  feedbackTone.value = ''
  recipientInvalid.value = false
}
function setFeedback(text: string, tone: FeedbackTone) {
  feedback.value = text
  feedbackTone.value = tone
}
function formatDate(timestamp: number) {
  return dateFormat.format(timestamp)
}
function shareTargetTitle(item: Share) {
  return item.scope === 'room' ? '来源房间' : '指定用户'
}
function shareTargetDetail(item: Share) {
  if (item.scope === 'room') return props.note.room_name || '当前房间成员'
  return item.target
}
function setRevoking(id: string, active: boolean) {
  const nextSet = new Set(revokingIds.value)
  if (active) nextSet.add(id)
  else nextSet.delete(id)
  revokingIds.value = nextSet
}

async function load(cursor: string, token: number) {
  const page = await shares(props.note.id, '', cursor, life.signal)
  if (token !== listToken || life.signal.aborted) return
  current.value = cursor
    ? [...current.value, ...page.items.filter(item => !current.value.some(existing => existing.id === item.id))]
    : page.items
  next.value = page.next
}
async function list(cursor = '') {
  const token = ++listToken
  listError.value = ''
  if (cursor) loadingMore.value = true
  else listLoading.value = true
  try {
    await load(cursor, token)
    if (token === listToken) retryCursor.value = ''
  } catch (cause) {
    if (token === listToken && !life.signal.aborted) {
      retryCursor.value = cursor
      listError.value = message(cause)
    }
  } finally {
    if (token === listToken) {
      listLoading.value = false
      loadingMore.value = false
    }
  }
}
watch(() => props.note.id, () => {
  listToken++
  current.value = []
  next.value = ''
  scope.value = initialScope()
  recipient.value = ''
  clearFeedback()
  listError.value = ''
  retryCursor.value = ''
  revokingIds.value = new Set()
  attempt.clear()
  void list()
}, { immediate: true })

async function submit() {
  if (submitting.value || !canConfirm.value) return
  submitting.value = true
  clearFeedback()
  const recipientShare = scope.value === 'user'
  try {
    const payload = { scope: scope.value, target: target.value, revision: props.note.revision }
    const path = '/me/notes/' + props.note.id + '/shares'
    const data = await request(path, life.signal, { ...payload, operation_id: attempt.prepare(path, payload).command_id })
    if (!record(data) || typeof data.id !== 'string') throw new Error('无法确认分享')
    attempt.clear()
    scope.value = initialScope()
    recipient.value = ''
    emit('changed')
    await list()
    setFeedback('已分享所预览的版本', 'success')
  } catch (cause) {
    recipientInvalid.value = recipientShare && cause instanceof RoomError && cause.code === 'RECIPIENT_INVALID'
    setFeedback(message(cause), 'error')
  } finally {
    submitting.value = false
  }
}

async function revoke(id: string) {
  if (revokingIds.value.has(id)) return
  setRevoking(id, true)
  clearFeedback()
  try {
    await request('/me/notes/' + props.note.id + '/shares/' + id, life.signal, {}, 'DELETE')
    current.value = current.value.filter(item => item.id !== id)
    emit('changed')
    setFeedback('已撤回分享', 'success')
  } catch (cause) {
    setFeedback(message(cause), 'error')
  } finally {
    setRevoking(id, false)
  }
}
</script>

<template>
  <ConfirmDialog
    open
    size="wide"
    title="分享笔记"
    description="接收方可以复制已读文字。撤回后将停止后续访问。"
    :confirm-label="submitting ? '正在分享…' : '确认分享'"
    :portal-target="portalTarget"
    :busy="submitting"
    :disabled="!canConfirm"
    @confirm="submit"
    @update:open="open => { if (!open) emit('close') }"
  >
    <div class="share-dialog">
      <p
        v-if="feedback"
        id="note-share-feedback"
        class="dialog-feedback"
        :class="feedbackTone"
        :role="feedbackTone === 'error' ? 'alert' : 'status'"
      >
        {{ feedback }}
      </p>
      <section class="preview-card" aria-labelledby="share-preview-title">
        <header class="section-heading">
          <span id="share-preview-title">笔记预览</span>
          <small>将分享已保存的版本</small>
        </header>
        <div class="preview-paper">
          <h3 v-if="displayTitle">{{ displayTitle }}</h3>
          <p v-if="displayBody" class="preview-body">{{ displayBody }}</p>
          <p v-if="!displayTitle && !displayBody" class="preview-empty">这条笔记没有可预览文字。</p>
        </div>
        <p class="preview-meta">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.2h11v7.6h-11zM5.2 12v1.6l2.6-1.6"/></svg>
          <span>{{ sourceLabel }}</span>
        </p>
      </section>

      <section class="scope-section" aria-labelledby="share-scope-title">
        <header class="section-heading">
          <span id="share-scope-title">分享范围</span>
          <small>选择可读取这条笔记的人</small>
        </header>
        <fieldset class="scope-fieldset">
          <legend class="visually-hidden">分享范围</legend>
          <div class="scope-options">
            <label
              v-for="option in options"
              :key="option.value"
              class="scope-option"
              :class="{ selected: scope === option.value, disabled: submitting }"
            >
              <input
                v-model="scope"
                class="radio-input"
                type="radio"
                name="note-share-scope"
                :value="option.value"
                :disabled="submitting"
                @change="clearFeedback"
              >
              <span class="radio-mark" aria-hidden="true" />
              <span class="scope-copy">
                <strong>{{ option.label }}</strong>
                <small>{{ option.description }}</small>
              </span>
            </label>
          </div>
        </fieldset>
        <div v-if="scope === 'user'" class="recipient-field">
          <label for="note-share-recipient">接收人</label>
          <input
            id="note-share-recipient"
            v-model.trim="recipient"
            type="text"
            autocomplete="off"
            placeholder="用户名或用户 ID"
            :disabled="submitting"
            :aria-invalid="recipientInvalid || undefined"
            :aria-errormessage="recipientInvalid ? 'note-share-feedback' : undefined"
            :aria-describedby="recipientInvalid ? 'note-share-recipient-help note-share-feedback' : 'note-share-recipient-help'"
            @input="clearFeedback"
          >
          <small id="note-share-recipient-help">仅该账号可查看这条笔记，分享文字不支持对方再次转发。</small>
        </div>
        <p v-else-if="scope === 'room'" class="scope-explain">
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 7.1v4M8 4.9h.01"/></svg>
          <span>来源房间当前及之后加入的有效成员都可查看。</span>
        </p>
        <p v-else class="scope-explain plain">请选择分享范围后再确认。</p>
      </section>

      <section class="existing-section" aria-labelledby="existing-shares-title">
        <header class="section-heading">
          <span id="existing-shares-title">已分享范围</span>
          <small v-if="current.length">{{ current.length }} 项</small>
        </header>
        <p v-if="listError" class="inline-message error" role="alert">
          {{ listError }}
          <AppButton variant="bare" :busy="listLoading || loadingMore" :disabled="listLoading || loadingMore"
            @click="list(retryCursor)">{{ retryCursor ? '重试加载更多' : '重试' }}</AppButton>
        </p>
        <div v-if="listLoading && !current.length" class="shares-state" role="status">正在读取已分享范围…</div>
        <div v-else-if="!current.length && !listError" class="shares-state empty">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.2 3.6h7l2.6 2.8v10H5.2zM12.2 3.8v2.8h2.5M7.5 9.2h5M7.5 12.1h3.6"/></svg>
          <span><strong>尚未分享</strong><small>创建分享后会显示在这里，可随时撤回。</small></span>
        </div>
        <ul v-else-if="current.length" class="share-list" aria-label="已分享范围">
          <li v-for="item in current" :key="item.id" class="share-row">
            <span class="share-row-icon" aria-hidden="true">
              <svg v-if="item.scope === 'room'" viewBox="0 0 18 18"><circle cx="5" cy="9" r="2"/><circle cx="13" cy="4.5" r="2"/><circle cx="13" cy="13.5" r="2"/><path d="m6.8 8 4.4-2.5M6.8 10l4.4 2.5"/></svg>
              <svg v-else viewBox="0 0 18 18"><circle cx="9" cy="6" r="2.6"/><path d="M4 14.8a5 5 0 0 1 10 0"/></svg>
            </span>
            <span class="share-row-copy">
              <strong>{{ shareTargetTitle(item) }}</strong>
              <small :title="shareTargetDetail(item)">{{ shareTargetDetail(item) }} · {{ formatDate(item.created_at_ms) }}</small>
            </span>
            <AppButton
              variant="bare"
              class="revoke"
              :busy="revokingIds.has(item.id)"
              :disabled="revokingIds.has(item.id)"
              @click="revoke(item.id)"
            >
              {{ revokingIds.has(item.id) ? '撤回中…' : '撤回' }}
            </AppButton>
          </li>
        </ul>
        <AppButton
          v-if="next"
          variant="bare"
          class="more-shares"
          :busy="loadingMore"
          :disabled="loadingMore"
          @click="list(next)"
        >
          {{ loadingMore ? '正在读取…' : '加载更多分享范围' }}
        </AppButton>
      </section>

    </div>
  </ConfirmDialog>
</template>

<style scoped>
.share-dialog { display:grid; gap:16px; min-width:0; color:var(--text); }
.section-heading { display:flex; align-items:baseline; justify-content:space-between; gap:12px; margin-bottom:8px; }
.section-heading span { color:var(--text); font-size:13px; font-weight:650; }
.section-heading small { flex:none; color:var(--text-muted); font-size:11px; font-weight:400; }
.preview-card { display:grid; gap:7px; min-width:0; }
.preview-paper {
  display:grid;
  gap:6px;
  max-height:min(220px,28dvh);
  overflow:auto;
  overscroll-behavior:contain;
  padding:12px 14px;
  border:1px solid var(--note-edge,var(--divider));
  border-radius:13px;
  background:linear-gradient(145deg,var(--note-sheen,transparent),transparent 70%),var(--note-paper,var(--surface));
}
.preview-paper h3 { margin:0; color:var(--text); font-size:16px; line-height:1.5; overflow-wrap:anywhere; }
.preview-body { margin:0; color:var(--text); font-size:14px; line-height:1.75; overflow-wrap:anywhere; white-space:pre-wrap; }
.preview-empty { margin:0; color:var(--text-muted); font-size:13px; }
.preview-meta { display:flex; align-items:center; gap:5px; margin:0; color:var(--text-muted); font-size:11px; line-height:1.55; overflow-wrap:anywhere; }
.preview-meta svg { flex:none; width:14px; height:14px; fill:none; stroke:currentColor; stroke-width:1.4; stroke-linecap:round; stroke-linejoin:round; }
.scope-fieldset { min-width:0; margin:0; padding:0; border:0; }
.scope-options { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
.scope-option {
  position:relative;
  display:grid;
  grid-template-columns:17px minmax(0,1fr);
  align-items:start;
  gap:9px;
  padding:11px 12px;
  border:1px solid var(--divider);
  border-radius:12px;
  background:color-mix(in srgb,var(--surface) 74%,transparent);
  cursor:pointer;
  transition:border-color 150ms var(--ease),background-color 150ms var(--ease),box-shadow 150ms var(--ease);
}
.scope-option:has(.radio-input:focus-visible) { outline:2px solid var(--link); outline-offset:2px; }
.scope-option.selected {
  border-color:var(--link);
  background:color-mix(in srgb,var(--selection) 82%,var(--surface));
  box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--link) 24%,transparent);
}
.scope-option.disabled { cursor:default; opacity:.62; }
.radio-input { position:absolute; width:1px; height:1px; opacity:0; pointer-events:none; }
.radio-mark {
  display:grid;
  place-items:center;
  width:16px;
  height:16px;
  margin-top:2px;
  border:1.5px solid var(--text-muted);
  border-radius:50%;
  transition:border-color 150ms var(--ease);
}
.radio-input:checked + .radio-mark { border-color:var(--link); }
.radio-input:checked + .radio-mark::after { content:''; width:8px; height:8px; border-radius:50%; background:var(--link); }
.scope-copy { display:grid; gap:2px; min-width:0; }
.scope-copy strong { color:var(--text); font-size:13px; line-height:1.5; overflow-wrap:anywhere; }
.scope-copy small { color:var(--text-muted); font-size:11px; line-height:1.55; }
.recipient-field { display:grid; gap:6px; margin-top:10px; }
.recipient-field label { color:var(--text); font-size:12px; font-weight:650; }
.recipient-field input {
  width:100%;
  min-height:40px;
  padding:9px 11px;
  border:1px solid var(--divider);
  border-radius:12px;
  outline:0;
  background:var(--input-bg);
  color:var(--text);
  font:inherit;
  font-size:14px;
  transition:border-color 150ms var(--ease),box-shadow 150ms var(--ease);
}
.recipient-field input:focus { border-color:var(--link); box-shadow:0 0 0 2px color-mix(in srgb,var(--link) 16%,transparent); }
.recipient-field input[aria-invalid="true"] { border-color:var(--danger-edge); box-shadow:0 0 0 2px color-mix(in srgb,var(--danger-edge) 24%,transparent); }
.recipient-field input::placeholder { color:var(--text-muted); opacity:.82; }
.recipient-field input:disabled { opacity:.65; }
.recipient-field small { color:var(--text-muted); font-size:11px; line-height:1.55; }
.scope-explain {
  display:flex;
  align-items:flex-start;
  gap:6px;
  margin:10px 0 0;
  padding:8px 10px;
  border-radius:10px;
  background:color-mix(in srgb,var(--selection) 58%,transparent);
  color:var(--text-muted);
  font-size:11px;
  line-height:1.6;
}
.scope-explain svg { flex:none; width:14px; height:14px; margin-top:2px; fill:none; stroke:currentColor; stroke-width:1.4; stroke-linecap:round; }
.scope-explain.plain { padding:0; background:transparent; }
.existing-section { padding-top:12px; border-top:1px solid var(--divider); }
.shares-state {
  display:flex;
  align-items:center;
  gap:8px;
  min-height:48px;
  padding:10px 12px;
  border:1px dashed var(--divider);
  border-radius:11px;
  color:var(--text-muted);
  font-size:12px;
  line-height:1.55;
}
.shares-state.empty { justify-content:flex-start; }
.shares-state.empty svg { flex:none; width:22px; height:22px; fill:none; stroke:currentColor; stroke-width:1.35; stroke-linecap:round; stroke-linejoin:round; }
.shares-state.empty span { display:grid; gap:1px; }
.shares-state.empty strong { color:var(--text); font-size:12px; }
.shares-state.empty small { color:var(--text-muted); font-size:11px; }
.share-list { display:grid; gap:6px; margin:0; padding:0; list-style:none; }
.share-row {
  display:grid;
  grid-template-columns:28px minmax(0,1fr) auto;
  align-items:center;
  gap:9px;
  padding:7px 8px 7px 9px;
  border:1px solid var(--divider);
  border-radius:11px;
  background:color-mix(in srgb,var(--surface) 74%,transparent);
}
.share-row-icon { display:grid; place-items:center; width:28px; height:28px; border-radius:8px; color:var(--link); background:var(--selection); }
.share-row-icon svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:1.4; stroke-linecap:round; stroke-linejoin:round; }
.share-row-copy { display:grid; gap:1px; min-width:0; }
.share-row-copy strong { color:var(--text); font-size:12.5px; font-weight:650; }
.share-row-copy small { overflow:hidden; color:var(--text-muted); font-size:11px; text-overflow:ellipsis; white-space:nowrap; }
.revoke { flex:none; min-height:30px; padding:3px 7px; border-radius:7px; color:var(--text-muted); font-size:11px; }
.revoke:disabled { opacity:.55; }
.more-shares { justify-self:start; min-height:30px; margin-top:6px; padding:4px 8px; color:var(--link); font-size:12px; }
.inline-message { display:flex; align-items:center; flex-wrap:wrap; gap:4px 8px; margin:0; padding:8px 10px; border-radius:10px; font-size:12px; line-height:1.55; }
.inline-message.error { color:var(--error); background:var(--danger-bottom); }
.dialog-feedback { position:sticky; top:0; z-index:4; margin:0; padding:9px 11px; border:1px solid var(--divider); border-radius:10px; box-shadow:0 8px 24px -18px #000; font-size:12px; line-height:1.6; overflow-wrap:anywhere; }
.dialog-feedback.success { border-color:var(--allow-edge); color:var(--allow-text); background:var(--allow-top); }
.dialog-feedback.error { border-color:var(--danger-edge); color:var(--error); background:var(--danger-bottom); }
.visually-hidden { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
@media (hover:hover) {
  .scope-option:not(.disabled):hover { border-color:color-mix(in srgb,var(--link) 46%,var(--divider)); }
  .revoke:enabled:hover { color:var(--danger-text); background:var(--danger-bottom); }
}
@media (max-width:520px) {
  .scope-options { grid-template-columns:minmax(0,1fr); }
}
@media (max-width:360px) {
  .share-row { grid-template-columns:26px minmax(0,1fr) auto; gap:7px; }
  .share-row-icon { width:26px; height:26px; }
}
@media (pointer:coarse) {
  .recipient-field input { min-height:44px; font-size:16px; }
  .scope-option { min-height:52px; }
  .revoke,.more-shares,.inline-message :deep(.bare-control) { min-height:44px; }
}
@media (prefers-reduced-motion:reduce) {
  .scope-option,.radio-mark,.recipient-field input { transition:none; }
}
</style>
