<script setup lang="ts">
import { computed, onUnmounted, reactive, ref } from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import AppButton from '../../components/ui/AppButton.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import { adminErrorMessage, isRequestAborted } from './api'
import LearningTagSelector from './LearningTagSelector.vue'
import {
  fetchBilibiliEpisodes,
  importBilibili,
  previewBilibili,
  searchBilibili,
  type BilibiliDelivery,
  type BilibiliEpisode,
  type BilibiliEpisodeCatalog,
  type BilibiliImportItem,
  type BilibiliImportResult,
  type BilibiliPreview,
  type BilibiliSearchItem,
  type BilibiliSearchPage,
} from './bilibili'

type ImportSelectionKind = 'search' | 'preview'
type PreviewSource = 'link' | 'search'

interface PreviewView extends BilibiliEpisodeCatalog {
  mode: PreviewSource
  delivery?: BilibiliDelivery
  qualityLabel?: string
  expiresAtMs?: number
  playable?: boolean
}

const IMPORT_BATCH_SIZE = 50

const props = defineProps<{ availableTags: readonly string[] }>()
const emit = defineEmits<{ imported: [] }>()

const keyword = ref('')
const shownKeyword = ref('')
const importMode = ref<'search' | 'link'>('search')
const importTags = ref<string[]>([])
const page = ref(1)
const searchResult = ref<BilibiliSearchPage | null>(null)
const isSearching = ref(false)
const searchError = ref('')
const selected = reactive(new Set<string>())
const partOverrides = reactive<Record<string, number>>({})
const brokenCovers = reactive(new Set<string>())

const linkInput = ref('')
const preview = ref<PreviewView | null>(null)
const episodeQuery = ref('')
const selectedEpisodes = reactive(new Set<string>())
const previewSource = ref<PreviewSource>('link')
const pendingPreviewBvid = ref('')
const isPreviewing = ref(false)
const previewError = ref('')

const isImporting = ref(false)
const importingKind = ref<ImportSelectionKind | ''>('')
const importProgress = ref('')
const importError = ref('')
const importResult = ref<BilibiliImportResult | null>(null)

let searchController: AbortController | undefined
let previewController: AbortController | undefined
let importController: AbortController | undefined

const selectedCount = computed(() => selected.size)
const selectedItems = computed<BilibiliImportItem[]>(() => {
  const result = searchResult.value
  if (!result) return []
  return result.items.filter(item => selected.has(item.bvid)).map(item => {
    const page = Math.min(10000, Math.max(1, Math.trunc(partOverrides[item.bvid] ?? 1)))
    const part = item.parts.find(candidate => candidate.page === page)
    return {
      bvid: item.bvid,
      page,
      title: item.title,
      episodeTitle: part?.title ?? '',
      author: item.author,
      durationMs: item.durationMs,
      description: item.description.slice(0, 1200),
      coverUrl: item.coverUrl,
    }
  })
})

const previewEpisodes = computed(() => preview.value?.episodes ?? [])
const filteredPreviewEpisodes = computed(() => {
  const needle = episodeQuery.value.trim().toLocaleLowerCase()
  if (!needle) return previewEpisodes.value
  return previewEpisodes.value.filter(episode => {
    const haystack = [
      episode.title,
      episode.videoTitle,
      episode.bvid,
      `p${episode.page}`,
      String(episode.page),
    ].join(' ').toLocaleLowerCase()
    return haystack.includes(needle)
  })
})
const selectedPreviewItems = computed<BilibiliImportItem[]>(() => {
  const value = preview.value
  if (!value) return []
  return previewEpisodes.value.filter(episode => selectedEpisodes.has(episodeKey(episode))).map(episode => ({
    bvid: episode.bvid,
    page: episode.page,
    title: episode.videoTitle || value.title || episode.title || `哔哩哔哩视频 ${episode.bvid}`,
    episodeTitle: episode.title,
    author: episode.author || value.author,
    durationMs: episode.durationMs || (
      episode.bvid === value.bvid && episode.page === value.page ? value.durationMs : 0
    ),
    description: episode.bvid === value.bvid ? value.description.slice(0, 1200) : '',
    coverUrl: episode.coverUrl || value.coverUrl,
  }))
})
const selectedPreviewCount = computed(() => selectedPreviewItems.value.length)
const isAllFilteredSelected = computed(() => (
  filteredPreviewEpisodes.value.length > 0 &&
  filteredPreviewEpisodes.value.every(episode => selectedEpisodes.has(episodeKey(episode)))
))
const canImportPreview = computed(() => {
  const value = preview.value
  if (!value || selectedPreviewCount.value === 0) return false
  return value.mode === 'search' || Boolean(value.playable)
})
const previewBadge = computed(() => {
  const value = preview.value
  if (!value) return ''
  const count = previewEpisodes.value.length
  if (value.collectionTitle) return `合集 · 共 ${count} 集`
  if (count > 1) return `多 P · 共 ${count} 集`
  return '单视频 · 共 1 集'
})
const previewFormat = computed(() => {
  const value = preview.value
  if (!value || value.mode !== 'link') return ''
  return [value.delivery?.toUpperCase(), value.qualityLabel].filter(Boolean).join(' · ')
})

const importModeOptions = [
  { value: 'search', label: '关键词' },
  { value: 'link', label: '链接 / BV 号' },
] as const

function setImportMode(value: string) {
  if (!isImporting.value && (value === 'search' || value === 'link')) importMode.value = value
}

function safeCover(value: string) {
  return /^https:\/\//i.test(value) ? value : ''
}

function durationLabel(value: number) {
  if (value <= 0) return '时长未知'
  const totalSeconds = Math.round(value / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor(totalSeconds % 3600 / 60)
  const seconds = totalSeconds % 60
  const pair = (part: number) => String(part).padStart(2, '0')
  return hours > 0 ? `${hours}:${pair(minutes)}:${pair(seconds)}` : `${minutes}:${pair(seconds)}`
}

function episodeKey(episode: Pick<BilibiliEpisode, 'bvid' | 'page'>) {
  return `${episode.bvid}|p=${episode.page}`
}

function episodeDisplayTitle(episode: BilibiliEpisode) {
  if (preview.value?.collectionTitle && episode.videoTitle) return episode.videoTitle
  return episode.title || episode.videoTitle || episode.bvid
}

function toggle(item: BilibiliSearchItem) {
  if (selected.has(item.bvid)) selected.delete(item.bvid)
  else selected.add(item.bvid)
}

function selectAll() {
  const result = searchResult.value
  if (!result) return
  for (const item of result.items) selected.add(item.bvid)
}

function clearSelection() {
  selected.clear()
}

function togglePreviewEpisode(episode: BilibiliEpisode) {
  const key = episodeKey(episode)
  if (selectedEpisodes.has(key)) selectedEpisodes.delete(key)
  else selectedEpisodes.add(key)
}

function selectAllPreviewEpisodes() {
  for (const episode of filteredPreviewEpisodes.value) selectedEpisodes.add(episodeKey(episode))
}

function clearPreviewSelection() {
  selectedEpisodes.clear()
}

function selectCurrentPreviewEpisode(
  value: Pick<BilibiliPreview, 'bvid' | 'page' | 'episodes'>,
) {
  selectedEpisodes.clear()
  const current = value.episodes.find(episode => (
    episode.bvid === value.bvid && episode.page === value.page
  ))
  const target = current ?? value.episodes[0]
  if (target) selectedEpisodes.add(episodeKey(target))
}

function closePreview() {
  if (isImporting.value) return
  preview.value = null
  episodeQuery.value = ''
  selectedEpisodes.clear()
  previewError.value = ''
}

function setPreviewOpen(open: boolean) {
  if (!open) closePreview()
}

async function runSearch(targetPage = 1) {
  const value = keyword.value.trim()
  if (!value || isSearching.value || isImporting.value) return
  searchController?.abort()
  const controller = new AbortController()
  searchController = controller
  isSearching.value = true
  searchError.value = ''
  importResult.value = null
  importError.value = ''
  try {
    const result = await searchBilibili(value, targetPage, controller.signal)
    if (controller.signal.aborted) return
    searchResult.value = result
    shownKeyword.value = value
    page.value = targetPage
    selected.clear()
    for (const key of Object.keys(partOverrides)) delete partOverrides[key]
    for (const item of result.items) partOverrides[item.bvid] = 1
    if (previewSource.value === 'search') closePreview()
  } catch (cause) {
    if (!controller.signal.aborted && !isRequestAborted(cause)) {
      searchError.value = adminErrorMessage(cause)
    }
  } finally {
    if (searchController === controller) {
      searchController = undefined
      isSearching.value = false
    }
  }
}

function beginPreview(source: PreviewSource, requestedBvid: string) {
  previewController?.abort()
  const controller = new AbortController()
  previewController = controller
  isPreviewing.value = true
  previewError.value = ''
  importResult.value = null
  importError.value = ''
  preview.value = null
  episodeQuery.value = ''
  selectedEpisodes.clear()
  brokenCovers.delete('preview')
  previewSource.value = source
  pendingPreviewBvid.value = requestedBvid
  return controller
}

function finishPreview(controller: AbortController) {
  if (previewController === controller) {
    previewController = undefined
    isPreviewing.value = false
    pendingPreviewBvid.value = ''
  }
}

async function loadLinkPreview(raw: string) {
  const value = raw.trim()
  if (!value || isPreviewing.value || isImporting.value) return
  const controller = beginPreview('link', '')
  try {
    const result = await previewBilibili(value, controller.signal)
    if (controller.signal.aborted) return
    preview.value = { ...result, mode: 'link' }
    selectCurrentPreviewEpisode(result)
    if (!result.playable) {
      previewError.value = '当前视频没有可用的 HTTPS 单文件 MP4 或 HLS 地址。'
    }
  } catch (cause) {
    if (!controller.signal.aborted && !isRequestAborted(cause)) {
      previewError.value = adminErrorMessage(cause)
    }
  } finally {
    finishPreview(controller)
  }
}

function runPreview() {
  void loadLinkPreview(linkInput.value)
}

async function inspectSearchItem(item: BilibiliSearchItem) {
  if (isPreviewing.value || isImporting.value) return
  const controller = beginPreview('search', item.bvid)
  const targetPage = Math.min(10000, Math.max(1, Math.trunc(partOverrides[item.bvid] ?? 1)))
  try {
    const result = await fetchBilibiliEpisodes(item.bvid, targetPage, controller.signal)
    if (controller.signal.aborted) return
    preview.value = {
      ...result,
      coverUrl: safeCover(result.coverUrl) || safeCover(item.coverUrl),
      mode: 'search',
    }
    selectCurrentPreviewEpisode(result)
  } catch (cause) {
    if (!controller.signal.aborted && !isRequestAborted(cause)) {
      previewError.value = adminErrorMessage(cause)
    }
  } finally {
    finishPreview(controller)
  }
}

function mergeImportResult(target: BilibiliImportResult, source: BilibiliImportResult) {
  target.requested += source.requested
  target.created += source.created
  target.existing += source.existing
  target.skipped += source.skipped
  target.messages.push(...source.messages)
}

function clearProcessedSelection(kind: ImportSelectionKind, items: readonly BilibiliImportItem[]) {
  for (const item of items) {
    if (kind === 'search') selected.delete(item.bvid)
    else selectedEpisodes.delete(episodeKey(item))
  }
}

async function submitImport(items: readonly BilibiliImportItem[], kind: ImportSelectionKind) {
  if (isImporting.value || !items.length) return
  importController?.abort()
  const controller = new AbortController()
  importController = controller
  isImporting.value = true
  importingKind.value = kind
  importProgress.value = `准备导入 ${items.length} 集…`
  importError.value = ''
  importResult.value = null
  const aggregate: BilibiliImportResult = {
    requested: 0,
    created: 0,
    existing: 0,
    skipped: 0,
    messages: [],
  }
  let processed = 0
  let failure = ''
  let batchNumber = 0
  const totalBatches = Math.ceil(items.length / IMPORT_BATCH_SIZE)
  try {
    for (let start = 0; start < items.length; start += IMPORT_BATCH_SIZE) {
      if (controller.signal.aborted) return
      const chunk = items.slice(start, start + IMPORT_BATCH_SIZE)
      batchNumber++
      importProgress.value = `正在导入第 ${batchNumber} / ${totalBatches} 批（已处理 ${processed} / ${items.length} 集）…`
      try {
        const result = await importBilibili(importTags.value, chunk, controller.signal)
        if (controller.signal.aborted) return
        mergeImportResult(aggregate, result)
        processed += chunk.length
        clearProcessedSelection(kind, chunk)
      } catch (cause) {
        if (controller.signal.aborted || isRequestAborted(cause)) return
        failure = adminErrorMessage(cause)
        break
      }
    }
    if (processed > 0) importResult.value = aggregate
    if (failure) {
      importError.value = processed > 0
        ? `前 ${processed} 条已处理；第 ${processed + 1} 条起导入失败：${failure}。未完成的选择已保留，可重试。`
        : `导入失败：${failure}。选择已保留，可重试。`
    }
    if (processed > 0) emit('imported')
  } finally {
    if (importController === controller) {
      importController = undefined
      isImporting.value = false
      importingKind.value = ''
      importProgress.value = ''
    }
  }
}

function submitPreviewImport() {
  void submitImport(selectedPreviewItems.value, 'preview')
}

onUnmounted(() => {
  searchController?.abort()
  previewController?.abort()
  importController?.abort()
})
</script>

<template>
  <section class="bili-panel" aria-label="导入 B 站学习资源">
    <div class="bili-controls">
      <div class="bili-launcher">
        <SlidingSegmented
          :model-value="importMode"
          :options="importModeOptions"
          label="B 站导入方式"
          variant="compact"
          layout="auto"
          mode="toggle"
          :disabled="isImporting"
          @update:model-value="setImportMode"
        />

        <form v-if="importMode === 'search'" class="bili-search" role="search" @submit.prevent="runSearch(1)">
          <div class="bili-main-input">
            <svg class="bili-input-icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 5 5" />
            </svg>
            <label class="bili-input-label">
              <span class="sr-only">课程关键词</span>
              <input
                v-model="keyword"
                type="search"
                maxlength="100"
                placeholder="例如：线性代数、Python 入门、CS61A 中文字幕…"
                :disabled="isSearching || isImporting"
              >
            </label>
            <button
              v-if="keyword"
              type="button"
              class="bili-input-clear"
              aria-label="清空关键词"
              :disabled="isSearching || isImporting"
              @click="keyword = ''"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>
            </button>
          </div>
          <AppButton type="submit" :busy="isSearching" :disabled="isImporting || !keyword.trim()">
            {{ isSearching ? '搜索中…' : '搜索 B 站' }}
          </AppButton>
        </form>

        <form v-else class="bili-link" @submit.prevent="runPreview">
          <div class="bili-main-input">
            <svg class="bili-input-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1" />
              <path d="M14 11a5 5 0 0 0-7.1-.1l-2 2A5 5 0 0 0 12 20l1.1-1.1" />
            </svg>
            <label class="bili-input-label">
              <span class="sr-only">粘贴 B 站链接或 BV 号</span>
              <input
                v-model="linkInput"
                type="text"
                maxlength="2048"
                placeholder="粘贴 https://www.bilibili.com/video/BV…、b23.tv 短链或 BV 号"
                :disabled="isPreviewing || isImporting"
              >
            </label>
            <button
              v-if="linkInput"
              type="button"
              class="bili-input-clear"
              aria-label="清空链接"
              :disabled="isPreviewing || isImporting"
              @click="linkInput = ''"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>
            </button>
          </div>
          <AppButton type="submit" :busy="isPreviewing" :disabled="isImporting || !linkInput.trim()">
            {{ isPreviewing ? '解析中…' : '解析链接' }}
          </AppButton>
        </form>
      </div>

      <slot name="sync" />

      <div class="bili-tag-row">
        <span class="bili-tag-label">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z" />
            <circle cx="7.5" cy="7.5" r="1" />
          </svg>
          导入标签
        </span>
        <LearningTagSelector
          v-model="importTags"
          :options="props.availableTags"
          :disabled="isImporting"
        />
      </div>
    </div>

    <p v-if="searchError" class="bili-error" role="alert">{{ searchError }}</p>
    <p v-if="previewError && !preview" class="bili-error" role="alert">{{ previewError }}</p>
    <p v-if="importError && !preview" class="bili-error" role="alert">{{ importError }}</p>
    <p v-if="importProgress && !preview" class="bili-progress" role="status" aria-live="polite">{{ importProgress }}</p>

    <div v-if="importResult && !preview" class="bili-result" role="status">
      <strong>导入结果</strong>
      <span>
        本次提交 {{ importResult.requested }} 条，新增 {{ importResult.created }} 条，
        已存在 {{ importResult.existing }} 条，跳过 {{ importResult.skipped }} 条。
      </span>
      <details v-if="importResult.messages.length">
        <summary>{{ importResult.messages.length }} 条提示</summary>
        <ul>
          <li v-for="(message, index) in importResult.messages" :key="index">{{ message }}</li>
        </ul>
      </details>
    </div>

    <template v-if="searchResult">
      <div class="bili-list-head">
        <div class="bili-list-summary">
          <span>共 {{ searchResult.total }} 条 · 第 {{ searchResult.page }} 页</span>
          <span v-if="shownKeyword" class="bili-keyword">（当前关键词：{{ shownKeyword }}）</span>
        </div>
        <div class="bili-list-actions">
          <AppButton
            variant="bare"
            :disabled="isSearching || isImporting || !searchResult.items.length"
            @click="selectAll"
          >全选本页</AppButton>
          <AppButton
            variant="bare"
            :disabled="isSearching || isImporting || !selectedCount"
            @click="clearSelection"
          >清空选择</AppButton>
          <AppButton
            v-if="selectedCount"
            :busy="importingKind === 'search'"
            :disabled="isImporting"
            @click="submitImport(selectedItems, 'search')"
          >导入选中（{{ selectedCount }}）</AppButton>
        </div>
      </div>

      <p v-if="!searchResult.items.length" class="bili-empty">没有找到包含完整 BV 信息的视频，请调整关键词或稍后重试。</p>

      <ul v-else class="bili-results">
        <li v-for="item in searchResult.items" :key="item.bvid" :class="{ 'is-selected': selected.has(item.bvid) }">
          <label class="bili-check">
            <input
              type="checkbox"
              :checked="selected.has(item.bvid)"
              :disabled="isImporting"
              :aria-label="'选择视频：' + item.title"
              @change="toggle(item)"
            >
          </label>
          <div class="bili-cover">
            <img
              v-if="safeCover(item.coverUrl) && !brokenCovers.has(item.bvid)"
              :src="safeCover(item.coverUrl)"
              alt=""
              loading="lazy"
              referrerpolicy="no-referrer"
              @error="brokenCovers.add(item.bvid)"
            >
            <span v-else class="bili-cover-fallback" aria-hidden="true">B</span>
            <span v-if="item.durationMs > 0" class="bili-cover-duration">{{ durationLabel(item.durationMs) }}</span>
          </div>
          <div class="bili-item-copy">
            <strong>{{ item.title }}</strong>
            <span class="bili-item-meta">
              {{ item.author || 'UP 主未知' }}
              <i aria-hidden="true">·</i>
              <em>{{ item.bvid }}</em>
            </span>
            <small v-if="item.description">{{ item.description }}</small>
          </div>
          <div class="bili-row-controls">
            <label class="bili-page-input">
              <span aria-hidden="true">P</span>
              <input
                v-model.number="partOverrides[item.bvid]"
                type="number"
                inputmode="numeric"
                min="1"
                max="10000"
                step="1"
                :aria-label="item.title + ' 分 P'"
                :disabled="isImporting || isSearching || !selected.has(item.bvid)"
              >
            </label>
            <button
              type="button"
              class="bili-episodes-trigger"
              :class="{ 'is-multi': item.partCount > 1 }"
              :disabled="isImporting || isPreviewing"
              @click="inspectSearchItem(item)"
            >
              <span>{{ pendingPreviewBvid === item.bvid ? '读取中…' : item.partCount > 1 ? `共 ${item.partCount} 集` : '分集' }}</span>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
            </button>
            <a
              class="bili-external-link"
              :href="`https://www.bilibili.com/video/${item.bvid}`"
              target="_blank"
              rel="noopener noreferrer"
              :aria-label="'打开 B 站原视频：' + item.title"
              title="打开 B 站原视频"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M14 4h6v6M20 4l-8 8M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
              </svg>
            </a>
          </div>
        </li>
      </ul>

      <div v-if="searchResult.items.length" class="bili-pager">
        <AppButton
          variant="bare"
          :disabled="isSearching || isImporting || page <= 1"
          @click="runSearch(page - 1)"
        >上一页</AppButton>
        <span>第 {{ page }} 页</span>
        <AppButton
          variant="bare"
          :disabled="isSearching || isImporting || !searchResult.hasMore || page >= 5"
          @click="runSearch(page + 1)"
        >下一页</AppButton>
      </div>
    </template>

    <DialogRoot :open="preview !== null" @update:open="setPreviewOpen">
      <DialogPortal>
        <DialogOverlay class="bili-drawer-overlay" />
        <DialogContent class="bili-drawer">
          <template v-if="preview">
            <header class="bili-drawer-head">
              <div class="bili-cover bili-cover--drawer">
                <img
                  v-if="safeCover(preview.coverUrl) && !brokenCovers.has('preview')"
                  :src="safeCover(preview.coverUrl)"
                  alt=""
                  referrerpolicy="no-referrer"
                  @error="brokenCovers.add('preview')"
                >
                <span v-else class="bili-cover-fallback" aria-hidden="true">B</span>
              </div>
              <div class="bili-drawer-summary">
                <DialogTitle class="bili-drawer-title">
                  {{ preview.title || `哔哩哔哩视频 ${preview.bvid}` }}
                </DialogTitle>
                <DialogDescription class="sr-only">选择要导入的学习资源分集</DialogDescription>
                <span class="bili-drawer-meta">{{ preview.author || 'UP 主未知' }} · {{ preview.bvid }}</span>
                <div class="bili-drawer-badges">
                  <span class="bili-badge">{{ previewBadge }}</span>
                  <span v-if="previewFormat" class="bili-badge bili-badge--muted">{{ previewFormat }}</span>
                </div>
              </div>
              <DialogClose as-child>
                <button
                  type="button"
                  class="bili-drawer-close"
                  aria-label="关闭分集选择"
                  :disabled="isImporting"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                </button>
              </DialogClose>
            </header>

            <div class="bili-drawer-body">
              <div class="bili-episode-search">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="10.5" cy="10.5" r="6.5" />
                  <path d="m16 16 5 5" />
                </svg>
                <label>
                  <span class="sr-only">筛选分集</span>
                  <input
                    v-model="episodeQuery"
                    type="search"
                    maxlength="100"
                    placeholder="按关键词实时筛选分集，例如：动力学、集合、第3讲…"
                    :disabled="isImporting"
                  >
                </label>
                <button
                  v-if="episodeQuery"
                  type="button"
                  class="bili-input-clear"
                  aria-label="清空分集筛选"
                  :disabled="isImporting"
                  @click="episodeQuery = ''"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>
                </button>
              </div>

              <div class="bili-drawer-actions">
                <div>
                  <AppButton
                    variant="bare"
                    :disabled="isImporting || isPreviewing || !filteredPreviewEpisodes.length || isAllFilteredSelected"
                    @click="selectAllPreviewEpisodes"
                  >全选筛选结果</AppButton>
                  <AppButton
                    variant="bare"
                    :disabled="isImporting || isPreviewing || !selectedPreviewCount"
                    @click="clearPreviewSelection"
                  >清空选择</AppButton>
                </div>
                <span class="bili-selected-count">已选 {{ selectedPreviewCount }} 集</span>
              </div>

              <p v-if="importProgress" class="bili-progress" role="status" aria-live="polite">{{ importProgress }}</p>
              <p v-if="importError" class="bili-error" role="alert">{{ importError }}</p>
              <div v-if="importResult" class="bili-result" role="status">
                <strong>导入结果</strong>
                <span>
                  本次提交 {{ importResult.requested }} 条，新增 {{ importResult.created }} 条，
                  已存在 {{ importResult.existing }} 条，跳过 {{ importResult.skipped }} 条。
                </span>
                <details v-if="importResult.messages.length">
                  <summary>{{ importResult.messages.length }} 条提示</summary>
                  <ul>
                    <li v-for="(message, index) in importResult.messages" :key="index">{{ message }}</li>
                  </ul>
                </details>
              </div>

              <ul v-if="filteredPreviewEpisodes.length" class="bili-episodes" aria-label="可选分集">
                <li v-for="episode in filteredPreviewEpisodes" :key="episodeKey(episode)">
                  <label
                    class="bili-episode-option"
                    :class="{ 'is-selected': selectedEpisodes.has(episodeKey(episode)) }"
                  >
                    <input
                      type="checkbox"
                      :checked="selectedEpisodes.has(episodeKey(episode))"
                      :disabled="isImporting || isPreviewing"
                      :aria-label="'选择分集：' + episodeDisplayTitle(episode)"
                      @change="togglePreviewEpisode(episode)"
                    >
                    <span class="bili-episode-copy">
                      <strong>{{ episodeDisplayTitle(episode) }}</strong>
                      <small>{{ episode.bvid }} · P{{ episode.page }}</small>
                    </span>
                    <span class="bili-episode-duration">{{ durationLabel(episode.durationMs) }}</span>
                  </label>
                </li>
              </ul>
              <p v-else class="bili-empty">没有匹配的分集，请调整筛选关键词。</p>
            </div>

            <footer class="bili-drawer-footer">
              <small v-if="preview.mode === 'link' && !preview.playable" class="is-warning">
                当前解析没有可用的单文件播放地址，暂不能导入。
              </small>
              <AppButton
                :busy="importingKind === 'preview'"
                :disabled="isImporting || !canImportPreview"
                @click="submitPreviewImport"
              >
                {{ importingKind === 'preview' ? '正在导入…' : `导入选中（${selectedPreviewCount} 集）` }}
              </AppButton>
            </footer>
          </template>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  </section>
</template>

<style scoped>
.bili-panel {
  display: grid;
  gap: 12px;
  min-width: 0;
}

.bili-controls {
  display: grid;
  gap: 9px;
  min-width: 0;
}

.bili-launcher {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.bili-launcher :deep(.sliding-segments) {
  border: 1px solid color-mix(in srgb, var(--divider) 80%, transparent);
  border-radius: 11px;
  background: var(--surface-2);
}

.bili-launcher :deep(.segment-button) {
  min-height: 34px;
  padding-inline: 12px;
  border-radius: 8px;
  font-size: 12.5px;
}

.bili-search,
.bili-link {
  display: flex;
  flex: 1 1 360px;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.bili-main-input {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 7px;
  min-width: 0;
  min-height: 38px;
  padding: 0 8px 0 11px;
  border: 1px solid var(--divider);
  border-radius: 10px;
  background: var(--input-bg);
  transition: border-color 160ms ease, box-shadow 160ms ease;
}

.bili-main-input:focus-within {
  border-color: var(--link);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 12%, transparent);
}

.bili-input-icon {
  flex: none;
  width: 15px;
  height: 15px;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.bili-input-label {
  flex: 1 1 auto;
  min-width: 0;
}

.bili-input-label input {
  width: 100%;
  min-width: 0;
  min-height: 36px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
}

.bili-input-label input::placeholder {
  color: var(--text-faint);
}

.bili-main-input input::-webkit-search-cancel-button,
.bili-episode-search input::-webkit-search-cancel-button {
  display: none;
}

.bili-input-clear {
  display: grid;
  flex: none;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  color: var(--text-muted);
}

.bili-input-clear svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}

.bili-input-clear:disabled {
  opacity: .5;
}

.bili-search :deep(.app-button),
.bili-link :deep(.app-button) {
  flex: none;
  min-height: 38px;
  padding-inline: 15px;
  border-radius: 10px;
  font-size: 13px;
}

.bili-tag-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 1px 0 11px;
  border-bottom: 1px solid var(--divider);
}

.bili-tag-label {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 5px;
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 640;
  white-space: nowrap;
}

.bili-tag-label svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: .72;
}

.bili-tag-row :deep(.learning-tag-selector) {
  flex: 1 1 240px;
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

.bili-error {
  margin: 0;
  color: var(--error);
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.bili-progress {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.55;
}

.bili-empty {
  margin: 0;
  padding: 18px 8px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.55;
  text-align: center;
}

.bili-result {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 8px;
  padding: 8px 10px;
  border-left: 2px solid var(--green);
  background: color-mix(in srgb, var(--green-bg) 44%, transparent);
  color: var(--text-soft);
  font-size: 11.5px;
  line-height: 1.55;
}

.bili-result strong {
  color: var(--green);
}

.bili-result details {
  flex-basis: 100%;
}

.bili-result summary {
  width: fit-content;
  color: var(--warn);
  cursor: pointer;
}

.bili-result ul {
  max-height: 100px;
  margin: 4px 0 0;
  padding-left: 1.2em;
  overflow-y: auto;
  color: var(--warn);
  overflow-wrap: anywhere;
}

.bili-list-head,
.bili-pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 7px 12px;
  color: var(--text-muted);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.bili-list-summary {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 2px;
  min-width: 0;
}

.bili-keyword {
  color: var(--text-faint);
}

.bili-list-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 3px 8px;
}

.bili-list-actions :deep(.bare-control) {
  min-height: 28px;
  padding: 2px 4px;
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 560;
}

.bili-list-actions :deep(.app-button) {
  min-height: 30px;
  padding: 3px 10px;
  border-radius: 8px;
  font-size: 11.5px;
}

.bili-results {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}

.bili-results li {
  display: grid;
  grid-template-columns: auto 112px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 12px 4px;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 82%, transparent);
  transition: background-color 160ms ease;
}

.bili-results li.is-selected {
  background: color-mix(in srgb, var(--selection) 34%, transparent);
}

.bili-check {
  display: grid;
  place-items: center;
  width: 26px;
  height: 36px;
}

.bili-check input {
  width: 16px;
  height: 16px;
  accent-color: var(--link);
}

.bili-cover {
  position: relative;
  display: grid;
  place-items: center;
  width: 112px;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border-radius: 7px;
  background: var(--surface-2);
  color: var(--text-faint);
  font-weight: 700;
}

.bili-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.bili-cover-fallback {
  font-size: 18px;
  opacity: .55;
}

.bili-cover-duration {
  position: absolute;
  right: 4px;
  bottom: 4px;
  padding: 1px 4px;
  border-radius: 4px;
  background: rgba(8, 12, 18, .82);
  color: #f4f7fb;
  font-size: 9.5px;
  font-weight: 650;
  line-height: 1.45;
  font-variant-numeric: tabular-nums;
}

.bili-item-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.bili-item-copy strong {
  color: var(--text);
  font-size: 13px;
  font-weight: 680;
  line-height: 1.45;
}

.bili-item-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.45;
}

.bili-item-meta i {
  color: var(--text-faint);
  font-style: normal;
}

.bili-item-meta em {
  color: var(--text-soft);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 10px;
  font-style: normal;
}

.bili-item-copy small {
  display: -webkit-box;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.5;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.bili-row-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  min-width: 0;
}

.bili-page-input {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.bili-page-input input {
  width: 44px;
  min-height: 30px;
  padding: 2px 4px;
  border: 1px solid var(--divider);
  border-radius: 8px;
  outline: none;
  background: var(--input-bg);
  color: var(--text);
  font: inherit;
  font-size: 11.5px;
  text-align: center;
}

.bili-page-input input:focus {
  border-color: var(--link);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 12%, transparent);
}

.bili-page-input input:disabled {
  opacity: .55;
}

.bili-episodes-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 30px;
  padding: 2px 8px 2px 10px;
  border: 1px solid var(--divider);
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  transition: border-color 160ms ease, background-color 160ms ease, color 160ms ease;
}

.bili-episodes-trigger.is-multi {
  border-color: color-mix(in srgb, var(--link) 34%, var(--divider));
  background: color-mix(in srgb, var(--selection) 64%, transparent);
  color: var(--link);
}

.bili-episodes-trigger svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.bili-episodes-trigger:disabled {
  opacity: .55;
}

.bili-external-link {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  color: var(--text-muted);
  text-decoration: none;
  transition: background-color 160ms ease, color 160ms ease;
}

.bili-external-link svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.bili-pager {
  justify-content: center;
  padding-top: 2px;
}

.bili-pager :deep(.bare-control) {
  min-height: 28px;
  padding: 2px 6px;
  color: var(--text-muted);
  font-size: 11.5px;
}

.bili-drawer-overlay {
  position: fixed;
  z-index: 40;
  inset: 0;
  background: rgba(5, 8, 12, .62);
  backdrop-filter: blur(3px);
}

.bili-drawer {
  position: fixed;
  z-index: 41;
  top: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  width: min(520px, 100vw);
  margin: 0;
  padding: 0;
  border: 0;
  border-left: 1px solid var(--divider);
  background: var(--surface);
  color: var(--text);
  box-shadow:
    -18px 0 48px light-dark(rgb(15 23 42 / .2), rgb(0 0 0 / .46)),
    inset 1px 0 0 var(--button-highlight);
  outline: none;
}

.bili-drawer-head {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) auto;
  align-items: start;
  gap: 12px;
  flex: none;
  padding: 18px 18px 14px;
  border-bottom: 1px solid var(--divider);
}

.bili-cover--drawer {
  width: 96px;
  border-radius: 6px;
}

.bili-drawer-summary {
  display: grid;
  align-content: start;
  gap: 3px;
  min-width: 0;
}

.bili-drawer-title {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  color: var(--text);
  font-size: 14px;
  font-weight: 700;
  line-height: 1.45;
  letter-spacing: -.01em;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.bili-drawer-meta {
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.bili-drawer-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 3px;
}

.bili-badge {
  display: inline-flex;
  align-items: center;
  min-height: 22px;
  padding: 1px 8px;
  border: 1px solid color-mix(in srgb, var(--link) 26%, var(--divider));
  border-radius: 999px;
  background: color-mix(in srgb, var(--selection) 68%, transparent);
  color: var(--link);
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1.35;
}

.bili-badge--muted {
  border-color: var(--divider);
  background: var(--surface-2);
  color: var(--text-muted);
}

.bili-drawer-close {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  color: var(--text-muted);
  transition: background-color 160ms ease, color 160ms ease;
}

.bili-drawer-close svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}

.bili-drawer-close:disabled {
  opacity: .5;
}

.bili-drawer-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 9px;
  min-height: 0;
  padding: 14px 18px 12px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.bili-episode-search {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 36px;
  padding: 0 8px 0 11px;
  border: 1px solid var(--divider);
  border-radius: 10px;
  background: var(--input-bg);
}

.bili-episode-search:focus-within {
  border-color: var(--link);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 12%, transparent);
}

.bili-episode-search > svg {
  flex: none;
  width: 15px;
  height: 15px;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.bili-episode-search label {
  flex: 1 1 auto;
  min-width: 0;
}

.bili-episode-search input {
  width: 100%;
  min-height: 34px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 12.5px;
}

.bili-episode-search input::placeholder {
  color: var(--text-faint);
}

.bili-drawer-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 10px;
  min-width: 0;
}

.bili-drawer-actions > div {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 7px;
}

.bili-drawer-actions :deep(.bare-control) {
  min-height: 26px;
  padding: 2px 4px;
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 560;
}

.bili-selected-count {
  color: var(--link);
  font-size: 11.5px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.bili-episodes {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.bili-episodes li {
  min-width: 0;
}

.bili-episode-option {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 8px 9px;
  border: 1px solid transparent;
  border-radius: 8px;
  cursor: pointer;
  transition: background-color 150ms ease, border-color 150ms ease;
}

.bili-episode-option.is-selected {
  border-color: color-mix(in srgb, var(--link) 22%, transparent);
  background: color-mix(in srgb, var(--selection) 76%, transparent);
}

.bili-episode-option input {
  width: 16px;
  height: 16px;
  accent-color: var(--link);
}

.bili-episode-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.bili-episode-copy strong {
  color: var(--text);
  font-size: 12.5px;
  font-weight: 620;
  line-height: 1.45;
}

.bili-episode-copy small {
  color: var(--text-muted);
  font-size: 10.5px;
  line-height: 1.45;
}

.bili-episode-duration {
  align-self: start;
  padding-top: 1px;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.bili-drawer-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px 12px;
  flex: none;
  padding: 12px 18px 15px;
  border-top: 1px solid var(--divider);
  background: var(--surface);
}

.bili-drawer-footer small {
  flex: 1 1 220px;
  min-width: 0;
  color: var(--warn);
  font-size: 11px;
  line-height: 1.5;
}

.bili-drawer-footer :deep(.app-button) {
  min-height: 38px;
  margin-left: auto;
  padding-inline: 16px;
  border-radius: 10px;
  font-size: 12.5px;
}

@media (hover: hover) {
  .bili-results li:hover {
    background: color-mix(in srgb, var(--selection) 24%, transparent);
  }

  .bili-episode-option:hover {
    background: color-mix(in srgb, var(--selection) 38%, transparent);
  }

  .bili-episode-option.is-selected:hover {
    background: color-mix(in srgb, var(--selection) 86%, transparent);
  }

  .bili-episodes-trigger:not(:disabled):hover {
    border-color: color-mix(in srgb, var(--link) 42%, var(--divider));
    color: var(--link);
  }

  .bili-external-link:hover,
  .bili-drawer-close:hover:not(:disabled),
  .bili-input-clear:hover:not(:disabled) {
    background: var(--surface-2);
    color: var(--text);
  }
}

.bili-episodes-trigger:focus-visible,
.bili-external-link:focus-visible,
.bili-drawer-close:focus-visible,
.bili-input-clear:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: no-preference) {
  .bili-drawer-overlay[data-state="open"] {
    animation: bili-overlay-in 160ms ease;
  }

  .bili-drawer-overlay[data-state="closed"] {
    animation: bili-overlay-out 130ms ease;
  }

  .bili-drawer[data-state="open"] {
    animation: bili-drawer-in 260ms var(--ease);
  }

  .bili-drawer[data-state="closed"] {
    animation: bili-drawer-out 180ms ease;
  }

  @keyframes bili-overlay-in {
    from { opacity: 0; }
  }

  @keyframes bili-overlay-out {
    to { opacity: 0; }
  }

  @keyframes bili-drawer-in {
    from { opacity: .7; transform: translateX(28px); }
  }

  @keyframes bili-drawer-out {
    to { opacity: 0; transform: translateX(22px); }
  }
}

@media (max-width: 760px) {
  .bili-results li {
    grid-template-columns: auto 88px minmax(0, 1fr);
    align-items: start;
    gap: 10px;
    padding: 12px 2px;
  }

  .bili-check {
    align-self: start;
    width: 22px;
    height: 30px;
  }

  .bili-cover {
    width: 88px;
  }

  .bili-row-controls {
    grid-column: 2 / -1;
    justify-content: flex-start;
  }

  .bili-list-actions {
    width: 100%;
  }
}

@media (max-width: 640px) {
  .bili-launcher :deep(.sliding-segments) {
    width: 100%;
  }

  .bili-launcher :deep(.segment-button) {
    flex: 1 1 0;
  }

  .bili-search,
  .bili-link {
    align-items: stretch;
    flex-basis: 100%;
    flex-direction: column;
  }

  .bili-main-input {
    min-height: 44px;
  }

  .bili-input-label input,
  .bili-episode-search input {
    font-size: 16px;
  }

  .bili-search :deep(.app-button),
  .bili-link :deep(.app-button) {
    width: 100%;
    min-height: 40px;
  }

  .bili-tag-row {
    align-items: flex-start;
  }

  .bili-tag-label {
    padding-top: 7px;
  }

  .bili-tag-row :deep(.learning-tag-selector) {
    flex: 1 1 0;
    min-width: 0;
  }

  .bili-drawer-head {
    grid-template-columns: 84px minmax(0, 1fr) auto;
    gap: 10px;
    padding: 14px 12px 12px;
  }

  .bili-cover--drawer {
    width: 84px;
  }

  .bili-drawer-title {
    font-size: 13px;
  }

  .bili-drawer-body {
    padding: 12px 12px 10px;
  }

  .bili-drawer-footer {
    padding: 10px 12px 13px;
  }

  .bili-drawer-footer :deep(.app-button) {
    width: 100%;
  }
}

@media (max-width: 420px) {
  .bili-results li {
    grid-template-columns: auto 76px minmax(0, 1fr);
  }

  .bili-cover {
    width: 76px;
  }

  .bili-drawer-head {
    grid-template-columns: 72px minmax(0, 1fr) auto;
  }

  .bili-cover--drawer {
    width: 72px;
  }
}

@media (pointer: coarse) {
  .bili-check {
    width: 40px;
    height: 44px;
  }

  .bili-check input,
  .bili-episode-option input {
    width: 19px;
    height: 19px;
  }

  .bili-episodes-trigger,
  .bili-page-input input,
  .bili-external-link,
  .bili-drawer-close,
  .bili-input-clear {
    min-height: 40px;
  }

  .bili-external-link,
  .bili-drawer-close,
  .bili-input-clear {
    width: 40px;
    height: 40px;
  }

  .bili-list-actions :deep(.bare-control),
  .bili-drawer-actions :deep(.bare-control),
  .bili-pager :deep(.bare-control) {
    min-height: 40px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bili-panel *,
  .bili-drawer * {
    scroll-behavior: auto;
    transition: none;
    animation: none;
  }
}
</style>
