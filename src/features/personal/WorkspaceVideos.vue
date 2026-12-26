<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { useAccountStore } from '../auth/account'
import {
  deleteFailedVideo,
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
import { bytes } from '../operations/api'

withDefaults(defineProps<{ embedded?: boolean }>(), { embedded: false })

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
const deleteTarget = ref<Video>()
const deleteBusy = ref(false)
const deleteError = ref('')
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
  deleteTarget.value = undefined
  deleteBusy.value = false
  deleteError.value = ''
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

defineExpose({ openUpload: () => pick(null) })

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

function askDelete(video: Video) {
  if (busy.value || deleteBusy.value) return
  deleteError.value = ''
  deleteTarget.value = video
}

async function confirmDelete() {
  const target = deleteTarget.value
  if (!target || deleteBusy.value) return
  deleteBusy.value = true
  deleteError.value = ''
  try {
    await deleteFailedVideo(target.id, target.revision, page.signal)
    if (page.signal.aborted) return
    deleteTarget.value = undefined
    notice.value = '失败记录已删除，临时文件将在后台清理'
    await refresh()
  } catch (cause) {
    if (!page.signal.aborted) deleteError.value = message(cause)
  } finally {
    deleteBusy.value = false
  }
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

function metaLine(video: Video) {
  return [
    video.category || 'MP4',
    video.size_bytes ? bytes(video.size_bytes) : '',
    video.tags,
  ].filter(Boolean).join(' · ')
}
</script>

<template>
  <section class="workspace-videos" aria-label="视频管理">
    <StorageUsage detailed />

    <div v-if="!embedded" class="panel-toolbar">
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
    </div>
    <div
      v-else-if="account.user?.role === 'admin' || account.user?.role === 'operator'"
      class="admin-strip workspace-stagger-item"
      :style="{ '--stagger-index': 0 }"
    >
      <span>管理员工具</span>
      <AppButton variant="plain" :disabled="busy" @click="action('sample', { title: '预置样片' }, '样片已登记')">
        登记样片
      </AppButton>
    </div>

    <section
      class="drop-zone workspace-stagger-item"
      :style="{ '--stagger-index': 0 }"
      aria-label="上传视频"
      @dragover.prevent
      @drop.prevent="dropped"
    >
      <button class="drop-zone-main" type="button" :disabled="busy" @click="pick(null)">
        <span class="upload-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M12 15V4m-4 4 4-4 4 4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>
          </svg>
        </span>
        <span class="drop-copy">
          <strong>拖拽 MP4 视频至此，或点击选择文件</strong>
          <small>默认仅自己可见，上传中断后可选择原文件续传</small>
        </span>
        <span class="drop-support">H.264 / MP4</span>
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

    <p
      v-if="error"
      class="feedback feedback--error workspace-stagger-item"
      :style="{ '--stagger-index': 1 }"
      role="alert"
    >
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="error = ''; refresh()">刷新列表</AppButton>
    </p>
    <p
      v-if="notice"
      class="feedback workspace-stagger-item"
      :style="{ '--stagger-index': 1 }"
      role="status"
    >
      {{ notice }}
    </p>

    <section v-if="playing" ref="playerRegion" class="player-region" tabindex="-1">
      <RoomPlayer :key="playing.playback_resource_id" :video="playing" @close="playing = null" />
    </section>
    <section v-if="editor" ref="formRegion" class="editor-region" tabindex="-1">
      <VideoEditor :key="editor.id" :video="editor" @saved="saved" @cancel="editor = null" />
    </section>

    <header class="list-head">
      <h2>已上传<span v-if="videos.length" class="count">({{ videos.length }})</span></h2>
      <label v-if="videos.length || query" class="search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m16 16 5 5" />
        </svg>
        <input v-model="query" type="search" aria-label="搜索我的视频" placeholder="搜索标题、分类或标签">
      </label>
    </header>

    <p v-if="loading && !videos.length" class="loading-status workspace-stagger-item" :style="{ '--stagger-index': 1 }" role="status">
      正在读取视频…
    </p>
    <div
      v-else-if="!filtered.length && !error"
      class="empty empty-panel workspace-stagger-item"
      :style="{ '--stagger-index': 1 }"
    >
      <span class="empty-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="m10 9 5 3-5 3Z"/></svg>
      </span>
      <h2>{{ query ? '没有匹配的视频' : '还没有上传视频' }}</h2>
      <p>{{ query ? '换个标题、分类或标签再试试' : '上传第一支视频后，可在这里管理播放、发布与授权。' }}</p>
      <AppButton v-if="query" variant="plain" @click="query = ''">清除搜索</AppButton>
    </div>
    <ul v-else class="video-list">
      <li
        v-for="(video, index) in filtered"
        :key="video.id"
        class="workspace-stagger-item"
        :style="{ '--stagger-index': Math.min(index + 2, 8) }"
      >
        <article class="video-card">
          <span
            class="video-thumb"
            :class="{
              'has-cover': video.has_cover,
              'is-problem': video.status === 'failed' || video.playback_blocked,
            }"
            aria-hidden="true"
          >
            <img
              v-if="video.has_cover"
              :src="'/api/v1/media/' + video.id + '/cover?r=' + coverRevision"
              alt=""
            >
            <svg v-else viewBox="0 0 24 24">
              <path d="M7 4.5h7l4 4V20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1Z"/>
              <path d="M14 4.5v4h4M9.5 12h5M9.5 15h3.5"/>
            </svg>
          </span>

          <div class="video-info">
            <div class="card-meta">
              <span
                class="audience"
                :class="{ published: video.publication_status === 'published', shared: video.grant_count }"
              >
                {{ audience(video) }}
              </span>
              <span
                class="media-state"
                :class="{
                  'is-ready': video.status === 'ready' && !video.playback_blocked,
                  'is-problem': video.status === 'failed' || video.playback_blocked,
                }"
              >
                <i aria-hidden="true"></i>{{ mediaState(video) }}
                <template v-if="video.status === 'ready' && !video.playback_blocked && video.duration_ms">
                  · {{ duration(video.duration_ms) }}
                </template>
              </span>
            </div>
            <h3>{{ video.title }}</h3>
            <p class="metadata">{{ metaLine(video) }}</p>
            <p v-if="video.status === 'failed'" class="hint">
              {{ video.error_code === 'SIZE_MISMATCH' ? '文件大小不符，请重新上传' : '请重新上传 H.264 / AAC 格式的 MP4' }}
            </p>
            <p v-else-if="video.description" class="description">{{ video.description }}</p>
          </div>

          <footer class="controls">
            <AppButton
              v-if="video.status === 'ready' && !video.playback_blocked"
              class="card-primary"
              @click="play(video)"
            >
              <svg class="play-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.2 3.4 12 8l-6.8 4.6z"/></svg>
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
            <RouterLink
              v-if="video.status === 'ready'"
              class="app-button secondary"
              data-variant="plain"
              :to="'/me/videos/' + video.id"
            >发布与授权</RouterLink>
            <AppButton class="secondary" variant="plain" :disabled="busy" @click="edit(video)">编辑信息</AppButton>
            <AppButton
              v-if="video.status === 'failed'"
              class="secondary"
              variant="danger"
              :disabled="busy"
              @click="askDelete(video)"
            >
              删除记录
            </AppButton>
          </footer>
        </article>
      </li>
    </ul>

    <ConfirmDialog
      :open="!!deleteTarget"
      title="删除失败记录"
      :description="'删除「' + (deleteTarget?.title || '') + '」后，这条失败记录会从列表移除，已上传的临时文件将在后台清理。'"
      :busy="deleteBusy"
      confirm-label="删除"
      variant="danger"
      @update:open="value => { if (!value && !deleteBusy) deleteTarget = undefined }"
      @confirm="confirmDelete"
    >
      <p v-if="deleteError" class="dialog-error" role="alert">{{ deleteError }}</p>
    </ConfirmDialog>
  </section>
</template>

<style scoped>
.workspace-videos {
  display: grid;
  gap: 13px;
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
  container-type: inline-size;
}

.panel-toolbar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}

.toolbar-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
}

.upload-toolbar-button svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.admin-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 8px 6px 14px;
  border: 1px dashed var(--ws-border, var(--divider));
  border-radius: 999px;
  color: var(--text-muted);
  font-size: 11.5px;
}

.drop-zone {
  min-width: 0;
  padding: 13px 15px;
  border: 1px dashed color-mix(in srgb, var(--link) 46%, var(--ws-border, var(--divider)));
  border-radius: 16px;
  background: color-mix(in srgb, var(--selection) 28%, var(--surface));
  transition: border-color 180ms ease, background-color 180ms ease;
}

.drop-zone:focus-within {
  border-color: var(--link);
  background: color-mix(in srgb, var(--selection) 44%, var(--surface));
}

.drop-zone-main {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 44px;
  color: var(--text);
  text-align: start;
  border-radius: 11px;
  transition: transform 140ms var(--ease);
}

.drop-zone-main:disabled {
  cursor: default;
  opacity: .68;
}

.drop-zone-main:active:not(:disabled) { transform: scale(.992); }

.upload-icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 39px;
  height: 39px;
  border-radius: 12px;
  color: #fff;
  background: linear-gradient(150deg, #4b93f4, #246fe4 58%, #1b5dd4);
  box-shadow: inset 0 1px 0 #ffffff55, 0 8px 16px -12px #246fe499;
}

.upload-icon svg {
  width: 19px;
  height: 19px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.drop-copy {
  display: grid;
  min-width: 0;
  gap: 2px;
}

.drop-copy strong {
  overflow: hidden;
  color: var(--text);
  font-size: 13px;
  font-weight: 650;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.drop-copy small {
  overflow: hidden;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.drop-support {
  flex: none;
  padding: 4px 9px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 999px;
  background: var(--ws-card, var(--surface));
  color: var(--text-muted);
  font: 550 10px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  white-space: nowrap;
}

.progress {
  display: grid;
  gap: 6px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid color-mix(in srgb, var(--divider) 70%, transparent);
  color: var(--text-muted);
  font-size: 11.5px;
}

.progress > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.progress :deep(.app-button) {
  min-height: 28px;
  padding: 3px 10px;
  font-size: 11px;
}

.progress progress {
  display: block;
  width: 100%;
  height: 6px;
  appearance: none;
  border: 0;
  border-radius: 999px;
  overflow: hidden;
  background: color-mix(in srgb, var(--selection) 85%, var(--divider));
}

.progress progress::-webkit-progress-bar {
  border-radius: 999px;
  background: color-mix(in srgb, var(--selection) 85%, var(--divider));
}

.progress progress::-webkit-progress-value {
  border-radius: 999px;
  background: linear-gradient(90deg, var(--button-mid), var(--button-top));
  transition: width 220ms ease;
}

.progress progress::-moz-progress-bar {
  border-radius: 999px;
  background: linear-gradient(90deg, var(--button-mid), var(--button-top));
}

.feedback {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 10px;
  margin: 0;
  padding: 9px 12px 9px 14px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 12px;
  background: var(--ws-card-soft, transparent);
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.55;
}

.feedback--error {
  border-color: color-mix(in srgb, var(--error) 24%, var(--ws-border, var(--divider)));
  color: var(--error);
}

.dialog-error {
  margin: 0;
  color: var(--error);
  font-size: 12px;
  line-height: 1.6;
}

.feedback :deep(.app-button) {
  min-height: 29px;
  padding: 3px 10px;
  font-size: 11px;
}

.player-region,
.editor-region {
  min-width: 0;
}

.list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 3px;
}

.list-head h2 {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 550;
  line-height: 1.5;
}

.count {
  margin-left: 4px;
  font-variant-numeric: tabular-nums;
}

.search {
  display: flex;
  flex: 0 1 224px;
  align-items: center;
  gap: 7px;
  width: min(224px, 100%);
  min-width: 0;
  padding: 0 11px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 999px;
  background: var(--ws-card-soft, transparent);
  transition: border-color 180ms ease, background-color 180ms ease;
}

.search:focus-within {
  border-color: var(--link);
  background: var(--surface);
}

.search svg {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--text-muted);
}

.search input {
  width: 100%;
  min-width: 0;
  min-height: 34px;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 12px;
}

.search input::placeholder { color: var(--text-muted); }

.video-list {
  display: grid;
  gap: 10px;
  min-width: 0;
  padding: 0;
  margin: 0;
  list-style: none;
}

.video-list > li { min-width: 0; }

.video-card {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 15px;
  background: var(--ws-card, var(--surface));
  box-shadow: var(--ws-shadow, none);
  transition: border-color 180ms ease, box-shadow 220ms var(--ease);
}

.video-thumb {
  display: grid;
  flex: none;
  place-items: center;
  width: 42px;
  height: 42px;
  overflow: hidden;
  border-radius: 12px;
  color: var(--link);
  background: color-mix(in srgb, var(--selection) 76%, transparent);
}

.video-thumb.has-cover {
  width: 64px;
  height: 44px;
  border-radius: 10px;
}

.video-thumb.is-problem {
  color: var(--error);
  background: color-mix(in srgb, var(--offline-bg) 86%, transparent);
}

.video-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.video-thumb svg {
  width: 19px;
  height: 19px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.55;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.video-info {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.video-info h3 {
  margin: 0;
  overflow: hidden;
  color: var(--text);
  font-size: 13.5px;
  font-weight: 650;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 8px;
  min-width: 0;
}

.audience {
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 550;
  line-height: 1.4;
}

.audience.shared { color: var(--link); }
.audience.published { color: var(--ink); }

.media-state {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--review-bg) 84%, transparent);
  color: var(--review-label);
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
}

.media-state i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
}

.media-state.is-ready {
  background: color-mix(in srgb, var(--published-bg) 88%, transparent);
  color: var(--ink);
}

.media-state.is-problem {
  background: color-mix(in srgb, var(--offline-bg) 88%, transparent);
  color: var(--error);
}

.metadata {
  margin: 0;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.hint,
.description {
  margin: 0;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hint { color: var(--error); }

.controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  min-width: 0;
}

.controls > * { max-width: 100%; }

.controls :deep(.app-button),
.controls > .app-button {
  min-height: 32px;
  padding: 5px 12px;
  font-size: 11.5px;
}

.play-icon {
  width: 11px;
  height: 11px;
  fill: currentColor;
  stroke: none;
}

.empty-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 260px;
  padding: 34px 16px;
  border: 1px dashed var(--ws-border, var(--divider));
  border-radius: 16px;
  background: color-mix(in srgb, var(--surface) 60%, transparent);
  text-align: center;
}

.empty-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  margin-bottom: 4px;
  border-radius: 12px;
  color: var(--text-muted);
  background: color-mix(in srgb, var(--selection) 72%, transparent);
}

.empty-icon svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.empty-panel h2 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 650;
  line-height: 1.5;
}

.empty-panel p {
  max-width: 380px;
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.empty-panel :deep(.app-button) { margin-top: 7px; }

.loading-status {
  margin: 0;
  padding: 28px 16px;
  color: var(--text-muted);
  font-size: 12.5px;
  text-align: center;
}

@media (hover: hover) {
  .drop-zone:hover {
    border-color: color-mix(in srgb, var(--link) 66%, var(--divider));
    background: color-mix(in srgb, var(--selection) 40%, var(--surface));
  }

  .video-card:hover {
    border-color: var(--ws-border-strong, var(--divider));
  }
}

@container (max-width: 690px) {
  .video-card {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
  }

  .controls {
    grid-column: 1 / -1;
    justify-content: flex-start;
    padding-top: 10px;
    border-top: 1px solid color-mix(in srgb, var(--divider) 66%, transparent);
  }
}

@container (max-width: 480px) {
  .drop-zone { padding: 12px; }
  .drop-zone-main { grid-template-columns: auto minmax(0, 1fr); }
  .drop-support { display: none; }
  .drop-copy strong,
  .drop-copy small {
    overflow: visible;
    text-overflow: clip;
    white-space: normal;
  }
  .list-head { align-items: stretch; }
  .search { flex-basis: 100%; width: 100%; }
  .controls :deep(.app-button),
  .controls > .app-button { flex: 1 1 auto; }
}

@media (max-width: 620px) {
  .drop-zone-main { min-height: 48px; }
  .search input { min-height: 38px; font-size: 13px; }
}

@media (prefers-reduced-motion: reduce) {
  .drop-zone,
  .drop-zone-main,
  .video-card,
  .search { transition: none; }
  .progress progress::-webkit-progress-value { transition: none; }
}
</style>
