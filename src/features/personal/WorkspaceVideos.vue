<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import { useAccountStore } from '../auth/account'
import {
  listVideos,
  mediaPost,
  message,
  publicationLabels,
  type MediaStatus,
  type Video,
} from '../media/api'
import { duration } from '../media/library'
import { uploadVideo } from '../media/upload'
import VideoEditor from '../media/VideoEditor.vue'
import StorageUsage from '../operations/StorageUsage.vue'

const RoomPlayer = defineAsyncComponent(() => import('../media/RoomPlayer.vue'))
const account = useAccountStore()
const videos = ref<Video[]>([])
const query = ref('')
const filtered = computed(() => videos.value.filter(video =>
  [video.title, video.tags, video.category].join(' ').toLocaleLowerCase()
    .includes(query.value.trim().toLocaleLowerCase())
))
const labels: Record<MediaStatus, string> = {
  uploading: '待续传',
  processing: '校验中',
  ready: '可播放',
  failed: '校验失败',
}
const editor = ref<Video | null>(null)
const playing = ref<Video | null>(null)
const playerRegion = ref<HTMLElement>()
const formRegion = ref<HTMLElement>()
const picker = ref<HTMLInputElement>()
const resume = ref<Video | null>(null)
const error = ref('')
const notice = ref('')
const loading = ref(false)
const busy = ref(false)
const progress = ref({ step: '', percent: 0 })
const coverRevision = ref(0)
let page = new AbortController()
let transfer: AbortController | undefined
let refreshSequence = 0
let pollTimer: number | undefined

async function refresh() {
  clearTimeout(pollTimer)
  const seq = ++refreshSequence
  const signal = page.signal
  loading.value = true
  try {
    const result = await listVideos(false, signal)
    if (seq === refreshSequence && !signal.aborted) {
      videos.value = result
      if (result.some(video => video.status === 'processing')) {
        pollTimer = window.setTimeout(refresh, 10000)
      }
    }
  } catch (cause) {
    if (!signal.aborted && seq === refreshSequence) error.value = message(cause)
  } finally {
    if (!signal.aborted && seq === refreshSequence) loading.value = false
  }
}

function reset() {
  page.abort()
  transfer?.abort()
  transfer = undefined
  busy.value = false
  playing.value = null
  editor.value = null
  resume.value = null
  videos.value = []
  error.value = ''
  notice.value = ''
  query.value = ''
  progress.value = { step: '', percent: 0 }
  page = new AbortController()
  void refresh()
}

watch(() => account.user?.id, reset, { immediate: true })
onUnmounted(() => {
  clearTimeout(pollTimer)
  page.abort()
  transfer?.abort()
})

function pick(target: Video | null) {
  if (busy.value) return
  resume.value = target
  picker.value?.click()
}

async function selected(event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return
  const file = event.target.files?.[0]
  event.target.value = ''
  if (file) await transferFile(file)
}

async function transferFile(file: File) {
  if (busy.value) return
  const controller = new AbortController()
  transfer = controller
  busy.value = true
  error.value = ''
  notice.value = ''
  const target = resume.value
  try {
    await uploadVideo(file, target, controller.signal, refreshProgress => {
      if (!controller.signal.aborted) progress.value = refreshProgress
    }, refresh)
    if (!controller.signal.aborted) notice.value = '视频已通过校验，可以播放'
  } catch (cause) {
    if (!controller.signal.aborted) error.value = message(cause)
  } finally {
    if (transfer === controller) {
      transfer = undefined
      busy.value = false
      progress.value.step = ''
      await refresh()
    }
  }
}

function dropped(event: DragEvent) {
  const file = event.dataTransfer?.files[0]
  if (!file || busy.value) return
  resume.value = null
  void transferFile(file)
}

function pause() {
  transfer?.abort()
  notice.value = '已暂停。下次选择原文件即可继续上传。'
}

async function action(path: string, payload: unknown, success: string) {
  if (busy.value) return
  const signal = page.signal
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await mediaPost(path, payload, signal)
    if (!signal.aborted) notice.value = success
  } catch (cause) {
    if (!signal.aborted) error.value = message(cause)
  } finally {
    if (!signal.aborted) {
      busy.value = false
      await refresh()
    }
  }
}

async function edit(video: Video) {
  editor.value = video
  await nextTick()
  formRegion.value?.focus()
}

async function play(video: Video) {
  playing.value = video
  await nextTick()
  playerRegion.value?.focus()
}

function saved() {
  editor.value = null
  coverRevision.value++
  notice.value = '视频信息已保存'
  void refresh()
}

function audience(video: Video) {
  if (video.publication_status === 'published') return '已公开'
  if (video.grant_count) return '定向授权 ' + video.grant_count + ' 人'
  return '仅自己可见'
}

function mediaState(video: Video) {
  if (video.playback_blocked) return '已暂停播放'
  if (video.status !== 'ready') return labels[video.status]
  if (video.publication_status !== 'private' && video.publication_status !== 'published') {
    return publicationLabels[video.publication_status]
  }
  return labels.ready
}
</script>

<template>
  <section class="workspace-videos" aria-label="视频管理">
    <header class="panel-toolbar">
      <div class="storage-summary">
        <StorageUsage />
      </div>
      <div class="toolbar-actions">
        <AppButton
          v-if="account.user?.role === 'admin' || account.user?.role === 'operator'"
          class="toolbar-action"
          variant="plain"
          :disabled="busy"
          @click="action('sample', { title: '预置样片' }, '样片已登记')"
        >
          登记样片
        </AppButton>
        <AppButton class="upload-toolbar-button" :disabled="busy" @click="pick(null)">
          <svg viewBox="0 0 18 18" aria-hidden="true">
            <path d="M9 12V3m-3 3 3-3 3 3M3 12v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2"/>
          </svg>
          上传 MP4
        </AppButton>
      </div>
    </header>

    <section class="drop-zone" aria-label="上传视频" @dragover.prevent @drop.prevent="dropped">
      <button class="drop-zone-main" type="button" :disabled="busy" @click="pick(null)">
        <span class="upload-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M12 15V4m-4 4 4-4 4 4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>
          </svg>
        </span>
        <span class="drop-copy">
          <strong>拖拽 MP4 视频至此处，或点击选择文件</strong>
          <small>默认仅自己可见，上传中断后可选择原文件续传</small>
        </span>
        <span class="drop-support">支持 H.264 / MP4</span>
      </button>
      <input ref="picker" type="file" accept="video/mp4,.mp4" hidden @change="selected" />
      <div v-if="progress.step" class="progress" role="status">
        <div>
          <span>{{ progress.step }} · {{ progress.percent }}%</span>
          <AppButton v-if="progress.step !== '正在校验视频'" variant="caution" @click="pause">暂停</AppButton>
        </div>
        <progress :value="progress.percent" max="100" aria-label="当前进度" />
      </div>
    </section>

    <p v-if="error" class="feedback" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="error = ''; refresh()">刷新列表</AppButton>
    </p>
    <p v-if="notice" class="feedback" role="status">{{ notice }}</p>

    <section v-if="playing" ref="playerRegion" class="player-region" tabindex="-1">
      <RoomPlayer :key="playing.version_id" :video="playing" @close="playing = null" />
    </section>
    <section v-if="editor" ref="formRegion" class="editor-region" tabindex="-1">
      <VideoEditor :key="editor.id" :video="editor" @saved="saved" @cancel="editor = null" />
    </section>

    <header class="list-head">
      <h2>已上传<span v-if="videos.length" class="count">{{ videos.length }}</span></h2>
      <label v-if="videos.length || query" class="search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m16 16 5 5" />
        </svg>
        <input v-model="query" type="search" aria-label="搜索我的视频" placeholder="搜索标题、分类或标签" />
      </label>
    </header>

    <p v-if="loading && !videos.length" class="loading-status" role="status">正在读取视频…</p>
    <div v-else-if="!filtered.length && !error" class="empty empty-panel">
      <span aria-hidden="true">
        <svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="m10 9 5 3-5 3Z"/></svg>
      </span>
      <h2>{{ query ? '没有匹配的视频' : '还没有上传视频' }}</h2>
      <p>{{ query ? '换个标题、分类或标签再试试' : '上传第一支视频后，可在这里管理播放、发布与授权。' }}</p>
      <AppButton v-if="query" variant="plain" @click="query = ''">清除搜索</AppButton>
    </div>
    <ul v-else class="video-grid">
      <li v-for="video in filtered" :key="video.id">
        <div class="card-meta">
          <span
            class="audience"
            :class="{ published: video.publication_status === 'published', shared: video.grant_count }"
          >
            {{ audience(video) }}
          </span>
          <span :class="{ problem: video.status === 'failed' || video.playback_blocked }">
            {{ mediaState(video) }}
          </span>
        </div>
        <div class="card-body">
          <img
            v-if="video.has_cover"
            :src="'/api/v1/media/' + video.id + '/cover?r=' + coverRevision"
            alt=""
          />
          <div>
            <h3>{{ video.title }}</h3>
            <p v-if="video.category || video.duration_ms" class="metadata">
              {{ [video.category, video.duration_ms ? duration(video.duration_ms) : ''].filter(Boolean).join(' · ') }}
            </p>
          </div>
        </div>
        <p v-if="video.status === 'failed'" class="hint">
          {{ video.error_code === 'SIZE_MISMATCH' ? '文件大小不符，请重新上传' : '请重新上传 H.264 / AAC 格式的 MP4' }}
        </p>
        <p v-else-if="video.description" class="description">{{ video.description }}</p>
        <footer class="controls">
          <AppButton
            v-if="video.status === 'ready' && !video.playback_blocked"
            class="card-primary"
            @click="play(video)"
          >
            播放
          </AppButton>
          <AppButton
            v-if="video.status === 'uploading'"
            class="card-primary"
            variant="allow"
            :disabled="busy"
            @click="pick(video)"
          >
            选择原文件续传
          </AppButton>
          <AppButton
            v-if="video.status === 'processing'"
            class="card-primary"
            :disabled="busy"
            @click="action(video.version_id + '/complete', {}, '视频已通过校验')"
          >
            重试校验
          </AppButton>
          <RouterLink class="app-button secondary" :to="'/me/videos/' + video.id">发布与授权</RouterLink>
          <AppButton class="secondary" variant="plain" :disabled="busy" @click="edit(video)">编辑信息</AppButton>
        </footer>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.workspace-videos {
  display: grid;
  gap: 14px;
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
  container-type: inline-size;
}

.panel-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--divider);
}

.storage-summary {
  flex: 1 1 320px;
  min-width: 0;
}

.storage-summary :deep(p) {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.toolbar-action {
  flex: none;
  min-height: 32px;
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 12px;
}

.drop-zone {
  display: grid;
  justify-items: center;
  gap: 6px;
  min-width: 0;
  padding: 20px 16px;
  text-align: center;
  border: 1.5px dashed color-mix(in srgb, var(--link) 55%, var(--divider));
  border-radius: 18px;
  background: var(--input-bg);
}

.upload-icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin-bottom: 3px;
  border-radius: 14px;
  color: var(--button-text);
  background: linear-gradient(180deg, var(--button-top), var(--button-base));
  box-shadow: inset 0 1px 1px var(--button-highlight), inset 0 -2px 2px var(--button-underside);
}

.upload-icon svg {
  width: 23px;
}

h2,
h3,
p {
  margin: 0;
  overflow-wrap: anywhere;
}

h2 {
  font-size: 17px;
}

h3 {
  font-size: 16px;
  line-height: 1.45;
}

.drop-zone p,
.feedback,
.metadata,
.hint,
.description,
.empty,
.loading-status {
  color: var(--text-muted);
  font-size: 13px;
}

.upload-button {
  margin-top: 5px;
}

.progress {
  width: min(100%, 480px);
  margin-top: 8px;
  font-size: 13px;
}

.progress > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

progress {
  width: 100%;
  height: 8px;
  accent-color: var(--link);
}

.feedback {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}

.feedback > button {
  flex: none;
}

.player-region,
.editor-region {
  min-width: 0;
}

.list-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 8px;
}

.count {
  margin-left: 7px;
  color: var(--text-muted);
  font-size: 13px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.search {
  display: flex;
  flex: 0 1 225px;
  align-items: center;
  gap: 8px;
  width: min(225px, 100%);
  min-width: 0;
  padding: 0 10px;
  border: 1px solid var(--divider);
  border-radius: 13px;
  background: var(--input-bg);
}

.search svg {
  flex: none;
  width: 16px;
  color: var(--text-muted);
}

.search input {
  width: 100%;
  min-width: 0;
  min-height: 35px;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 13px;
}

.search:focus-within {
  border-color: var(--link);
  outline: 1px solid var(--link);
  outline-offset: -2px;
}

.video-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  min-width: 0;
  padding: 0;
  margin: 0;
  list-style: none;
}

.video-grid > li {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--divider);
  border-radius: 18px;
  background: var(--page-bg);
}

.card-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--text-muted);
  font-size: 12px;
}

.audience {
  padding: 1px 8px;
  border: 1px solid var(--divider);
  border-radius: 999px;
  background: var(--surface);
}

.audience.shared {
  color: var(--link);
}

.audience.published {
  color: var(--text-accent);
  background: var(--published-bg);
}

.card-body {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.card-body > div {
  min-width: 0;
}

.card-body img {
  flex: none;
  width: 60px;
  aspect-ratio: 16 / 10;
  border-radius: 8px;
  object-fit: cover;
}

.metadata {
  font-variant-numeric: tabular-nums;
}

.description {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding-top: 10px;
  margin-top: auto;
  border-top: 1px solid var(--divider);
}

.controls > * {
  max-width: 100%;
}

.card-primary,
.secondary {
  min-height: 32px;
  padding: 5px 10px;
  border-radius: 8px;
  font-size: 12px;
}

.card-primary {
  flex: 1 1 auto;
}

.empty {
  padding: 18px 0;
  text-align: center;
}

.empty h2 {
  font-size: 15px;
}

[role="alert"],
.problem {
  color: var(--error);
}

@media (max-width: 960px) {
  .video-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (max-width: 820px) {
  .video-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (max-width: 560px) {
  .video-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 620px) {
  .panel-toolbar {
    align-items: flex-start;
  }

  .storage-summary {
    flex-basis: 100%;
  }

  .toolbar-action {
    width: 100%;
  }

  .drop-zone {
    padding: 18px 14px;
  }

  .list-head {
    align-items: flex-start;
  }

  .search {
    flex-basis: 100%;
    width: 100%;
  }

  .search input {
    min-height: 40px;
    font-size: 16px;
  }

  .video-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .card-primary,
  .secondary {
    min-height: 38px;
  }
}
.workspace-videos {
  display: grid;
  gap: 0;
}
.panel-toolbar {
  padding-bottom: 12px;
  border-bottom: 1px solid var(--divider);
}
.storage-summary {
  display: flex;
  align-items: center;
  gap: 7px;
}
.storage-summary::before {
  content: '';
  flex: none;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ink);
}
.storage-summary :deep(p) {
  margin: 0;
  color: var(--text-muted);
  font-size: 10px;
  line-height: 1.55;
}
.storage-summary :deep(.app-button) {
  min-height: 28px;
  padding: 2px 7px;
  border-radius: 5px;
  font-size: 9px;
}
.toolbar-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
}
.toolbar-action {
  min-height: 32px;
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 10px;
}
.upload-toolbar-button {
  min-height: 32px;
  padding: 4px 11px;
  border-radius: 6px;
  font-size: 11px;
}
.upload-toolbar-button svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.drop-zone {
  display: block;
  margin-top: 14px;
  padding: 0;
  text-align: start;
  border: 1px dashed var(--divider);
  border-radius: 7px;
  background: transparent;
}
.drop-zone-main {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 11px;
  width: 100%;
  min-height: 56px;
  padding: 10px 13px;
  color: var(--text);
  text-align: start;
}
.drop-zone-main:disabled { cursor: default; opacity: .7; }
.upload-icon {
  width: 30px;
  height: 30px;
  margin: 0;
  border: 1px solid var(--divider);
  border-radius: 50%;
  color: var(--text-muted);
  background: transparent;
  box-shadow: none;
}
.upload-icon svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.55;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.drop-copy {
  display: grid;
  min-width: 0;
  gap: 1px;
}
.drop-copy strong {
  overflow: hidden;
  color: var(--text);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.drop-copy small {
  overflow: hidden;
  color: var(--text-muted);
  font-size: 9px;
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.drop-support {
  color: var(--text-muted);
  font-size: 9px;
  white-space: nowrap;
}
.progress {
  width: auto;
  margin: 0;
  padding: 0 13px 11px;
  font-size: 10px;
}
.progress > div {
  gap: 10px;
}
.progress :deep(.app-button) {
  min-height: 27px;
  padding: 2px 7px;
  border-radius: 5px;
  font-size: 9px;
}
progress {
  height: 4px;
  margin-top: 5px;
}
.feedback {
  min-height: 34px;
  padding: 7px 2px;
  border-bottom: 1px solid var(--divider);
  font-size: 10px;
}
.feedback :deep(.app-button) {
  min-height: 27px;
  padding: 2px 7px;
  border-radius: 5px;
  font-size: 9px;
}
.list-head {
  gap: 12px;
  margin-top: 18px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--divider);
}
.list-head h2 {
  font-size: 10px;
  font-weight: 600;
}
.count {
  margin-left: 6px;
  font-size: 9px;
}
.search {
  flex-basis: 210px;
  width: min(210px, 100%);
  padding: 0 9px;
  border-radius: 6px;
}
.search svg {
  width: 13px;
}
.search input {
  min-height: 30px;
  font-size: 10px;
}
.video-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0;
}
.video-grid > li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas:
    'meta controls'
    'body controls'
    'desc controls';
  align-items: center;
  column-gap: 20px;
  row-gap: 3px;
  padding: 13px 2px;
  border: 0;
  border-bottom: 1px solid var(--divider);
  border-radius: 0;
  background: transparent;
}
.card-meta {
  grid-area: meta;
  justify-content: flex-start;
  gap: 8px;
  font-size: 9px;
}
.audience {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-muted);
}
.audience.shared { color: var(--link); }
.audience.published { color: var(--text-accent); background: transparent; }
.card-body {
  grid-area: body;
  gap: 10px;
}
.card-body img {
  width: 78px;
  border-radius: 4px;
}
.card-body h3 {
  font-size: 12px;
}
.metadata {
  font-size: 9px;
}
.description,
.hint {
  grid-area: desc;
  max-width: 52em;
  font-size: 9px;
  line-height: 1.55;
}
.controls {
  grid-area: controls;
  flex-wrap: wrap;
  justify-content: flex-end;
  max-width: 300px;
  padding: 0;
  margin: 0;
  border: 0;
}
.card-primary,
.secondary {
  min-height: 28px;
  padding: 3px 8px;
  border-radius: 5px;
  font-size: 9.5px;
}
.card-primary {
  flex: 0 1 auto;
}
.empty-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 320px;
  padding: 38px 16px;
  text-align: center;
}
.empty-panel > span {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  margin-bottom: 3px;
  border: 1px solid var(--divider);
  border-radius: 7px;
  color: var(--text-muted);
  background: color-mix(in srgb, var(--surface) 46%, transparent);
}
.empty-panel > span svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.35;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.empty-panel h2 {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
}
.empty-panel p {
  max-width: 430px;
  margin: 0;
  color: var(--text-muted);
  font-size: 10px;
  line-height: 1.6;
}
.empty-panel :deep(.app-button) {
  min-height: 30px;
  padding: 3px 9px;
  margin-top: 7px;
  border-radius: 5px;
  font-size: 10px;
}
.loading-status {
  padding: 16px 2px;
  border-bottom: 1px solid var(--divider);
  font-size: 10px;
}
@media (max-width: 720px) {
  .video-grid > li {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      'meta'
      'body'
      'desc'
      'controls';
    row-gap: 5px;
  }
  .controls {
    justify-content: flex-start;
    max-width: none;
    margin-top: 4px;
  }
  .card-primary { flex: 0 1 auto; }
}
@media (max-width: 620px) {
  .panel-toolbar {
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .storage-summary { flex-basis: calc(100% - 110px); }
  .toolbar-actions { margin-left: auto; }
  .drop-zone-main {
    grid-template-columns: auto minmax(0, 1fr);
  }
  .drop-support { display: none; }
  .drop-copy strong,
  .drop-copy small {
    white-space: normal;
  }
  .list-head { align-items: flex-start; }
  .search {
    flex-basis: 100%;
    width: 100%;
  }
  .search input { min-height: 36px; font-size: 12px; }
  .empty-panel { min-height: 270px; }
}
@media (max-width: 430px) {
  .toolbar-actions { width: 100%; margin-left: 0; }
  .toolbar-action { flex: 0 0 auto; }
  .upload-toolbar-button { flex: 1 1 auto; }
  .drop-zone-main { padding: 10px; }
  .controls > * { flex: 1 1 auto; }
}
</style>
