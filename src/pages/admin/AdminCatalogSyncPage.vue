<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import AdminPageHeader from '../../features/admin/AdminPageHeader.vue'
import AdminStatePanel from '../../features/admin/AdminStatePanel.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppPopover from '../../components/ui/AppPopover.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import {
  adminErrorMessage,
  fetchCatalogSyncJobs,
  importCatalogSelection,
  isRequestAborted,
  searchCatalogCandidates,
  triggerCatalogSync,
  type CatalogCandidate,
  type CatalogImportResult,
  type CatalogSearchResult,
  type CatalogSyncInput,
  type CatalogSyncJob,
  type CatalogSyncMode,
  type CatalogSyncProvider,
  type CatalogSyncSort,
  type CatalogSyncWorkType,
} from '../../features/admin/api'

const catalogSearchMaxSelection = 50

const modeOptions = [
  { value: 'discover', label: '按条件发现' },
  { value: 'search', label: '关键词搜索' },
] as const
const jobFilterOptions = [
  { value: 'all', label: '全部' },
  { value: 'success', label: '成功' },
  { value: 'active', label: '同步中' },
] as const
const typeOptions = [
  { value: 'movie', label: '电影' },
  { value: 'tv', label: '剧集' },
  { value: 'anime', label: '动漫' },
] as const
const sortOptions = [
  { value: 'popularity', label: '热门优先' },
  { value: 'rating', label: '评分优先' },
  { value: 'latest', label: '最新发布' },
] as const
const regionOptions = [
  { value: 'all', label: '不限' },
  { value: 'JP', label: '日本' },
  { value: 'US', label: '美国' },
  { value: 'CN', label: '中国大陆' },
  { value: 'KR', label: '韩国' },
  { value: 'GB', label: '英国' },
  { value: 'FR', label: '法国' },
  { value: 'DE', label: '德国' },
  { value: 'IN', label: '印度' },
  { value: 'TH', label: '泰国' },
  { value: 'CA', label: '加拿大' },
  { value: 'AU', label: '澳大利亚' },
] as const
const genreOptions = [
  { value: 'all', label: '不限' },
  { value: 'action', label: '动作' },
  { value: 'adventure', label: '冒险' },
  { value: 'comedy', label: '喜剧' },
  { value: 'crime', label: '犯罪' },
  { value: 'documentary', label: '纪录片' },
  { value: 'drama', label: '剧情' },
  { value: 'family', label: '家庭' },
  { value: 'fantasy', label: '奇幻' },
  { value: 'mystery', label: '悬疑' },
  { value: 'science_fiction', label: '科幻' },
] as const

const providerLabels: Record<CatalogSyncProvider, string> = { tmdb: 'TMDB', anilist: 'AniList' }
const typeLabels: Record<CatalogSyncWorkType, string> = { movie: '电影', tv: '剧集', anime: '动漫' }
const formatLabels: Record<string, string> = {
  tv: 'TV',
  tv_short: '短篇 TV',
  movie: '剧场版',
  ova: 'OVA',
  ona: 'ONA',
  special: '特别篇',
  music: '音乐',
}
const sortLabels: Record<CatalogSyncSort, string> = {
  popularity: '热门优先',
  rating: '评分优先',
  latest: '最新发布',
}
const genreLabels: Record<string, string> = Object.fromEntries(
  genreOptions.filter(option => option.value).map(option => [option.value, option.label]),
)
const regionLabels: Record<string, string> = Object.fromEntries(
  regionOptions.filter(option => option.value).map(option => [option.value, option.label]),
)
const statusLabels: Record<CatalogSyncJob['status'], string> = {
  queued: '排队中',
  running: '进行中',
  success: '成功',
  failed: '失败',
}

const jobs = ref<CatalogSyncJob[]>([])
const jobFilter = ref<'all' | 'success' | 'active'>('all')
const mode = ref<CatalogSyncMode>('discover')
const workType = ref<CatalogSyncWorkType>('movie')
const sort = ref<CatalogSyncSort>('popularity')
const region = ref('all')
const genre = ref('all')
const yearFrom = ref('')
const yearTo = ref('')
const query = ref('')
const pages = ref('1')
const isLoading = ref(false)
const isSubmitting = ref(false)
const loadError = ref('')
const submitError = ref('')
const notice = ref('')
const searchResult = ref<CatalogSearchResult | null>(null)
const searchPage = ref(1)
const searchedQuery = ref('')
const searchedType = ref<CatalogSyncWorkType>('movie')
const hasSearched = ref(false)
const searchBusy = ref(false)
const searchError = ref('')
const searchTouched = ref(false)
const selectedIds = ref<ReadonlySet<string>>(new Set())
const candidateIndex = ref<ReadonlyMap<string, CatalogCandidate>>(new Map())
const failedImageUrls = ref<ReadonlySet<string>>(new Set())
const importBusy = ref(false)
const importError = ref('')
const importReport = ref<CatalogImportResult | null>(null)
const retryCount = ref(0)
let pollTimer: number | undefined
let searchController: AbortController | undefined
let importController: AbortController | undefined
let searchToken = 0
let importToken = 0

const pageCount = computed(() => parseWholeNumber(pages.value))
const pageError = computed(() => {
  if (!Number.isInteger(pageCount.value) || pageCount.value < 1 || pageCount.value > 500) {
    return '请输入 1 到 500 之间的整数'
  }
  return ''
})
const normalizedQuery = computed(() => query.value.trim())
const usesAniList = computed(() => workType.value === 'anime')
const searchedProvider = computed(() => catalogProvider(searchedType.value))
const rawQueryError = computed(() => {
  if (mode.value !== 'search') return ''
  if (!normalizedQuery.value) return '请输入要搜索的片名、剧名、动漫名或原名'
  if ([...normalizedQuery.value].length > 100) return '关键词不能超过 100 个字符'
  return ''
})
const queryError = computed(() => searchTouched.value ? rawQueryError.value : '')
const normalizedYearFrom = computed(() => parseOptionalYear(yearFrom.value))
const normalizedYearTo = computed(() => parseOptionalYear(yearTo.value))
const yearError = computed(() => {
  if (mode.value !== 'discover' || usesAniList.value) return ''
  for (const year of [normalizedYearFrom.value, normalizedYearTo.value]) {
    if (Number.isNaN(year)) return '年份请输入四位数字'
    if (year !== 0 && (year < 1800 || year > 2200)) return '年份应在 1800 到 2200 之间'
  }
  if (normalizedYearFrom.value && normalizedYearTo.value &&
    normalizedYearFrom.value > normalizedYearTo.value) {
    return '起始年份不能晚于结束年份'
  }
  return ''
})
const canSubmit = computed(() => {
  if (mode.value === 'search') return !searchBusy.value && !importBusy.value
  return !isSubmitting.value && !pageError.value && !queryError.value && !yearError.value
})
const activeJobCount = computed(() =>
  jobs.value.filter(job => job.status === 'queued' || job.status === 'running').length,
)
const visibleJobs = computed(() => {
  if (jobFilter.value === 'success') return jobs.value.filter(job => job.status === 'success')
  if (jobFilter.value === 'active') {
    return jobs.value.filter(job => job.status === 'queued' || job.status === 'running')
  }
  return jobs.value
})
const isPageStepDownDisabled = computed(() =>
  Number.isInteger(pageCount.value) && pageCount.value <= 1,
)
const isPageStepUpDisabled = computed(() =>
  Number.isInteger(pageCount.value) && pageCount.value >= 500,
)
const searchItems = computed(() => searchResult.value?.items ?? [])
const selectedCount = computed(() => selectedIds.value.size)
const selectedExistingCount = computed(() => {
  let count = 0
  for (const id of selectedIds.value) {
    if (candidateIndex.value.get(id)?.alreadyImported) count++
  }
  return count
})
const isSelectionLimitReached = computed(() => selectedCount.value >= catalogSearchMaxSelection)
const allPageSelected = computed(() =>
  searchItems.value.length > 0 && searchItems.value.every(item => selectedIds.value.has(item.externalId)),
)
const displayedTotalPages = computed(() => Math.max(1, searchResult.value?.totalPages ?? 0))
const resultCountLabel = computed(() => {
  const result = searchResult.value
  if (!result) return ''
  return `共 ${result.totalResults} 条`
})
const canGoPrevPage = computed(() =>
  !searchBusy.value && !importBusy.value && searchResult.value !== null && searchResult.value.page > 1,
)
const canGoNextPage = computed(() =>
  !searchBusy.value && !importBusy.value && searchResult.value !== null &&
  searchResult.value.page < displayedTotalPages.value,
)

const sortDescription = computed(() => {
  if (sort.value === 'rating') {
    return usesAniList.value
      ? '按 AniList 评分从高到低排列。'
      : '按 TMDB 评分从高到低，仅纳入至少 200 人评分的作品。'
  }
  if (sort.value === 'latest') {
    return workType.value === 'movie'
      ? '按上映日期从新到旧排列。'
      : '按首播日期从新到旧排列。'
  }
  return usesAniList.value
    ? '按 AniList 热度从高到低排列。'
    : '按 TMDB 当前热度从高到低排列。'
})

const searchDescription = computed(() => {
  if (usesAniList.value) {
    return '只搜索 AniList 动漫作品；有中文补丁时显示中文标题，否则显示日文原名。'
  }
  return '按 TMDB 相关度搜索电影或剧集；动画作品请切换到动漫分类使用 AniList。'
})

const executionSummary = computed(() => {
  const parts = [typeLabels[workType.value], providerLabels[catalogProvider(workType.value)]]
  if (mode.value === 'search') {
    if (!hasSearched.value) {
      parts.push('搜索后勾选要导入的作品')
    } else {
      parts.push(`关键词“${searchedQuery.value}”`)
      if (searchBusy.value) {
        parts.push('正在搜索…')
      } else if (searchResult.value) {
        const result = searchResult.value
        parts.push(`第 ${result.page} / ${displayedTotalPages.value} 页`)
        parts.push(`共 ${result.totalResults} 条`)
      } else if (searchError.value) {
        parts.push('搜索失败')
      }
    }
    return parts.join(' · ')
  }
  parts.push(sortLabels[sort.value])
  if (!usesAniList.value && region.value !== 'all') {
    parts.push(regionLabels[region.value] || region.value)
  }
  if (!usesAniList.value && (normalizedYearFrom.value || normalizedYearTo.value)) {
    parts.push(formatYearRange(normalizedYearFrom.value, normalizedYearTo.value))
  }
  if (!usesAniList.value && genre.value !== 'all') parts.push(genreLabels[genre.value] || genre.value)
  if (!pageError.value) parts.push(`约 ${pageCount.value * 20} 条`)
  return parts.join(' · ')
})

function parseWholeNumber(value: string) {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return Number.NaN
  return Number.parseInt(trimmed, 10)
}

function parseOptionalYear(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return 0
  return parseWholeNumber(trimmed)
}

function catalogProvider(type: CatalogSyncWorkType): CatalogSyncProvider {
  return type === 'anime' ? 'anilist' : 'tmdb'
}

function formatYearRange(from: number, to: number) {
  if (from && to) return from === to ? String(from) : `${from}–${to}`
  if (from) return `${from} 年以后`
  return `${to} 年以前`
}

function setMode(value: string) {
  if (importBusy.value) return
  if ((value === 'discover' || value === 'search') && value !== mode.value) {
    mode.value = value
  }
}

function setWorkType(value: string) {
  if (importBusy.value) return
  if (value !== 'movie' && value !== 'tv' && value !== 'anime') return
  if (workType.value === value) return
  workType.value = value
  cancelSearch()
  resetSearchState()
  if (mode.value === 'search' && normalizedQuery.value && !rawQueryError.value) {
    void executeSearch(1, { resetSelection: true })
  }
}

function setSort(value: string) {
  if (value === 'popularity' || value === 'rating' || value === 'latest') sort.value = value
}

function setJobFilter(value: string) {
  if (value === 'all' || value === 'success' || value === 'active') jobFilter.value = value
}

function stepPages(delta: -1 | 1) {
  if (!Number.isInteger(pageCount.value)) {
    pages.value = '1'
    return
  }
  pages.value = String(Math.min(500, Math.max(1, pageCount.value + delta)))
}

function cancelSearch() {
  searchController?.abort()
  searchController = undefined
  searchToken++
  searchBusy.value = false
}

function resetSearchState() {
  searchResult.value = null
  searchPage.value = 1
  searchedQuery.value = ''
  searchedType.value = workType.value
  hasSearched.value = false
  searchBusy.value = false
  searchError.value = ''
  selectedIds.value = new Set()
  candidateIndex.value = new Map()
  failedImageUrls.value = new Set()
  importError.value = ''
  importReport.value = null
}

async function executeSearch(
  page: number,
  options: { resetSelection: boolean; query?: string; type?: CatalogSyncWorkType },
) {
  const queryText = options.query ?? normalizedQuery.value
  const searchType = options.type ?? workType.value
  if (!queryText) return
  searchController?.abort()
  const controller = new AbortController()
  searchController = controller
  const token = ++searchToken
  searchPage.value = page
  searchedQuery.value = queryText
  searchedType.value = searchType
  hasSearched.value = true
  searchBusy.value = true
  searchError.value = ''
  searchResult.value = null
  if (options.resetSelection) {
    selectedIds.value = new Set()
    candidateIndex.value = new Map()
    failedImageUrls.value = new Set()
    importError.value = ''
    importReport.value = null
  }
  try {
    const result = await searchCatalogCandidates(
      { provider: catalogProvider(searchType), type: searchType, query: queryText, page },
      controller.signal,
    )
    if (token !== searchToken) return
    searchResult.value = result
    searchPage.value = result.page
    const nextIndex = new Map(candidateIndex.value)
    for (const item of result.items) nextIndex.set(item.externalId, item)
    candidateIndex.value = nextIndex
  } catch (cause) {
    if (token !== searchToken || isRequestAborted(cause)) return
    searchError.value = adminErrorMessage(cause)
  } finally {
    if (token === searchToken) {
      searchBusy.value = false
      searchController = undefined
    }
  }
}

function submitSearch() {
  searchTouched.value = true
  if (rawQueryError.value || searchBusy.value || importBusy.value) return
  void executeSearch(1, { resetSelection: true })
}

function retrySearch() {
  if (searchBusy.value || importBusy.value) return
  void executeSearch(searchPage.value, {
    resetSelection: false,
    query: searchedQuery.value,
    type: searchedType.value,
  })
}

function goToSearchPage(page: number) {
  if (searchBusy.value || importBusy.value) return
  if (page < 1 || page > displayedTotalPages.value) return
  if (searchResult.value && page === searchResult.value.page) return
  void executeSearch(page, {
    resetSelection: false,
    query: searchedQuery.value,
    type: searchedType.value,
  })
}

function handleFormSubmit() {
  if (mode.value === 'search') {
    submitSearch()
    return
  }
  void submitSync()
}

function isSelected(id: string) {
  return selectedIds.value.has(id)
}

function toggleCandidate(id: string) {
  if (importBusy.value || searchBusy.value) return
  const current = selectedIds.value
  if (current.has(id)) {
    const next = new Set(current)
    next.delete(id)
    selectedIds.value = next
    return
  }
  if (current.size >= catalogSearchMaxSelection) {
    importError.value = `一次最多导入 ${catalogSearchMaxSelection} 部作品，请先取消部分已选项。`
    return
  }
  const next = new Set(current)
  next.add(id)
  selectedIds.value = next
}

function toggleAllPage() {
  if (importBusy.value || searchBusy.value) return
  const items = searchItems.value
  if (!items.length) return
  const next = new Set(selectedIds.value)
  if (allPageSelected.value) {
    for (const item of items) next.delete(item.externalId)
    selectedIds.value = next
    return
  }
  let truncated = false
  for (const item of items) {
    if (next.has(item.externalId)) continue
    if (next.size >= catalogSearchMaxSelection) {
      truncated = true
      break
    }
    next.add(item.externalId)
  }
  selectedIds.value = next
  if (truncated) importError.value = `一次最多导入 ${catalogSearchMaxSelection} 部作品，已选满上限。`
}

function clearSelection() {
  if (importBusy.value) return
  selectedIds.value = new Set()
  importError.value = ''
}

async function importSelected() {
  const target = searchResult.value
  if (!target || importBusy.value || searchBusy.value || selectedIds.value.size === 0) return
  const ids = [...selectedIds.value]
  importController?.abort()
  const controller = new AbortController()
  importController = controller
  const token = ++importToken
  importBusy.value = true
  importError.value = ''
  importReport.value = null
  try {
    const outcome = await importCatalogSelection(
      { provider: target.provider, type: target.workType, externalIds: ids },
      controller.signal,
    )
    if (token !== importToken || controller.signal.aborted) return
    const importedSet = new Set(outcome.importedIds)
    const failedSet = new Set(outcome.failed.map(failure => failure.externalId))
    const failed = outcome.failed.map(failure => failure.title
      ? failure
      : { ...failure, title: candidateIndex.value.get(failure.externalId)?.title ?? '' })
    importReport.value = { ...outcome, failed }
    if (importedSet.size) {
      const nextIndex = new Map(candidateIndex.value)
      for (const [id, candidate] of nextIndex) {
        if (importedSet.has(id)) nextIndex.set(id, { ...candidate, alreadyImported: true })
      }
      candidateIndex.value = nextIndex
      const current = searchResult.value
      if (current) {
        searchResult.value = {
          ...current,
          items: current.items.map(item => importedSet.has(item.externalId)
            ? { ...item, alreadyImported: true }
            : item),
        }
      }
    }
    const nextSelected = new Set<string>()
    for (const id of selectedIds.value) {
      if (!importedSet.has(id) && !failedSet.has(id)) nextSelected.add(id)
    }
    for (const id of failedSet) {
      if (selectedIds.value.has(id)) nextSelected.add(id)
    }
    selectedIds.value = nextSelected
  } catch (cause) {
    if (token !== importToken || isRequestAborted(cause)) return
    importError.value = adminErrorMessage(cause)
  } finally {
    if (token === importToken) {
      importBusy.value = false
      importController = undefined
    }
  }
}

function candidateImageUrl(candidate: CatalogCandidate) {
  for (const url of [candidate.posterUrl, candidate.backdropUrl]) {
    if (url && !failedImageUrls.value.has(url)) return url
  }
  return ''
}

function markImageFailed(url: string) {
  if (!url || failedImageUrls.value.has(url)) return
  const next = new Set(failedImageUrls.value)
  next.add(url)
  failedImageUrls.value = next
}

function candidateInitial(candidate: CatalogCandidate) {
  return [...candidate.title.trim()][0] || '幕'
}

function candidateAriaLabel(candidate: CatalogCandidate) {
  const parts = [`选择《${candidate.title}》`]
  if (candidate.releaseYear) parts.push(`${candidate.releaseYear} 年`)
  parts.push(candidate.alreadyImported ? '已收录，导入时将更新元数据' : '尚未收录')
  return parts.join('，')
}

function candidateDisabledHint(candidate: CatalogCandidate) {
  if (importBusy.value) return '正在导入所选作品'
  if (searchBusy.value) return '正在搜索作品'
  if (!isSelected(candidate.externalId) && isSelectionLimitReached.value) {
    return `一次最多导入 ${catalogSearchMaxSelection} 部作品`
  }
  return undefined
}

function schedulePoll() {
  if (pollTimer !== undefined) window.clearTimeout(pollTimer)
  pollTimer = undefined
  if (!activeJobCount.value) return
  pollTimer = window.setTimeout(() => {
    retryCount.value++
  }, 2500)
}

watch(retryCount, async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  isLoading.value = true
  loadError.value = ''
  try {
    jobs.value = await fetchCatalogSyncJobs(controller.signal)
  } catch (cause) {
    if (!controller.signal.aborted) loadError.value = adminErrorMessage(cause)
  } finally {
    if (!controller.signal.aborted) {
      isLoading.value = false
      schedulePoll()
    }
  }
}, { immediate: true })

async function submitSync() {
  if (mode.value !== 'discover' || !canSubmit.value) return
  const input: CatalogSyncInput = {
    provider: catalogProvider(workType.value),
    type: workType.value,
    mode: 'discover',
    pages: pageCount.value,
    sort: sort.value,
    filters: usesAniList.value
      ? undefined
      : {
          region: region.value !== 'all' ? region.value : undefined,
          genre: genre.value !== 'all' ? genre.value : undefined,
          year_from: normalizedYearFrom.value || undefined,
          year_to: normalizedYearTo.value || undefined,
        },
  }
  isSubmitting.value = true
  submitError.value = ''
  notice.value = ''
  try {
    const accepted = await triggerCatalogSync(input)
    jobFilter.value = 'all'
    notice.value = activeJobCount.value
      ? `任务已加入队列（${accepted.jobId.slice(0, 8)}），将在前序任务完成后执行。`
      : `任务已加入队列（${accepted.jobId.slice(0, 8)}），后台执行无需保持页面打开。`
    retryCount.value++
  } catch (cause) {
    if (!isRequestAborted(cause)) submitError.value = adminErrorMessage(cause)
  } finally {
    isSubmitting.value = false
  }
}

function describeJob(job: CatalogSyncJob) {
  if (job.mode === 'search') return `关键词“${job.query}”`
  const parts = [sortLabels[job.sort as CatalogSyncSort] || '热门优先']
  if (job.filters.region) {
    parts.push(regionLabels[job.filters.region] || job.filters.region)
  }
  if (job.filters.yearFrom || job.filters.yearTo) {
    parts.push(formatYearRange(job.filters.yearFrom || 0, job.filters.yearTo || 0))
  }
  if (job.filters.genre) parts.push(genreLabels[job.filters.genre] || job.filters.genre)
  return parts.join(' · ')
}

function progressPercent(job: CatalogSyncJob) {
  if (!job.pagesRequested) return 0
  return Math.min(100, Math.round(job.pagesDone / job.pagesRequested * 100))
}

function resultLabel(job: CatalogSyncJob) {
  if (job.worksCreated || job.worksUpdated) {
    return `扫描 ${job.itemsScanned} · 新增 ${job.worksCreated} · 更新 ${job.worksUpdated}`
  }
  return `扫描 ${job.itemsScanned} · 导入 ${job.worksUpserted}`
}

function jobTone(job: CatalogSyncJob) {
  if (job.status === 'success') return 'ok'
  if (job.status === 'failed') return 'error'
  return 'pending'
}

function formatTime(valueMs: number) {
  if (!valueMs) return '—'
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium' }).format(new Date(valueMs))
}

onUnmounted(() => {
  if (pollTimer !== undefined) window.clearTimeout(pollTimer)
  searchController?.abort()
  importController?.abort()
})
</script>

<template>
  <section class="catalog-sync">
    <AdminPageHeader title="目录同步">
      <template #meta>
        <p class="page-lead">按来源维护影视与动漫目录</p>
      </template>
      <template #actions>
        <span class="source-badge">
          <i aria-hidden="true" />
          {{ providerLabels[catalogProvider(workType)] }}
        </span>
      </template>
    </AdminPageHeader>

    <form class="sync-panel" aria-label="目录同步" @submit.prevent="handleFormSubmit">
      <div class="sync-topline">
        <div class="sync-tabs">
          <SlidingSegmented
            :model-value="mode"
            :options="modeOptions"
            label="同步方式"
            :disabled="importBusy"
            @update:model-value="setMode"
          />
          <span class="topline-divider" aria-hidden="true" />
          <SlidingSegmented
            :model-value="workType"
            :options="typeOptions"
            label="作品类型"
            :disabled="importBusy"
            @update:model-value="setWorkType"
          />
        </div>
        <p id="catalog-sync-summary" class="execution-summary">{{ executionSummary }}</p>
      </div>

      <div class="sync-controls" :class="{ 'is-search': mode === 'search' }">
        <template v-if="mode === 'discover'">
          <div class="labeled-control sort-control">
            <span class="control-prefix">排序:</span>
            <AppSelect
              :value="sort"
              :options="sortOptions"
              label="同步排序"
              :title="sortDescription"
              @select="setSort"
            />
          </div>
          <div v-if="!usesAniList" class="labeled-control region-control">
            <span class="control-prefix">地区:</span>
            <AppSelect
              :value="region"
              :options="regionOptions"
              label="地区"
              @select="region = $event"
            />
          </div>
          <div v-if="!usesAniList" class="labeled-control genre-control">
            <span class="control-prefix">题材:</span>
            <AppSelect
              :value="genre"
              :options="genreOptions"
              label="题材"
              @select="genre = $event"
            />
          </div>
          <div v-if="!usesAniList" class="year-range" :class="{ 'is-invalid': Boolean(yearError) }">
            <span class="control-prefix">年份:</span>
            <label>
              <input
                v-model="yearFrom"
                type="text"
                inputmode="numeric"
                maxlength="4"
                placeholder="起始"
                aria-label="起始年份"
                :aria-invalid="Boolean(yearError)"
                :aria-describedby="yearError ? 'catalog-sync-year-error' : undefined"
              >
            </label>
            <span aria-hidden="true">—</span>
            <label>
              <input
                v-model="yearTo"
                type="text"
                inputmode="numeric"
                maxlength="4"
                placeholder="结束"
                aria-label="结束年份"
                :aria-invalid="Boolean(yearError)"
                :aria-describedby="yearError ? 'catalog-sync-year-error' : undefined"
              >
            </label>
          </div>
        </template>
        <label v-else class="labeled-control search-box" for="catalog-sync-query">
          <span class="control-prefix">关键词:</span>
          <input
            id="catalog-sync-query"
            v-model="query"
            type="search"
            maxlength="100"
            autocomplete="off"
            enterkeyhint="search"
            placeholder="输入片名、剧名或原名"
            :title="searchDescription"
            :aria-invalid="Boolean(queryError)"
            :aria-describedby="queryError ? 'catalog-sync-query-error' : undefined"
          >
        </label>

        <div class="sync-actions">
          <div
            v-if="mode === 'discover'"
            class="page-stepper"
            :class="{ 'is-invalid': Boolean(pageError) }"
          >
            <button
              type="button"
              class="stepper-button"
              aria-label="减少同步页数"
              :disabled="isPageStepDownDisabled"
              @click="stepPages(-1)"
            >
              −
            </button>
            <label class="stepper-value" for="catalog-sync-pages">
              <input
                id="catalog-sync-pages"
                v-model="pages"
                type="text"
                inputmode="numeric"
                maxlength="3"
                aria-label="最多同步页数"
                aria-describedby="catalog-sync-summary"
                :aria-invalid="Boolean(pageError)"
              >
              <span>页</span>
            </label>
            <button
              type="button"
              class="stepper-button"
              aria-label="增加同步页数"
              :disabled="isPageStepUpDisabled"
              @click="stepPages(1)"
            >
              +
            </button>
          </div>

          <AppButton
            type="submit"
            class="submit-button"
            :busy="mode === 'search' ? searchBusy : isSubmitting"
            :disabled="!canSubmit"
          >
            <span>{{ mode === 'search' ? '搜索' : '开始同步' }}</span>
            <svg v-if="mode === 'discover'" class="submit-arrow" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2.5 8h10M8.5 4l4 4-4 4" />
            </svg>
            <svg v-else class="submit-arrow" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="7" cy="7" r="4.1" />
              <path d="m10.1 10.1 3.1 3.1" />
            </svg>
          </AppButton>
        </div>
      </div>

      <p v-if="mode === 'search' && !hasSearched" class="mode-hint">
        {{ usesAniList
          ? '输入中文名、日文名或罗马音搜索 AniList 动漫。结果会先列在这里，由你勾选后再导入。'
          : '输入片名、剧名或原名搜索 TMDB 候选作品。结果会先列在这里，由你勾选后再导入目录。' }}
      </p>

      <div v-if="queryError || (mode === 'discover' && (yearError || pageError))" class="form-errors">
        <p v-if="queryError" id="catalog-sync-query-error" role="alert">{{ queryError }}</p>
        <p v-if="mode === 'discover' && yearError" id="catalog-sync-year-error" role="alert">{{ yearError }}</p>
        <p v-if="mode === 'discover' && pageError" id="catalog-sync-page-error" role="alert">{{ pageError }}</p>
      </div>

      <p v-if="notice && mode === 'discover'" class="feedback is-success" role="status">{{ notice }}</p>
      <p v-if="submitError && mode === 'discover'" class="feedback is-error" role="alert">{{ submitError }}</p>
    </form>

    <section
      v-if="mode === 'search' && hasSearched"
      class="results-panel"
      aria-labelledby="catalog-sync-results-title"
    >
      <div class="results-head">
        <div class="results-heading">
          <h2 id="catalog-sync-results-title">检索结果</h2>
          <span v-if="searchResult" class="task-count">{{ resultCountLabel }}</span>
          <span v-if="searchedQuery" class="results-query">“{{ searchedQuery }}”</span>
        </div>
        <div
          v-if="searchResult && (selectedCount > 0 || searchItems.length > 0)"
          class="selection-bar"
        >
          <span class="selection-count" aria-live="polite">已选 {{ selectedCount }} 项</span>
          <span v-if="selectedExistingCount" class="selection-note">
            含 {{ selectedExistingCount }} 项已收录，导入时将更新
          </span>
          <div class="selection-actions">
            <AppButton
              variant="plain"
              class="selection-button"
              :disabled="!searchItems.length || searchBusy || importBusy"
              @click="toggleAllPage"
            >
              {{ allPageSelected ? '取消本页' : '全选本页' }}
            </AppButton>
            <AppButton
              variant="plain"
              class="selection-button"
              :disabled="selectedCount === 0 || importBusy"
              @click="clearSelection"
            >
              清空
            </AppButton>
            <AppButton
              type="button"
              class="import-button"
              :busy="importBusy"
              :disabled="selectedCount === 0 || searchBusy"
              @click="importSelected"
            >
              <svg v-if="!importBusy" class="import-icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 2.6v7.2M5.2 7.2 8 10l2.8-2.8M3 13.1h10" />
              </svg>
              <span>{{ importBusy ? '正在导入…' : `导入所选（${selectedCount}）` }}</span>
            </AppButton>
          </div>
        </div>
      </div>

      <div v-if="importReport" class="import-feedback">
        <p v-if="importReport.importedIds.length" class="import-success" role="status">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="m3.4 8.4 3 3 6.2-6.8" />
          </svg>
          已导入 {{ importReport.importedIds.length }} 部作品：新增 {{ importReport.created }} 部，更新 {{ importReport.updated }} 部。
        </p>
        <div v-if="importReport.failed.length" class="import-failures" role="alert">
          <p>{{ importReport.failed.length }} 部作品未能导入，失败项已保留选中，可重试。</p>
          <ul>
            <li v-for="failure in importReport.failed" :key="failure.externalId">
              <strong>{{ failure.title || `${providerLabels[searchedProvider]} #${failure.externalId}` }}</strong>
              <span>{{ failure.message }}</span>
            </li>
          </ul>
        </div>
      </div>
      <p v-if="importError" class="feedback is-error results-error" role="alert">{{ importError }}</p>

      <div class="results-content">
        <AdminStatePanel
          v-if="searchBusy"
          state="loading"
          :title="`正在搜索 ${providerLabels[searchedProvider]} 候选作品…`"
          description="搜索只读取候选信息，不会自动写入目录。"
          compact
        />
        <AdminStatePanel
          v-else-if="searchError"
          state="error"
          title="搜索失败"
          :description="searchError"
          retry-label="重新搜索"
          compact
          @retry="retrySearch"
        />
        <AdminStatePanel
          v-else-if="!searchItems.length"
          state="empty"
          title="没有找到匹配作品"
          :description="searchResult?.provider === 'anilist'
            ? '当前只搜索 AniList 动漫，可换一个中文、日文或罗马音关键词再试。'
            : '换一个更短的片名、原名或调整作品类型再试试。'"
          compact
        />
        <ul v-else class="candidate-grid">
          <li v-for="item in searchItems" :key="item.externalId" class="candidate-item">
            <label
              class="candidate-card"
              :class="{
                'is-selected': isSelected(item.externalId),
                'is-locked': importBusy || searchBusy || (!isSelected(item.externalId) && isSelectionLimitReached),
              }"
              :title="candidateDisabledHint(item)"
            >
              <input
                class="candidate-check"
                type="checkbox"
                :checked="isSelected(item.externalId)"
                :disabled="importBusy || searchBusy || (!isSelected(item.externalId) && isSelectionLimitReached)"
                :aria-label="candidateAriaLabel(item)"
                @change="toggleCandidate(item.externalId)"
              >
              <span class="candidate-visual">
                <img
                  v-if="candidateImageUrl(item)"
                  :src="candidateImageUrl(item)"
                  alt=""
                  loading="lazy"
                  decoding="async"
                  @error="markImageFailed(candidateImageUrl(item))"
                >
                <span v-else class="candidate-fallback" aria-hidden="true">
                  {{ candidateInitial(item) }}
                </span>
                <span class="candidate-select-mark" aria-hidden="true">
                  <svg viewBox="0 0 16 16">
                    <path d="m3.4 8.4 3 3 6.2-6.8" />
                  </svg>
                </span>
                <span v-if="item.rating > 0" class="candidate-rating">
                  <span aria-hidden="true">★</span>
                  {{ item.rating.toFixed(1) }}
                </span>
              </span>
              <span class="candidate-copy">
                <strong class="candidate-title">{{ item.title }}</strong>
                <span
                  v-if="item.originalTitle && item.originalTitle !== item.title"
                  class="candidate-original"
                >
                  {{ item.originalTitle }}
                </span>
                <span class="candidate-meta">
                  <span v-if="item.alreadyImported" class="candidate-imported">已收录</span>
                  <span v-if="item.releaseYear" class="meta-fact">{{ item.releaseYear }}</span>
                  <span class="meta-fact">{{ typeLabels[item.workType] }}</span>
                  <span
                    v-if="item.workType === 'anime' && item.format"
                    class="meta-fact"
                  >
                    {{ formatLabels[item.format] || item.format }}
                  </span>
                  <span v-if="item.region" class="meta-fact">{{ item.region }}</span>
                  <span v-if="item.episodeCount > 0" class="meta-fact">{{ item.episodeCount }} 集</span>
                </span>
                <span v-if="item.genres.length" class="candidate-genres">
                  <span
                    v-for="genre in item.genres.slice(0, 3)"
                    :key="genre"
                    class="genre-chip"
                  >
                    {{ genre }}
                  </span>
                  <span v-if="item.genres.length > 3" class="genre-more">
                    +{{ item.genres.length - 3 }}
                  </span>
                </span>
                <span class="candidate-overview" :class="{ 'is-placeholder': !item.overview }">
                  {{ item.overview || '暂无简介' }}
                </span>
              </span>
            </label>
          </li>
        </ul>
      </div>

      <div v-if="searchResult && displayedTotalPages > 1" class="results-foot">
        <p class="page-status">第 {{ searchResult.page }} / {{ displayedTotalPages }} 页</p>
        <div class="page-actions">
          <AppButton
            variant="plain"
            class="page-button"
            :disabled="!canGoPrevPage"
            @click="goToSearchPage(searchResult.page - 1)"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m9.8 3.6-4.4 4.4 4.4 4.4" />
            </svg>
            上一页
          </AppButton>
          <AppButton
            variant="plain"
            class="page-button"
            :disabled="!canGoNextPage"
            @click="goToSearchPage(searchResult.page + 1)"
          >
            下一页
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m6.2 3.6 4.4 4.4-4.4 4.4" />
            </svg>
          </AppButton>
        </div>
      </div>
    </section>

    <section class="jobs-section" aria-labelledby="catalog-sync-jobs-title">
      <div class="section-heading">
        <div class="jobs-title">
          <h2 id="catalog-sync-jobs-title">最近同步任务</h2>
          <span class="task-count">{{ visibleJobs.length }}</span>
        </div>
        <div v-if="jobs.length" class="job-tools">
          <SlidingSegmented
            :model-value="jobFilter"
            :options="jobFilterOptions"
            label="任务状态筛选"
            @update:model-value="setJobFilter"
          />
          <AppButton
            variant="plain"
            class="refresh-button"
            :disabled="isLoading"
            @click="retryCount++"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M13 5.2A5.5 5.5 0 1 0 13.4 9M13 2.8v2.8H10.2" />
            </svg>
            刷新
          </AppButton>
        </div>
      </div>

      <p v-if="loadError && jobs.length" class="feedback is-error" role="alert">
        {{ loadError }}
        <AppButton variant="plain" @click="retryCount++">重试</AppButton>
      </p>

      <AdminStatePanel
        v-if="isLoading && !jobs.length"
        state="loading"
        title="正在读取同步任务…"
      />
      <AdminStatePanel
        v-else-if="loadError && !jobs.length"
        state="error"
        title="无法读取同步任务"
        :description="loadError"
        @retry="retryCount++"
      />
      <AdminStatePanel
        v-else-if="!jobs.length"
        state="empty"
        title="暂无同步任务"
        description="按条件发现会创建后台同步任务；关键词搜索可在候选结果中勾选作品手动导入。"
      />
      <AdminStatePanel
        v-else-if="!visibleJobs.length"
        state="empty"
        title="当前筛选下暂无任务"
        description="切换筛选条件可查看其他同步记录。"
      />

      <div v-else class="table-wrap">
        <table class="job-table">
          <thead>
            <tr>
              <th>任务条件</th>
              <th>来源 / 类型</th>
              <th>状态 / 进度</th>
              <th>结果</th>
              <th>提交 / 结束时间</th>
              <th>错误</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="job in visibleJobs" :key="job.id">
              <td data-label="任务条件">
                <div class="job-condition">
                  <span class="job-mode">{{ job.mode === 'search' ? '关键词搜索' : '条件发现' }}</span>
                  <strong>{{ describeJob(job) }}</strong>
                </div>
              </td>
              <td data-label="来源 / 类型">
                <span>{{ providerLabels[job.provider] || job.provider }}</span>
                <small>{{ typeLabels[job.workType] || job.workType }}</small>
              </td>
              <td data-label="状态 / 进度">
                <AdminStatusPill :status="jobTone(job)" :label="statusLabels[job.status]" />
                <div
                  v-if="job.status === 'queued' || job.status === 'running'"
                  class="job-progress"
                >
                  <div
                    class="progress-track"
                    role="progressbar"
                    :aria-label="`${typeLabels[job.workType]}同步进度`"
                    aria-valuemin="0"
                    :aria-valuemax="job.pagesRequested"
                    :aria-valuenow="job.pagesDone"
                  >
                    <span :style="{ width: `${progressPercent(job)}%` }" />
                  </div>
                  <small>{{ job.pagesDone }} / {{ job.pagesRequested }} 页</small>
                </div>
                <small v-else>{{ job.pagesDone }} / {{ job.pagesRequested }} 页</small>
              </td>
              <td data-label="结果">
                <span class="result-label">{{ resultLabel(job) }}</span>
              </td>
              <td data-label="时间">
                <time :datetime="new Date(job.startedAtMs).toISOString()">{{ formatTime(job.startedAtMs) }}</time>
                <small v-if="job.finishedAtMs">
                  结束 {{ formatTime(job.finishedAtMs) }}
                </small>
              </td>
              <td data-label="错误">
                <AppPopover
                  v-if="job.errorMessage"
                  label="完整错误信息"
                  side="bottom"
                  align="end"
                  content-class="sync-error-popover"
                >
                  <template #trigger>
                    <button
                      type="button"
                      class="error-message"
                      :title="job.errorMessage"
                    >
                      <span class="error-message__text">{{ job.errorMessage }}</span>
                      <svg class="error-message__icon" viewBox="0 0 16 16" aria-hidden="true">
                        <path d="M6 3.5 10.5 8 6 12.5" />
                      </svg>
                    </button>
                  </template>
                  <div class="error-detail">
                    <span class="error-detail__heading">完整错误信息</span>
                    <p class="error-detail__body">{{ job.errorMessage }}</p>
                  </div>
                </AppPopover>
                <span v-else>—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
</template>

<style scoped>
.catalog-sync {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 18px;
  min-width: 0;
}

.catalog-sync :deep(.admin-page-header) {
  align-items: center;
  gap: 10px 18px;
}

.catalog-sync :deep(.admin-page-header__copy) {
  display: flex;
  align-items: baseline;
  flex: 1 1 auto;
  flex-wrap: wrap;
  gap: 6px 16px;
  min-width: 0;
}

.catalog-sync :deep(.admin-page-header h1) {
  font-size: 24px;
  letter-spacing: -.025em;
  line-height: 1.25;
}

.catalog-sync :deep(.admin-page-header__actions) {
  width: auto;
  margin-left: auto;
}

.page-lead {
  margin: 0;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.5;
}

.sync-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  width: 100%;
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--divider);
  border-radius: 14px;
  background: var(--surface);
  box-shadow: var(--shadow-soft);
}

.sync-topline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
  min-width: 0;
}

.sync-tabs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 12px;
  min-width: 0;
}

.topline-divider {
  flex: none;
  width: 1px;
  height: 20px;
  background: var(--divider);
}

.execution-summary {
  min-width: 0;
  margin: 0 0 0 auto;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.5;
  text-align: right;
  overflow-wrap: anywhere;
}

.source-badge {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 7px;
  min-height: 30px;
  padding: 0 12px;
  border: 1px solid var(--divider);
  border-radius: 999px;
  background: var(--input-bg);
  color: var(--text);
  font-size: 12.5px;
  font-weight: 650;
  letter-spacing: .02em;
}

.source-badge i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ink);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ink) 16%, transparent);
}

.section-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  min-height: 36px;
}

.section-heading h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
  line-height: 1.4;
  letter-spacing: -.02em;
}

.jobs-title {
  display: flex;
  align-items: center;
  gap: 10px;
}

.task-count {
  display: inline-grid;
  place-items: center;
  min-width: 24px;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--divider);
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 650;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.job-tools {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-left: auto;
}

.refresh-button.app-button {
  flex: 0 0 auto;
  align-items: center;
  gap: 7px;
  min-height: 34px;
  padding: 0 13px;
  border-radius: 9px;
  font-size: 12.5px;
}

.refresh-button svg {
  width: 14px;
  height: 14px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.sync-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 8px;
  min-width: 0;
}

.sync-controls > .labeled-control {
  flex: 1 1 140px;
}

.sync-controls .sort-control {
  flex: 1.15 1 134px;
  min-width: 130px;
}

.sync-controls .region-control {
  flex: .95 1 130px;
  min-width: 130px;
}

.sync-controls .genre-control {
  flex: .95 1 118px;
  min-width: 117px;
}

.sync-controls .year-range {
  flex: 1.25 1 148px;
  min-width: 144px;
}

.sync-controls.is-search .search-box {
  flex: 1 1 280px;
  min-width: 220px;
}

.sync-actions {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 8px;
  margin-left: auto;
}

.labeled-control {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 36px;
  min-width: 0;
  padding: 0 8px 0 10px;
  border: 1px solid var(--divider);
  border-radius: 9px;
  background: var(--input-bg);
}

.labeled-control:focus-within {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 42%, transparent);
  outline-offset: 1px;
}

.labeled-control:has(input[aria-invalid='true']) {
  border-color: var(--error);
}

.control-prefix {
  flex: 0 0 auto;
  color: var(--text-muted);
  font-size: 12.5px;
  white-space: nowrap;
}

.labeled-control :deep(.select-control) {
  flex: 1 1 auto;
  width: 100%;
  height: 34px;
  min-width: 0;
  min-height: 0;
  gap: 5px;
  padding: 0 2px 0 4px;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  font-size: 13px;
  outline: none;
  white-space: nowrap;
}

.labeled-control :deep(.select-control > span) {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.labeled-control :deep(.select-control:focus-visible) {
  outline: none;
  background: transparent;
}

.search-box {
  min-width: 0;
}

.search-box input {
  width: 100%;
  min-width: 0;
  height: 32px;
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  outline: none;
}

.search-box input::placeholder {
  color: var(--text-muted);
  opacity: .76;
}

.year-range {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 4px;
  height: 36px;
  min-width: 0;
  padding: 0 8px 0 10px;
  border: 1px solid var(--divider);
  border-radius: 9px;
  background: var(--input-bg);
}

.year-range:focus-within {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 42%, transparent);
  outline-offset: 1px;
}

.year-range.is-invalid {
  border-color: var(--error);
}

.year-range label {
  min-width: 0;
}

.year-range input {
  width: 100%;
  height: 32px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  text-align: center;
}

.year-range input::placeholder {
  color: var(--text-muted);
  opacity: .84;
}

.year-range input:focus-visible,
.stepper-value input:focus-visible {
  outline: none;
}

.year-range > span:not(.control-prefix) {
  color: var(--text-muted);
  font-size: 12.5px;
}

.page-stepper {
  display: grid;
  grid-template-columns: 31px minmax(0, 1fr) 31px;
  align-items: center;
  width: 102px;
  height: 36px;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--divider);
  border-radius: 9px;
  background: var(--input-bg);
}

.page-stepper:focus-within {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 42%, transparent);
  outline-offset: 1px;
}

.page-stepper.is-invalid {
  border-color: var(--error);
}

.stepper-button {
  display: grid;
  place-items: center;
  height: 32px;
  color: var(--text-muted);
  font-size: 16px;
  line-height: 1;
}

.stepper-button:disabled {
  opacity: .32;
  cursor: default;
}

@media (hover: hover) {
  .stepper-button:enabled:hover {
    background: var(--selection);
    color: var(--text);
  }
}

.stepper-value {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  color: var(--text-muted);
  font-size: 13px;
  white-space: nowrap;
}

.stepper-value input {
  width: 3ch;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  font-weight: 650;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.form-errors {
  display: grid;
  gap: 3px;
}

.form-errors p {
  margin: 0;
  color: var(--error);
  font-size: 12px;
  line-height: 1.45;
}

.sync-panel .submit-button.app-button[data-variant='primary'] {
  --face: linear-gradient(180deg, light-dark(#26384f, #f7f8fa), light-dark(#142332, #e2e6ea));
  --bottom: light-dark(#142332, #e2e6ea);
  --edge: light-dark(#142332, #fff);
  --label: light-dark(#fff, #121416);
  --button-highlight: light-dark(#ffffff66, #ffffffd9);
  flex: 0 0 auto;
  gap: 7px;
  min-height: 36px;
  padding: 0 13px;
  border-radius: 9px;
  font-size: 13px;
}

.submit-arrow {
  width: 14px;
  height: 14px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.feedback {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 13px;
}

.feedback.is-success {
  color: var(--link);
}

.feedback.is-error {
  color: var(--error);
}

.mode-hint {
  margin: -2px 0 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.results-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  width: 100%;
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--divider);
  border-radius: 14px;
  background: var(--surface);
  box-shadow: var(--shadow-soft);
}

.results-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 14px;
  min-width: 0;
}

.results-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  min-width: 0;
}

.results-heading h2 {
  margin: 0;
  color: var(--text);
  font-size: 18px;
  font-weight: 700;
  line-height: 1.4;
  letter-spacing: -.02em;
}

.results-query {
  min-width: 0;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.selection-bar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 7px 10px;
  min-width: 0;
  margin-left: auto;
}

.selection-count {
  display: inline-flex;
  align-items: center;
  min-height: 25px;
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--selection);
  color: var(--link);
  font-size: 12px;
  font-weight: 680;
  line-height: 1.3;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.selection-note {
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.45;
}

.selection-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  margin-left: auto;
}

.selection-actions .selection-button.app-button {
  min-height: 34px;
  padding: 0 11px;
  border-radius: 9px;
  font-size: 12.5px;
}

.import-button.app-button[data-variant='primary'] {
  --face: linear-gradient(180deg, light-dark(#26384f, #f7f8fa), light-dark(#142332, #e2e6ea));
  --bottom: light-dark(#142332, #e2e6ea);
  --edge: light-dark(#142332, #fff);
  --label: light-dark(#fff, #121416);
  --button-highlight: light-dark(#ffffff66, #ffffffd9);
  flex: 0 0 auto;
  gap: 7px;
  min-height: 36px;
  padding: 0 13px;
  border-radius: 9px;
  font-size: 13px;
}

.import-icon {
  flex: none;
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.import-feedback {
  display: grid;
  gap: 8px;
  min-width: 0;
}

.import-success {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--green) 26%, var(--divider));
  border-radius: 10px;
  background: color-mix(in srgb, var(--green-bg) 62%, transparent);
  color: var(--green);
  font-size: 12.5px;
  font-weight: 620;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.import-success svg {
  flex: none;
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.import-failures {
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--error) 28%, var(--divider));
  border-radius: 10px;
  background: color-mix(in srgb, var(--error) 7%, var(--surface));
  color: var(--error);
  font-size: 12px;
  line-height: 1.55;
}

.import-failures > p {
  margin: 0;
  font-weight: 620;
}

.import-failures ul {
  display: grid;
  gap: 3px;
  max-height: 128px;
  margin: 6px 0 0;
  padding: 0 4px 0 16px;
  overflow: auto;
  overscroll-behavior: contain;
  list-style: disc;
}

.import-failures li {
  overflow-wrap: anywhere;
}

.import-failures li strong {
  font-weight: 680;
}

.import-failures li span {
  margin-left: 6px;
  opacity: .92;
}

.results-error {
  margin: -4px 0 0;
  padding: 8px 11px;
  border: 1px solid color-mix(in srgb, var(--error) 28%, var(--divider));
  border-radius: 9px;
  background: color-mix(in srgb, var(--error) 7%, var(--surface));
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.results-content {
  display: grid;
  gap: 12px;
  min-width: 0;
}

.candidate-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: 12px;
  align-items: stretch;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.candidate-item {
  display: flex;
  min-width: 0;
}

.candidate-card {
  position: relative;
  display: grid;
  grid-template-columns: clamp(84px, 24%, 108px) minmax(0, 1fr);
  align-items: start;
  gap: 12px;
  width: 100%;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--divider);
  border-radius: 13px;
  background: var(--surface);
  box-shadow: 0 1px 2px light-dark(rgb(29 46 68 / .05), rgb(0 0 0 / .16));
  cursor: pointer;
  transition:
    transform 200ms var(--ease),
    border-color 180ms ease,
    background-color 180ms ease,
    box-shadow 200ms var(--ease);
}

.candidate-card.is-selected {
  border-color: var(--link);
  background: color-mix(in srgb, var(--selection) 42%, var(--surface));
  box-shadow: 0 0 0 1px var(--link), 0 6px 16px -10px light-dark(rgb(34 92 156 / .55), rgb(0 0 0 / .6));
}

.candidate-card.is-locked {
  cursor: default;
}

.candidate-card:has(.candidate-check:focus-visible) {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}

.candidate-check {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

.candidate-visual {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  border-radius: 10px;
  background: linear-gradient(155deg, color-mix(in srgb, var(--link) 54%, #111722), #111722);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / .07);
}

.candidate-visual img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: var(--input-bg);
  transition: transform 260ms var(--ease);
}

.candidate-fallback {
  color: rgb(243 247 255 / .94);
  font-size: 24px;
  font-weight: 720;
  line-height: 1;
  text-shadow: 0 2px 8px rgb(0 0 0 / .28);
}

.candidate-select-mark {
  position: absolute;
  top: 7px;
  left: 7px;
  display: grid;
  place-items: center;
  width: 23px;
  height: 23px;
  border: 1.5px solid rgb(255 255 255 / .86);
  border-radius: 7px;
  background: rgb(12 18 28 / .48);
  color: transparent;
  box-shadow: 0 2px 6px rgb(0 0 0 / .28);
  backdrop-filter: blur(5px);
  transition:
    transform 160ms var(--ease),
    background-color 160ms ease,
    border-color 160ms ease,
    color 160ms ease;
}

.candidate-select-mark svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.candidate-card.is-selected .candidate-select-mark {
  border-color: rgb(255 255 255 / .92);
  background: linear-gradient(180deg, #52a8ff, #1e7bff 36%, #0e5ce6);
  color: #fff;
  box-shadow: inset 0 1px 0 rgb(255 255 255 / .42), 0 2px 6px rgb(0 0 0 / .32);
  transform: scale(1.04);
}

.candidate-rating {
  position: absolute;
  bottom: 7px;
  left: 7px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px 6px;
  border-radius: 6px;
  background: rgb(12 18 28 / .7);
  color: #ffda8f;
  font-size: 10.5px;
  font-weight: 690;
  line-height: 1.45;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  backdrop-filter: blur(5px);
}

.candidate-rating span {
  font-size: 9px;
}

.candidate-copy {
  display: grid;
  align-content: start;
  gap: 4px;
  min-width: 0;
}

.candidate-title {
  display: -webkit-box;
  overflow: hidden;
  color: var(--text);
  font-size: 14px;
  font-weight: 680;
  line-height: 1.38;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}

.candidate-original {
  overflow: hidden;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.candidate-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 3px 6px;
  min-height: 19px;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.45;
  font-variant-numeric: tabular-nums;
}

.candidate-imported {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 19px;
  padding: 1px 7px;
  border-radius: 6px;
  background: var(--teal-bg);
  color: var(--teal);
  font-size: 10.5px;
  font-weight: 680;
  line-height: 1.35;
  white-space: nowrap;
}

.candidate-imported::before {
  content: '';
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
}

.meta-fact {
  white-space: nowrap;
}

.meta-fact + .meta-fact::before {
  content: '·';
  margin-right: 5px;
  opacity: .55;
}

.candidate-genres {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.genre-chip {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--surface-2);
  color: var(--text-soft);
  font-size: 10.5px;
  font-weight: 560;
  line-height: 1.5;
  white-space: nowrap;
}

.genre-more {
  padding: 0 2px;
  color: var(--text-muted);
  font-size: 10.5px;
  line-height: 1.5;
}

.candidate-overview {
  display: -webkit-box;
  margin-top: 1px;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
}

.candidate-overview.is-placeholder {
  opacity: .64;
}

.results-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding-top: 12px;
  border-top: 1px solid color-mix(in srgb, var(--divider) 68%, transparent);
}

.page-status {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}

.page-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.page-actions .page-button.app-button {
  align-items: center;
  gap: 5px;
  min-height: 34px;
  padding: 0 12px;
  border-radius: 9px;
  font-size: 12.5px;
}

.page-button svg {
  flex: none;
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (hover: hover) {
  .candidate-card:not(.is-locked):hover {
    transform: translateY(-1.5px);
    box-shadow: 0 8px 20px -12px light-dark(rgb(29 46 68 / .42), rgb(0 0 0 / .72));
  }

  .candidate-card.is-selected:not(.is-locked):hover {
    box-shadow: 0 0 0 1px var(--link), 0 8px 20px -12px light-dark(rgb(34 92 156 / .55), rgb(0 0 0 / .68));
  }

  .candidate-card:not(.is-selected):not(.is-locked):hover {
    border-color: color-mix(in srgb, var(--link) 44%, var(--divider));
  }

  .candidate-card:not(.is-locked):hover .candidate-visual img {
    transform: scale(1.025);
  }
}

.jobs-section {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  min-width: 0;
}

.table-wrap {
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  border: 1px solid var(--divider);
  border-radius: 14px;
  background: var(--surface);
  box-shadow: var(--shadow-soft);
}

.job-table {
  width: 100%;
  min-width: 740px;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 13px;
}

.job-table th {
  padding: 13px 16px;
  border-bottom: 1px solid var(--divider);
  background: color-mix(in srgb, var(--surface-2) 56%, transparent);
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 650;
  text-align: left;
  white-space: nowrap;
}

.job-table th:first-child,
.job-table td:first-child {
  padding-left: 18px;
}

.job-table th:last-child,
.job-table td:last-child {
  padding-right: 18px;
}

.job-table td {
  padding: 16px;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 72%, transparent);
  line-height: 1.5;
  text-align: left;
  vertical-align: top;
}

.job-table tbody tr:last-child td {
  border-bottom: 0;
}

.job-table th:nth-child(1) {
  width: 20%;
}

.job-table th:nth-child(2) {
  width: 10%;
}

.job-table th:nth-child(3) {
  width: 15%;
}

.job-table th:nth-child(4) {
  width: 18%;
}

.job-table th:nth-child(5) {
  width: 20%;
}

.job-table th:nth-child(6) {
  width: 17%;
}

.job-table td > small {
  display: block;
  margin-top: 4px;
  color: var(--text-muted);
  font-size: 11.5px;
}

.job-condition {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 8px;
  min-width: 0;
}

.job-condition strong {
  font-size: 13.5px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.job-mode {
  width: fit-content;
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--selection);
  color: var(--link);
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
}

.job-progress {
  display: grid;
  gap: 6px;
  width: 108px;
  max-width: 100%;
  margin-top: 7px;
}

.progress-track {
  height: 4px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--selection);
}

.progress-track span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--link);
  transition: width 180ms var(--ease);
}

.result-label {
  display: inline-block;
  overflow-wrap: anywhere;
}

.error-message {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  padding: 5px 7px;
  border: 1px solid color-mix(in srgb, var(--error) 26%, var(--divider));
  border-radius: 8px;
  background: color-mix(in srgb, var(--error) 7%, var(--surface));
  color: var(--error);
  font-size: 12px;
  line-height: 1.5;
  text-align: left;
  transition: background-color 160ms ease, border-color 160ms ease;
}

.error-message__text {
  display: -webkit-box;
  min-width: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}

.error-message__icon {
  flex: none;
  width: 13px;
  height: 13px;
  margin-top: 3px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: .62;
  transition: transform 180ms var(--ease), opacity 160ms ease;
}

.error-message:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--link) 52%, transparent);
  outline-offset: 2px;
}

@media (hover: hover) {
  .error-message:hover {
    border-color: color-mix(in srgb, var(--error) 42%, var(--divider));
    background: color-mix(in srgb, var(--error) 12%, var(--surface));
  }

  .error-message:hover .error-message__icon {
    opacity: .92;
    transform: translateX(1.5px);
  }
}

:global(.app-popover.sync-error-popover) {
  max-width: min(380px, calc(100vw - 24px));
}

.error-detail {
  display: grid;
  gap: 8px;
  width: min(340px, calc(100vw - 52px));
  min-width: 0;
}

.error-detail__heading {
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 650;
  letter-spacing: .02em;
}

.error-detail__body {
  max-height: min(38dvh, 240px);
  margin: 0;
  padding: 9px 10px;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid color-mix(in srgb, var(--error) 24%, var(--divider));
  border-radius: 9px;
  background: color-mix(in srgb, var(--error) 6%, var(--surface-2));
  color: var(--error);
  font: 11.5px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
  user-select: text;
}

time {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 760px) {
  .table-wrap {
    overflow: visible;
  }

  .job-table {
    display: block;
    min-width: 0;
    table-layout: auto;
  }

  .job-table thead {
    display: none;
  }

  .job-table tbody,
  .job-table tr,
  .job-table td {
    display: block;
    width: 100%;
  }

  .job-table tr {
    padding: 14px 16px;
    border-bottom: 1px solid var(--divider);
  }

  .job-table tr:last-child {
    border-bottom: 0;
  }

  .job-table td {
    display: grid;
    grid-template-columns: 82px minmax(0, 1fr);
    gap: 4px 12px;
    padding: 5px 0;
    border: 0;
  }

  .job-table td:first-child,
  .job-table td:last-child {
    padding-left: 0;
    padding-right: 0;
  }

  .job-table td::before {
    content: attr(data-label);
    grid-column: 1;
    grid-row: 1;
    color: var(--text-muted);
    font-size: 12px;
    font-weight: 600;
  }

  .job-table td > * {
    grid-column: 2;
    min-width: 0;
  }

  .job-progress,
  .error-message {
    width: 100%;
    max-width: none;
  }
}

@media (max-width: 640px) {
  .sync-controls,
  .sync-controls.is-search {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: center;
    gap: 10px;
  }

  .sync-controls > .labeled-control,
  .sync-controls .year-range {
    width: 100%;
    min-width: 0;
  }

  .sync-controls.is-search .search-box {
    grid-column: 1 / -1;
  }

  .sync-controls .sync-actions {
    grid-column: 1 / -1;
    width: 100%;
    margin-left: 0;
    justify-content: space-between;
  }

  .sync-actions .page-stepper {
    flex: 1 1 auto;
    width: auto;
    max-width: 190px;
  }

  .sync-controls.is-search .sync-actions .submit-button {
    flex: 1 1 auto;
  }
}

@media (max-width: 520px) {
  .catalog-sync :deep(.admin-page-header) {
    align-items: flex-start;
  }

  .sync-topline {
    align-items: flex-start;
    flex-wrap: wrap;
  }

  .sync-tabs {
    flex-basis: 100%;
    gap: 8px 10px;
  }

  .topline-divider {
    display: none;
  }

  .execution-summary {
    flex-basis: 100%;
    margin-left: 0;
    text-align: left;
  }

  .section-heading {
    align-items: flex-start;
  }

  .job-tools {
    width: 100%;
    justify-content: space-between;
  }

  .results-head {
    align-items: flex-start;
  }

  .selection-bar {
    width: 100%;
    justify-content: flex-start;
    margin-left: 0;
  }

  .selection-actions {
    margin-left: 0;
  }
}

@media (max-width: 380px) {
  .job-table td {
    grid-template-columns: 72px minmax(0, 1fr);
  }

  .candidate-card {
    grid-template-columns: 82px minmax(0, 1fr);
    gap: 10px;
    padding: 9px;
  }

  .selection-actions {
    width: 100%;
  }

  .selection-actions .import-button {
    flex: 1 1 100%;
  }
}

@media (pointer: coarse) {
  .labeled-control,
  .year-range,
  .page-stepper {
    height: 42px;
  }

  .labeled-control :deep(.select-control) {
    height: 40px;
  }

  .year-range input,
  .search-box input {
    height: 38px;
  }

  .stepper-button {
    height: 38px;
  }

  .sync-panel .submit-button.app-button[data-variant='primary'] {
    min-height: 42px;
  }

  .refresh-button.app-button {
    min-height: 38px;
  }

  .selection-actions .selection-button.app-button,
  .page-actions .page-button.app-button,
  .import-button.app-button[data-variant='primary'] {
    min-height: 44px;
  }

  .candidate-select-mark {
    width: 28px;
    height: 28px;
  }

  .error-message {
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .progress-track span,
  .error-message,
  .error-message__icon,
  .candidate-card,
  .candidate-visual img,
  .candidate-select-mark {
    transition: none;
  }

  .candidate-card:not(.is-locked):hover {
    transform: none;
  }

  .candidate-card:not(.is-locked):hover .candidate-visual img {
    transform: none;
  }
}
</style>
