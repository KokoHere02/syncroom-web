<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import {
  isUsableWorkSource,
  type SourceHealthStatus,
  type WorkPlaybackEpisode,
  type WorkPlaybackMatch,
  type WorkPlaybackOptions,
  type WorkPlaybackSourceDetail,
  type WorkPlaybackSourceOption,
  type WorkPlaybackStatus,
} from './sources'

const episodePageSize = 30

const props = withDefaults(defineProps<{
  workTitle: string
  options?: WorkPlaybackOptions
  selectedSourceId: string
  selectedMatchVodId?: string
  detail?: WorkPlaybackSourceDetail
  selectedLineName: string
  selectedEpisodeIndex: number
  sourcesLoading?: boolean
  sourcesError?: string
  detailLoading?: boolean
  detailError?: string
  showCandidates?: boolean
  confirmingId?: string
  resetting?: boolean
  preparing?: boolean
  prepareError?: string
}>(), {
  sourcesLoading: false,
  sourcesError: '',
  detailLoading: false,
  detailError: '',
  showCandidates: false,
  confirmingId: '',
  resetting: false,
  preparing: false,
  prepareError: '',
})

const emit = defineEmits<{
  refresh: []
  selectSource: [source: WorkPlaybackSourceOption]
  showCandidates: [open: boolean]
  chooseCandidate: [match: WorkPlaybackMatch]
  resetConfirmation: []
  retryDetail: []
  selectLine: [name: string]
  selectEpisode: [index: number]
  retryPlayback: []
}>()

interface EpisodePageItem {
  episode: WorkPlaybackEpisode
  position: number
}

interface EpisodePage {
  id: number
  label: string
  items: EpisodePageItem[]
}

const statusLabels: Record<WorkPlaybackStatus, string> = {
  matched: '已匹配',
  ambiguous: '待确认',
  unmatched: '未找到',
  unavailable: '不可用',
}

const healthLabels: Record<SourceHealthStatus, string> = {
  healthy: '接口正常',
  unavailable: '接口不可用',
  unknown: '待检测',
}

const episodePage = ref(0)
const isDescending = ref(false)
const jumpInput = ref('1')
const jumpFeedback = ref('')

const allSources = computed(() => props.options?.sources ?? [])
const sourceList = computed(() => allSources.value.filter(isUsableWorkSource))
const selectedSource = computed(() =>
  sourceList.value.find(source => source.source_id === props.selectedSourceId),
)
const matched = computed(() => selectedSource.value?.matched)
const candidates = computed(() => selectedSource.value?.candidates ?? [])
const candidateOpen = computed(() =>
  Boolean(candidates.value.length)
  && (props.showCandidates || selectedSource.value?.status === 'ambiguous'),
)
const headingTitle = computed(() =>
  matched.value?.title || selectedSource.value?.source_name || props.workTitle || '在线播放',
)
const titleFacts = computed(() => {
  const match = matched.value
  if (!match) return ''
  return [match.type_name, match.year, match.remarks].filter(Boolean).join(' · ')
})
const episodes = computed(() =>
  props.detail?.lines.find(line => line.name === props.selectedLineName)?.episodes ?? [],
)
const selectedPosition = computed(() =>
  episodes.value.findIndex(episode => episode.index === props.selectedEpisodeIndex),
)
const selectedEpisode = computed(() =>
  selectedPosition.value >= 0 ? episodes.value[selectedPosition.value] : undefined,
)
const episodePages = computed<EpisodePage[]>(() => {
  const pages: EpisodePage[] = []
  for (let start = 0; start < episodes.value.length; start += episodePageSize) {
    const end = Math.min(start + episodePageSize, episodes.value.length)
    const items = episodes.value.slice(start, end).map((episode, offset) => ({
      episode,
      position: start + offset,
    }))
    pages.push({
      id: pages.length,
      label: `${start + 1}-${end}`,
      items,
    })
  }
  return pages
})
const currentPage = computed(() =>
  episodePages.value[episodePage.value] ?? episodePages.value[0],
)
const visibleEpisodes = computed(() => {
  const items = currentPage.value?.items ?? []
  return isDescending.value ? [...items].reverse() : items
})
const selectedEpisodeLabel = computed(() => {
  const episode = selectedEpisode.value
  if (!episode || selectedPosition.value < 0) return '请选择剧集'
  return episodeNameLabel(episode.name, selectedPosition.value, episodes.value.length)
})
const nowPlayingText = computed(() => {
  const source = selectedSource.value
  if (!source || !props.selectedLineName || selectedPosition.value < 0) return ''
  return `当前播放：${source.source_name} · ${props.selectedLineName} · ${selectedEpisodeLabel.value}`
})
const busy = computed(() =>
  props.preparing || props.resetting || props.detailLoading || Boolean(props.confirmingId),
)
const sourceLocked = computed(() => props.resetting || Boolean(props.confirmingId))

function healthTone(status: SourceHealthStatus) {
  if (status === 'healthy') return 'is-ok'
  if (status === 'unavailable') return 'is-danger'
  return 'is-warn'
}

function matchMeta(match: WorkPlaybackMatch) {
  return [match.type_name, match.year, match.remarks].filter(Boolean)
}

function formatEpisodeNumber(position: number) {
  return String(position + 1).padStart(2, '0')
}

function episodeButtonLabel(episode: WorkPlaybackEpisode, position: number, total: number) {
  if (total <= 1) return episode.name.trim() || '正片'
  return formatEpisodeNumber(position)
}

function episodeNameLabel(name: string, position: number, total: number) {
  const trimmed = name.trim()
  if (total <= 1) return trimmed || '正片'
  return `第 ${formatEpisodeNumber(position)} 集`
}

function sourceLabel(source: WorkPlaybackSourceOption) {
  return [
    source.source_name,
    statusLabels[source.status],
    healthLabels[source.health_status],
  ].join('，')
}

function pageIndexForPosition(position: number) {
  return position < 0 ? 0 : Math.floor(position / episodePageSize)
}

function selectEpisodePage(pageId: number) {
  if (busy.value) return
  episodePage.value = pageId
  jumpFeedback.value = ''
}

function toggleOrder() {
  if (busy.value) return
  isDescending.value = !isDescending.value
  jumpFeedback.value = ''
}

function jumpToEpisode() {
  const total = episodes.value.length
  if (total <= 0) return
  const raw = jumpInput.value.trim()
  if (!/^\d+$/.test(raw)) {
    jumpFeedback.value = `请输入 1-${total} 之间的集数`
    return
  }
  const targetNumber = Number(raw)
  if (!Number.isSafeInteger(targetNumber) || targetNumber < 1 || targetNumber > total) {
    jumpFeedback.value = `请输入 1-${total} 之间的集数`
    return
  }
  jumpFeedback.value = ''
  const targetPosition = targetNumber - 1
  const target = episodes.value[targetPosition]
  if (!target) return
  episodePage.value = pageIndexForPosition(targetPosition)
  emit('selectEpisode', target.index)
}

watch(
  [() => props.selectedSourceId, () => props.selectedLineName],
  () => {
    isDescending.value = false
    jumpFeedback.value = ''
    episodePage.value = pageIndexForPosition(selectedPosition.value)
    jumpInput.value = selectedPosition.value >= 0 ? String(selectedPosition.value + 1) : '1'
  },
)

watch(selectedPosition, position => {
  if (position < 0) return
  episodePage.value = pageIndexForPosition(position)
  jumpInput.value = String(position + 1)
  jumpFeedback.value = ''
})
</script>

<template>
  <section class="catalog" aria-labelledby="watch-catalog-title">
    <header class="catalog-head">
      <div class="title-block">
        <div class="title-line">
          <h2 id="watch-catalog-title">{{ headingTitle }}</h2>
          <span
            v-if="selectedSource"
            class="health-inline"
            :class="healthTone(selectedSource.health_status)"
          >
            <span
              class="health-dot"
              :class="healthTone(selectedSource.health_status)"
              aria-hidden="true"
            />
            {{ healthLabels[selectedSource.health_status] }}
          </span>
        </div>
        <p v-if="matched" class="title-facts">
          {{ titleFacts || '暂无类型、年份与备注' }}
        </p>
        <p v-else-if="selectedSource" class="source-message">
          {{ selectedSource.message || '请在下方选择匹配的片源版本。' }}
        </p>
      </div>
      <AppButton
        variant="plain"
        class="refresh-button"
        :busy="sourcesLoading"
        @click="emit('refresh')"
      >
        <svg class="refresh-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path
            d="M15.5 7.2A6.2 6.2 0 1 0 16 11.7M15.8 3.7v3.8h-3.8"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <span>{{ sourcesLoading ? '刷新中…' : '刷新片源' }}</span>
      </AppButton>
    </header>

    <div v-if="sourcesError && !options" class="inline-state is-error" role="alert">
      <div>
        <strong>无法读取播放片源</strong>
        <p>{{ sourcesError }}</p>
      </div>
      <AppButton variant="plain" @click="emit('refresh')">重试</AppButton>
    </div>
    <div v-else-if="sourcesLoading && !options" class="inline-state" role="status">
      <span class="spinner" aria-hidden="true" />
      <div>
        <strong>正在查找可用片源…</strong>
        <p>服务端会按作品名称、类型、年份和季数筛选对应资源。</p>
      </div>
    </div>
    <div v-else-if="options && !sourceList.length" class="inline-state">
      <div>
        <strong>{{ allSources.length ? '没有找到匹配当前作品的片源' : '还没有启用的 CMS 数据源' }}</strong>
        <p v-if="allSources.length">
          已查询 {{ allSources.length }} 个数据源，但未找到名称、年份和类型相符的资源；不相关的剧场版或其他季不会显示。
        </p>
        <p v-else>请由管理员在后台添加并启用数据源，客户端无需逐部导入作品。</p>
      </div>
    </div>

    <template v-else-if="options">
      <p v-if="sourcesError" class="inline-alert" role="alert">
        刷新片源失败：{{ sourcesError }}
      </p>

      <div class="picker-row">
        <div class="picker-group source-picker">
          <span class="picker-label">片源</span>
          <div class="pill-list" role="group" aria-label="数据源">
            <button
              v-for="source in sourceList"
              :key="source.source_id"
              type="button"
              class="source-option"
              :class="{ 'is-selected': selectedSourceId === source.source_id }"
              :aria-pressed="selectedSourceId === source.source_id"
              :aria-label="sourceLabel(source)"
              :title="sourceLabel(source)"
              :disabled="sourceLocked"
              @click="emit('selectSource', source)"
            >
              <span class="source-option-name">{{ source.source_name }}</span>
              <span v-if="source.status === 'ambiguous'" class="source-option-badge">
                {{ source.candidates.length }} 个版本
              </span>
            </button>
          </div>
          <div v-if="matched && (candidates.length > 1 || selectedSource?.confirmed)" class="source-actions">
            <AppButton
              v-if="candidates.length > 1 && !showCandidates"
              variant="plain"
              class="subtle-action"
              :disabled="sourceLocked"
              @click="emit('showCandidates', true)"
            >
              更换版本
            </AppButton>
            <AppButton
              v-if="showCandidates && selectedSource?.status === 'matched'"
              variant="plain"
              class="subtle-action"
              :disabled="sourceLocked"
              @click="emit('showCandidates', false)"
            >
              收起候选
            </AppButton>
            <AppButton
              v-if="selectedSource?.confirmed"
              variant="plain"
              class="subtle-action"
              :busy="resetting"
              @click="emit('resetConfirmation')"
            >
              重新匹配
            </AppButton>
          </div>
        </div>

        <div v-if="detail && detail.lines.length" class="picker-group line-picker">
          <span class="picker-label">线路</span>
          <div class="pill-list" role="group" aria-label="播放线路">
            <button
              v-for="line in detail.lines"
              :key="line.name"
              type="button"
              class="line-tab"
              :class="{ 'is-selected': line.name === selectedLineName }"
              :aria-pressed="line.name === selectedLineName"
              :disabled="busy"
              @click="emit('selectLine', line.name)"
            >
              <span>{{ line.name }}</span>
              <small>· {{ line.episode_count }}集</small>
            </button>
          </div>
        </div>
      </div>

      <section v-if="candidateOpen" class="candidate-section" aria-label="候选片源">
        <header class="candidate-head">
          <div>
            <h3>选择片源版本</h3>
            <p>同一条源可能包含不同译名、语言或季数，请核对类型、年份和备注。</p>
          </div>
        </header>
        <ul class="candidate-list">
          <li v-for="candidate in candidates" :key="candidate.vod_id">
            <button
              type="button"
              class="candidate-row"
              :class="{ 'is-current': selectedMatchVodId === candidate.vod_id }"
              :aria-pressed="selectedMatchVodId === candidate.vod_id"
              :disabled="Boolean(confirmingId) || resetting || preparing"
              @click="emit('chooseCandidate', candidate)"
            >
              <span class="candidate-copy">
                <strong>{{ candidate.title }}</strong>
                <span class="candidate-meta">
                  {{ matchMeta(candidate).join(' · ') || '暂无类型、年份与备注' }}
                </span>
              </span>
              <span class="candidate-action">
                <template v-if="confirmingId === candidate.vod_id">确认中…</template>
                <template v-else-if="selectedMatchVodId === candidate.vod_id">当前使用</template>
                <template v-else>使用此片源</template>
              </span>
            </button>
          </li>
        </ul>
      </section>

      <div v-if="detailLoading" class="inline-state" role="status">
        <span class="spinner" aria-hidden="true" />
        <div>
          <strong>正在读取线路与剧集…</strong>
          <p>这里只读取剧集结构，播放时再探测实际媒体地址。</p>
        </div>
      </div>
      <div v-else-if="detailError" class="inline-state is-error" role="alert">
        <div>
          <strong>无法读取该片源</strong>
          <p>{{ detailError }}</p>
        </div>
        <AppButton variant="plain" @click="emit('retryDetail')">重试</AppButton>
      </div>

      <template v-else-if="detail">
        <template v-if="episodes.length">
          <div class="episode-divider" aria-hidden="true" />

          <div
            v-if="episodes.length > 1"
            class="range-row"
            role="group"
            aria-label="剧集范围"
          >
            <button
              v-for="page in episodePages"
              :key="page.id"
              type="button"
              class="range-tab"
              :class="{ 'is-selected': page.id === currentPage?.id }"
              :aria-pressed="page.id === currentPage?.id"
              :disabled="busy"
              @click="selectEpisodePage(page.id)"
            >
              {{ page.label }}
            </button>
          </div>

          <div v-if="episodes.length > 1" class="episode-tools">
            <form class="jump-form" @submit.prevent="jumpToEpisode">
              <label class="tool-label" for="episode-jump">跳至</label>
              <input
                id="episode-jump"
                v-model="jumpInput"
                class="jump-input"
                type="text"
                inputmode="numeric"
                pattern="[0-9]*"
                autocomplete="off"
                enterkeyhint="go"
                :aria-label="`跳转集数，范围 1 到 ${episodes.length}`"
                :placeholder="`1-${episodes.length}`"
                @input="jumpFeedback = ''"
              >
              <AppButton
                variant="bare"
                class="jump-unit"
                aria-label="跳转到输入的集数"
                @click="jumpToEpisode"
              >
                集
              </AppButton>
              <span v-if="jumpFeedback" class="jump-feedback" role="alert">
                {{ jumpFeedback }}
              </span>
            </form>
            <span class="tools-divider" aria-hidden="true" />
            <AppButton
              variant="plain"
              class="sort-button"
              :aria-pressed="isDescending"
              :disabled="busy"
              @click="toggleOrder"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path
                  :d="isDescending ? 'M8 3v10m0 0-3-3m3 3 3-3' : 'M8 13V3m0 0L5 6m3-3 3 3'"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span>{{ isDescending ? '倒序' : '正序' }}</span>
            </AppButton>
          </div>

          <div
            class="episode-grid"
            :class="{ 'is-single': episodes.length === 1 }"
            role="group"
            aria-label="剧集"
          >
            <button
              v-for="item in visibleEpisodes"
              :key="item.episode.index"
              type="button"
              class="episode-button"
              :class="{
                'is-current': item.episode.index === selectedEpisodeIndex,
                'is-loading': preparing && item.episode.index === selectedEpisodeIndex,
              }"
              :aria-pressed="item.episode.index === selectedEpisodeIndex"
              :aria-label="item.episode.name.trim() || '第 ' + (item.position + 1) + ' 集'"
              :title="item.episode.name"
              :disabled="busy"
              @click="emit('selectEpisode', item.episode.index)"
            >
              <span
                v-if="preparing && item.episode.index === selectedEpisodeIndex"
                class="episode-spinner"
                aria-hidden="true"
              />
              <template v-else>
                {{ episodeButtonLabel(item.episode, item.position, episodes.length) }}
              </template>
            </button>
          </div>
        </template>
        <div v-else class="inline-state">
          <div>
            <strong>当前线路没有可播放的剧集</strong>
            <p>请切换其他线路或片源后再试。</p>
          </div>
        </div>

        <div v-if="prepareError" class="prepare-error" role="alert">
          <div>
            <strong>播放准备失败</strong>
            <p>{{ prepareError }}</p>
          </div>
          <AppButton variant="plain" @click="emit('retryPlayback')">重试播放</AppButton>
        </div>
        <p v-else-if="preparing" class="prepare-status" role="status">
          <span class="spinner" aria-hidden="true" />
          正在解析线路并检测播放地址…
        </p>

        <div v-if="episodes.length" class="catalog-footer">
          <p class="playback-note">
            主线路不可用时会自动切换该集已探测的备用线路；若全部不可用，将显示具体原因。
          </p>
          <p v-if="nowPlayingText" class="now-playing">{{ nowPlayingText }}</p>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.catalog {
  min-width: 0;
  margin-top: 14px;
  padding: 4px 0 10px;
  container-type: inline-size;
}

.catalog-head,
.candidate-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px 16px;
}

.catalog-head {
  padding: 2px 2px 12px;
}

.title-block {
  min-width: 0;
}

.title-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
}

.title-line h2 {
  margin: 0;
  color: var(--text);
  font-size: clamp(18px, 1.7vw, 23px);
  font-weight: 700;
  line-height: 1.35;
  letter-spacing: -.015em;
  overflow-wrap: anywhere;
}

.health-inline {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}

.title-facts,
.source-message {
  margin: 5px 0 0;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.health-dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-muted);
}

.is-ok {
  color: var(--green);
}

.health-dot.is-ok {
  background: var(--green);
}

.is-warn {
  color: var(--warn);
}

.health-dot.is-warn {
  background: var(--warn);
}

.is-danger {
  color: var(--danger);
}

.health-dot.is-danger {
  background: var(--danger);
}

.refresh-button {
  flex: none;
  min-height: 32px;
  padding: 4px 6px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  box-shadow: none;
  color: var(--text-muted);
  font-size: 12.5px;
  font-weight: 600;
}

.refresh-button[aria-busy="true"] {
  border-color: transparent;
  background: transparent;
  box-shadow: none;
  color: var(--text-muted);
}

.refresh-button[aria-busy="true"] .refresh-icon {
  display: none;
}

.refresh-icon {
  width: 16px;
  height: 16px;
}

.picker-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 26px;
  padding: 13px 2px;
  border-top: 1px solid var(--divider);
}

.picker-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px 10px;
  min-width: 0;
}

.source-picker {
  flex: 1 1 auto;
}

.line-picker {
  justify-content: flex-end;
}

.picker-label {
  flex: none;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
}

.pill-list {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.source-option,
.line-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 4px 11px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.35;
  white-space: nowrap;
  transition: color 160ms ease, background-color 160ms ease, border-color 160ms ease;
}

.source-option.is-selected,
.line-tab.is-selected {
  background: var(--selection);
  color: var(--text);
  font-weight: 650;
}

.source-option:disabled,
.line-tab:disabled {
  opacity: .58;
}

.source-option-name {
  max-width: 22ch;
  overflow: hidden;
  text-overflow: ellipsis;
}

.source-option-badge {
  padding: 1px 5px;
  border-radius: 999px;
  background: var(--warn-bg);
  color: var(--warn);
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1.5;
}

.line-tab small {
  color: inherit;
  font-size: 11px;
  font-weight: 500;
  opacity: .72;
}

.source-actions {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px;
}

.subtle-action {
  min-height: 30px;
  padding: 2px 7px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  box-shadow: none;
  color: var(--link);
  font-size: 12px;
  font-weight: 600;
}

.subtle-action[aria-busy="true"] {
  border-color: transparent;
  background: transparent;
  box-shadow: none;
  color: var(--link);
}

.candidate-section {
  padding: 3px 2px 12px;
}

.candidate-head h3 {
  margin: 0;
  color: var(--text);
  font-size: 14px;
  line-height: 1.45;
}

.candidate-head p {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.candidate-list {
  display: grid;
  gap: 0;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}

.candidate-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  width: 100%;
  min-height: 52px;
  padding: 10px 7px;
  border-bottom: 1px solid var(--divider);
  border-radius: 8px;
  color: var(--text);
  text-align: left;
  transition: background-color 150ms ease, color 150ms ease;
}

.candidate-row.is-current {
  color: var(--link);
}

.candidate-row:disabled {
  cursor: progress;
  opacity: .64;
}

.candidate-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.candidate-copy strong {
  font-size: 13px;
  overflow-wrap: anywhere;
}

.candidate-meta {
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.candidate-action {
  flex: none;
  color: var(--link);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}

.episode-divider {
  height: 1px;
  background: var(--divider);
}

.range-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 13px 2px 0;
}

.range-tab {
  min-height: 30px;
  padding: 4px 11px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  font-weight: 550;
  line-height: 1.3;
  transition: color 150ms ease, background-color 150ms ease, border-color 150ms ease;
}

.range-tab.is-selected {
  background: var(--selection);
  color: var(--text);
  font-weight: 700;
}

.range-tab:disabled {
  opacity: .58;
}

.episode-tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
  padding: 10px 2px 0;
  color: var(--text-muted);
  font-size: 12px;
}

.jump-form {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.tool-label {
  color: var(--text-muted);
  font-size: 12px;
}

.jump-input {
  width: 64px;
  height: 30px;
  padding: 2px 8px;
  border: 1px solid var(--divider);
  border-radius: 8px;
  background: var(--input-bg);
  color: var(--text);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.jump-input:focus-visible {
  border-color: transparent;
  outline: 2px solid var(--link);
  outline-offset: 2px;
}

.jump-unit {
  min-height: 30px;
  padding: 2px 0;
  color: var(--text-muted);
  font-size: 12px;
}

.jump-feedback {
  flex-basis: 100%;
  color: var(--danger);
  font-size: 11.5px;
  line-height: 1.5;
}

.tools-divider {
  width: 1px;
  height: 18px;
  background: var(--divider);
}

.sort-button {
  min-height: 30px;
  padding: 2px 7px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  box-shadow: none;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
}

.sort-button[aria-pressed="true"] {
  background: color-mix(in srgb, var(--selection) 68%, transparent);
  color: var(--text);
}

.sort-button svg {
  width: 15px;
  height: 15px;
}

.episode-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 8px;
  margin-top: 11px;
  padding: 0 2px;
}

.episode-grid.is-single {
  grid-template-columns: minmax(110px, 180px);
}

.episode-button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;
  min-height: 40px;
  padding: 6px;
  border: 1px solid color-mix(in srgb, var(--divider) 72%, transparent);
  border-radius: 9px;
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  color: var(--text-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  font-weight: 550;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color 150ms ease, background-color 150ms ease, border-color 150ms ease;
}

.episode-button::before {
  content: '';
  display: none;
  flex: none;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--link);
}

.episode-button.is-current {
  border-color: color-mix(in srgb, var(--link) 72%, var(--divider));
  background: color-mix(in srgb, var(--link) 12%, var(--surface));
  color: var(--text);
  font-weight: 700;
}

.episode-button.is-current::before {
  display: block;
}

.episode-grid.is-single .episode-button.is-current::before,
.episode-button.is-current.is-loading::before {
  display: none;
}

.episode-button:disabled {
  opacity: .62;
}

.episode-button.is-loading {
  opacity: 1;
}

.episode-spinner {
  flex: none;
  width: 14px;
  height: 14px;
  border: 2px solid color-mix(in srgb, var(--link) 24%, transparent);
  border-top-color: var(--link);
  border-radius: 50%;
}

.prepare-error,
.prepare-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
  padding: 10px 2px 0;
  border-top: 1px solid color-mix(in srgb, var(--danger-text) 30%, var(--divider));
}

.prepare-error strong {
  color: var(--danger-text);
  font-size: 13px;
}

.prepare-error p {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

.prepare-status {
  justify-content: flex-start;
  border-top-color: var(--divider);
  color: var(--link);
  font-size: 12.5px;
}

.catalog-footer {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 5px 18px;
  padding: 15px 2px 0;
}

.playback-note,
.now-playing {
  margin: 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

.now-playing {
  font-variant-numeric: tabular-nums;
}

.inline-state {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 2px;
  border-top: 1px solid var(--divider);
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.6;
}

.inline-state strong {
  color: var(--text);
  font-size: 13.5px;
}

.inline-state p {
  margin: 2px 0 0;
  color: var(--text-muted);
  font-size: 12.5px;
}

.inline-state.is-error {
  color: var(--danger-text);
}

.inline-state.is-error strong {
  color: var(--danger-text);
}

.inline-alert {
  margin: 10px 0 0;
  padding-left: 10px;
  border-left: 2px solid var(--danger-text);
  color: var(--danger-text);
  font-size: 12.5px;
  line-height: 1.6;
}

.spinner {
  flex: none;
  width: 18px;
  height: 18px;
  border: 2px solid color-mix(in srgb, var(--link) 24%, transparent);
  border-top-color: var(--link);
  border-radius: 50%;
}

@container (max-width: 900px) {
  .episode-grid {
    grid-template-columns: repeat(10, minmax(0, 1fr));
  }
}

@container (max-width: 700px) {
  .episode-grid {
    grid-template-columns: repeat(8, minmax(0, 1fr));
  }
}

@container (max-width: 520px) {
  .episode-grid {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}

@container (max-width: 330px) {
  .episode-grid {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}

@media (hover: hover) {
  .refresh-button:enabled:hover,
  .subtle-action:enabled:hover {
    background: transparent;
    box-shadow: none;
    transform: none;
    text-decoration: underline;
  }

  .refresh-button:enabled:hover {
    color: var(--text);
  }

  .source-option:enabled:hover,
  .line-tab:enabled:hover,
  .range-tab:enabled:hover {
    background: color-mix(in srgb, var(--selection) 55%, transparent);
    color: var(--text);
  }

  .source-option.is-selected:enabled:hover,
  .line-tab.is-selected:enabled:hover,
  .range-tab.is-selected:enabled:hover {
    background: var(--selection);
    color: var(--text);
  }

  .sort-button:enabled:hover {
    background: color-mix(in srgb, var(--selection) 55%, transparent);
    box-shadow: none;
    color: var(--text);
    transform: none;
  }

  .episode-button:enabled:hover {
    border-color: color-mix(in srgb, var(--link) 42%, var(--divider));
    background: color-mix(in srgb, var(--selection) 48%, var(--surface));
    color: var(--text);
  }

  .episode-button.is-current:enabled:hover {
    border-color: color-mix(in srgb, var(--link) 82%, var(--divider));
    background: color-mix(in srgb, var(--link) 16%, var(--surface));
    color: var(--text);
  }

  .candidate-row:enabled:hover {
    background: color-mix(in srgb, var(--selection) 58%, transparent);
  }
}

@media (pointer: coarse) {
  .source-option,
  .line-tab,
  .range-tab,
  .episode-button,
  .candidate-row {
    min-height: 44px;
  }

  .jump-input {
    height: 40px;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .spinner,
  .episode-spinner {
    animation: spin .8s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }
}

@media (prefers-reduced-motion: reduce) {
  .source-option,
  .line-tab,
  .range-tab,
  .episode-button,
  .candidate-row {
    transition: none;
  }
}

@media (max-width: 700px) {
  .catalog-head {
    flex-wrap: wrap;
  }

  .picker-row {
    gap: 8px;
  }

  .picker-group {
    width: 100%;
  }

  .line-picker {
    justify-content: flex-start;
  }

  .candidate-row {
    align-items: flex-start;
  }

  .prepare-error {
    align-items: flex-start;
    flex-direction: column;
  }

  .catalog-footer {
    align-items: flex-start;
    flex-direction: column;
  }
}

@media (max-width: 420px) {
  .catalog-head {
    align-items: flex-start;
  }

  .title-line h2 {
    font-size: 19px;
  }

  .refresh-button {
    min-height: 30px;
    padding-inline: 2px;
  }

  .source-option-name {
    max-width: 16ch;
  }

  .candidate-row {
    flex-direction: column;
    gap: 5px;
  }

  .episode-grid {
    gap: 6px;
  }

  .inline-state {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
