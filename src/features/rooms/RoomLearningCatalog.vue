<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import {
  fetchLearningCollection,
  type LearningCatalogEpisode,
  type LearningCatalogItem,
} from '../learning/api'
import { learningEpisodeOptionLabel, learningEpisodeTitle } from '../learning/display'
import { message } from '../media/api'
import type { Ack, Snapshot } from './api'

const bvidPattern = /^BV[0-9A-Za-z]{10}$/
const episodePageSize = 9

const props = defineProps<{
  room: Snapshot
  live: boolean
  owner: boolean
  send: (kind: string, data: object) => Promise<Ack>
}>()

const selection = computed(() => (
  props.room.playback_selection?.provider === 'learning'
    ? props.room.playback_selection
    : undefined
))
const collectionId = computed(() => selection.value?.collection_id ?? '')
const isCollection = computed(() => bvidPattern.test(collectionId.value))
const collection = ref<LearningCatalogItem | null>(null)
const isLoading = ref(false)
const error = ref('')
const retryCount = ref(0)
const targetKey = ref('')
const busy = ref(false)
const notice = ref('')
const sendError = ref('')
const episodeQuery = ref('')
const pageNumber = ref(1)
let switchRequestId = 0

const currentKey = computed(() => selection.value?.item_key ?? '')
const episodes = computed(() => collection.value?.episodes ?? [])
const currentIndex = computed(() => (
  episodes.value.findIndex(episode => episode.itemKey === currentKey.value)
))
const currentEpisode = computed(() => (
  currentIndex.value >= 0 ? episodes.value[currentIndex.value] : undefined
))
const currentLabel = computed(() => {
  if (currentEpisode.value) return learningEpisodeOptionLabel(currentEpisode.value)
  return selection.value?.item_title || currentKey.value || '当前分集'
})
const currentPositionLabel = computed(() => {
  const total = episodes.value.length
  if (!total) return ''
  return currentIndex.value >= 0
    ? `${currentIndex.value + 1} / ${total}`
    : `— / ${total}`
})
const targetEpisode = computed(() => (
  episodes.value.find(episode => episode.itemKey === targetKey.value)
))
const normalizedQuery = computed(() => episodeQuery.value.trim().toLocaleLowerCase())
const filteredEpisodes = computed(() => {
  const needle = normalizedQuery.value
  if (!needle) return episodes.value
  return episodes.value.filter(episode => {
    const pageTerms = episode.page > 0
      ? [`p${episode.page}`, `第${episode.page}集`, String(episode.page)]
      : []
    return [
      learningEpisodeTitle(episode),
      learningEpisodeOptionLabel(episode),
      ...pageTerms,
    ].some(text => text.toLocaleLowerCase().includes(needle))
  })
})
const pageCount = computed(() => (
  Math.max(1, Math.ceil(filteredEpisodes.value.length / episodePageSize))
))
const currentPage = computed(() => (
  Math.min(Math.max(1, pageNumber.value), pageCount.value)
))
const episodePageItems = computed(() => {
  const start = (currentPage.value - 1) * episodePageSize
  return filteredEpisodes.value
    .slice(start, start + episodePageSize)
    .map((episode, offset) => ({
      episode,
      position: start + offset,
    }))
})
const filteredCurrentIndex = computed(() => (
  filteredEpisodes.value.findIndex(episode => episode.itemKey === currentKey.value)
))
const previousEpisode = computed(() => (
  filteredCurrentIndex.value > 0
    ? filteredEpisodes.value[filteredCurrentIndex.value - 1]
    : undefined
))
const nextEpisode = computed(() => (
  filteredCurrentIndex.value >= 0
    ? filteredEpisodes.value[filteredCurrentIndex.value + 1]
    : undefined
))
const canSwitch = computed(() => (
  props.owner
  && props.live
  && !busy.value
  && !isLoading.value
  && !error.value
))

watch([collectionId, retryCount], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  switchRequestId++
  collection.value = null
  error.value = ''
  notice.value = ''
  sendError.value = ''
  targetKey.value = ''
  busy.value = false
  episodeQuery.value = ''
  pageNumber.value = 1
  if (!isCollection.value) {
    isLoading.value = false
    return
  }
  const requestedId = collectionId.value
  isLoading.value = true
  try {
    const result = await fetchLearningCollection(requestedId, controller.signal)
    if (!controller.signal.aborted && requestedId === collectionId.value) {
      collection.value = result
    }
  } catch (cause) {
    if (!controller.signal.aborted && requestedId === collectionId.value) {
      error.value = message(cause)
    }
  } finally {
    if (!controller.signal.aborted && requestedId === collectionId.value) {
      isLoading.value = false
    }
  }
}, { immediate: true })

function focusCurrentEpisode() {
  const episode = currentEpisode.value
  if (!episode) {
    pageNumber.value = 1
    return
  }
  const index = filteredEpisodes.value.findIndex(item => item.itemKey === episode.itemKey)
  if (index >= 0) pageNumber.value = Math.floor(index / episodePageSize) + 1
}

watch(currentKey, () => {
  sendError.value = ''
  targetKey.value = ''
  focusCurrentEpisode()
})

watch(() => collection.value?.id ?? '', () => {
  focusCurrentEpisode()
})

watch(episodeQuery, () => {
  pageNumber.value = 1
  if (!normalizedQuery.value) focusCurrentEpisode()
})

watch(pageCount, count => {
  if (pageNumber.value > count) pageNumber.value = count
})

onBeforeUnmount(() => {
  switchRequestId++
})

function changePage(delta: number) {
  pageNumber.value = Math.min(
    Math.max(1, currentPage.value + delta),
    pageCount.value,
  )
}

function episodeCode(episode: LearningCatalogEpisode) {
  return episode.page > 0 ? `P${episode.page}` : '单集'
}

function episodeCardTitle(episode: LearningCatalogEpisode) {
  return learningEpisodeTitle(episode) || learningEpisodeOptionLabel(episode)
}

function episodeAriaLabel(episode: LearningCatalogEpisode) {
  const label = learningEpisodeOptionLabel(episode)
  if (episode.itemKey === currentKey.value) return `当前分集：${label}`
  if (!props.owner) return `${label}，由房主切换`
  return `切换到 ${label}`
}

async function switchEpisode(nextKey: string) {
  if (!props.owner || busy.value) return
  if (!props.live) {
    sendError.value = '房间连接已断开，请等待重新连接。'
    return
  }
  const active = selection.value
  const nextEpisode = episodes.value.find(episode => episode.itemKey === nextKey)
  if (!active || !nextEpisode || nextKey === active.item_key) return
  const epoch = props.room.media_epoch
  if (!epoch) {
    sendError.value = '请等待房间同步后重试'
    return
  }
  const targetPageIndex = filteredEpisodes.value.findIndex(episode => episode.itemKey === nextKey)
  if (targetPageIndex >= 0) {
    pageNumber.value = Math.floor(targetPageIndex / episodePageSize) + 1
  }
  const requestId = ++switchRequestId
  busy.value = true
  targetKey.value = nextKey
  notice.value = ''
  sendError.value = ''
  try {
    await props.send('room.media.select', {
      media_epoch: epoch,
      catalog_selection: {
        provider: 'learning',
        collection_id: active.collection_id,
        item_key: nextKey,
        line_key: active.line_key,
      },
    })
    if (requestId !== switchRequestId) return
    notice.value = '已切换到 ' + learningEpisodeOptionLabel(nextEpisode) + '，房间共同进度已从头开始'
  } catch (cause) {
    if (requestId !== switchRequestId) return
    sendError.value = message(cause)
  } finally {
    if (requestId === switchRequestId) {
      busy.value = false
      targetKey.value = ''
    }
  }
}
</script>

<template>
  <section class="room-learning-catalog" aria-labelledby="room-learning-title">
    <header class="catalog-head">
      <div class="title-block">
        <div class="title-line">
          <h2 id="room-learning-title">课程选集</h2>
          <span v-if="isCollection && episodes.length" class="episode-count">
            {{ currentPositionLabel }}
          </span>
          <span v-if="isCollection" class="sync-badge" :class="{ 'is-owner': owner }">
            <i aria-hidden="true"></i>
            {{ owner ? '房主同步控制' : '跟随房主同步' }}
          </span>
        </div>
      </div>
      <div
        v-if="collection && !isLoading && !error && episodes.length > 1"
        class="catalog-toolbar"
      >
        <label class="episode-search">
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="8.7" cy="8.7" r="5.2" />
            <path d="m12.7 12.7 4 4" />
          </svg>
          <span class="sr-only">搜索分集</span>
          <input
            v-model="episodeQuery"
            type="search"
            placeholder="搜索集数或标题…"
            autocomplete="off"
          >
        </label>
        <div v-if="owner" class="episode-stepper" aria-label="切换相邻分集">
          <AppButton
            variant="plain"
            class="step-button"
            :disabled="!canSwitch || !previousEpisode"
            @click="previousEpisode && switchEpisode(previousEpisode.itemKey)"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m9.5 3.5-4.5 4.5 4.5 4.5" />
            </svg>
            上一集
          </AppButton>
          <AppButton
            variant="plain"
            class="step-button"
            :disabled="!canSwitch || !nextEpisode"
            @click="nextEpisode && switchEpisode(nextEpisode.itemKey)"
          >
            下一集
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m6.5 3.5 4.5 4.5-4.5 4.5" />
            </svg>
          </AppButton>
        </div>
      </div>
    </header>

    <p v-if="!isCollection" class="catalog-note">
      当前分集：{{ selection?.item_title || currentLabel }}。该课程来自单集学习资源，暂不支持在房间内切换分集。
    </p>

    <template v-else>
      <p v-if="isLoading" class="catalog-state" role="status">正在读取合集分集…</p>

      <div v-else-if="error" class="catalog-error-box" role="alert">
        <span>{{ error }}</span>
        <AppButton variant="plain" @click="retryCount++">重新加载</AppButton>
      </div>

      <template v-else-if="collection && episodes.length">
        <div
          v-if="episodePageItems.length"
          class="episode-grid"
          :class="{ 'is-busy': busy, 'is-readonly': !owner }"
          role="group"
          aria-label="课程分集列表"
        >
          <button
            v-for="item in episodePageItems"
            :key="item.episode.itemKey"
            type="button"
            class="episode-card"
            :class="{
              'is-current': item.episode.itemKey === currentKey,
              'is-pending': busy && item.episode.itemKey === targetKey,
            }"
            :aria-current="item.episode.itemKey === currentKey ? 'true' : undefined"
            :aria-label="episodeAriaLabel(item.episode)"
            :title="learningEpisodeOptionLabel(item.episode)"
            :disabled="!canSwitch || item.episode.itemKey === currentKey"
            @click="switchEpisode(item.episode.itemKey)"
          >
            <span
              v-if="busy && item.episode.itemKey === targetKey"
              class="episode-state is-pending"
              aria-hidden="true"
            >
              <span class="episode-spinner"></span>
            </span>
            <span
              v-else-if="item.episode.itemKey === currentKey"
              class="episode-state is-playing"
              aria-hidden="true"
            >
              <svg viewBox="0 0 16 16">
                <path d="M4 11V8.5M8 11V4.5M12 11V6.5" />
              </svg>
            </span>
            <span v-else class="episode-code" aria-hidden="true">
              {{ episodeCode(item.episode) }}
            </span>
            <span class="episode-title">{{ episodeCardTitle(item.episode) }}</span>
          </button>
        </div>

        <div v-else class="catalog-empty" role="status">
          <p>没有找到匹配“{{ episodeQuery.trim() }}”的分集。</p>
          <AppButton variant="plain" @click="episodeQuery = ''">清空搜索</AppButton>
        </div>

        <nav
          v-if="episodePageItems.length && pageCount > 1"
          class="catalog-pagination"
          aria-label="分集分页"
        >
          <AppButton
            variant="plain"
            class="page-button"
            :disabled="currentPage <= 1"
            @click="changePage(-1)"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m9.5 3.5-4.5 4.5 4.5 4.5" />
            </svg>
            上一页
          </AppButton>
          <p class="page-status">
            <strong>第 {{ currentPage }} / {{ pageCount }} 页</strong>
          </p>
          <AppButton
            variant="plain"
            class="page-button"
            :disabled="currentPage >= pageCount"
            @click="changePage(1)"
          >
            下一页
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m6.5 3.5 4.5 4.5-4.5 4.5" />
            </svg>
          </AppButton>
        </nav>

        <div v-if="!live || sendError || busy || notice" class="catalog-foot">
          <p v-if="!live" class="is-warn">房间连接已断开，请等待重新连接。</p>
          <p v-else-if="sendError" class="is-error" role="alert">{{ sendError }}</p>
          <p v-else-if="busy" class="is-pending" role="status">
            正在切换到 {{ targetEpisode ? learningEpisodeOptionLabel(targetEpisode) : '所选分集' }}…
          </p>
          <p v-else-if="notice" class="is-ok" role="status" aria-live="polite">{{ notice }}</p>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.room-learning-catalog {
  min-width: 0;
  margin: 10px 0 0;
  padding: 10px 0 0;
  border-top: 1px solid var(--divider);
  container-type: inline-size;
}

.catalog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-bottom: 6px;
}

.title-block {
  flex: 1 1 220px;
  min-width: 0;
}

.title-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 7px;
  min-width: 0;
}

.title-line h2 {
  margin: 0;
  color: var(--text);
  font-size: 15px;
  font-weight: 700;
  line-height: 1.4;
  letter-spacing: -.01em;
}

.episode-count,
.sync-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 20px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1.4;
  white-space: nowrap;
}

.episode-count {
  background: var(--selection);
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.sync-badge {
  gap: 5px;
  background: var(--selection);
  color: var(--text-muted);
}

.sync-badge.is-owner {
  background: var(--green-bg);
  color: var(--green);
}

.sync-badge i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.catalog-toolbar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex: 0 1 auto;
  min-width: 0;
  margin-inline-start: auto;
}

.episode-search {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 1 260px;
  min-width: 0;
  min-height: 32px;
  padding: 0 9px;
  border: 1px solid var(--divider);
  border-radius: 8px;
  background: var(--input-bg);
  transition: border-color 150ms ease, box-shadow 150ms ease;
}

.episode-search:focus-within {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 20%, transparent);
  outline-offset: 1px;
}

.episode-search svg {
  flex: none;
  width: 15px;
  height: 15px;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.7;
  stroke-linecap: round;
}

.episode-search input {
  flex: 1;
  align-self: stretch;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 12px;
}

.episode-search input::placeholder {
  color: var(--text-muted);
}

.episode-search input::-webkit-search-cancel-button {
  cursor: pointer;
}

.episode-stepper {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.step-button,
.page-button {
  min-height: 32px;
  padding: 3px 8px;
  border-radius: 8px;
  background: transparent;
  box-shadow: none;
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.step-button {
  border-color: var(--divider);
}

.step-button svg,
.page-button svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.step-button:disabled,
.page-button:disabled {
  border-color: var(--divider);
  background: transparent;
  color: var(--text-muted);
  opacity: .48;
}

.episode-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px 6px;
}

.episode-card {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  min-height: 32px;
  padding: 3px 5px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  text-align: left;
  transition:
    color 150ms ease,
    background-color 150ms ease,
    transform 200ms var(--ease);
}

.episode-card.is-current {
  background: var(--selection);
  color: var(--text);
}

.episode-card:disabled {
  opacity: 1;
}

.episode-grid.is-busy .episode-card:not(.is-pending):not(.is-current),
.episode-grid.is-readonly .episode-card:not(.is-current) {
  color: var(--text-muted);
}

.episode-grid.is-busy .episode-card:not(.is-pending):not(.is-current) {
  opacity: .58;
}

.episode-state,
.episode-code {
  display: grid;
  place-items: center;
  flex: none;
  min-width: 22px;
  height: 18px;
  padding: 0;
  color: var(--link);
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.episode-state.is-playing svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}

.episode-title {
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  font-weight: 550;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.episode-card.is-current .episode-title {
  font-weight: 650;
}

.episode-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid color-mix(in srgb, var(--link) 24%, transparent);
  border-top-color: var(--link);
  border-radius: 50%;
}

.catalog-empty,
.catalog-error-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  padding: 6px 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.catalog-empty p {
  margin: 0;
}

.catalog-error-box {
  color: var(--danger);
}

.catalog-empty :deep(.app-button),
.catalog-error-box :deep(.app-button) {
  min-height: 30px;
  padding: 2px 7px;
  background: transparent;
  box-shadow: none;
  font-size: 12px;
}

.catalog-pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 6px;
}

.page-status {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  margin: 0;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
  white-space: nowrap;
}

.page-status strong {
  color: var(--text);
  font-size: 12px;
  font-weight: 650;
}

.catalog-foot {
  margin-top: 6px;
}

.catalog-note,
.catalog-state {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.catalog-foot p {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.catalog-foot .is-ok {
  color: var(--green);
}

.catalog-foot .is-error {
  color: var(--danger);
}

.catalog-foot .is-warn {
  color: var(--warn);
}

.catalog-foot .is-pending {
  color: var(--link);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@container (max-width: 590px) {
  .episode-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .catalog-head {
    align-items: stretch;
  }

  .title-block {
    flex-basis: 100%;
  }

  .catalog-toolbar {
    flex: 1 1 100%;
    width: 100%;
    margin-inline-start: 0;
  }

  .episode-search {
    flex: 1 1 auto;
    max-width: none;
  }
}

@container (max-width: 360px) {
  .catalog-toolbar {
    gap: 6px;
  }

  .episode-search {
    gap: 5px;
    padding-inline: 8px;
  }

  .step-button {
    gap: 4px;
    padding-inline: 7px;
  }

  .catalog-pagination {
    gap: 4px;
  }

  .page-button {
    gap: 4px;
    padding-inline: 6px;
  }

  .page-status {
    line-height: 1.35;
  }

  .page-status strong {
    font-size: 11px;
  }
}

@media (hover: hover) {
  .episode-card:enabled:hover {
    background: color-mix(in srgb, var(--selection) 58%, transparent);
    color: var(--text);
    transform: translateY(-1px);
  }

  .episode-card.is-current:enabled:hover {
    background: var(--selection);
  }

  .episode-card:enabled:active {
    transform: translateY(1px) scale(.99);
  }

  .step-button:enabled:hover,
  .page-button:enabled:hover {
    background: transparent;
    box-shadow: none;
    color: var(--link);
    transform: none;
    text-decoration: underline;
  }
}

@media (pointer: coarse) {
  .episode-card,
  .step-button,
  .page-button {
    min-height: 44px;
  }

  .episode-search {
    min-height: 44px;
  }
}

@media (max-width: 700px) {
  .episode-search input {
    font-size: 16px;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .episode-spinner {
    animation: spin .8s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }
}

@media (prefers-reduced-motion: reduce) {
  .episode-card,
  .episode-search {
    transition: none;
  }
}
</style>
