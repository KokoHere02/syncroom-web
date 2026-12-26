<script setup lang="ts">
import ReportButton from '../features/operations/ReportButton.vue'
import VersionPanel from '../features/operations/VersionPanel.vue'
import CollectionView from '../features/operations/CollectionView.vue'
import FavoriteButton from '../features/personal/FavoriteButton.vue'
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import CreateRoomDialog from '../features/rooms/CreateRoomDialog.vue'
import { useAccountStore } from '../features/auth/account'
import { message, publicationLabels } from '../features/media/api'
import { actionLabels, detail, management, playbackResourceFromCatalog, type CatalogItem, type Management } from '../features/media/library'
import { annotationTimecode } from '../features/rooms/annotationGeometry'
import { timecode } from '../features/notes/api'
import PublicationPanel from '../features/media/PublicationPanel.vue'
import VideoActivity from '../features/media/VideoActivity.vue'

const RoomPlayer = defineAsyncComponent(() => import('../features/media/RoomPlayer.vue'))
const route = useRoute()
const router = useRouter()
const account = useAccountStore()
const review = computed(() => route.query.review === '1' && !!account.user && account.user.role !== 'user')
const manage = computed(() => route.name === 'manage-video')
const item = ref<CatalogItem>()
const info = ref<Management>()
const error = ref('')
const notice = ref('')
const retry = ref(0)
const createRoom = ref<InstanceType<typeof CreateRoomDialog>>()
const playerPanel = ref<HTMLElement>()
const playback = ref<{ key: number; positionMs: number }>()
const coverFailed = ref(false)
const recordCount = ref<number>()
const copyFeedback = ref('')
const copyFallback = ref('')
const linkInput = ref<HTMLInputElement>()
let playbackKey = 0
const selectedResource = computed(() => item.value ? playbackResourceFromCatalog(item.value) : undefined)
const loginLink = computed(() => ({ name: 'login', query: { redirect: route.fullPath } }))
const coverUrl = computed(() => item.value?.has_cover && !coverFailed.value
  ? '/api/v1/media/' + encodeURIComponent(item.value.id) + '/cover' + (review.value ? '?review=1' : '')
  : '')
const isBlocked = computed(() => !!item.value?.playback_blocked && !(review.value && item.value.publication_status === 'pending'))
const isReady = computed(() => item.value?.status === 'ready' && !isBlocked.value)
const canCreate = computed(() => isReady.value && !review.value)
const canPlay = computed(() => isReady.value && !!account.user)
const statusLabels = { ready: '可播放', uploading: '正在上传', processing: '正在处理', failed: '处理失败' }
const uploadedAt = computed(() => item.value?.created_at_ms
  ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', hour12: false }).format(item.value.created_at_ms)
  : '')
const stats = computed(() => {
  const video = item.value
  if (!video) return []
  const result = [
    { label: '文件大小', value: video.size_bytes > 0 ? formatSize(video.size_bytes) : '—' },
    { label: '视频时长', value: video.duration_ms > 0 ? annotationTimecode(video.duration_ms) : '—' },
    { label: '平均码率', value: video.size_bytes > 0 && video.duration_ms > 0
      ? (video.size_bytes * 8 / (video.duration_ms * 1000)).toFixed(2) + ' Mbps' : '—' },
  ]
  if (!review.value) result.push({ label: '近期批注 / 笔记', value: recordCount.value === undefined ? '—' : recordCount.value + ' 条' })
  return result
})

function formatSize(bytes: number) {
  if (bytes < 1_000) return bytes + ' B'
  if (bytes < 1_000_000) return (bytes / 1_000).toFixed(1) + ' KB'
  if (bytes < 1_000_000_000) return (bytes / 1_000_000).toFixed(1) + ' MB'
  return (bytes / 1_000_000_000).toFixed(2) + ' GB'
}

async function play(positionMs = 0) {
  if (!canPlay.value) return
  playback.value = { key: ++playbackKey, positionMs }
  await nextTick()
  playerPanel.value?.focus()
}

async function copyLink() {
  if (!item.value) return
  const target = router.resolve({ name: 'video', params: { id: item.value.id } })
  const url = new URL(target.href, window.location.origin).href
  copyFeedback.value = ''
  copyFallback.value = ''
  try {
    await navigator.clipboard.writeText(url)
    copyFeedback.value = '链接已复制'
  } catch {
    copyFallback.value = url
    copyFeedback.value = '可选中链接手动复制'
    await nextTick()
    linkInput.value?.focus()
  }
}

watch([() => route.params.id, review, manage, () => account.user?.id, retry], async (_, __, cleanup) => {
  if (route.name !== 'video' && route.name !== 'manage-video') return
  const controller = new AbortController()
  cleanup(() => controller.abort())
  error.value = ''
  item.value = undefined
  info.value = undefined
  playback.value = undefined
  coverFailed.value = false
  recordCount.value = undefined
  copyFeedback.value = ''
  copyFallback.value = ''
  try {
    const id = String(route.params.id)
    const video = await detail(id, review.value, controller.signal)
    const data = manage.value || review.value ? await management(id, review.value, controller.signal) : undefined
    if (data && data.revision !== video.revision) throw new Error('投稿刚刚发生变化，请刷新详情')
    if (!controller.signal.aborted) { item.value = video; info.value = data }
  } catch (cause) { if (!controller.signal.aborted) error.value = message(cause) }
}, { immediate: true })
function changed(action: string) {
  if (action === 'delete') { void router.replace('/me/videos'); return }
  notice.value = actionLabels[action] + '成功'
  retry.value++
}
function versionsChanged(message?: string) {
  if (message) notice.value = message
  retry.value++
}
</script>
<template>
  <main class="video-page">
    <RouterLink class="back-link" :to="review ? '/admin/media' : manage ? '/me/videos' : '/library?scope=all'">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>
      返回{{ review ? '内容审核' : manage ? '我的视频' : '片库' }}
    </RouterLink>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="retry++">刷新详情</AppButton></p>
    <p v-else-if="!item" role="status">正在读取视频…</p>
    <template v-else>
      <section class="hero">
        <div class="poster">
          <template v-if="coverUrl">
            <img class="poster-fill" :src="coverUrl" alt="" aria-hidden="true" />
            <img class="cover" :src="coverUrl" alt="" @error="coverFailed = true" />
          </template>
          <AppButton v-if="canPlay" variant="bare" class="poster-trigger" :aria-label="review ? '审核预览封面' : '从封面播放视频'" @click="play()">
            <span class="play-mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 12 7-12 7z"/></svg></span>
          </AppButton>
          <RouterLink v-else-if="isReady" class="poster-trigger" aria-label="登录后从封面播放" :to="loginLink">
            <span class="play-mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 12 7-12 7z"/></svg></span>
          </RouterLink>
          <span v-else class="poster-status">{{ isBlocked ? '已暂停播放' : statusLabels[item.status] }}</span>
          <span v-if="item.duration_ms > 0" class="poster-time">{{ timecode(item.duration_ms) }}</span>
        </div>

        <div class="video-info">
          <div class="video-title">
            <h1>{{ item.title }}</h1>
            <span class="format-badge">MP4</span>
            <span class="visibility-badge">
              <svg v-if="item.publication_status !== 'published'" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
              {{ item.publication_status === 'published' ? '公开片源' : '私有片源' }}
            </span>
          </div>
          <div class="provider">
            <span class="avatar" aria-hidden="true">{{ Array.from(item.provider)[0]?.toUpperCase() || '·' }}</span>
            <strong>提供者 · {{ item.provider }}</strong>
            <span v-if="uploadedAt" class="upload-date">上传于 {{ uploadedAt }}</span>
            <span v-if="info">{{ publicationLabels[item.publication_status] }}</span>
          </div>
          <dl class="stats" :class="{ 'three-stats': review }">
            <div v-for="stat in stats" :key="stat.label">
              <dt>{{ stat.label }}</dt>
              <dd>{{ stat.value }}</dd>
            </div>
          </dl>
          <div v-if="item.category || item.tags || item.description" class="details">
            <RouterLink v-if="item.category" :to="{ name: review ? 'review' : 'library', query: { scope: review ? item.publication_status : 'all', category: item.category } }">{{ item.category }}</RouterLink>
            <span v-if="item.tags" class="tags">{{ item.tags }}</span>
            <p v-if="item.description" class="description">{{ item.description }}</p>
          </div>
          <div class="hero-actions">
            <ReportButton v-if="account.user && !review" kind="asset" :id="item.id" :version="item.version_id"/>
            <FavoriteButton v-if="account.user && !review && !isBlocked" :key="account.user.id" :id="item.id"/>
            <CreateRoomDialog v-if="canCreate" ref="createRoom" :preselected="selectedResource">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="7" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m3-15a3 3 0 0 1 0 6m3 9v-2a4 4 0 0 0-3-4"/></svg>
              建房共看
            </CreateRoomDialog>
            <AppButton v-if="canPlay" :variant="review ? 'primary' : 'plain'" @click="play()">
              <svg class="play-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 12 7-12 7z"/></svg>
              {{ review ? '审核预览' : '播放视频' }}
            </AppButton>
            <RouterLink v-else-if="isReady" class="app-button" :to="loginLink">登录后播放</RouterLink>
            <AppButton class="copy-link" variant="bare" @click="copyLink">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 13 4-4m-7 7-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m4 6a3 3 0 0 0 4 0l4-4a3 3 0 0 0-4-4l-1 1"/></svg>
              {{ copyFeedback && !copyFallback ? '已复制' : '复制链接' }}
            </AppButton>
          </div>
          <span v-if="copyFeedback" class="copy-feedback" role="status">{{ copyFeedback }}</span>
          <input v-if="copyFallback" ref="linkInput" class="copy-input" readonly :value="copyFallback" aria-label="视频详情链接" @focus="linkInput?.select()" />
        </div>
      </section>
      <div v-if="playback" ref="playerPanel" class="player-panel" tabindex="-1" aria-label="视频播放器">
        <RoomPlayer :key="playback.key" :video="item" :review="review" :initial-ms="playback.positionMs" @close="playback = undefined" />
      </div>
      <VideoActivity v-if="!review" :item="item" :actor-id="account.user?.id" :can-create="canCreate" :can-play="canPlay"
        @create="createRoom?.show($event)" @play="play" @count="recordCount = $event" />
      <CollectionView v-if="typeof route.query.collection==='string'" :id="route.query.collection" :current="item.id"/>
      <VersionPanel v-if="info" :item="item" :review="review" @changed="versionsChanged"/>
      <PublicationPanel v-if="info" :item="item" :management="info" :review="review" @changed="changed" />
    </template>
  </main>
</template>
<style scoped>
.video-page { max-width: 1240px; margin: auto; padding: 26px clamp(12px, 2.8vw, 36px) 64px; }
.back-link { display: inline-flex; align-items: center; gap: 4px; padding: 4px 0; color: var(--text-muted); font-size: 14px; text-decoration: none; }
.back-link:hover { color: var(--link); }
.video-page svg { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
.hero {
  display: grid;
  grid-template-columns: minmax(0, 1.07fr) minmax(0, 1fr);
  align-items: start;
  gap: clamp(18px, 3.3vw, 32px);
  margin-top: 18px;
  padding: clamp(14px, 2.6vw, 24px);
  border: 1px solid var(--divider);
  border-radius: 22px;
  background: radial-gradient(ellipse at 38% 0%, color-mix(in srgb, var(--selection) 46%, transparent), transparent 62%),
    color-mix(in srgb, var(--surface) 42%, var(--page-bg));
  box-shadow: inset 0 1px 0 var(--button-highlight);
}
.poster {
  position: relative;
  isolation: isolate;
  display: grid;
  place-items: center;
  aspect-ratio: 8 / 5;
  overflow: hidden;
  border-radius: 15px;
  background: var(--input-bg);
  box-shadow: inset 0 0 0 1px var(--divider);
}
.poster img { position: absolute; inset: 0; width: 100%; height: 100%; }
.poster-fill { z-index: -1; object-fit: cover; opacity: .45; filter: blur(18px); transform: scale(1.12); }
.cover { object-fit: contain; }
.poster-trigger { position: absolute; inset: 0; display: grid; place-items: center; border-radius: inherit; text-decoration: none; }
.poster-trigger:focus-visible { outline-offset: -4px; }
.play-mark {
  display: grid;
  place-items: center;
  width: clamp(46px, 6.3vw, 62px);
  aspect-ratio: 1;
  border: 1px solid var(--button-top);
  border-radius: 50%;
  background: color-mix(in srgb, var(--button-mid) 78%, var(--input-bg));
  color: var(--button-text);
  box-shadow: 0 3px 12px var(--button-shadow);
}
.video-page :is(.play-mark svg, .play-icon) { width: 16px; height: 16px; fill: currentColor; stroke: none; }
.video-page .play-mark svg { width: 24px; height: 24px; }
.poster-time, .poster-status {
  z-index: 1;
  padding: 2px 8px;
  border: 1px solid var(--divider);
  border-radius: 7px;
  background: var(--input-bg);
  color: var(--text);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.poster-time { position: absolute; right: 12px; bottom: 10px; }
.video-info { min-width: 0; display: flex; flex-direction: column; align-self: stretch; gap: 12px; }
.video-title, .provider, .hero-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; min-width: 0; }
h1 { margin: 0; min-width: 0; font-size: clamp(23px, 3vw, 32px); line-height: 1.2; letter-spacing: -.025em; overflow-wrap: anywhere; }
.format-badge, .visibility-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--divider);
  padding: 1px 7px;
  border-radius: 6px;
  white-space: nowrap;
  font-size: 11px;
}
.format-badge { color: var(--link); background: var(--selection); font-family: ui-monospace, monospace; font-weight: 650; }
.visibility-badge { color: var(--text-muted); background: var(--input-bg); }
.visibility-badge svg { width: 12px; height: 12px; }
.provider { color: var(--text-muted); font-size: 13px; overflow-wrap: anywhere; }
.provider strong { color: var(--text); }
.avatar { display: grid; place-items: center; flex: none; width: 25px; height: 25px; border-radius: 50%; color: var(--button-text); background: var(--button-base); font-size: 12px; font-weight: 650; }
.upload-date { padding-inline-start: 10px; border-inline-start: 1px solid var(--divider); }
.stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 2px 0; }
.three-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.stats div { min-width: 0; padding: 10px 8px; border: 1px solid var(--divider); border-radius: 12px; background: var(--input-bg); overflow-wrap: anywhere; }
.stats dt { color: var(--text-muted); font-size: 12px; line-height: 1.35; }
.stats dd { margin: 3px 0 0; font: 650 13px/1.35 ui-monospace, monospace; }
.details { color: var(--text-muted); font-size: 13px; overflow-wrap: anywhere; }
.tags { color: var(--text-muted); word-spacing: 4px; }
.details a + .tags { margin-inline-start: 8px; }
.description { margin: 4px 0 0; white-space: pre-wrap; color: var(--text); }
.hero-actions { margin-top: auto; }
.hero-actions .app-button { min-height: 42px; }
.copy-link { display: inline-flex; align-items: center; min-height: 40px; gap: 6px; padding: 0 8px; border-radius: 8px; color: var(--text-muted); font-size: 13px; }
.copy-feedback { color: var(--text-muted); font-size: 12px; }
.copy-input { min-width: 0; border: 1px solid var(--divider); border-radius: 8px; padding: 6px 8px; background: var(--input-bg); color: var(--text); }
.player-panel { margin-top: 22px; }
@media (max-width: 900px) { .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 760px) { .hero { grid-template-columns: minmax(0, 1fr); gap: 16px; } }
@media (pointer: coarse) { .hero-actions .app-button, .copy-link { min-height: 44px; } }
</style>
