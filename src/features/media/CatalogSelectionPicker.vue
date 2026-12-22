<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { message } from './api'
import {
  cmsCatalogSelection,
  parseCMSItemKey,
  type CatalogSelection,
} from './catalog'
import {
  confirmWorkPlaybackSource,
  isUsableWorkSource,
  loadWorkPlaybackSourceDetail,
  loadWorkPlaybackSources,
  type WorkPlaybackEpisode,
  type WorkPlaybackMatch,
  type WorkPlaybackOptions,
  type WorkPlaybackSourceDetail,
  type WorkPlaybackSourceOption,
} from './sources'

const episodePageSize = 30

const props = withDefaults(defineProps<{
  workId: string
  initial: CatalogSelection
  disabled?: boolean
}>(), { disabled: false })

const emit = defineEmits<{ select: [selection?: CatalogSelection]; busy: [value: boolean] }>()

const options = ref<WorkPlaybackOptions>()
const sourceId = ref('')
const vodId = ref('')
const detail = ref<WorkPlaybackSourceDetail>()
const lineName = ref('')
const episodeIndex = ref(0)
const episodePage = ref(0)
const loadingSources = ref(false)
const loadingDetail = ref(false)
const confirmingId = ref('')
const error = ref('')
const showCandidates = ref(false)
const initialApplied = ref(false)

const lifetime = new AbortController()
let sourceController: AbortController | undefined
let detailController: AbortController | undefined
let sourceSequence = 0
let detailSequence = 0

const busy = computed(() => loadingSources.value || loadingDetail.value || !!confirmingId.value)

onUnmounted(() => {
  lifetime.abort()
  sourceController?.abort()
  detailController?.abort()
  emit('busy', false)
})

watch(busy, value => emit('busy', value), { immediate: true })

const initialParts = computed(() => {
  if (props.initial.provider !== 'cms' || props.initial.collection_id !== props.workId) return undefined
  return parseCMSItemKey(props.initial.item_key)
})

function mergeCandidates(source: WorkPlaybackSourceOption, match: WorkPlaybackMatch): WorkPlaybackMatch[] {
  const seen = new Set<string>()
  const merged: WorkPlaybackMatch[] = []
  for (const item of [match, ...source.candidates]) {
    if (seen.has(item.vod_id)) continue
    seen.add(item.vod_id)
    merged.push(item)
  }
  return merged
}

const sourceList = computed<WorkPlaybackSourceOption[]>(() => {
  const items = (options.value?.sources ?? []).filter(isUsableWorkSource)
  const parts = initialParts.value
  if (parts && !items.some(item => item.source_id === parts.sourceId)) {
    items.push({
      source_id: parts.sourceId,
      source_name: '当前数据源',
      priority: 1,
      health_status: 'unknown',
      status: 'matched',
      message: '当前正在使用的数据源',
      matched: {
        vod_id: parts.vodId,
        title: '当前播放片源',
        type_name: '',
        year: '',
        cover_url: '',
        remarks: '',
        score: 1,
      },
      candidates: [],
      confirmed: true,
    })
  }
  return items
})

const selectedSource = computed(() => sourceList.value.find(source => source.source_id === sourceId.value))
const selectedLine = computed(() => detail.value?.lines.find(line => line.name === lineName.value))
const episodes = computed(() => selectedLine.value?.episodes ?? [])
const candidateMatches = computed(() => selectedSource.value?.candidates ?? [])
const canPickCandidates = computed(() => {
  const source = selectedSource.value
  if (!source) return false
  return source.status === 'ambiguous' ? source.candidates.length > 0 : source.candidates.length > 1
})
const showCandidateList = computed(() => canPickCandidates.value
  && (showCandidates.value || (selectedSource.value?.status === 'ambiguous' && !detail.value)))

const episodePages = computed(() => {
  const pages: { id: number; label: string }[] = []
  for (let start = 0; start < episodes.value.length; start += episodePageSize) {
    const end = Math.min(start + episodePageSize, episodes.value.length)
    pages.push({ id: pages.length, label: `${start + 1}-${end}` })
  }
  return pages
})

const visibleEpisodes = computed(() => {
  const start = episodePage.value * episodePageSize
  return episodes.value.slice(start, start + episodePageSize).map((episode, offset) => ({
    episode,
    position: start + offset,
  }))
})

const summary = computed(() => {
  const source = selectedSource.value
  const line = selectedLine.value
  if (!source || !line) return ''
  const episode = line.episodes.find(item => item.index === episodeIndex.value)
  const episodeLabel = episode?.name.trim()
    || (line.episodes.length <= 1 ? '正片' : '第 ' + String(episodeIndex.value + 1).padStart(2, '0') + ' 集')
  return [source.source_name, line.name, episodeLabel].join(' · ')
})

function episodeButtonLabel(episode: WorkPlaybackEpisode, position: number) {
  if (episodes.value.length <= 1) return episode.name.trim() || '正片'
  return String(position + 1).padStart(2, '0')
}

function sourceButtonLabel(source: WorkPlaybackSourceOption) {
  if (source.status === 'ambiguous') return `${source.source_name}，待确认，${source.candidates.length} 个版本`
  return source.source_name
}

function syncEpisodePage() {
  const position = episodes.value.findIndex(item => item.index === episodeIndex.value)
  episodePage.value = position < 0 ? 0 : Math.floor(position / episodePageSize)
}

function emitSelection() {
  if (!sourceId.value || !vodId.value || !lineName.value) {
    emit('select', undefined)
    return
  }
  emit('select', cmsCatalogSelection(props.workId, sourceId.value, vodId.value, episodeIndex.value, lineName.value))
}

async function loadDetail(
  source: WorkPlaybackSourceOption,
  targetVodId: string,
  restore?: { lineName?: string; episodeIndex?: number },
) {
  detailController?.abort()
  const controller = new AbortController()
  detailController = controller
  const sequence = ++detailSequence
  loadingDetail.value = true
  error.value = ''
  showCandidates.value = false
  try {
    const result = await loadWorkPlaybackSourceDetail(props.workId, source.source_id, targetVodId, controller.signal)
    if (controller.signal.aborted || sequence !== detailSequence) return
    if (result.source_id !== source.source_id || result.vod_id !== targetVodId) {
      throw new Error('数据源返回了不一致的片源，请刷新后重试')
    }
    const requestedLine = restore?.lineName
      ? result.lines.find(line => line.name === restore.lineName)
      : undefined
    const line = requestedLine ?? result.lines[0]
    if (!line) throw new Error('该数据源片源没有可解析的播放线路')
    detail.value = result
    lineName.value = line.name
    const requestedEpisode = restore?.episodeIndex
    const episode = requestedEpisode === undefined
      ? undefined
      : line.episodes.find(item => item.index === requestedEpisode)
    episodeIndex.value = episode?.index ?? line.episodes[0]?.index ?? 0
    syncEpisodePage()
    emitSelection()
  } catch (cause) {
    if (!controller.signal.aborted && sequence === detailSequence) {
      detail.value = undefined
      lineName.value = ''
      error.value = message(cause)
      emitSelection()
    }
  } finally {
    if (sequence === detailSequence) {
      loadingDetail.value = false
      if (detailController === controller) detailController = undefined
    }
  }
}

async function applySource(
  source: WorkPlaybackSourceOption,
  preferredVodId?: string,
  restore?: { lineName?: string; episodeIndex?: number },
) {
  const targetVodId = preferredVodId ?? source.matched?.vod_id
  if (
    targetVodId
    && sourceId.value === source.source_id
    && vodId.value === targetVodId
    && detail.value?.vod_id === targetVodId
  ) {
    error.value = ''
    showCandidates.value = false
    if (restore) {
      const line = detail.value.lines.find(item => item.name === restore.lineName) ?? detail.value.lines[0]
      if (line) {
        lineName.value = line.name
        const preferredEpisode = restore.episodeIndex === undefined
          ? undefined
          : line.episodes.find(item => item.index === restore.episodeIndex)
        episodeIndex.value = preferredEpisode?.index ?? line.episodes[0]?.index ?? 0
        syncEpisodePage()
      }
    }
    emitSelection()
    return
  }
  sourceId.value = source.source_id
  vodId.value = ''
  detailController?.abort()
  detail.value = undefined
  lineName.value = ''
  episodeIndex.value = 0
  episodePage.value = 0
  error.value = ''
  showCandidates.value = false
  emitSelection()
  if (targetVodId) {
    vodId.value = targetVodId
    await loadDetail(source, targetVodId, restore)
  }
}

async function loadSources() {
  sourceController?.abort()
  detailController?.abort()
  const controller = new AbortController()
  sourceController = controller
  const sequence = ++sourceSequence
  loadingSources.value = true
  loadingDetail.value = false
  error.value = ''
  options.value = undefined
  sourceId.value = ''
  vodId.value = ''
  detail.value = undefined
  lineName.value = ''
  episodeIndex.value = 0
  episodePage.value = 0
  emitSelection()
  try {
    const result = await loadWorkPlaybackSources(props.workId, controller.signal)
    if (controller.signal.aborted || sequence !== sourceSequence) return
    options.value = result
    const parts = initialParts.value
    const useInitial = !initialApplied.value && !!parts
    const initialSource = useInitial
      ? sourceList.value.find(source => source.source_id === parts?.sourceId)
      : undefined
    const source = initialSource
      ?? sourceList.value.find(item => item.status === 'matched' && item.matched)
      ?? sourceList.value.find(item => item.status === 'ambiguous')
      ?? sourceList.value[0]
    if (!source) return
    initialApplied.value = true
    if (useInitial && parts) {
      await applySource(source, parts.vodId, {
        lineName: props.initial.line_key,
        episodeIndex: parts.episodeIndex,
      })
    } else {
      await applySource(source)
    }
  } catch (cause) {
    if (!controller.signal.aborted && sequence === sourceSequence) error.value = message(cause)
  } finally {
    if (sequence === sourceSequence) {
      loadingSources.value = false
      if (sourceController === controller) sourceController = undefined
    }
  }
}

async function syncInitial() {
  if (!options.value || loadingSources.value) return
  const parts = initialParts.value
  if (!parts) return
  const source = sourceList.value.find(item => item.source_id === parts.sourceId)
    ?? sourceList.value.find(item => item.status === 'matched' && item.matched)
    ?? sourceList.value[0]
  if (!source) return
  initialApplied.value = true
  if (source.source_id === parts.sourceId) {
    await applySource(source, parts.vodId, {
      lineName: props.initial.line_key,
      episodeIndex: parts.episodeIndex,
    })
  } else {
    await applySource(source)
  }
}

async function selectSource(source: WorkPlaybackSourceOption) {
  if (props.disabled || loadingDetail.value || confirmingId.value) return
  if (source.source_id === sourceId.value && detail.value && !error.value) return
  await applySource(source)
}

function selectLine(name: string) {
  if (props.disabled || confirmingId.value || name === lineName.value) return
  const line = detail.value?.lines.find(item => item.name === name)
  if (!line) return
  lineName.value = line.name
  if (!line.episodes.some(episode => episode.index === episodeIndex.value)) {
    episodeIndex.value = line.episodes[0]?.index ?? 0
  }
  syncEpisodePage()
  error.value = ''
  emitSelection()
}

function selectEpisode(index: number) {
  if (props.disabled || confirmingId.value || index === episodeIndex.value) return
  episodeIndex.value = index
  error.value = ''
  emitSelection()
}

async function chooseCandidate(match: WorkPlaybackMatch) {
  const source = selectedSource.value
  if (!source || confirmingId.value || props.disabled) return
  confirmingId.value = match.vod_id
  error.value = ''
  try {
    const confirmed = await confirmWorkPlaybackSource(props.workId, source.source_id, match.vod_id, lifetime.signal)
    if (lifetime.signal.aborted) return
    const updated: WorkPlaybackSourceOption = {
      ...source,
      status: 'matched',
      matched: confirmed,
      candidates: mergeCandidates(source, confirmed),
      confirmed: true,
      message: '已确认要使用的片源。',
    }
    if (options.value) {
      options.value = {
        ...options.value,
        sources: options.value.sources.map(item => item.source_id === source.source_id ? updated : item),
      }
    }
    sourceId.value = updated.source_id
    vodId.value = confirmed.vod_id
    await loadDetail(updated, confirmed.vod_id)
  } catch (cause) {
    if (!lifetime.signal.aborted) error.value = message(cause)
  } finally {
    confirmingId.value = ''
  }
}

function retry() {
  if (!options.value) {
    void loadSources()
    return
  }
  const source = selectedSource.value
  if (!source) {
    void loadSources()
    return
  }
  if (vodId.value) {
    void applySource(source, vodId.value, lineName.value ? {
      lineName: lineName.value,
      episodeIndex: episodeIndex.value,
    } : undefined)
    return
  }
  void syncInitial()
}

const workKey = computed(() => [props.workId, props.initial.provider, props.initial.collection_id].join('|'))
const selectionKey = computed(() => [props.initial.item_key, props.initial.line_key].join('|'))

watch(workKey, () => {
  initialApplied.value = false
  void loadSources()
}, { immediate: true })

watch(selectionKey, () => {
  if (!options.value || loadingSources.value) return
  void syncInitial()
})
</script>

<template>
  <div class="catalog-picker">
    <p v-if="loadingSources && !options" class="catalog-state" role="status">正在读取作品目录…</p>
    <p v-else-if="!sourceList.length" class="catalog-state">当前没有可用于此作品的数据源。</p>
    <template v-else>
      <div class="catalog-group">
        <span class="catalog-label">数据源</span>
        <div class="pill-list" role="group" aria-label="选择数据源">
          <button
            v-for="source in sourceList"
            :key="source.source_id"
            type="button"
            class="pill"
            :class="{ 'is-selected': sourceId === source.source_id }"
            :aria-pressed="sourceId === source.source_id"
            :aria-label="sourceButtonLabel(source)"
            :disabled="disabled || loadingDetail || !!confirmingId"
            @click="selectSource(source)"
          >
            {{ source.source_name }}
            <small v-if="source.status === 'ambiguous'">{{ source.candidates.length }} 个版本</small>
          </button>
        </div>
      </div>

      <p v-if="loadingDetail" class="catalog-state" role="status">正在读取线路与剧集…</p>
      <template v-else-if="detail">
        <div class="catalog-group">
          <span class="catalog-label">线路</span>
          <div class="pill-list" role="group" aria-label="选择播放线路">
            <button
              v-for="line in detail.lines"
              :key="line.name"
              type="button"
              class="pill"
              :class="{ 'is-selected': lineName === line.name }"
              :aria-pressed="lineName === line.name"
              :disabled="disabled || !!confirmingId"
              @click="selectLine(line.name)"
            >
              {{ line.name }}<small>· {{ line.episode_count }} 集</small>
            </button>
          </div>
        </div>

        <div class="catalog-group">
          <div class="episode-label-row">
            <span class="catalog-label">剧集</span>
            <small v-if="episodes.length > 1" class="episode-count">共 {{ episodes.length }} 集</small>
          </div>
          <div v-if="episodePages.length > 1" class="range-row" role="group" aria-label="剧集范围">
            <button
              v-for="page in episodePages"
              :key="page.id"
              type="button"
              class="range-tab"
              :class="{ 'is-selected': page.id === episodePage }"
              :aria-pressed="page.id === episodePage"
              :disabled="disabled || !!confirmingId"
              @click="episodePage = page.id"
            >
              {{ page.label }}
            </button>
          </div>
          <div
            class="episode-grid"
            :class="{ 'is-single': episodes.length === 1 }"
            role="group"
            aria-label="选择剧集"
          >
            <button
              v-for="item in visibleEpisodes"
              :key="item.episode.index"
              type="button"
              class="episode-button"
              :class="{ 'is-selected': item.episode.index === episodeIndex }"
              :aria-pressed="item.episode.index === episodeIndex"
              :aria-label="item.episode.name.trim() || '第 ' + (item.position + 1) + ' 集'"
              :title="item.episode.name"
              :disabled="disabled || !!confirmingId"
              @click="selectEpisode(item.episode.index)"
            >
              {{ episodeButtonLabel(item.episode, item.position) }}
            </button>
          </div>
        </div>
      </template>

      <div v-if="canPickCandidates && detail" class="candidate-toggle">
        <AppButton
          variant="plain"
          :disabled="disabled || loadingDetail || !!confirmingId"
          @click="showCandidates = !showCandidates"
        >
          {{ showCandidates ? '收起候选片源' : '更换候选片源（' + candidateMatches.length + '）' }}
        </AppButton>
      </div>

      <div v-if="showCandidateList" class="catalog-candidates">
        <strong>确认要使用的片源</strong>
        <p>该数据源找到多个相近结果，请先核对并确认。</p>
        <button
          v-for="match in candidateMatches"
          :key="match.vod_id"
          type="button"
          class="candidate-option"
          :class="{ 'is-current': match.vod_id === vodId }"
          :disabled="disabled || !!confirmingId"
          @click="chooseCandidate(match)"
        >
          <span>{{ match.title }}</span>
          <small>{{ [match.year, match.type_name].filter(Boolean).join(' · ') || '点击确认片源' }}</small>
        </button>
      </div>

      <p v-if="error" class="catalog-error" role="alert">
        {{ error }}
        <AppButton variant="plain" :disabled="disabled" @click="retry">重试</AppButton>
      </p>
      <p v-else-if="summary" class="catalog-summary" role="status">当前选择：{{ summary }}</p>
    </template>
  </div>
</template>

<style scoped>
.catalog-picker {
  display: grid;
  gap: 12px;
  min-width: 0;
  container-type: inline-size;
}
.catalog-group {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.catalog-label {
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 650;
}
.pill-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 4px 11px;
  border: 1px solid color-mix(in srgb, var(--divider) 78%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--surface) 82%, transparent);
  color: var(--text-muted);
  font: inherit;
  font-size: 12.5px;
  line-height: 1.35;
  white-space: nowrap;
  cursor: pointer;
  transition: color 150ms ease, background-color 150ms ease, border-color 150ms ease;
}
.pill small {
  color: inherit;
  font-size: 11px;
  font-weight: 500;
  opacity: .78;
}
.pill.is-selected {
  border-color: color-mix(in srgb, var(--link) 42%, var(--divider));
  background: var(--selection);
  color: var(--text);
  font-weight: 650;
}
.pill:disabled,
.range-tab:disabled,
.episode-button:disabled {
  cursor: default;
  opacity: .58;
}
.episode-label-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.episode-count {
  color: var(--text-muted);
  font-size: 11px;
}
.range-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.range-tab {
  min-height: 28px;
  padding: 3px 9px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
  cursor: pointer;
}
.range-tab.is-selected {
  background: var(--selection);
  color: var(--text);
  font-weight: 650;
}
.episode-grid {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  gap: 6px;
  min-width: 0;
}
.episode-grid.is-single {
  grid-template-columns: minmax(110px, 180px);
}
.episode-button {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 34px;
  padding: 4px 6px;
  border: 1px solid color-mix(in srgb, var(--divider) 72%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  color: var(--text-muted);
  font: inherit;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  font-weight: 550;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  transition: color 150ms ease, background-color 150ms ease, border-color 150ms ease;
}
.episode-button.is-selected {
  border-color: color-mix(in srgb, var(--link) 72%, var(--divider));
  background: color-mix(in srgb, var(--link) 12%, var(--surface));
  color: var(--text);
  font-weight: 700;
}
.pill:focus-visible,
.range-tab:focus-visible,
.episode-button:focus-visible,
.candidate-option:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}
.catalog-state,
.catalog-summary,
.catalog-error {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.catalog-summary {
  color: var(--text);
}
.catalog-error {
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--danger) 34%, var(--divider));
  border-radius: 10px;
  background: var(--danger-bg);
  color: var(--danger);
}
.candidate-toggle {
  display: flex;
}
.candidate-toggle :deep(.app-button) {
  min-height: 30px;
  padding: 3px 8px;
  font-size: 12px;
}
.catalog-candidates {
  display: grid;
  gap: 7px;
  padding: 10px;
  border: 1px solid color-mix(in srgb, var(--warn) 30%, var(--divider));
  border-radius: 12px;
  background: color-mix(in srgb, var(--warn-bg) 24%, var(--surface));
}
.catalog-candidates strong {
  font-size: 13px;
}
.catalog-candidates p {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.55;
}
.candidate-option {
  display: grid;
  gap: 2px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--divider);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.candidate-option.is-current {
  border-color: color-mix(in srgb, var(--link) 50%, var(--divider));
  background: var(--selection);
}
.candidate-option span {
  font-size: 13px;
  font-weight: 650;
  overflow-wrap: anywhere;
}
.candidate-option small {
  color: var(--text-muted);
  font-size: 11.5px;
}
.candidate-option:disabled {
  cursor: progress;
  opacity: .65;
}
@container (min-width: 640px) {
  .episode-grid {
    grid-template-columns: repeat(12, minmax(0, 1fr));
  }
}
@container (max-width: 380px) {
  .episode-grid {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}
@container (max-width: 280px) {
  .episode-grid {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}
@media (hover: hover) {
  .pill:enabled:hover,
  .range-tab:enabled:hover {
    background: color-mix(in srgb, var(--selection) 60%, transparent);
    color: var(--text);
  }
  .pill.is-selected:enabled:hover,
  .range-tab.is-selected:enabled:hover {
    background: var(--selection);
  }
  .episode-button:enabled:hover {
    border-color: color-mix(in srgb, var(--link) 42%, var(--divider));
    background: color-mix(in srgb, var(--selection) 48%, var(--surface));
    color: var(--text);
  }
  .episode-button.is-selected:enabled:hover {
    border-color: color-mix(in srgb, var(--link) 82%, var(--divider));
    background: color-mix(in srgb, var(--link) 16%, var(--surface));
  }
  .candidate-option:enabled:hover {
    background: color-mix(in srgb, var(--selection) 58%, transparent);
  }
}
@media (pointer: coarse) {
  .pill,
  .range-tab,
  .episode-button,
  .candidate-option {
    min-height: 44px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .pill,
  .range-tab,
  .episode-button {
    transition: none;
  }
}
</style>
