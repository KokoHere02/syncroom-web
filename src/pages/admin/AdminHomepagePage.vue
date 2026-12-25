<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { loadHomepageConfig, saveHomepageConfig, type HomepageConfig } from '../../features/admin/homepage'
import { listWorks, type CatalogWork } from '../../features/discover/api'
import { message } from '../../features/media/api'
import '../../styles/admin-aux.css'

interface EditableSection {
  key: string
  title: string
  subtitle: string
  workType: string
  limit: number
  items: CatalogWork[]
}

type PickerTarget = { kind: 'hero' } | { kind: 'section'; key: string }

const HERO_LIMIT = 4
const typeLabels: Record<string, string> = {
  movie: '电影',
  tv: '剧集',
  anime: '动漫',
}

const loaded = ref<HomepageConfig | null>(null)
const heroes = ref<CatalogWork[]>([])
const sections = ref<EditableSection[]>([])
const revision = ref(0)
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const reloadKey = ref(0)

const pickerTarget = ref<PickerTarget | null>(null)
const pickerQuery = ref('')
const pickerResults = ref<CatalogWork[]>([])
const pickerLoading = ref(false)
const pickerError = ref('')
const pickerSectionElement = ref<HTMLElement | null>(null)
const pickerInput = ref<HTMLInputElement | null>(null)

let loadController: AbortController | undefined
let searchController: AbortController | undefined
let saveController: AbortController | undefined

const serialize = (nextHeroes: CatalogWork[], nextSections: EditableSection[]) => JSON.stringify({
  heroes: nextHeroes.map(work => work.id),
  sections: nextSections.map(section => ({
    key: section.key,
    title: section.title.trim(),
    subtitle: section.subtitle.trim(),
    items: section.items.map(work => work.id),
  })),
})

const dirty = computed(() => {
  if (!loaded.value) return false
  return serialize(heroes.value, sections.value) !== serialize(
    loaded.value.heroes,
    loaded.value.sections.map(section => ({ ...section, items: [...section.items] })),
  )
})

const pickerSection = computed(() => {
  const target = pickerTarget.value
  if (!target || target.kind !== 'section') return undefined
  return sections.value.find(section => section.key === target.key)
})

const pickerTitle = computed(() => pickerTarget.value?.kind === 'hero' ? '添加顶部轮播作品' : '添加分区置顶作品')
const pickerType = computed(() => pickerSection.value?.workType ?? '')
const pickerResultsEmpty = computed(() => !pickerLoading.value && !pickerError.value && pickerResults.value.length === 0)
const canSave = computed(() => loaded.value !== null && dirty.value && !busy.value && !loading.value &&
  heroes.value.length <= HERO_LIMIT &&
  sections.value.every(section => section.title.trim().length > 0 && section.title.trim().length <= 60 &&
    section.subtitle.trim().length <= 120 && section.items.length <= section.limit))

function applyConfig(data: HomepageConfig) {
  loaded.value = data
  revision.value = data.revision
  heroes.value = [...data.heroes]
  sections.value = data.sections.map(section => ({ ...section, items: [...section.items] }))
}

async function load() {
  loadController?.abort()
  const controller = new AbortController()
  loadController = controller
  loading.value = true
  error.value = ''
  try {
    const data = await loadHomepageConfig(controller.signal)
    if (!controller.signal.aborted) applyConfig(data)
  } catch (cause) {
    if (!controller.signal.aborted) error.value = message(cause)
  } finally {
    if (loadController === controller) {
      loading.value = false
      loadController = undefined
    }
  }
}

function targetItems(target: PickerTarget) {
  if (target.kind === 'hero') return heroes.value
  return sections.value.find(section => section.key === target.key)?.items ?? []
}

function targetLimit(target: PickerTarget) {
  if (target.kind === 'hero') return HERO_LIMIT
  return sections.value.find(section => section.key === target.key)?.limit ?? 0
}

async function searchPicker() {
  const target = pickerTarget.value
  if (!target) return
  searchController?.abort()
  const controller = new AbortController()
  searchController = controller
  pickerLoading.value = true
  pickerError.value = ''
  try {
    const data = await listWorks({
      keyword: pickerQuery.value.trim() || undefined,
      type: pickerType.value || undefined,
      page: 1,
    }, controller.signal)
    if (!controller.signal.aborted && pickerTarget.value === target) {
      pickerResults.value = data.items.slice(0, 18)
    }
  } catch (cause) {
    if (!controller.signal.aborted && pickerTarget.value === target) {
      pickerError.value = message(cause)
      pickerResults.value = []
    }
  } finally {
    if (searchController === controller) {
      pickerLoading.value = false
      searchController = undefined
    }
  }
}

function openPicker(target: PickerTarget) {
  pickerTarget.value = target
  pickerQuery.value = ''
  pickerResults.value = []
  pickerError.value = ''
  void nextTick(() => {
    pickerSectionElement.value?.scrollIntoView({ block: 'nearest' })
    pickerInput.value?.focus({ preventScroll: true })
  })
  void searchPicker()
}

function closePicker() {
  searchController?.abort()
  pickerTarget.value = null
  pickerResults.value = []
  pickerError.value = ''
  pickerLoading.value = false
}

function isPicked(work: CatalogWork) {
  const target = pickerTarget.value
  return target ? targetItems(target).some(item => item.id === work.id) : false
}

function addPicked(work: CatalogWork) {
  const target = pickerTarget.value
  if (!target || isPicked(work) || targetItems(target).length >= targetLimit(target)) return
  if (target.kind === 'hero') {
    heroes.value = [...heroes.value, work]
    return
  }
  sections.value = sections.value.map(section => section.key === target.key
    ? { ...section, items: [...section.items, work] }
    : section)
}

function moveWork(target: PickerTarget, index: number, offset: number) {
  const list = [...targetItems(target)]
  const nextIndex = index + offset
  if (nextIndex < 0 || nextIndex >= list.length) return
  const [entry] = list.splice(index, 1)
  if (!entry) return
  list.splice(nextIndex, 0, entry)
  if (target.kind === 'hero') {
    heroes.value = list
    return
  }
  sections.value = sections.value.map(section => section.key === target.key ? { ...section, items: list } : section)
}

function removeWork(target: PickerTarget, index: number) {
  const list = targetItems(target).filter((_, itemIndex) => itemIndex !== index)
  if (target.kind === 'hero') {
    heroes.value = list
    return
  }
  sections.value = sections.value.map(section => section.key === target.key ? { ...section, items: list } : section)
}

async function save() {
  if (!canSave.value) return
  saveController?.abort()
  const controller = new AbortController()
  saveController = controller
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await saveHomepageConfig({
      revision: revision.value,
      heroes: heroes.value.map(work => work.id),
      sections: sections.value.map(section => ({
        key: section.key,
        title: section.title.trim(),
        subtitle: section.subtitle.trim(),
        items: section.items.map(work => work.id),
      })),
    }, controller.signal)
    if (controller.signal.aborted) return
    notice.value = '首页配置已保存并生效'
    reloadKey.value++
  } catch (cause) {
    if (!controller.signal.aborted) error.value = message(cause)
  } finally {
    if (saveController === controller) {
      busy.value = false
      saveController = undefined
    }
  }
}

watch(reloadKey, () => { void load() }, { immediate: true })
watch(pickerTarget, target => {
  if (!target) {
    searchController?.abort()
    pickerResults.value = []
    pickerError.value = ''
    pickerLoading.value = false
  }
})
onUnmounted(() => {
  loadController?.abort()
  searchController?.abort()
  saveController?.abort()
})
</script>

<template>
  <main class="ax-page homepage-page" :aria-busy="loading || busy">
    <header class="ax-head">
      <div class="ax-head-copy">
        <h1>首页编排</h1>
        <p>手动指定作品优先展示，数量不足时由热门目录自动补齐。</p>
      </div>
      <div class="ax-toolbar">
        <AppButton variant="plain" :busy="loading" :disabled="busy" @click="reloadKey++">刷新</AppButton>
        <AppButton :busy="busy" :disabled="!canSave" @click="save">保存并生效</AppButton>
      </div>
    </header>

    <p v-if="notice" class="ax-notice" role="status">{{ notice }}</p>

    <div v-if="loading && !loaded" class="ax-state ax-state--center" role="status">正在读取首页配置…</div>
    <div v-else-if="error && !loaded" class="ax-state ax-state--error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="reloadKey++">重试</AppButton>
    </div>

    <template v-else-if="loaded">
      <p v-if="error" class="homepage-error" role="alert">{{ error }}</p>

      <section class="ax-panel" aria-labelledby="homepage-hero-title">
        <header class="ax-panel-head">
          <div>
            <h2 id="homepage-hero-title">顶部轮播</h2>
            <p>按下列顺序展示；留空时继续使用原来的自动推荐。</p>
          </div>
          <span class="ax-pill ax-pill--blue">已指定 {{ heroes.length }} / {{ HERO_LIMIT }}</span>
        </header>

        <div v-if="heroes.length" class="homepage-work-list">
          <article v-for="(work, index) in heroes" :key="work.id" class="homepage-work-card">
            <span class="homepage-index">{{ index + 1 }}</span>
            <img v-if="work.poster_url || work.backdrop_url" :src="work.poster_url || work.backdrop_url" alt="" loading="lazy" />
            <span v-else class="homepage-cover-empty" aria-hidden="true">幕</span>
            <div class="homepage-work-copy">
              <strong>{{ work.title }}</strong>
              <small>{{ typeLabels[work.type] || work.type }} · {{ work.release_year || '年份未知' }} · 热度 {{ work.popularity.toFixed(1) }}</small>
            </div>
            <div class="homepage-work-actions">
              <AppButton variant="plain" :disabled="index === 0" @click="moveWork({ kind: 'hero' }, index, -1)">上移</AppButton>
              <AppButton variant="plain" :disabled="index === heroes.length - 1" @click="moveWork({ kind: 'hero' }, index, 1)">下移</AppButton>
              <AppButton variant="danger" @click="removeWork({ kind: 'hero' }, index)">移除</AppButton>
            </div>
          </article>
        </div>
        <div v-else class="homepage-empty">
          <strong>未手动指定轮播</strong>
          <span>当前由热门目录自动组合，添加后按人工顺序展示。</span>
        </div>
        <div class="homepage-panel-actions">
          <AppButton variant="plain" :disabled="heroes.length >= HERO_LIMIT" @click="openPicker({ kind: 'hero' })">添加作品</AppButton>
        </div>
      </section>

      <section
        v-if="pickerTarget"
        ref="pickerSectionElement"
        class="ax-panel homepage-picker"
        aria-labelledby="homepage-picker-title"
      >
        <header class="ax-panel-head">
          <div>
            <h2 id="homepage-picker-title">{{ pickerTitle }}</h2>
            <p v-if="pickerTarget.kind === 'hero'">可选择任意类型作品，最多 4 部。</p>
            <p v-else>仅显示可加入当前分区的作品，最多 {{ pickerSection?.limit ?? 12 }} 部。</p>
          </div>
          <AppButton variant="plain" @click="closePicker">关闭</AppButton>
        </header>
        <form class="homepage-search" role="search" @submit.prevent="searchPicker">
          <label for="homepage-picker-query">搜索作品</label>
          <div>
            <input ref="pickerInput" id="homepage-picker-query" v-model="pickerQuery" maxlength="100" placeholder="输入标题、原名、别名或标签" />
            <AppButton type="submit" variant="plain" :busy="pickerLoading">搜索</AppButton>
          </div>
        </form>
        <div v-if="pickerLoading" class="ax-state" role="status">正在搜索作品…</div>
        <div v-else-if="pickerError" class="ax-state ax-state--error" role="alert">{{ pickerError }}</div>
        <div v-else-if="pickerResultsEmpty" class="ax-state">{{ pickerQuery ? '没有找到匹配作品' : '暂无可添加作品' }}</div>
        <div v-else class="homepage-picker-grid">
          <article v-for="work in pickerResults" :key="work.id" class="homepage-picker-card">
            <img v-if="work.poster_url" :src="work.poster_url" alt="" loading="lazy" />
            <span v-else class="homepage-cover-empty" aria-hidden="true">幕</span>
            <strong>{{ work.title }}</strong>
            <small>{{ typeLabels[work.type] || work.type }} · {{ work.release_year || '年份未知' }}</small>
            <AppButton
              variant="plain"
              :disabled="isPicked(work) || (pickerTarget && targetItems(pickerTarget).length >= targetLimit(pickerTarget))"
              @click="addPicked(work)"
            >{{ isPicked(work) ? '已添加' : '添加' }}</AppButton>
          </article>
        </div>
      </section>

      <section
        v-for="section in sections"
        :key="section.key"
        class="ax-panel"
        :aria-labelledby="'homepage-section-' + section.key"
      >
        <header class="ax-panel-head">
          <div>
            <h2 :id="'homepage-section-' + section.key">{{ section.title || '未命名分区' }}</h2>
            <p>已置顶 {{ section.items.length }} / {{ section.limit }}，其余 {{ Math.max(0, section.limit - section.items.length) }} 个按热度自动补齐。</p>
          </div>
          <span class="ax-pill ax-pill--green">自动补齐 {{ Math.max(0, section.limit - section.items.length) }}</span>
        </header>

        <div class="homepage-section-fields">
          <label>
            <span>分区标题</span>
            <input v-model="section.title" maxlength="60" placeholder="填写分区标题" />
          </label>
          <label>
            <span>副标题</span>
            <input v-model="section.subtitle" maxlength="120" placeholder="填写分区说明" />
          </label>
        </div>

        <div v-if="section.items.length" class="homepage-work-list">
          <article v-for="(work, index) in section.items" :key="work.id" class="homepage-work-card">
            <span class="homepage-index">{{ index + 1 }}</span>
            <img v-if="work.poster_url || work.backdrop_url" :src="work.poster_url || work.backdrop_url" alt="" loading="lazy" />
            <span v-else class="homepage-cover-empty" aria-hidden="true">幕</span>
            <div class="homepage-work-copy">
              <strong>{{ work.title }}</strong>
              <small>{{ work.release_year || '年份未知' }} · 热度 {{ work.popularity.toFixed(1) }}</small>
            </div>
            <div class="homepage-work-actions">
              <AppButton variant="plain" :disabled="index === 0" @click="moveWork({ kind: 'section', key: section.key }, index, -1)">上移</AppButton>
              <AppButton variant="plain" :disabled="index === section.items.length - 1" @click="moveWork({ kind: 'section', key: section.key }, index, 1)">下移</AppButton>
              <AppButton variant="danger" @click="removeWork({ kind: 'section', key: section.key }, index)">移除</AppButton>
            </div>
          </article>
        </div>
        <div v-else class="homepage-empty">
          <strong>暂无置顶作品</strong>
          <span>当前完全按目录热度排序，可添加作品固定到该分区最前面。</span>
        </div>
        <div class="homepage-panel-actions">
          <AppButton
            variant="plain"
            :disabled="section.items.length >= section.limit"
            @click="openPicker({ kind: 'section', key: section.key })"
          >添加置顶作品</AppButton>
        </div>
      </section>
    </template>
  </main>
</template>

<style scoped>
.homepage-page {
  display: grid;
  gap: 16px;
}

.homepage-error,
.homepage-panel-actions,
.homepage-empty,
.homepage-section-fields,
.homepage-work-list,
.homepage-work-card {
  min-width: 0;
}

.homepage-error {
  margin: 0;
  color: var(--error);
  font-size: 12.5px;
}

.homepage-work-list {
  display: grid;
  gap: 9px;
  margin-top: 14px;
}

.homepage-work-card {
  display: grid;
  grid-template-columns: 26px 46px minmax(0, 1fr) auto;
  align-items: center;
  gap: 11px;
  padding: 10px 12px;
  border: 1px solid var(--divider);
  border-radius: 12px;
  background: var(--surface-2);
}

.homepage-work-card img,
.homepage-cover-empty {
  width: 46px;
  height: 62px;
  border-radius: 8px;
}

.homepage-work-card img,
.homepage-picker-card img {
  object-fit: cover;
  background: var(--input-bg);
}

.homepage-cover-empty {
  display: grid;
  place-items: center;
  background: var(--input-bg);
  color: var(--text-muted);
  font-size: 17px;
}

.homepage-index {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--selection);
  color: var(--link);
  font-size: 11px;
  font-weight: 700;
}

.homepage-work-copy {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.homepage-work-copy strong,
.homepage-picker-card strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.homepage-work-copy small,
.homepage-picker-card small,
.homepage-empty span {
  color: var(--text-muted);
  font-size: 11.5px;
}

.homepage-work-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.homepage-work-actions :deep(.app-button) {
  min-height: 32px;
  padding: 4px 10px;
  font-size: 11.5px;
}

.homepage-empty {
  display: grid;
  gap: 4px;
  margin-top: 14px;
  padding: 18px;
  border: 1px dashed var(--divider-strong);
  border-radius: 12px;
  text-align: center;
}

.homepage-panel-actions {
  display: flex;
  justify-content: flex-start;
  margin-top: 12px;
}

.homepage-section-fields {
  display: grid;
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
  gap: 12px;
  margin-top: 14px;
}

.homepage-section-fields label,
.homepage-search {
  display: grid;
  gap: 6px;
  color: var(--text-muted);
  font-size: 12px;
}

.homepage-section-fields input,
.homepage-search input {
  width: 100%;
  min-height: 38px;
  padding: 0 11px;
  border: 1px solid var(--divider);
  border-radius: 10px;
  background: var(--input-bg);
  color: var(--text);
  font: inherit;
}

.homepage-section-fields input:focus-visible,
.homepage-search input:focus-visible {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 24%, transparent);
  outline-offset: 1px;
}

.homepage-search {
  margin-top: 14px;
}

.homepage-search > div {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
}

.homepage-picker-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 12px;
  margin-top: 14px;
}

.homepage-picker-card {
  display: grid;
  gap: 6px;
  min-width: 0;
  padding: 9px;
  border: 1px solid var(--divider);
  border-radius: 12px;
  background: var(--surface-2);
}

.homepage-picker-card > img,
.homepage-picker-card > .homepage-cover-empty {
  width: 100%;
  height: auto;
  aspect-ratio: 2 / 3;
}

.homepage-picker-card strong {
  font-size: 12px;
}

.homepage-picker-card :deep(.app-button) {
  width: 100%;
  min-height: 32px;
  padding: 4px 8px;
  font-size: 11.5px;
}

@media (max-width: 1100px) {
  .homepage-picker-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .homepage-work-card {
    grid-template-columns: 26px 42px minmax(0, 1fr);
  }

  .homepage-work-card img,
  .homepage-work-card .homepage-cover-empty {
    width: 42px;
    height: 56px;
  }

  .homepage-work-actions {
    grid-column: 1 / -1;
    justify-content: flex-start;
  }

  .homepage-section-fields {
    grid-template-columns: minmax(0, 1fr);
  }

  .homepage-picker-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 460px) {
  .homepage-picker-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (pointer: coarse) {
  .homepage-work-actions :deep(.app-button),
  .homepage-picker-card :deep(.app-button) {
    min-height: 42px;
  }

  .homepage-section-fields input,
  .homepage-search input {
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .homepage-section-fields input,
  .homepage-search input {
    transition: none;
  }
}
</style>
