<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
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
import { listWorks, type CatalogWork } from '../discover/api'
import { message } from '../media/api'

type PickerFilter = 'all' | 'movie' | 'tv' | 'anime'

interface FilterOption {
  value: string
  label: string
}

const props = defineProps<{
  open: boolean
  title: string
  workType: string
  remaining: number
  pickedIds: readonly string[]
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  add: [work: CatalogWork]
}>()

const typeLabels: Record<string, string> = {
  movie: '电影',
  tv: '剧集',
  anime: '动漫',
}

const filterOptions: readonly FilterOption[] = [
  { value: 'all', label: '全部' },
  { value: 'movie', label: '电影' },
  { value: 'tv', label: '剧集' },
  { value: 'anime', label: '动漫' },
]

const query = ref('')
const selectedFilter = ref<PickerFilter>('all')
const results = ref<CatalogWork[]>([])
const loading = ref(false)
const error = ref('')
const searchInput = ref<HTMLInputElement | null>(null)

let searchController: AbortController | undefined
let searchTimer: ReturnType<typeof setTimeout> | undefined

const availableFilters = computed<readonly FilterOption[]>(() => {
  if (!props.workType) return filterOptions
  return [{ value: props.workType, label: typeLabels[props.workType] ?? props.workType }]
})

const activeFilter = computed(() => props.workType || selectedFilter.value)
const pickerEmpty = computed(() => !loading.value && !error.value && results.value.length === 0)

function isPicked(work: CatalogWork) {
  return props.pickedIds.includes(work.id)
}

function canAdd(work: CatalogWork) {
  return !isPicked(work) && props.remaining > 0 && (!props.workType || work.type === props.workType)
}

function posterUrl(work: CatalogWork) {
  return work.poster_url || work.backdrop_url
}

function workInitial(work: CatalogWork) {
  return work.title.trim().slice(0, 1) || '幕'
}

function addLabel(work: CatalogWork) {
  if (isPicked(work)) return '已添加'
  if (props.remaining <= 0) return '已满'
  return '添加'
}

function onSearchEnter(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  void search()
}

async function search() {
  if (!props.open) return
  clearSearchTimer()
  searchController?.abort()
  const controller = new AbortController()
  searchController = controller
  loading.value = true
  error.value = ''
  try {
    const type = props.workType || (selectedFilter.value === 'all' ? undefined : selectedFilter.value)
    const data = await listWorks({
      keyword: query.value.trim() || undefined,
      type,
      page: 1,
    }, controller.signal)
    if (!controller.signal.aborted) {
      results.value = data.items.slice(0, 24)
    }
  } catch (cause) {
    if (!controller.signal.aborted) {
      error.value = message(cause)
      results.value = []
    }
  } finally {
    if (searchController === controller) {
      loading.value = false
      searchController = undefined
    }
  }
}

function clearSearchTimer() {
  if (searchTimer === undefined) return
  clearTimeout(searchTimer)
  searchTimer = undefined
}

function reset() {
  clearSearchTimer()
  searchController?.abort()
  searchController = undefined
  query.value = ''
  selectedFilter.value = 'all'
  results.value = []
  loading.value = false
  error.value = ''
}

function selectFilter(value: string) {
  if (props.workType || value === selectedFilter.value) return
  if (value !== 'all' && value !== 'movie' && value !== 'tv' && value !== 'anime') return
  selectedFilter.value = value
  void search()
}

function updateOpen(open: boolean) {
  emit('update:open', open)
}

function add(work: CatalogWork) {
  if (!canAdd(work)) return
  emit('add', work)
}

function focusSearch(event: Event) {
  event.preventDefault()
  void nextTick(() => searchInput.value?.focus())
}

watch(query, () => {
  if (!props.open) return
  clearSearchTimer()
  searchTimer = setTimeout(() => {
    searchTimer = undefined
    void search()
  }, 250)
})

watch(() => props.open, (open) => {
  if (open) {
    reset()
    void search()
    return
  }
  reset()
}, { immediate: true })

watch(() => props.workType, () => {
  if (props.open) void search()
})

onUnmounted(reset)
</script>

<template>
  <DialogRoot :open="open" @update:open="updateOpen">
    <DialogPortal>
      <DialogOverlay class="homepage-picker-overlay" />
      <DialogContent class="homepage-picker-drawer" @open-auto-focus="focusSearch">
        <header class="picker-head">
          <div class="picker-heading">
            <DialogTitle class="picker-title">{{ title }}</DialogTitle>
            <DialogDescription class="picker-description">搜索并添加作品到当前首页分区</DialogDescription>
            <span class="picker-remaining">还可添加 {{ Math.max(0, remaining) }} 部</span>
          </div>
          <DialogClose as-child>
            <button type="button" class="picker-close" aria-label="关闭选片">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </DialogClose>
        </header>

        <div class="picker-tools">
          <label class="picker-search">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4 4" />
            </svg>
            <input
              ref="searchInput"
              v-model="query"
              type="text"
              inputmode="search"
              enterkeyhint="search"
              maxlength="100"
              autocomplete="off"
              aria-label="搜索作品"
              placeholder="搜索标题、英文名或标签"
              @keydown.enter="onSearchEnter"
            />
          </label>

          <div class="picker-filters">
            <SlidingSegmented
              :model-value="activeFilter"
              :options="availableFilters"
              label="作品类型"
              variant="plain"
              layout="auto"
              mode="toggle"
              @update:model-value="selectFilter"
            />
          </div>
        </div>

        <div class="picker-body">
          <div v-if="loading" class="picker-state" role="status">正在搜索作品…</div>
          <div v-else-if="error" class="picker-state picker-state--error" role="alert">
            <span>{{ error }}</span>
            <AppButton variant="plain" @click="search">重试</AppButton>
          </div>
          <div v-else-if="pickerEmpty" class="picker-state" role="status">
            {{ query.trim() ? '没有找到匹配作品' : '暂无可添加作品' }}
          </div>
          <ul v-else class="picker-list">
            <li v-for="work in results" :key="work.id" class="picker-row">
              <div class="picker-poster">
                <img v-if="posterUrl(work)" :src="posterUrl(work)" alt="" loading="lazy" />
                <span v-else aria-hidden="true">{{ workInitial(work) }}</span>
              </div>
              <div class="picker-copy">
                <strong :title="work.title">{{ work.title }}</strong>
                <span class="picker-meta">
                  <span>{{ typeLabels[work.type] || work.type }} · {{ work.release_year || '年份未知' }}</span>
                  <span v-if="work.rating > 0" class="picker-rating">★ {{ work.rating.toFixed(1) }}</span>
                </span>
              </div>
              <AppButton
                variant="plain"
                class="picker-add"
                :disabled="!canAdd(work)"
                @click="add(work)"
              >{{ addLabel(work) }}</AppButton>
            </li>
          </ul>
        </div>

        <footer class="picker-foot">
          <span>共 {{ results.length }} 部可选项</span>
          <DialogClose as-child>
            <AppButton variant="plain" class="picker-done">完成</AppButton>
          </DialogClose>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.homepage-picker-overlay {
  position: fixed;
  z-index: 50;
  inset: 0;
  background: color-mix(in srgb, #070b11 68%, transparent);
  backdrop-filter: blur(4px);
}

.homepage-picker-drawer {
  position: fixed;
  z-index: 51;
  top: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  width: min(450px, 100vw);
  min-width: 0;
  border: 0;
  border-left: 1px solid var(--divider);
  background: var(--surface);
  color: var(--text);
  box-shadow: -24px 0 60px light-dark(rgb(15 23 42 / .22), rgb(0 0 0 / .55));
  outline: none;
}

.picker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex: none;
  padding: 20px 20px 14px;
}

.picker-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 9px;
  min-width: 0;
}

.picker-description {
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

.picker-title {
  margin: 0;
  color: var(--text);
  font-size: 18px;
  font-weight: 710;
  line-height: 1.35;
  letter-spacing: -.02em;
  overflow-wrap: anywhere;
}

.picker-remaining {
  display: inline-flex;
  align-items: center;
  min-height: 23px;
  padding: 2px 9px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--link) 17%, var(--surface));
  color: var(--link);
  font-size: 11px;
  font-weight: 650;
  line-height: 1.3;
  white-space: nowrap;
}

.picker-close {
  display: inline-grid;
  flex: none;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  color: var(--text-muted);
  transition: background-color 160ms ease, color 160ms ease;
}

.picker-close svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}

.picker-tools {
  display: grid;
  flex: none;
  gap: 11px;
  padding: 0 20px 12px;
}

.picker-search {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: var(--input-bg);
  transition: border-color 180ms ease, box-shadow 180ms ease;
}

.picker-search:focus-within {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 20%, transparent);
  outline-offset: 1px;
}

.picker-search svg {
  flex: none;
  width: 17px;
  height: 17px;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.7;
  stroke-linecap: round;
}

.picker-search input {
  min-width: 0;
  flex: 1;
  align-self: stretch;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
}

.picker-search input::placeholder {
  color: var(--text-muted);
}

.picker-filters {
  --segment-active-bg: var(--button-base);
  --segment-active-shadow: inset 0 1px 0 #ffffff47;
  --segment-active-text: var(--button-text);
  display: flex;
  align-items: center;
  max-width: 100%;
}

.picker-filters :deep(.sliding-segments) {
  gap: 7px;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
}

.picker-filters :deep(.sliding-segments .segment-button) {
  min-height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 620;
  line-height: 1;
  white-space: nowrap;
}

.picker-filters :deep(.sliding-segments .segment-thumb) {
  border-radius: 999px;
  background: var(--button-base);
  box-shadow: inset 0 1px 0 #ffffff47;
}

.picker-filters :deep(.sliding-segments .segment-button.is-selected) {
  color: var(--segment-active-text);
}

.picker-body {
  flex: 1;
  min-height: 0;
  padding: 4px 20px 8px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border-top: 1px solid color-mix(in srgb, var(--divider) 72%, transparent);
}

.picker-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.picker-row {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 10px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 64%, transparent);
}

.picker-row:last-child {
  border-bottom: 0;
}

.picker-poster {
  display: grid;
  place-items: center;
  width: 48px;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  border-radius: 8px;
  background: linear-gradient(150deg, color-mix(in srgb, var(--link) 62%, #111722), #111722);
  color: #f3f7ff;
  font-size: 16px;
  font-weight: 700;
}

.picker-poster img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: var(--input-bg);
}

.picker-copy {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.picker-copy strong {
  overflow: hidden;
  color: var(--text);
  font-size: 13px;
  font-weight: 650;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.picker-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 7px;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.4;
}

.picker-rating {
  display: inline-flex;
  align-items: center;
  min-height: 20px;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--warn-bg);
  color: var(--warn);
  font-size: 10.5px;
  font-weight: 670;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.picker-add {
  min-width: 64px;
  min-height: 32px;
  padding: 0 12px;
  border-radius: 9px;
  font-size: 12px;
}

.picker-state {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 10px;
  min-height: 220px;
  padding: 24px 12px;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.55;
  text-align: center;
}

.picker-state--error {
  color: var(--error);
}

.picker-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  gap: 12px;
  padding: 12px 20px;
  border-top: 1px solid var(--divider);
  background: var(--surface);
  color: var(--text-muted);
  font-size: 11.5px;
}

.picker-done {
  min-width: 66px;
  min-height: 34px;
  padding: 0 14px;
  border-radius: 10px;
  font-size: 12.5px;
}

@media (hover: hover) {
  .picker-close:hover {
    background: var(--selection);
    color: var(--text);
  }

  .picker-filters :deep(.sliding-segments .segment-button:not(.is-selected):hover) {
    background: var(--surface-3);
    color: var(--text);
  }
}

.picker-close:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: no-preference) {
  .homepage-picker-overlay[data-state="open"] {
    animation: picker-overlay-in 180ms ease;
  }

  .homepage-picker-drawer[data-state="open"] {
    animation: picker-drawer-in 260ms var(--ease);
  }

  @keyframes picker-overlay-in {
    from { opacity: 0; }
  }

  @keyframes picker-drawer-in {
    from { opacity: .55; transform: translateX(28px); }
  }
}

@media (max-width: 520px) {
  .homepage-picker-drawer {
    width: 100vw;
    border-left: 0;
  }

  .picker-head {
    padding: 16px 14px 12px;
  }

  .picker-title {
    font-size: 17px;
  }

  .picker-tools {
    padding: 0 14px 10px;
  }

  .picker-body {
    padding: 4px 14px 8px;
  }

  .picker-foot {
    padding: 10px 14px;
  }

  .picker-search input {
    font-size: 16px;
  }
}

@media (pointer: coarse) {
  .picker-close {
    width: 44px;
    height: 44px;
  }

  .picker-filter {
    min-height: 36px;
    padding-inline: 14px;
  }

  .picker-add,
  .picker-done {
    min-height: 40px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .picker-close,
  .picker-search,
  .picker-filter {
    transition: none;
  }
}
</style>
