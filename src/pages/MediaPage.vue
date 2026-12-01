<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import { useAccountStore } from '../features/auth/account'
import { listVideos, mediaPost, message, publicationLabels, type Video, type MediaStatus } from '../features/media/api'
import { duration } from '../features/media/library'
import { uploadVideo } from '../features/media/upload'
import VideoEditor from '../features/media/VideoEditor.vue'

const RoomPlayer = defineAsyncComponent(() => import('../features/media/RoomPlayer.vue'))
const account = useAccountStore()
const videos = ref<Video[]>([])
const query = ref('')
const filtered = computed(() => videos.value.filter(v => ([v.title, v.tags, v.category].join(' ')).toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())))
const labels: Record<MediaStatus, string> = { uploading: '待续传', processing: '校验中', ready: '可播放', failed: '校验失败' }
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
onUnmounted(() => { clearTimeout(pollTimer); page.abort(); transfer?.abort() })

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
function pause() { transfer?.abort(); notice.value = '已暂停。下次选择原文件即可继续上传。' }
async function action(path: string, payload: unknown, success: string) {
  if (busy.value) return
  const signal = page.signal
  busy.value = true
  error.value = ''
  notice.value = ''
  try { await mediaPost(path, payload, signal); if (!signal.aborted) notice.value = success }
  catch (cause) { if (!signal.aborted) error.value = message(cause) }
  finally { if (!signal.aborted) { busy.value = false; await refresh() } }
}
async function edit(video: Video) { editor.value = video; await nextTick(); formRegion.value?.focus() }
async function play(video: Video) { playing.value = video; await nextTick(); playerRegion.value?.focus() }
function saved() { editor.value = null; coverRevision.value++; notice.value = '视频信息已保存'; void refresh() }
function audience(video: Video) {
  if (video.publication_status === 'published') return '已公开'
  if (video.grant_count) return '定向授权 ' + video.grant_count + ' 人'
  return '仅自己可见'
}
function mediaState(video: Video) {
  if (video.playback_blocked) return '已暂停播放'
  if (video.status !== 'ready') return labels[video.status]
  if (video.publication_status !== 'private' && video.publication_status !== 'published') return publicationLabels[video.publication_status]
  return labels.ready
}
</script>
<template>
  <main>
    <header class="heading">
      <h1>我的视频</h1>
      <AppButton v-if="account.user?.role === 'admin' || account.user?.role === 'operator'" class="secondary" variant="plain" :disabled="busy" @click="action('sample', { title: '预置样片' }, '样片已登记')">登记样片</AppButton>
    </header>
    <section class="workspace" aria-label="视频管理">
      <section class="drop-zone" aria-label="上传视频" @dragover.prevent @drop.prevent="dropped">
        <span class="upload-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4m-4 4 4-4 4 4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>
        </span>
        <h2>拖入 MP4 视频</h2>
        <p>默认仅自己可见，上传中断后可选择原文件续传。</p>
        <AppButton class="upload-button" :disabled="busy" @click="pick(null)">上传 MP4</AppButton>
        <input ref="picker" type="file" accept="video/mp4,.mp4" hidden @change="selected" />
        <div v-if="progress.step" role="status" class="progress">
          <div><span>{{ progress.step }} · {{ progress.percent }}%</span><AppButton v-if="progress.step !== '正在校验视频'" variant="plain" @click="pause">暂停</AppButton></div>
          <progress :value="progress.percent" max="100" aria-label="当前进度" />
        </div>
      </section>
      <p v-if="error" role="alert" class="feedback">{{ error }} <AppButton variant="plain" @click="error = ''; refresh()">刷新列表</AppButton></p>
      <p v-if="notice" role="status" class="feedback">{{ notice }}</p>
      <section v-if="playing" ref="playerRegion" tabindex="-1"><RoomPlayer :key="playing.version_id" :video="playing" @close="playing = null" /></section>
      <section v-if="editor" ref="formRegion" tabindex="-1"><VideoEditor :key="editor.id" :video="editor" @saved="saved" @cancel="editor = null" /></section>
      <header class="list-head">
        <h2>已上传<span v-if="videos.length" class="count">{{ videos.length }}</span></h2>
        <label v-if="videos.length || query" class="search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
          <input v-model="query" type="search" aria-label="搜索我的视频" placeholder="搜索标题、分类或标签" />
        </label>
      </header>
      <p v-if="loading && !videos.length" role="status">正在读取视频…</p>
      <div v-else-if="!filtered.length && !error" class="empty">
        <h2>{{ query ? '没有匹配的视频' : '还没有上传视频' }}</h2>
        <AppButton v-if="query" variant="plain" @click="query = ''">清除搜索</AppButton>
      </div>
      <ul v-else class="grid">
        <li v-for="video in filtered" :key="video.id">
          <div class="card-meta">
            <span class="audience" :class="{ published: video.publication_status === 'published', shared: video.grant_count }">{{ audience(video) }}</span>
            <span :class="{ problem: video.status === 'failed' || video.playback_blocked }">{{ mediaState(video) }}</span>
          </div>
          <div class="card-body">
            <img v-if="video.has_cover" :src="'/api/v1/media/' + video.id + '/cover?r=' + coverRevision" alt="" />
            <div>
              <h3>{{ video.title }}</h3>
              <p v-if="video.category || video.duration_ms" class="metadata">{{ [video.category, video.duration_ms ? duration(video.duration_ms) : ''].filter(Boolean).join(' · ') }}</p>
            </div>
          </div>
          <p v-if="video.status === 'failed'" class="hint">{{ video.error_code === 'SIZE_MISMATCH' ? '文件大小不符，请重新上传' : '请重新上传 H.264 / AAC 格式的 MP4' }}</p>
          <p v-else-if="video.description" class="description">{{ video.description }}</p>
          <footer class="controls">
            <AppButton v-if="video.status === 'ready' && !video.playback_blocked" class="card-primary" @click="play(video)">播放</AppButton>
            <AppButton v-if="video.status === 'uploading'" class="card-primary" :disabled="busy" @click="pick(video)">选择原文件续传</AppButton>
            <AppButton v-if="video.status === 'processing'" class="card-primary" :disabled="busy" @click="action(video.version_id + '/complete', {}, '视频已通过校验')">重试校验</AppButton>
            <RouterLink class="secondary" :to="'/me/videos/' + video.id">发布与授权</RouterLink>
            <AppButton class="secondary" variant="plain" :disabled="busy" @click="edit(video)">编辑信息</AppButton>
          </footer>
        </li>
      </ul>
    </section>
  </main>
</template>
<style scoped>
main { max-width: 1280px; margin: auto; padding: 32px clamp(16px, 3vw, 40px) 64px; }
.heading, .list-head, .card-meta, .progress > div { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.heading { margin-bottom: 16px; }
h1, h2, h3, p { margin: 0; overflow-wrap: anywhere; }
h1 { font-size: 26px; line-height: 1.3; letter-spacing: -.035em; }
h2 { font-size: 17px; } h3 { font-size: 16px; line-height: 1.45; }
.workspace { padding: clamp(14px, 2vw, 24px); background: var(--surface); border: 1px solid var(--divider); border-radius: 22px; }
.drop-zone { display: grid; justify-items: center; gap: 6px; padding: 22px 16px; text-align: center; border: 1.5px dashed color-mix(in srgb, var(--link) 55%, var(--divider)); border-radius: 18px; background: var(--input-bg); }
.upload-icon { display: grid; place-items: center; width: 44px; height: 44px; margin-bottom: 3px; border-radius: 14px; color: var(--button-text); background: linear-gradient(180deg,var(--button-top),var(--button-base)); box-shadow: inset 0 1px 1px #fff6, inset 0 -2px 2px #0002; }
.upload-icon svg { width: 23px; }
.drop-zone p, .feedback, .metadata, .hint, .description, .empty { color: var(--text-muted); font-size: 13px; }
.upload-button { min-height: 36px; padding: 6px 18px; margin-top: 5px; border-radius: 10px; }
.progress { width: min(100%, 480px); font-size: 13px; margin-top: 8px; }
progress { width: 100%; height: 8px; accent-color: var(--link); }
.progress button, .feedback button, .empty button { color: var(--link); }
.feedback { margin-top: 12px; }
.list-head { margin: 24px 0 14px; }
.count { margin-left: 7px; font-size: 13px; font-weight: 500; color: var(--text-muted); font-variant-numeric: tabular-nums; }
.search { display: flex; align-items: center; gap: 8px; width: min(225px, 66%); padding: 0 10px; border: 1px solid var(--divider); border-radius: 13px; background: var(--input-bg); }
.search svg { width: 16px; flex: none; color: var(--text-muted); }
.search input { width: 100%; min-width: 0; min-height: 35px; padding: 0; border: 0; outline: none; background: transparent; color: var(--text); font-size: 13px; }
.search:focus-within { border-color: var(--link); outline: 1px solid var(--link); outline-offset: -2px; }
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; padding: 0; margin: 0; list-style: none; }
li { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 16px; border: 1px solid var(--divider); border-radius: 18px; background: var(--page-bg); }
.card-meta { font-size: 12px; color: var(--text-muted); }
.audience { padding: 1px 8px; background: var(--surface); border: 1px solid var(--divider); border-radius: 999px; }
.audience.shared { color: var(--link); } .audience.published { color: var(--text-accent); background: var(--published-bg); }
.card-body { display: flex; align-items: center; gap: 10px; }
.card-body img { width: 60px; aspect-ratio: 16/10; border-radius: 8px; object-fit: cover; }
.metadata { font-variant-numeric: tabular-nums; }
.description { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-top: 10px; margin-top: auto; border-top: 1px solid var(--divider); }
.card-primary, .secondary { min-height: 32px; font-size: 12px; padding: 5px 10px; border-radius: 8px; }
.card-primary { flex: 1; }
.secondary { display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--divider); background: var(--surface); color: var(--text); text-decoration: none; }
.empty { padding: 18px 0; text-align: center; }
.empty h2 { font-size: 15px; }
[role=alert], .problem { color: var(--error); }
@media (max-width: 960px) { .grid { grid-template-columns: repeat(2, minmax(0,1fr)); } }
@media (max-width: 620px) {
  main { padding: 22px 12px 40px; } .grid { grid-template-columns: minmax(0,1fr); }
  .list-head { gap: 8px; } .search input { font-size: 16px; min-height: 40px; }
  .card-primary, .secondary { min-height: 38px; }
}
</style>
