<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import SlidingSegmented from '../components/ui/SlidingSegmented.vue'
import { listWorks, type CatalogFacets, type CatalogWork, type FacetOption } from '../features/discover/api'

type FilterKey = 'q' | 'genre' | 'region' | 'year' | 'status'
type QueryKey = FilterKey | 'type' | 'sort' | 'page'
type QueryPatch = Partial<Record<QueryKey, string | undefined>>

interface ActiveFilter {
  key: FilterKey
  label: string
  display: string
}

const route = useRoute()
const router = useRouter()

const typeOptions = [
  { value: 'all', label: '全部' },
  { value: 'movie', label: '电影' },
  { value: 'tv', label: '剧集' },
  { value: 'anime', label: '动漫' },
]
const sortOptions = [
  { value: 'popularity', label: '综合热度' },
  { value: 'rating', label: '最高评分' },
  { value: 'release_year', label: '最新年份' },
  { value: 'updated_at', label: '最近更新' },
  { value: 'title', label: '片名 A-Z' },
]
const typeValues = typeOptions.map(option => option.value)
const sortValues = sortOptions.map(option => option.value)
const regionValues = ['日本', '美国', '中国大陆', '韩国', '英国']
const statusValues = ['airing', 'ended', 'upcoming']
const yearValues = ['2026', '2025', '2024', '2023', '2022', '2021', '2020', '2010年代', '更早']

const items = ref<CatalogWork[]>([])
const facets = ref<CatalogFacets>(emptyFacets())
const more = ref(false)
const isLoading = ref(true)
const error = ref('')
const retryCount = ref(0)
const resolvedKey = ref('')
const keyword = ref('')
const resultsToolbar = ref<HTMLElement | null>(null)

const type = computed(() => allowedText(route.query.type, typeValues, 'all'))
const keywordQuery = computed(() => text(route.query.q).trim())
const genre = computed(() => text(route.query.genre).trim())
const region = computed(() => allowedText(route.query.region, regionValues, ''))
const status = computed(() => allowedText(route.query.status, statusValues, ''))
const sort = computed(() => allowedText(route.query.sort, sortValues, 'popularity'))
const year = computed(() => allowedText(route.query.year, yearValues, ''))
const page = computed(() => positivePage(route.query.page))

const typeName = computed(() => typeOptions.find(option => option.value === type.value)?.label ?? '')
const contextCountLabel = computed(() => {
  if (isLoading.value) return facets.value.total ? '正在更新…' : '正在读取…'
  if (!items.value.length) return '片库暂无作品'
  return type.value === 'all' ? `共 ${facets.value.total} 部作品` : `共 ${facets.value.total} 部${typeName.value}`
})
const facetGenres = computed(() => withSelected(facets.value.genres, genre.value))
const facetRegions = computed(() => withSelected(facets.value.regions, region.value))
const facetYears = computed(() => withSelected(facets.value.years, year.value))
const facetStatuses = computed(() => withSelected(facets.value.statuses, status.value))

const activeFilters = computed<ActiveFilter[]>(() => {
  const result: ActiveFilter[] = []
  if (keywordQuery.value) result.push({ key: 'q', label: '搜索', display: `“${keywordQuery.value}”` })
  if (genre.value) result.push({ key: 'genre', label: '题材', display: genre.value })
  if (region.value) result.push({ key: 'region', label: '地区', display: region.value })
  if (year.value) result.push({ key: 'year', label: '年份', display: year.value })
  if (status.value) result.push({ key: 'status', label: '状态', display: statusLabel(status.value) })
  return result
})

function emptyFacets(): CatalogFacets {
  return { genres: [], regions: [], years: [], statuses: [], total: 0 }
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function allowedText(value: unknown, allowed: string[], fallback: string) {
  const result = text(value)
  return allowed.includes(result) ? result : fallback
}

function positivePage(value: unknown) {
  const parsed = typeof value === 'string' ? Number(value) : 0
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 100000 ? parsed : 1
}

function withSelected(options: FacetOption[], selected: string) {
  if (!selected || options.some(option => option.value === selected)) return options
  return [...options, { value: selected, count: 0 }]
}

function statusLabel(value: string) {
  return value === 'airing' ? '连载中' : value === 'ended' ? '已完结' : value === 'upcoming' ? '即将播出' : value
}

function genreList(value: string) {
  return [...new Set(value.split(/\s+/).filter(Boolean))]
}

function workMeta(work: CatalogWork) {
  return [work.release_year || '—', work.region, genreList(work.genre_names)[0]].filter(Boolean).join(' · ')
}

function posterGenres(work: CatalogWork) {
  return genreList(work.genre_names).slice(0, 2).join(' · ')
}

function yearRange(value: string) {
  if (value === '2010年代') return { yearFrom: 2010, yearTo: 2019 }
  if (value === '更早') return { yearFrom: 1800, yearTo: 2009 }
  const parsedYear = Number(value)
  return Number.isInteger(parsedYear) && parsedYear > 0
    ? { yearFrom: parsedYear, yearTo: parsedYear }
    : { yearFrom: undefined, yearTo: undefined }
}

async function browse(change: QueryPatch) {
  const next: Record<string, string | undefined> = {
    type: type.value === 'all' ? undefined : type.value,
    q: keywordQuery.value || undefined,
    genre: genre.value || undefined,
    region: region.value || undefined,
    status: status.value || undefined,
    sort: sort.value === 'popularity' ? undefined : sort.value,
    year: year.value || undefined,
    page: page.value > 1 ? String(page.value) : undefined,
    ...change,
  }
  if (next.type === 'all') next.type = undefined
  if (next.sort === 'popularity') next.sort = undefined
  if (next.page === '1') next.page = undefined
  const query: Record<string, string> = {}
  for (const [key, value] of Object.entries(next)) {
    if (typeof value === 'string' && value) query[key] = value
  }
  await router.push({ name: 'library', query })
}

function selectType(value: string) {
  if (value === type.value) return
  void browse({
    type: value === 'all' ? undefined : value,
    genre: undefined,
    region: undefined,
    year: undefined,
    status: undefined,
    page: undefined,
  })
}

function selectSort(value: string) {
  if (value === sort.value) return
  void browse({ sort: value === 'popularity' ? undefined : value, page: undefined })
}

function submitSearch() {
  keyword.value = keyword.value.trim()
  void browse({ q: keyword.value || undefined, page: undefined })
}

function clearKeywordDraft() {
  keyword.value = ''
  if (route.query.q) void browse({ q: undefined, page: undefined })
}

function clearFilter(key: FilterKey) {
  if (key === 'q') keyword.value = ''
  const change: QueryPatch = { page: undefined }
  if (key === 'q') change.q = undefined
  if (key === 'genre') change.genre = undefined
  if (key === 'region') change.region = undefined
  if (key === 'year') change.year = undefined
  if (key === 'status') change.status = undefined
  void browse(change)
}

function resetFilters() {
  keyword.value = ''
  void browse({
    q: undefined,
    genre: undefined,
    region: undefined,
    year: undefined,
    status: undefined,
    page: undefined,
  })
}

async function goToPage(nextPage: number) {
  if (nextPage < 1 || nextPage > 100000 || isLoading.value) return
  await browse({ page: nextPage > 1 ? String(nextPage) : undefined })
  await nextTick()
  const reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  resultsToolbar.value?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' })
}

watch(() => route.query.q, value => {
  keyword.value = text(value)
}, { immediate: true })

watch([() => route.fullPath, retryCount], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  const requestKey = route.fullPath
  isLoading.value = true
  error.value = ''
  const range = yearRange(year.value)
  try {
    const result = await listWorks({
      type: type.value === 'all' ? undefined : type.value,
      keyword: keywordQuery.value,
      genre: genre.value,
      region: region.value,
      yearFrom: range.yearFrom,
      yearTo: range.yearTo,
      status: status.value,
      sort: sort.value,
      page: page.value,
    }, controller.signal)
    if (!controller.signal.aborted && requestKey === route.fullPath) {
      items.value = result.items
      more.value = result.more
      facets.value = result.facets
      resolvedKey.value = requestKey
    }
  } catch (cause) {
    if (!controller.signal.aborted && requestKey === route.fullPath) {
      items.value = []
      more.value = false
      error.value = cause instanceof Error && cause.message ? cause.message : '连接失败，请检查网络后重试'
    }
  } finally {
    if (!controller.signal.aborted && requestKey === route.fullPath) isLoading.value = false
  }
}, { immediate: true })
</script>

<template>
  <main class="catalog-index">
    <div class="catalog-frame">
      <h1 class="sr-only">同幕片库</h1>

      <section class="library-top" aria-label="片库浏览">
        <div class="type-switch">
          <SlidingSegmented
            :model-value="type"
            :options="typeOptions"
            label="作品类型"
            variant="plain"
            @update:model-value="selectType"
          />
        </div>

        <form class="search" role="search" @submit.prevent="submitSearch">
          <svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 5 5" />
          </svg>
          <input
            v-model="keyword"
            type="search"
            maxlength="256"
            enterkeyhint="search"
            placeholder="搜索片名、原名或题材"
            aria-label="搜索作品"
          />
          <AppButton
            v-if="keyword"
            variant="bare"
            class="search-clear"
            aria-label="清空搜索内容"
            title="清空搜索"
            @click="clearKeywordDraft"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <path d="m7 7 10 10M17 7 7 17" />
            </svg>
          </AppButton>
        </form>
      </section>

      <section v-if="isLoading && facets.total === 0" class="filters filters-skeleton" aria-hidden="true">
        <div v-for="row in 4" :key="row" class="filter-row">
          <span class="skeleton-label"></span>
          <div class="filter-options">
            <span v-for="chip in 5" :key="chip" class="skeleton-chip"></span>
          </div>
        </div>
      </section>

      <section v-else-if="facets.total > 0" class="filters" aria-label="筛选条件">
        <div v-if="facetGenres.length" class="filter-row">
          <span class="filter-label">题材</span>
          <div class="filter-options">
            <button type="button" class="filter-button" :aria-pressed="!genre" @click="browse({ genre: undefined, page: undefined })">全部</button>
            <button
              v-for="item in facetGenres"
              :key="item.value"
              type="button"
              class="filter-button"
              :aria-pressed="genre === item.value"
              @click="browse({ genre: item.value, page: undefined })"
            >
              {{ item.value }}
            </button>
          </div>
        </div>

        <div v-if="facetRegions.length" class="filter-row">
          <span class="filter-label">地区</span>
          <div class="filter-options">
            <button type="button" class="filter-button" :aria-pressed="!region" @click="browse({ region: undefined, page: undefined })">全部</button>
            <button
              v-for="item in facetRegions"
              :key="item.value"
              type="button"
              class="filter-button"
              :aria-pressed="region === item.value"
              @click="browse({ region: item.value, page: undefined })"
            >
              {{ item.value }}
            </button>
          </div>
        </div>

        <div v-if="facetYears.length" class="filter-row">
          <span class="filter-label">年份</span>
          <div class="filter-options">
            <button type="button" class="filter-button" :aria-pressed="!year" @click="browse({ year: undefined, page: undefined })">全部</button>
            <button
              v-for="item in facetYears"
              :key="item.value"
              type="button"
              class="filter-button"
              :aria-pressed="year === item.value"
              @click="browse({ year: item.value, page: undefined })"
            >
              {{ item.value }}
            </button>
          </div>
        </div>

        <div v-if="facetStatuses.length" class="filter-row">
          <span class="filter-label">状态</span>
          <div class="filter-options">
            <button type="button" class="filter-button" :aria-pressed="!status" @click="browse({ status: undefined, page: undefined })">全部</button>
            <button
              v-for="item in facetStatuses"
              :key="item.value"
              type="button"
              class="filter-button"
              :aria-pressed="status === item.value"
              @click="browse({ status: item.value, page: undefined })"
            >
              {{ statusLabel(item.value) }}
            </button>
          </div>
        </div>
      </section>

      <div ref="resultsToolbar" class="works-toolbar">
        <div class="results-context" aria-live="polite">
          <span v-if="error" class="result-total">读取失败</span>
          <template v-else-if="activeFilters.length">
            <span class="context-label">已筛选</span>
            <span class="active-terms">
              <button
                v-for="filter in activeFilters"
                :key="filter.key"
                type="button"
                class="active-term"
                :aria-label="`移除${filter.label}筛选：${filter.display}`"
                @click="clearFilter(filter.key)"
              >
                {{ filter.display }}
              </button>
            </span>
            <AppButton variant="bare" class="clear-link" @click="resetFilters">清除</AppButton>
          </template>
          <span v-else class="result-total">{{ contextCountLabel }}</span>
        </div>

        <div class="sort-bar">
          <div class="sort-scroll">
            <SlidingSegmented
              :model-value="sort"
              :options="sortOptions"
              label="排序方式"
              variant="plain"
              mode="toggle"
              @update:model-value="selectSort"
            />
          </div>
        </div>
      </div>

      <section class="results-stage" :aria-busy="isLoading">
        <div v-if="error" class="state-panel state-panel--error" role="alert">
          <span class="state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round">
              <path d="M12 8v5" />
              <circle cx="12" cy="16.5" r=".8" fill="currentColor" stroke="none" />
              <path d="M10.2 4.2 2.8 17a2 2 0 0 0 1.8 3h14.8a2 2 0 0 0 1.8-3L13.8 4.2a2 2 0 0 0-3.6 0Z" />
            </svg>
          </span>
          <p>暂时无法读取片库</p>
          <small>{{ error }}</small>
          <AppButton variant="bare" class="state-link" @click="retryCount++">重新加载</AppButton>
        </div>

        <template v-else-if="isLoading && !items.length">
          <p class="sr-only" role="status">正在读取片库…</p>
          <ul class="grid skeleton-grid" aria-hidden="true">
            <li v-for="index in 12" :key="index" class="skeleton-item">
              <span class="skeleton-poster"></span>
              <span class="skeleton-line skeleton-line--title"></span>
              <span class="skeleton-line skeleton-line--meta"></span>
            </li>
          </ul>
        </template>

        <div v-else-if="!items.length" class="state-panel" role="status">
          <span class="state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 4.5 4.5M8 10.5h5" />
            </svg>
          </span>
          <p>{{ activeFilters.length ? '没有找到匹配的作品' : '片库暂时还没有作品' }}</p>
          <AppButton v-if="activeFilters.length" variant="bare" class="state-link" @click="resetFilters">清除筛选</AppButton>
        </div>

        <template v-else>
          <p class="sr-only" role="status">{{ isLoading ? '正在更新片库结果…' : `已显示 ${items.length} 部作品` }}</p>
          <ul :key="resolvedKey" class="grid" :class="{ 'is-refreshing': isLoading }">
            <li v-for="work in items" :key="work.id">
              <RouterLink
                class="work-card"
                :to="{ name: 'catalog-work', params: { id: work.id } }"
                :aria-label="`查看《${work.title}》详情`"
              >
                <span class="poster">
                  <img
                    v-if="work.poster_url"
                    :src="work.poster_url"
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerpolicy="no-referrer"
                  />
                  <span v-else class="poster-fallback" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round">
                      <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
                      <path d="M8 5v14M16 5v14M3.5 9.5h4.5M3.5 14.5h4.5M16 9.5h4.5M16 14.5h4.5" />
                    </svg>
                  </span>
                  <span class="poster-shade" aria-hidden="true"></span>
                  <strong
                    v-if="work.rating"
                    class="rating"
                    :aria-label="`评分 ${work.rating.toFixed(1)}`"
                  >{{ work.rating.toFixed(1) }}</strong>
                  <span class="poster-reveal" aria-hidden="true">
                    <span v-if="posterGenres(work)" class="poster-genres">{{ posterGenres(work) }}</span>
                    <span class="poster-cta">
                      查看详情
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                        <path d="m9 6 6 6-6 6" />
                      </svg>
                    </span>
                  </span>
                </span>
                <span class="caption">
                  <b :title="work.title">{{ work.title }}</b>
                  <small>{{ workMeta(work) }}</small>
                </span>
              </RouterLink>
            </li>
          </ul>
        </template>
      </section>

      <nav v-if="!error && items.length && (page > 1 || more)" class="pagination" aria-label="片库分页">
        <AppButton variant="bare" class="page-link" :disabled="page <= 1 || isLoading" @click="goToPage(page - 1)">上一页</AppButton>
        <span class="page-indicator">第 <b>{{ page }}</b> 页</span>
        <AppButton variant="bare" class="page-link" :disabled="!more || isLoading || page >= 100000" @click="goToPage(page + 1)">下一页</AppButton>
      </nav>
    </div>
  </main>
</template>

<style scoped>
.catalog-index {
  --catalog-canvas: light-dark(#f8fafc, #090a0f);
  --catalog-divider: light-dark(#e1e7ef, rgba(255, 255, 255, .075));
  --catalog-elevated: light-dark(#eef3f9, #111217);
  --catalog-active-block: light-dark(#e5edf7, #24262f);
  --catalog-active-block-edge: light-dark(#c8d6e6, rgba(255, 255, 255, .1));
  --catalog-chip-hover: light-dark(#eef2f8, rgba(255, 255, 255, .055));
  --catalog-chip-active: light-dark(#e6effa, #142237);
  --catalog-chip-active-edge: light-dark(#b8d3ef, #284468);
  --catalog-chip-active-text: light-dark(#225c9c, #8fbfff);
  --catalog-shadow: light-dark(rgb(15 23 42 / .14), rgb(0 0 0 / .7));
  min-height: calc(100dvh - 65px);
  background: var(--catalog-canvas);
  color: var(--text);
}

.catalog-frame {
  width: 100%;
  max-width: 1440px;
  margin: 0 auto;
  padding: 0 clamp(16px, 3vw, 48px) 72px;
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

.library-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 24px;
  padding: 20px 0 16px;
  border-bottom: 1px solid var(--catalog-divider);
}

.type-switch,
.sort-scroll {
  --segment-active-bg: var(--catalog-active-block);
  --segment-active-shadow: inset 0 0 0 1px var(--catalog-active-block-edge);
}

.search {
  display: flex;
  align-items: center;
  flex: 1 1 260px;
  gap: 9px;
  width: 100%;
  max-width: 360px;
  min-width: 220px;
  height: 40px;
  padding: 0 8px 0 14px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: var(--catalog-elevated);
}

.search:focus-within {
  border-color: color-mix(in srgb, var(--link) 44%, transparent);
  background: var(--catalog-canvas);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 10%, transparent);
}

.search-icon {
  width: 16px;
  height: 16px;
  flex: none;
  color: var(--text-muted);
  opacity: .68;
}

.search input {
  min-width: 0;
  flex: 1;
  align-self: stretch;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 13px;
  line-height: 1.4;
}

.search input::placeholder {
  color: var(--text-muted);
  opacity: .9;
}

.search input::-webkit-search-cancel-button {
  display: none;
}

.search-clear {
  display: grid;
  flex: none;
  place-items: center;
  width: 28px;
  min-height: 28px;
  border-radius: 7px;
  color: var(--text-muted);
}

.search-clear svg {
  width: 13px;
  height: 13px;
}

.filters {
  padding: 10px 0 14px;
  border-bottom: 1px solid var(--catalog-divider);
}

.filter-row {
  display: grid;
  grid-template-columns: 46px minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  padding: 5px 0;
}

.filter-label {
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 500;
  letter-spacing: .04em;
  line-height: 1.4;
}

.filter-options {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 4px;
  min-width: 0;
}

.filter-button {
  position: relative;
  z-index: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 31px;
  padding: 0 12px;
  border-radius: 999px;
  color: var(--text-muted);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  isolation: isolate;
}

.filter-button::before {
  position: absolute;
  inset: 0;
  z-index: -1;
  content: '';
  border-radius: inherit;
  background: var(--chip-sweep, var(--catalog-chip-hover));
  box-shadow: var(--chip-edge, none);
  opacity: 0;
  transform: scaleX(0);
  transform-origin: left center;
}

.filter-button[aria-pressed="true"] {
  --chip-sweep: var(--catalog-chip-active);
  --chip-edge: inset 0 0 0 1px var(--catalog-chip-active-edge);
  color: var(--catalog-chip-active-text);
  font-weight: 600;
}

.filter-button:hover {
  color: var(--text);
}

.filter-button:hover::before,
.filter-button[aria-pressed="true"]::before {
  opacity: 1;
  transform: scaleX(1);
}

.filter-button[aria-pressed="true"]:hover {
  color: var(--catalog-chip-active-text);
}

.skeleton-label,
.skeleton-chip,
.skeleton-poster,
.skeleton-line {
  background-color: color-mix(in srgb, var(--selection) 70%, var(--catalog-canvas));
  background-image: linear-gradient(
    100deg,
    transparent 30%,
    color-mix(in srgb, var(--text) 7%, transparent) 50%,
    transparent 70%
  );
  background-repeat: no-repeat;
  background-size: 220% 100%;
}

.skeleton-label {
  width: 28px;
  height: 10px;
  border-radius: 999px;
}

.skeleton-chip {
  width: 54px;
  height: 27px;
  border-radius: 999px;
}

.skeleton-chip:nth-child(2n) {
  width: 68px;
}

.skeleton-chip:nth-child(3n) {
  width: 44px;
}

.works-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 24px;
  padding: 16px 0 22px;
  scroll-margin-top: 12px;
}

.results-context {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  min-width: 0;
  min-height: 34px;
  color: var(--text-muted);
  font-size: 12.5px;
}

.result-total {
  font-variant-numeric: tabular-nums;
}

.context-label {
  color: var(--text-muted);
  font-size: 11.5px;
  letter-spacing: .03em;
}

.active-terms {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0 2px;
  min-width: 0;
}

.active-term {
  padding: 3px 2px;
  color: var(--text);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.4;
}

.active-term + .active-term::before {
  margin-right: 6px;
  color: var(--text-muted);
  content: '·';
}

.active-term:hover {
  color: var(--link);
}

.clear-link {
  padding: 3px 0;
  color: var(--link);
  font-size: 12px;
  font-weight: 500;
}

.clear-link:hover:enabled {
  color: var(--text);
}

.sort-bar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 0;
  max-width: 100%;
}

.sort-scroll {
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
}

.sort-scroll :deep(.sliding-segments) {
  width: max-content;
}

.sort-scroll::-webkit-scrollbar {
  display: none;
}

.results-stage {
  position: relative;
  min-height: 240px;
}

.grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 34px 20px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.grid > li {
  min-width: 0;
}

.grid:not(.skeleton-grid) {
  animation: catalog-results-in 180ms var(--ease) both;
}

.grid.is-refreshing {
  opacity: .45;
  pointer-events: none;
}

.work-card {
  display: grid;
  gap: 9px;
  min-width: 0;
  color: var(--text);
  text-decoration: none;
  outline: none;
}

.poster {
  position: relative;
  display: grid;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  place-items: center;
  border-radius: 15px;
  background: color-mix(in srgb, var(--selection) 74%, var(--catalog-canvas));
  isolation: isolate;
}

.poster img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.poster-fallback {
  display: grid;
  place-items: center;
  color: var(--text-muted);
  opacity: .46;
}

.poster-fallback svg {
  width: 30px;
  height: 30px;
}

.poster-shade {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(5, 7, 11, .04) 34%, rgba(5, 7, 11, .88) 100%);
  opacity: 0;
}

.rating {
  position: absolute;
  z-index: 2;
  top: 9px;
  right: 10px;
  color: #fff;
  font-size: 11px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  letter-spacing: .02em;
  line-height: 1;
  text-shadow: 0 1px 2px rgba(0, 0, 0, .95), 0 0 8px rgba(0, 0, 0, .55);
}

.poster-reveal {
  position: absolute;
  z-index: 2;
  right: 11px;
  bottom: 11px;
  left: 11px;
  display: grid;
  gap: 6px;
  color: #fff;
  opacity: 0;
  pointer-events: none;
  transform: translateY(6px);
}

.poster-genres {
  overflow: hidden;
  color: rgba(255, 255, 255, .78);
  font-size: 10.5px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.poster-cta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  font-weight: 600;
}

.poster-cta svg {
  width: 13px;
  height: 13px;
}

.caption {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.caption b {
  display: -webkit-box;
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.42;
  letter-spacing: -.01em;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.caption small {
  overflow: hidden;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.work-card:focus-visible .poster {
  outline: 2px solid var(--link);
  outline-offset: 3px;
}

.work-card:focus-visible .caption b {
  color: var(--link);
}

.state-panel {
  display: grid;
  justify-items: center;
  gap: 9px;
  padding: clamp(56px, 8vw, 96px) 12px;
  text-align: center;
  animation: catalog-state-in 220ms var(--ease) both;
}

.state-icon {
  display: grid;
  place-items: center;
  color: var(--text-muted);
  opacity: .46;
}

.state-icon svg {
  width: 36px;
  height: 36px;
}

.state-panel--error .state-icon {
  color: var(--error);
  opacity: .65;
}

.state-panel p {
  margin: 0;
  color: var(--text);
  font-size: 13.5px;
  line-height: 1.6;
}

.state-panel small {
  margin-top: -3px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.state-link {
  display: inline-flex;
  align-items: center;
  min-height: 30px;
  margin-top: 2px;
  padding: 2px 0;
  border-bottom: 1px solid currentColor;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.5;
}

.state-link:hover:enabled {
  color: var(--text);
}

.skeleton-grid {
  animation: none;
}

.skeleton-item {
  display: grid;
  gap: 9px;
}

.skeleton-poster {
  aspect-ratio: 2 / 3;
  border-radius: 15px;
}

.skeleton-line {
  height: 9px;
  border-radius: 999px;
}

.skeleton-line--title {
  width: 78%;
  height: 10px;
}

.skeleton-line--meta {
  width: 48%;
  height: 8px;
}

.pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18px;
  margin-top: 40px;
  padding-top: 22px;
  border-top: 1px solid var(--catalog-divider);
}

.page-link {
  min-height: 32px;
  padding: 4px 6px;
  border-radius: 6px;
  color: var(--text-muted);
  font-size: 12.5px;
  font-weight: 500;
}

.page-link:hover:enabled {
  color: var(--text);
}

.page-link:disabled {
  opacity: .34;
}

.page-indicator {
  min-width: 60px;
  color: var(--text-muted);
  font-size: 12px;
  text-align: center;
}

.page-indicator b {
  color: var(--text);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

@keyframes catalog-results-in {
  from {
    opacity: 0;
    transform: translateY(5px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes catalog-state-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .search,
  .search-clear,
  .filter-button,
  .filter-button::before,
  .active-term,
  .clear-link,
  .work-card,
  .poster,
  .poster img,
  .poster-shade,
  .poster-reveal,
  .poster-cta svg,
  .caption b {
    transition:
      color 180ms ease,
      background-color 180ms ease,
      border-color 180ms ease,
      opacity 180ms ease,
      box-shadow 240ms var(--ease),
      transform 240ms var(--ease);
  }

  .filter-button::before {
    transition:
      transform 200ms var(--ease),
      opacity 160ms ease;
  }

  .skeleton-label,
  .skeleton-chip,
  .skeleton-poster,
  .skeleton-line {
    animation: catalog-shimmer 1.5s ease-in-out infinite;
  }

  @keyframes catalog-shimmer {
    from { background-position: 120% 0; }
    to { background-position: -120% 0; }
  }

  @media (hover: hover) {
    .search-clear:hover:enabled {
      background: var(--catalog-chip-hover);
      color: var(--text);
    }

    .work-card:hover {
      transform: translateY(-3px);
    }

    .work-card:hover .poster {
      box-shadow: 0 20px 36px -24px var(--catalog-shadow);
    }

    .work-card:hover .poster img {
      transform: scale(1.035);
    }

    .work-card:hover .poster-shade {
      opacity: 1;
    }

    .work-card:hover .poster-reveal {
      opacity: 1;
      transform: translateY(0);
    }

    .work-card:hover .poster-cta svg {
      transform: translateX(2px);
    }

    .work-card:hover .caption b {
      color: var(--link);
    }
  }

  .filter-button:active {
    transform: scale(.97);
  }
}

@media (max-width: 1200px) {
  .grid {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}

@media (max-width: 1000px) {
  .grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 30px 18px;
  }
}

@media (max-width: 760px) {
  .grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 24px 14px;
  }
}

@media (max-width: 640px) {
  .filter-row {
    grid-template-columns: 34px minmax(0, 1fr);
    gap: 6px;
    padding: 4px 0;
  }

  .filter-label {
    font-size: 11px;
    letter-spacing: .02em;
  }

  .filter-options {
    flex-wrap: nowrap;
    gap: 2px;
    margin: -2px;
    padding: 2px 2px 4px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scroll-snap-type: x proximity;
    scrollbar-width: none;
  }

  .filter-options::-webkit-scrollbar {
    display: none;
  }

  .filter-button {
    flex: none;
    scroll-snap-align: start;
  }

  .works-toolbar {
    align-items: flex-start;
    padding: 14px 0 18px;
  }

  .sort-bar {
    justify-content: flex-start;
    width: 100%;
  }

  .sort-scroll {
    width: 100%;
  }
}

@media (max-width: 560px) {
  .catalog-index {
    min-height: calc(100dvh - 96px);
  }

  .catalog-frame {
    padding: 0 16px 48px;
  }

  .library-top {
    gap: 12px;
    padding: 16px 0 14px;
  }

  .search {
    flex-basis: 100%;
    max-width: none;
    min-width: 0;
  }

  .search input {
    font-size: 16px;
  }

  .filters {
    padding: 8px 0 12px;
  }

  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 24px 12px;
  }

  .state-panel {
    padding: 56px 8px 64px;
  }

  .pagination {
    gap: 12px;
  }
}

@media (pointer: coarse) {
  .filter-button {
    min-height: 38px;
    padding-inline: 13px;
  }

  .search-clear {
    width: 38px;
    min-height: 38px;
  }

  .active-term,
  .clear-link,
  .page-link {
    min-height: 38px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .grid:not(.skeleton-grid),
  .state-panel,
  .skeleton-label,
  .skeleton-chip,
  .skeleton-poster,
  .skeleton-line {
    animation: none;
  }

  .grid:not(.skeleton-grid),
  .state-panel {
    opacity: 1;
    transform: none;
  }

  .skeleton-label,
  .skeleton-chip,
  .skeleton-poster,
  .skeleton-line {
    background-image: none;
  }
}
</style>
