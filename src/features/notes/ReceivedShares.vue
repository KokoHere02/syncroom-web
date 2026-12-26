<script setup lang="ts">
import { defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { message } from '../media/api'
import { RoomError } from '../rooms/api'
import { shares, readShare, sharedText, type Share } from './sharing'
import { timecode } from './api'

const Player = defineAsyncComponent(() => import('../media/RoomPlayer.vue'))
const props = defineProps<{ roomId?: string; revision?: number; startExpanded?: boolean; embedded?: boolean; workspaceMode?: boolean }>()

const expanded = ref(!!props.startExpanded)
const list = ref<Share[]>([])
const next = ref('')
const selected = ref<Share>()
const activeId = ref('')
const playing = ref(false)
const listError = ref('')
const moreError = ref('')
const detailError = ref('')
const detailUnavailable = ref(false)
const listBusy = ref(false)
const loadingMore = ref(false)
const detailBusy = ref(false)
let listing: AbortController | undefined
let reading: AbortController | undefined
let timer: number | undefined

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
function formatDate(timestamp: number) {
  return dateFormat.format(timestamp)
}
function normalizeText(value: string) {
  return value.replace(/\s+/g, ' ').trim()
}
function noteTitle(item: Share) {
  return sharedText((item.title ?? '').trim()) || '未命名笔记'
}
function noteBody(item: Share) {
  const title = sharedText((item.title ?? '').trim()) || '未命名笔记'
  const body = sharedText((item.body ?? '').trim())
  if (!body || normalizeText(title) === normalizeText(body)) return ''
  return body
}
function unavailable(cause: unknown) {
  return cause instanceof RoomError && [403, 404, 410].includes(cause.status)
}
function closeDetail() {
  if (detailUnavailable.value && activeId.value) {
    const unavailableId = activeId.value
    list.value = list.value.filter(item => item.id !== unavailableId)
  }
  reading?.abort()
  reading = undefined
  activeId.value = ''
  selected.value = undefined
  playing.value = false
  detailBusy.value = false
  detailError.value = ''
  detailUnavailable.value = false
}
async function detail(id: string, quiet = false) {
  reading?.abort()
  const op = new AbortController()
  reading = op
  if (quiet) {
    detailBusy.value = false
  } else {
    detailBusy.value = true
    detailError.value = ''
  }
  detailUnavailable.value = false
  try {
    const result = await readShare(id, op.signal)
    if (!op.signal.aborted && activeId.value === id) {
      selected.value = result
      detailError.value = ''
      detailUnavailable.value = false
    }
  } catch (cause) {
    if (!op.signal.aborted && activeId.value === id) {
      if (unavailable(cause)) {
        selected.value = undefined
        playing.value = false
        detailError.value = message(cause)
        detailUnavailable.value = true
      } else {
        detailError.value = message(cause)
      }
    }
  } finally {
    if (reading === op) {
      reading = undefined
      detailBusy.value = false
    }
  }
}
function open(id: string) {
  if (activeId.value === id) {
    closeDetail()
    return
  }
  if (detailUnavailable.value && activeId.value) {
    const unavailableId = activeId.value
    list.value = list.value.filter(item => item.id !== unavailableId)
  }
  activeId.value = id
  selected.value = undefined
  playing.value = false
  detailError.value = ''
  detailUnavailable.value = false
  detailBusy.value = true
  void detail(id)
}
async function refresh(cursor = '') {
  if (!expanded.value) return
  listing?.abort()
  const op = new AbortController()
  listing = op
  listError.value = ''
  moreError.value = ''
  if (cursor) loadingMore.value = true
  else listBusy.value = true
  if (!cursor && selected.value && activeId.value) void detail(activeId.value)
  try {
    const page = await shares('', props.roomId ?? '', cursor, op.signal)
    if (op.signal.aborted) return
    if (cursor) {
      list.value = [...list.value, ...page.items.filter(item => !list.value.some(existing => existing.id === item.id))]
    } else {
      const items = [...page.items]
      if (activeId.value) {
        const current = selected.value ?? list.value.find(item => item.id === activeId.value)
        if (current && !items.some(item => item.id === current.id)) items.unshift(current)
      }
      list.value = items
    }
    next.value = page.next
  } catch (cause) {
    if (!op.signal.aborted) {
      if (cursor) moreError.value = message(cause)
      else listError.value = message(cause)
    }
  } finally {
    if (listing === op) {
      listing = undefined
      listBusy.value = false
      loadingMore.value = false
    }
  }
}
function visible() {
  if (document.visibilityState === 'visible' && expanded.value) void refresh()
}
watch([expanded, () => props.roomId, () => props.revision], () => {
  if (expanded.value) { void refresh(); return }
  listing?.abort()
  listing = undefined
  listBusy.value = false
  loadingMore.value = false
  closeDetail()
  list.value = []
  next.value = ''
  listError.value = ''
  moreError.value = ''
})
watch(() => props.startExpanded, value => {
  if (value) expanded.value = true
})
onMounted(() => {
  window.addEventListener('focus', visible)
  document.addEventListener('visibilitychange', visible)
  if (expanded.value) void refresh()
  timer = window.setInterval(() => {
    if (activeId.value && selected.value && !detailError.value && !detailUnavailable.value
      && !reading && document.visibilityState === 'visible') void detail(activeId.value, true)
  }, 5000)
})
onUnmounted(() => {
  listing?.abort()
  reading?.abort()
  clearInterval(timer)
  window.removeEventListener('focus', visible)
  document.removeEventListener('visibilitychange', visible)
})
</script>

<template>
  <section class="share-shelf" :class="{ open: expanded, embedded: props.embedded, 'workspace-mode': props.workspaceMode }">
    <header class="share-head">
      <AppButton
        variant="bare"
        class="share-toggle"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <span class="share-icon" aria-hidden="true">
          <svg viewBox="0 0 20 20"><circle cx="5" cy="10" r="2.3"/><circle cx="15" cy="5" r="2.3"/><circle cx="15" cy="15" r="2.3"/><path d="m7 9 5.8-3M7 11l5.8 3"/></svg>
        </span>
        <span class="share-title">
          <strong>{{ roomId ? '房间分享' : '收到的分享' }}<span v-if="list.length" class="share-count">{{ list.length }}{{ next ? '+' : '' }}</span></strong>
          <small>{{ roomId ? '成员主动分享给你的笔记' : '其他成员单独分享给你的内容' }}</small>
        </span>
        <span class="toggle-action">{{ expanded ? '收起' : '展开' }}</span>
        <i class="chevron" aria-hidden="true" />
      </AppButton>
      <AppButton
        v-if="expanded"
        variant="bare"
        class="refresh"
        :busy="listBusy"
        :disabled="listBusy || loadingMore"
        aria-label="刷新分享"
        @click="refresh()"
      >
        <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M14.5 6.2A6 6 0 1 0 15 10M14.5 6.2V2.8M14.5 6.2h-3.4"/></svg>
        <span>刷新</span>
      </AppButton>
    </header>
    <Transition name="shelf">
      <div v-if="expanded" class="share-body">
        <p v-if="listError" class="share-error" role="alert">
          {{ listError }}
          <AppButton variant="bare" :disabled="listBusy || loadingMore" @click="refresh()">
            重试
          </AppButton>
        </p>
        <div v-if="listBusy && !list.length" class="share-state" role="status">正在读取分享…</div>
        <ul v-else-if="list.length" aria-label="分享列表">
          <template v-for="item in list" :key="item.id">
          <li>
            <AppButton
              variant="bare"
              class="share-item"
              :aria-pressed="activeId === item.id"
              :aria-label="'查看分享：' + noteTitle(item)"
              @click="open(item.id)"
            >
              <span class="item-icon" aria-hidden="true">
                <svg viewBox="0 0 18 18"><path d="M4.5 2.8h6l3 3.1v9.3h-9zM10.5 3v3.1h2.8M6.8 8.7h4.4M6.8 11.5h3.2"/></svg>
              </span>
              <span class="item-copy">
                <strong>{{ noteTitle(item) }}</strong>
                <small>{{ item.author }} · {{ formatDate(item.created_at_ms) }}</small>
              </span>
              <span class="item-chevron" aria-hidden="true">›</span>
            </AppButton>
          </li>
          <li v-if="activeId === item.id" class="share-detail-row">
            <article class="share-detail" :aria-busy="detailBusy">
              <header class="detail-head">
                <div>
                  <small>分享详情</small>
                  <h3>{{ noteTitle(selected ?? item) }}</h3>
                </div>
                <AppButton variant="bare" class="detail-close" @click="closeDetail">收起</AppButton>
              </header>
              <div v-if="detailBusy && !selected" class="share-state" role="status">正在读取分享内容…</div>
              <template v-else-if="selected">
                <p class="detail-meta">
                  <span>{{ selected.author }}</span>
                  <template v-if="selected.media_title"> · {{ sharedText(selected.media_title) }}</template>
                  <template v-if="selected.position_ms >= 0"> · {{ timecode(selected.position_ms) }}</template>
                </p>
                <p v-if="noteBody(selected)" class="detail-body">{{ noteBody(selected) }}</p>
                <AppButton
                  v-if="selected.playback_resource_id && selected.position_ms >= 0"
                  variant="plain"
                  class="review-button"
                  :aria-pressed="playing"
                  @click="playing = !playing"
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path v-if="!playing" d="M5.2 3.5 12 8l-6.8 4.5z"/>
                    <path v-else d="M5 4h2v8H5zM9 4h2v8H9z"/>
                  </svg>
                  {{ playing ? '收起个人回看' : '个人回看 · ' + timecode(selected.position_ms) }}
                </AppButton>
                <div v-if="playing && selected.playback_resource_id" class="review-player">
                  <Player
                    :key="selected.id"
                    :video="{ title: selected.media_title ?? '', playback_resource_id: selected.playback_resource_id }"
                    :personal-room="selected.source_room"
                    :initial-ms="selected.position_ms"
                    @close="playing = false"
                  />
                </div>
              </template>
              <p v-if="detailUnavailable" class="share-error" role="alert">
                {{ detailError }}
                <AppButton variant="bare" @click="closeDetail">移除记录</AppButton>
              </p>
              <p v-else-if="detailError" class="share-error" role="alert">
                {{ detailError }}
                <AppButton variant="bare" :busy="detailBusy" :disabled="detailBusy" @click="detail(item.id)">重试</AppButton>
              </p>
            </article>
          </li>
          </template>
        </ul>
        <div v-else-if="!listBusy && !listError" class="share-state empty">
          <svg viewBox="0 0 22 22" aria-hidden="true"><path d="M5 4.5h8l4 4v9H5zM13 4.5v4h4"/></svg>
          <span>
            <strong>{{ roomId ? '暂无房间分享' : '暂未收到分享' }}</strong>
            <small>{{ roomId ? '成员分享新笔记后会出现在这里' : '其他成员单独分享给你的笔记会出现在这里' }}</small>
          </span>
        </div>
        <div v-if="next || moreError" class="more">
          <p v-if="moreError" class="share-error" role="alert">{{ moreError }}</p>
          <AppButton
            v-if="next"
            variant="bare"
            :busy="loadingMore"
            :disabled="loadingMore"
            @click="refresh(next)"
          >
            {{ loadingMore ? '正在读取…' : moreError ? '重试加载更多' : '加载更多' }}
          </AppButton>
        </div>
      </div>
    </Transition>
  </section>
</template>

<style scoped>
.share-shelf {
  display:grid;
  min-width:0;
  color-scheme:light;
  --surface:light-dark(#fff,#191b1e);
  --selection:light-dark(#e6effa,#292c31);
  --divider:light-dark(#cbd4e0,rgba(190,196,205,.16));
  --text:light-dark(#142332,#f0f2f5);
  --text-muted:light-dark(#53657b,#a1a8b3);
  --link:light-dark(#225c9c,#9dc6ff);
  --error:light-dark(#9b2828,#ffaaa9);
  --allow-top:light-dark(#ebfaf5,#284a42);
  --allow-edge:light-dark(#94c5b4,#487165);
  --allow-text:light-dark(#155649,#aeebd5);
  --danger-bottom:light-dark(#f6e4e4,#392b32);
  --danger-edge:light-dark(#dcbabd,#6e4752);
  --danger-text:light-dark(#922c38,#ffb6bb);
  --button-highlight:light-dark(#ffffffc7,#ffffff24);
}
:global(:root[data-theme="dark"]) .share-shelf { color-scheme:dark; }
.share-shelf:not(.embedded) {
  padding:4px 6px;
  border:1px solid var(--divider);
  border-radius:13px;
  background:color-mix(in srgb,var(--surface) 68%,transparent);
}
.share-shelf.embedded { padding-top:6px; border-top:1px solid var(--divider); }
.share-shelf.workspace-mode { padding-top:0; border-top:0; }
.share-shelf.workspace-mode .share-head { padding: 0 2px 2px; }
.share-shelf.workspace-mode .share-body { padding: 10px 0 0; border-top: 1px solid color-mix(in srgb, var(--divider) 66%, transparent); }
.share-shelf.workspace-mode .share-body ul { gap: 9px; }
.share-shelf.workspace-mode .share-item {
  padding: 11px 12px;
  border: 1px solid color-mix(in srgb, var(--divider) 72%, transparent);
  border-radius: 13px;
  background: var(--surface);
}
.share-shelf.workspace-mode .share-detail {
  padding: 15px 16px;
  border-radius: 14px;
  background: var(--surface);
}
.share-head { display:flex; align-items:center; gap:2px; min-width:0; }
.share-toggle {
  flex:1;
  display:grid;
  grid-template-columns:28px minmax(0,1fr) auto 12px;
  align-items:center;
  gap:9px;
  min-width:0;
  min-height:40px;
  padding:5px;
  border-radius:9px;
  text-align:start;
}
.share-icon { display:grid; place-items:center; width:28px; height:28px; border-radius:9px; color:var(--link); background:var(--selection); }
.share-icon svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; }
.share-title { display:grid; gap:1px; min-width:0; }
.share-title strong { display:flex; align-items:center; gap:6px; color:var(--text); font-size:13px; font-weight:650; line-height:1.4; }
.share-count { min-width:18px; padding:0 5px; border-radius:999px; background:var(--selection); color:var(--link); font:600 10px/18px Consolas,monospace; text-align:center; }
.share-title small { overflow:hidden; color:var(--text-muted); font-size:11px; line-height:1.45; text-overflow:ellipsis; white-space:nowrap; }
.toggle-action { flex:none; color:var(--text-muted); font-size:11px; }
.chevron { width:6px; height:6px; border:solid var(--text-muted); border-width:0 1.5px 1.5px 0; transform:rotate(45deg) translateY(-2px); transition:transform 180ms var(--ease); }
.open .chevron { transform:rotate(225deg) translate(-2px,0); }
.refresh { flex:none; gap:4px; min-height:32px; padding:3px 7px; border-radius:8px; color:var(--text-muted); font-size:11px; }
.refresh svg { width:15px; height:15px; fill:none; stroke:currentColor; stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; }
.share-body { display:grid; gap:8px; min-width:0; padding:5px 4px 6px; border-top:1px solid color-mix(in srgb,var(--divider) 66%,transparent); }
.share-body ul { display:grid; gap:2px; margin:0; padding:0; list-style:none; }
.share-item {
  display:grid;
  grid-template-columns:26px minmax(0,1fr) auto;
  align-items:center;
  gap:8px;
  width:100%;
  padding:8px 6px;
  border-radius:9px;
  text-align:start;
}
.share-item[aria-pressed="true"] { background:var(--selection); }
.item-icon { display:grid; place-items:center; width:26px; height:26px; border-radius:8px; color:var(--link); background:color-mix(in srgb,var(--selection) 70%,transparent); }
.item-icon svg { width:15px; height:15px; fill:none; stroke:currentColor; stroke-width:1.4; stroke-linecap:round; stroke-linejoin:round; }
.item-copy { display:grid; gap:1px; min-width:0; }
.item-copy strong { overflow:hidden; color:var(--text); font-size:13px; font-weight:600; text-overflow:ellipsis; white-space:nowrap; }
.share-item[aria-pressed="true"] .item-copy strong { color:var(--link); }
.item-copy small { overflow:hidden; color:var(--text-muted); font-size:11px; text-overflow:ellipsis; white-space:nowrap; }
.item-chevron { color:var(--text-muted); font-size:17px; line-height:1; transition:transform 160ms var(--ease); }
.share-item[aria-pressed="true"] .item-chevron { color:var(--link); transform:translateX(2px); }
.share-state { display:flex; align-items:center; justify-content:center; gap:9px; min-height:62px; padding:10px 12px; color:var(--text-muted); font-size:12px; line-height:1.55; text-align:center; }
.share-state.empty { justify-content:flex-start; border:1px dashed var(--divider); border-radius:10px; text-align:start; }
.share-state.empty svg { flex:none; width:22px; height:22px; fill:none; stroke:currentColor; stroke-width:1.35; stroke-linecap:round; stroke-linejoin:round; }
.share-state.empty span { display:grid; gap:1px; min-width:0; }
.share-state.empty strong { color:var(--text); font-size:12px; }
.share-state.empty small { color:var(--text-muted); font-size:11px; }
.more { display:grid; justify-items:center; gap:6px; }
.more .share-error { justify-content:center; }
.more button { min-height:30px; padding:3px 8px; font-size:12px; }
.share-detail-row { min-width:0; padding-bottom:4px; }
.share-detail { display:grid; gap:8px; min-width:0; padding:11px 12px; border:1px solid var(--divider); border-radius:11px; background:color-mix(in srgb,var(--surface) 68%,transparent); }
.detail-head { display:flex; align-items:flex-start; justify-content:space-between; gap:10px; }
.detail-head > div { display:grid; gap:1px; min-width:0; }
.detail-head small { color:var(--text-muted); font-size:10px; letter-spacing:.04em; }
.detail-head h3 { margin:0; color:var(--text); font-size:14px; line-height:1.5; overflow-wrap:anywhere; }
.detail-close { flex:none; min-height:28px; padding:2px 6px; border-radius:7px; color:var(--text-muted); font-size:11px; }
.detail-meta { margin:0; color:var(--text-muted); font-size:11px; line-height:1.6; overflow-wrap:anywhere; }
.detail-body { margin:0; color:var(--text); font-size:13px; line-height:1.75; overflow-wrap:anywhere; white-space:pre-wrap; }
.review-button { justify-self:start; min-height:34px; gap:5px; padding:4px 10px; font-size:12px; }
.review-button svg { width:13px; height:13px; fill:none; stroke:currentColor; stroke-width:1.5; stroke-linejoin:round; }
.review-player { min-width:0; }
.review-player :deep(.viewer) { margin:2px 0 0; }
.share-error { display:flex; align-items:center; flex-wrap:wrap; gap:5px 8px; margin:0; color:var(--error); font-size:12px; line-height:1.55; }
.share-error button { color:var(--link); font-size:12px; }
@media (hover:hover) {
  .share-toggle:hover,.detail-close:hover { background:color-mix(in srgb,var(--selection) 55%,transparent); }
  .share-item:not([aria-pressed="true"]):hover { background:color-mix(in srgb,var(--selection) 52%,transparent); }
  .refresh:hover:enabled { color:var(--link); background:var(--selection); }
}
@media (max-width:480px) {
  .share-toggle { grid-template-columns:28px minmax(0,1fr) 12px; }
  .toggle-action { display:none; }
  .refresh { padding-inline:6px; }
  .share-detail { padding:10px; }
}
@media (max-width:360px) {
  .refresh span { display:none; }
  .share-title small { display:none; }
}
@media (pointer:coarse) {
  .share-toggle,.refresh { min-height:44px; }
  .share-item { min-height:44px; }
  .detail-close,.review-button,.more button,.share-error button { min-height:44px; }
}
@media (prefers-reduced-motion:no-preference) {
  .shelf-enter-active,.shelf-leave-active { transition:opacity 150ms ease,transform 150ms var(--ease); }
  .shelf-enter-from,.shelf-leave-to { opacity:0; transform:translateY(-3px); }
  .refresh[aria-busy="true"] svg { animation:share-spin .8s linear infinite; }
  @keyframes share-spin { to { transform:rotate(360deg); } }
}
@media (prefers-reduced-motion:reduce) {
  .chevron,.item-chevron { transition:none; }
}
</style>
