<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import { useAccountStore } from '../features/auth/account'
import { workDetail, type CatalogWorkDetail } from '../features/discover/api'
import { message } from '../features/media/api'
import RoomPlayer from '../features/media/RoomPlayer.vue'
import WatchAnnotationTools from '../features/media/WatchAnnotationTools.vue'
import WatchMarksPanel from '../features/media/WatchMarksPanel.vue'
import WatchNotesPanel from '../features/media/WatchNotesPanel.vue'
import WatchPlaybackCatalog from '../features/media/WatchPlaybackCatalog.vue'
import { useOnlineWatchSources } from '../features/media/useOnlineWatchSources'
import { usePersonalAnnotations } from '../features/media/usePersonalAnnotations'
import type { Anchor } from '../features/notes/api'
import type { Mark } from '../features/rooms/useRoomAnnotations'

const route = useRoute()
const account = useAccountStore()
const workId = computed(() => String(route.params.id))
const backLink = computed(() => ({ name: 'catalog-work', params: { id: workId.value } }))
const work = ref<CatalogWorkDetail | null>(null)
const workLoading = ref(false)
const workError = ref('')
const workRetry = ref(0)
const sideTab = ref<'marks' | 'notes'>('notes')
const sideNotice = ref('')
const player = ref<InstanceType<typeof RoomPlayer>>()
const annotationTools = ref<InstanceType<typeof WatchAnnotationTools>>()

const playback = useOnlineWatchSources(() => workId.value)
const {
  options,
  sourcesLoading,
  sourcesError,
  selectedSource,
  selectedSourceId,
  selectedMatched,
  showCandidates,
  detail,
  detailLoading,
  detailError,
  selectedLineName,
  selectedEpisodeIndex,
  confirmingId,
  resetting,
  preparing,
  prepareError,
  prepared,
  playbackKey,
  currentSourceName,
  currentLineName,
  currentEpisodeName,
  refresh,
  selectSource,
  selectLine,
  selectEpisode,
  chooseCandidate,
  resetConfirmation,
  prepare,
  retryDetail,
} = playback

const actor = computed(() => account.user?.id ?? '')
const playbackResourceId = computed(() => prepared.value?.resource.id ?? '')
const annotations = usePersonalAnnotations(() => ({
  actor: actor.value,
  resourceId: playbackResourceId.value,
}))
const markCount = computed(() => annotations.marks.value.size)
const currentDurationMs = computed(() => prepared.value?.resource.duration_ms ?? 0)
const selectedMatchVodId = computed(() => selectedMatched.value?.vod_id ?? '')
const kindLabel = computed(() => {
  const type = work.value?.work.type
  return type === 'movie' ? '电影' : type === 'tv' ? '剧集' : '动漫'
})
const workMeta = computed(() => {
  const item = work.value?.work
  if (!item) return ''
  return [
    item.release_year,
    item.genre_names,
    item.rating ? '评分 ' + item.rating.toFixed(1) : '',
  ].filter(Boolean).join(' · ')
})
const currentDisplayTitle = computed(() => {
  const title = work.value?.work.title || '在线播放'
  const episode = currentEpisodeName.value.trim()
  if (!episode || title.includes(episode)) return title
  return title + ' · ' + episode
})
const video = computed(() => {
  const result = prepared.value
  if (!result) return undefined
  return {
    title: currentDisplayTitle.value,
    playback_resource_id: result.resource.id,
  }
})
const hasPlayer = computed(() => Boolean(video.value))
const playerKey = computed(() => playbackKey.value + ':' + playbackResourceId.value)
const stageTitle = computed(() => {
  const source = selectedSource.value
  if (!source) return '暂无可播放的片源'
  if (source.status === 'unmatched' || source.status === 'unavailable') return '该数据源当前不可用'
  return '选择剧集开始播放'
})
const stageDescription = computed(() =>
  selectedSource.value?.message || '请在下方选择数据源、线路和剧集。',
)

function setSideTab(tab: 'marks' | 'notes') {
  sideTab.value = tab
  sideNotice.value = ''
}

function setShowCandidates(open: boolean) {
  showCandidates.value = open
}

function captureNote() {
  const resource = prepared.value?.resource
  if (!resource) return
  const positionMs = player.value?.readPosition()
  if (positionMs === undefined) return
  return {
    anchor: {
      room_id: '',
      playback_resource_id: resource.id,
      media_epoch: 0,
      position_ms: Math.round(positionMs),
    },
    title: currentDisplayTitle.value,
  }
}

async function snapshotFrame() {
  if (!player.value) throw new Error('请等待播放器就绪')
  return player.value.snapshotFrame()
}

function locatePosition(positionMs: number) {
  sideNotice.value = ''
  try {
    if (!player.value) throw new Error('请等待播放器就绪')
    player.value.locateLocal(positionMs)
    return true
  } catch (cause) {
    sideNotice.value = message(cause)
    return false
  }
}

function locateMark(mark: Mark) {
  if (mark.drawing) locatePosition(mark.drawing.at_ms)
}

async function editMark(mark: Mark) {
  if (!mark.drawing) return
  if (!locatePosition(mark.drawing.at_ms)) return
  await nextTick()
  annotationTools.value?.beginEdit(mark)
}

function removeMark(mark: Mark) {
  sideNotice.value = ''
  annotationTools.value?.requestDelete(mark)
}

watch([workId, workRetry], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  work.value = null
  workError.value = ''
  workLoading.value = true
  try {
    const result = await workDetail(workId.value, controller.signal)
    if (!controller.signal.aborted) work.value = result
  } catch (cause) {
    if (!controller.signal.aborted) workError.value = message(cause)
  } finally {
    if (!controller.signal.aborted) workLoading.value = false
  }
}, { immediate: true })

watch(workId, () => {
  sideTab.value = 'notes'
  sideNotice.value = ''
})

watch(playbackResourceId, () => {
  sideNotice.value = ''
})
</script>

<template>
  <main class="watch-page">
    <header class="watch-head">
      <div class="head-copy">
        <p class="context">
          <RouterLink class="back-link" :to="backLink">‹ 返回作品资料</RouterLink>
          <span aria-hidden="true">·</span>
          <span>在线观看</span>
        </p>
        <h1>{{ work?.work.title || (workLoading ? '正在读取作品…' : '在线观看') }}</h1>
        <p v-if="work" class="work-meta">
          {{ kindLabel }}<template v-if="workMeta"> · {{ workMeta }}</template>
        </p>
      </div>
      <p class="privacy-note">单人播放 · 批注保存在当前浏览器 · 笔记仅自己可见</p>
    </header>

    <div v-if="workError" class="page-state is-error" role="alert">
      <div>
        <strong>无法读取作品资料</strong>
        <p>{{ workError }}</p>
      </div>
      <AppButton variant="plain" @click="workRetry++">重试</AppButton>
    </div>
    <p v-else-if="workLoading && !work" class="page-state" role="status">正在读取作品资料…</p>

    <div v-else-if="work" class="columns">
      <div class="watch-pane">
        <RoomPlayer
          v-if="video"
          ref="player"
          :key="playerKey"
          :video="video"
          solo
        >
          <template #annotations="{ media, host }">
            <WatchAnnotationTools
              ref="annotationTools"
              :session="annotations"
              :actor="actor"
              :actor-name="account.user?.nickname"
              :media="media"
              :host="host"
              :duration-ms="currentDurationMs"
              :list-open="sideTab === 'marks'"
              @open-list="setSideTab('marks')"
            />
          </template>
        </RoomPlayer>
        <div v-else-if="preparing" class="stage-state" role="status">
          <span class="spinner" aria-hidden="true" />
          <strong>正在准备播放</strong>
          <p>服务端正在解析线路并检测候选播放地址，首次打开可能需要几秒。</p>
        </div>
        <div v-else-if="prepareError" class="stage-state is-error" role="alert">
          <strong>播放准备失败</strong>
          <p>{{ prepareError }}</p>
          <AppButton variant="plain" @click="prepare">重试播放</AppButton>
        </div>
        <div v-else-if="detailLoading" class="stage-state" role="status">
          <span class="spinner" aria-hidden="true" />
          <strong>正在读取线路与剧集</strong>
          <p>稍后将自动准备第一集。</p>
        </div>
        <div v-else-if="sourcesLoading && !options" class="stage-state" role="status">
          <span class="spinner" aria-hidden="true" />
          <strong>正在查询可用数据源</strong>
          <p>服务端会同时匹配作品标题、原名和别名。</p>
        </div>
        <div v-else-if="sourcesError && !options" class="stage-state is-error" role="alert">
          <strong>无法读取播放数据源</strong>
          <p>{{ sourcesError }}</p>
          <AppButton variant="plain" @click="refresh">重试</AppButton>
        </div>
        <div v-else class="stage-state">
          <strong>{{ stageTitle }}</strong>
          <p>{{ stageDescription }}</p>
        </div>

        <div class="watch-meta">
          <div class="film-caption">
            <small>{{ currentSourceName || '在线播放' }}</small>
            <h2>{{ currentDisplayTitle }}</h2>
          </div>
          <p v-if="currentLineName || currentEpisodeName" class="playing-context">
            <span v-if="currentLineName">{{ currentLineName }}</span>
            <span v-if="currentEpisodeName">{{ currentEpisodeName }}</span>
          </p>
        </div>

        <WatchPlaybackCatalog
          :work-title="work.work.title"
          :options="options"
          :selected-source-id="selectedSourceId"
          :selected-match-vod-id="selectedMatchVodId"
          :detail="detail"
          :selected-line-name="selectedLineName"
          :selected-episode-index="selectedEpisodeIndex"
          :sources-loading="sourcesLoading"
          :sources-error="sourcesError"
          :detail-loading="detailLoading"
          :detail-error="detailError"
          :show-candidates="showCandidates"
          :confirming-id="confirmingId"
          :resetting="resetting"
          :preparing="preparing"
          :prepare-error="prepareError"
          @refresh="refresh"
          @select-source="selectSource"
          @show-candidates="setShowCandidates"
          @choose-candidate="chooseCandidate"
          @reset-confirmation="resetConfirmation"
          @retry-detail="retryDetail"
          @select-line="selectLine"
          @select-episode="selectEpisode"
          @retry-playback="prepare"
        />
      </div>

      <aside class="watch-sidebar" aria-label="观看辅助面板">
        <nav class="side-nav" aria-label="观看面板">
          <AppButton
            variant="bare"
            :aria-pressed="sideTab === 'marks'"
            @click="setSideTab('marks')"
          >
            批注<template v-if="markCount"> ({{ markCount }})</template>
          </AppButton>
          <AppButton
            variant="bare"
            :aria-pressed="sideTab === 'notes'"
            @click="setSideTab('notes')"
          >
            笔记
          </AppButton>
        </nav>
        <p v-if="sideNotice" class="side-notice" role="status">{{ sideNotice }}</p>
        <div class="side-body">
          <WatchMarksPanel
            v-show="sideTab === 'marks'"
            :session="annotations"
            :can-locate="hasPlayer"
            @locate="locateMark"
            @edit="editMark"
            @remove="removeMark"
          />
          <WatchNotesPanel
            v-show="sideTab === 'notes'"
            :actor="actor"
            :resource-id="playbackResourceId"
            :active="sideTab === 'notes'"
            :can-locate="hasPlayer"
            :capture="captureNote"
            :snapshot-frame="snapshotFrame"
            @locate="locatePosition"
          />
        </div>
      </aside>
    </div>
  </main>
</template>

<style scoped>
.watch-page {
  max-width: 1640px;
  margin: auto;
  padding: 0 clamp(15px, 3vw, 48px) 54px;
  overflow-wrap: anywhere;
}

.watch-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px 24px;
  padding: 16px 0;
  border-bottom: 1px solid var(--divider);
}

.head-copy {
  min-width: 0;
}

.context {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
}

.back-link {
  color: var(--link);
  font-weight: 600;
  text-decoration: none;
}

.back-link:hover {
  text-decoration: underline;
}

.watch-head h1 {
  margin: 6px 0 0;
  color: var(--text);
  font-size: clamp(22px, 2.2vw, 35px);
  font-weight: 650;
  line-height: 1.25;
  letter-spacing: -.03em;
}

.work-meta {
  margin: 5px 0 0;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.6;
}

.privacy-note {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.65;
  text-align: right;
}

.columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(300px, 370px);
  gap: 20px;
  align-items: start;
  padding-top: 20px;
}

.watch-pane {
  min-width: 0;
}

.stage-state {
  display: grid;
  place-items: center;
  align-content: center;
  gap: 7px;
  aspect-ratio: 16 / 9;
  min-height: 240px;
  padding: 24px;
  border-radius: 15px;
  background:
    radial-gradient(80% 76% at 16% 0%, rgb(101 153 214 / .14), transparent 62%),
    linear-gradient(145deg, #182434, #0b111b);
  color: #f0f5fb;
  text-align: center;
}

.stage-state strong {
  font-size: 16px;
  line-height: 1.45;
}

.stage-state p {
  max-width: 580px;
  margin: 0;
  color: #b7c4d5;
  font-size: 12.5px;
  line-height: 1.7;
}

.stage-state.is-error strong {
  color: #ffb6bb;
}

.stage-state.is-error p {
  color: #ffd3d6;
}

.stage-state :deep(.app-button) {
  margin-top: 4px;
  color-scheme: dark;
}

.spinner {
  width: 22px;
  height: 22px;
  border: 2px solid rgb(157 198 255 / .24);
  border-top-color: #9dc6ff;
  border-radius: 50%;
}

.watch-meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px 16px;
  flex-wrap: wrap;
  padding: 12px 0;
  color: var(--text-muted);
  font-size: 12.5px;
}

.film-caption {
  min-width: 0;
}

.film-caption small {
  color: var(--text-muted);
  font-size: 11.5px;
}

.film-caption h2 {
  margin: 1px 0 0;
  color: var(--text);
  font-size: clamp(17px, 1.5vw, 23px);
  line-height: 1.4;
}

.playing-context {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
}

.playing-context span + span::before {
  content: '·';
  margin-right: 8px;
}

.watch-sidebar {
  position: sticky;
  top: 16px;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  max-height: calc(100dvh - 32px);
  border-left: 1px solid var(--divider);
  padding-left: 14px;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--surface) 56%, transparent),
    color-mix(in srgb, var(--surface) 34%, transparent)
  );
}

.side-nav {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: 4px 20px;
  border-bottom: 1px solid var(--divider);
}

.side-nav :deep(.bare-control) {
  min-height: 42px;
  padding: 6px 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  color: var(--text-muted);
  font-size: 14px;
}

.side-nav :deep(.bare-control[aria-pressed="true"]) {
  border-bottom-color: var(--link);
  color: var(--text);
  font-weight: 650;
}

.side-notice {
  flex: none;
  margin: 8px 0 0;
  padding: 6px 0 6px 9px;
  border-left: 2px solid var(--link);
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.side-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 8px 2px 12px 0;
  scrollbar-gutter: stable;
}

.page-state {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 24px 0 0;
  padding: 16px 0;
  border-top: 1px solid var(--divider);
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.65;
}

.page-state strong {
  color: var(--text);
  font-size: 14px;
}

.page-state p {
  margin: 3px 0 0;
}

.page-state.is-error {
  color: var(--danger-text);
}

.page-state.is-error strong {
  color: var(--danger-text);
}

@media (prefers-reduced-motion: no-preference) {
  .spinner {
    animation: spin .8s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }
}

@media (max-width: 1023px) {
  .columns {
    display: block;
  }

  .watch-sidebar {
    position: static;
    max-height: none;
    margin-top: 20px;
    padding: 0;
    border-left: 0;
    background: transparent;
  }

  .side-body {
    overflow: visible;
    padding-right: 0;
    scrollbar-gutter: auto;
  }
}

@media (max-width: 700px) {
  .watch-head {
    align-items: flex-start;
    flex-direction: column;
    gap: 8px;
  }

  .privacy-note {
    text-align: left;
  }

  .stage-state {
    min-height: 200px;
    padding: 18px;
  }

  .page-state {
    align-items: flex-start;
    flex-direction: column;
  }
}

@media (max-width: 420px) {
  .watch-page {
    padding-bottom: 40px;
  }

  .watch-head h1 {
    font-size: 23px;
  }

  .stage-state {
    min-height: 180px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .back-link,
  .side-nav :deep(.bare-control) {
    transition: none;
  }
}
</style>
