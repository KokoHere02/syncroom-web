<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { loadHomepageConfig, saveHomepageConfig, type HomepageConfig } from '../../features/admin/homepage'
import HomepageWorkPicker from '../../features/admin/HomepageWorkPicker.vue'
import type { CatalogWork } from '../../features/discover/api'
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

interface HomepageTab {
  key: string
  label: string
  count: string
}

interface OverviewGroup {
  key: string
  title: string
  subtitle: string
  items: readonly CatalogWork[]
}

type SlotEntry =
  | { kind: 'work'; key: string; index: number; work: CatalogWork }
  | { kind: 'empty'; key: string; index: number }

const HERO_KEY = 'hero'
const OVERVIEW_KEY = 'overview'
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

const activeTab = ref(HERO_KEY)
const viewMode = ref<'grid' | 'list'>('grid')
const pickerKey = ref<string | null>(null)
const pickerTrigger = ref<HTMLElement | null>(null)
const tablistRef = ref<HTMLElement | null>(null)

let loadController: AbortController | undefined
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

const canSave = computed(() => loaded.value !== null && dirty.value && !busy.value && !loading.value &&
  heroes.value.length <= HERO_LIMIT &&
  sections.value.every(section => section.title.trim().length > 0 && section.title.trim().length <= 60 &&
    section.subtitle.trim().length <= 120 && section.items.length <= section.limit))

const tabs = computed<HomepageTab[]>(() => [
  { key: HERO_KEY, label: '顶部轮播', count: `${heroes.value.length}/${HERO_LIMIT}` },
  ...sections.value.map(section => ({
    key: section.key,
    label: section.title.trim() || '未命名分区',
    count: `${section.items.length}/${section.limit}`,
  })),
  {
    key: OVERVIEW_KEY,
    label: '全部总览',
    count: String(heroes.value.length + sections.value.reduce((total, section) => total + section.items.length, 0)),
  },
])

const activeKey = computed(() => {
  if (activeTab.value === OVERVIEW_KEY || activeTab.value === HERO_KEY) return activeTab.value
  return sections.value.some(section => section.key === activeTab.value) ? activeTab.value : HERO_KEY
})
const isOverview = computed(() => activeKey.value === OVERVIEW_KEY)
const isHero = computed(() => activeKey.value === HERO_KEY)
const activeSection = computed(() => {
  if (isHero.value || isOverview.value) return undefined
  return sections.value.find(section => section.key === activeKey.value)
})
const activeItems = computed<CatalogWork[]>(() => {
  if (isHero.value) return heroes.value
  return activeSection.value?.items ?? []
})
const activeLimit = computed(() => {
  if (isHero.value) return HERO_LIMIT
  return activeSection.value?.limit ?? 0
})
const activeSectionTitle = computed({
  get: () => activeSection.value?.title ?? '',
  set: (value: string) => {
    const section = activeSection.value
    if (section) section.title = value
  },
})
const activeSectionSubtitle = computed({
  get: () => activeSection.value?.subtitle ?? '',
  set: (value: string) => {
    const section = activeSection.value
    if (section) section.subtitle = value
  },
})
const titleInvalid = computed(() => activeSection.value !== undefined && activeSectionTitle.value.trim().length === 0)

const activeSlots = computed<SlotEntry[]>(() => {
  const items = activeItems.value
  const total = isHero.value || activeSection.value ? Math.max(activeLimit.value, items.length) : 0
  return Array.from({ length: total }, (_, index) => {
    const work = items[index]
    return work
      ? { kind: 'work', key: work.id, index, work }
      : { kind: 'empty', key: `empty-${index}`, index }
  })
})

const overviewGroups = computed<OverviewGroup[]>(() => [
  { key: HERO_KEY, title: '顶部轮播', subtitle: '', items: heroes.value },
  ...sections.value.map(section => ({
    key: section.key,
    title: section.title.trim() || '未命名分区',
    subtitle: section.subtitle.trim(),
    items: section.items,
  })),
])

const pickerSection = computed(() => {
  const key = pickerKey.value
  if (!key || key === HERO_KEY) return undefined
  return sections.value.find(section => section.key === key)
})
const pickerTitle = computed(() => {
  if (pickerKey.value === HERO_KEY) return '添加顶部轮播作品'
  return `添加${pickerSection.value?.title.trim() || '分区'}作品`
})
const pickerWorkType = computed(() => pickerKey.value === HERO_KEY ? '' : pickerSection.value?.workType ?? '')
const pickerPickedIds = computed<string[]>(() => {
  if (pickerKey.value === HERO_KEY) return heroes.value.map(work => work.id)
  return (pickerSection.value?.items ?? []).map(work => work.id)
})
const pickerRemaining = computed(() => {
  if (pickerKey.value === HERO_KEY) return Math.max(0, HERO_LIMIT - heroes.value.length)
  if (!pickerSection.value) return 0
  return Math.max(0, pickerSection.value.limit - pickerSection.value.items.length)
})

function posterUrl(work: CatalogWork) {
  return work.poster_url || work.backdrop_url
}

function workInitial(work: CatalogWork) {
  return work.title.trim().slice(0, 1) || '幕'
}

function typeLabel(work: CatalogWork) {
  return typeLabels[work.type] ?? work.type
}

function applyConfig(data: HomepageConfig) {
  loaded.value = data
  revision.value = data.revision
  heroes.value = [...data.heroes]
  sections.value = data.sections.map(section => ({ ...section, items: [...section.items] }))
  if (pickerKey.value !== null && pickerKey.value !== HERO_KEY && !sections.value.some(section => section.key === pickerKey.value)) {
    pickerKey.value = null
  }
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

function refresh() {
  notice.value = ''
  reloadKey.value++
}

function selectTab(key: string) {
  activeTab.value = key
}

function onTabKeydown(event: KeyboardEvent, index: number) {
  const list = tabs.value
  if (!list.length) return
  let nextIndex: number | null = null
  if (event.key === 'ArrowRight') nextIndex = (index + 1) % list.length
  else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + list.length) % list.length
  else if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = list.length - 1
  if (nextIndex === null) return
  event.preventDefault()
  const next = list[nextIndex]
  if (!next) return
  activeTab.value = next.key
  void nextTick(() => {
    const buttons = tablistRef.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    buttons?.[nextIndex ?? 0]?.focus()
  })
}

function openPicker(key: string, event?: MouseEvent) {
  if (key === HERO_KEY) {
    if (heroes.value.length >= HERO_LIMIT) return
  } else {
    const section = sections.value.find(item => item.key === key)
    if (!section || section.items.length >= section.limit) return
  }
  const trigger = event?.currentTarget
  pickerTrigger.value = trigger instanceof HTMLElement
    ? trigger
    : document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
  pickerKey.value = key
}

function handlePickerOpen(open: boolean) {
  if (!open) pickerKey.value = null
}

function canFocus(element: HTMLElement | null): element is HTMLElement {
  return element instanceof HTMLElement && element.isConnected && !element.matches(':disabled')
}

function restorePickerFocus() {
  const trigger = pickerTrigger.value
  pickerTrigger.value = null
  void nextTick(() => {
    const panel = document.getElementById('hp-panel')
    const candidates: (HTMLElement | null)[] = [
      trigger,
      panel?.querySelector<HTMLElement>('.hp-slot-empty') ?? null,
      panel?.querySelector<HTMLElement>('.hp-add-row') ?? null,
      panel?.querySelector<HTMLElement>('.hp-add-btn') ?? null,
      document.getElementById('hp-tab-' + activeKey.value),
    ]
    candidates.find(canFocus)?.focus({ preventScroll: true })
  })
}

function addPicked(work: CatalogWork) {
  const key = pickerKey.value
  if (!key) return
  if (key === HERO_KEY) {
    if (heroes.value.length >= HERO_LIMIT || heroes.value.some(item => item.id === work.id)) return
    heroes.value = [...heroes.value, work]
    return
  }
  sections.value = sections.value.map((section) => {
    if (section.key !== key) return section
    if (section.items.length >= section.limit || work.type !== section.workType || section.items.some(item => item.id === work.id)) {
      return section
    }
    return { ...section, items: [...section.items, work] }
  })
}

function moveWork(key: string, index: number, offset: number) {
  const targetIndex = index + offset
  if (key === HERO_KEY) {
    if (targetIndex < 0 || targetIndex >= heroes.value.length) return
    const next = [...heroes.value]
    const [entry] = next.splice(index, 1)
    if (!entry) return
    next.splice(targetIndex, 0, entry)
    heroes.value = next
    return
  }
  sections.value = sections.value.map((section) => {
    if (section.key !== key || targetIndex < 0 || targetIndex >= section.items.length) return section
    const next = [...section.items]
    const [entry] = next.splice(index, 1)
    if (!entry) return section
    next.splice(targetIndex, 0, entry)
    return { ...section, items: next }
  })
}

function removeWork(key: string, index: number) {
  if (key === HERO_KEY) {
    heroes.value = heroes.value.filter((_, itemIndex) => itemIndex !== index)
    return
  }
  sections.value = sections.value.map(section => section.key === key
    ? { ...section, items: section.items.filter((_, itemIndex) => itemIndex !== index) }
    : section)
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
watch(tabs, (list) => {
  if (!list.some(tab => tab.key === activeTab.value)) activeTab.value = HERO_KEY
})
watch(dirty, (isDirty) => {
  if (isDirty) notice.value = ''
})
watch(pickerKey, (key, previous) => {
  if (key !== null || previous === null) return
  restorePickerFocus()
})
onUnmounted(() => {
  loadController?.abort()
  saveController?.abort()
})
</script>

<template>
  <main class="ax-page hp-page" :aria-busy="loading || busy">
    <header class="ax-head hp-head">
      <div class="ax-head-copy">
        <h1>首页编排</h1>
      </div>
      <div class="ax-toolbar">
        <AppButton variant="plain" :busy="loading" :disabled="busy" @click="refresh">
          <svg class="hp-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 11a8 8 0 1 1-2.3-5.6" />
            <path d="M20 4.5V11h-6.5" />
          </svg>
          <span>刷新</span>
        </AppButton>
        <AppButton :busy="busy" :disabled="!canSave" @click="save">
          <svg class="hp-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
          <span>保存并生效</span>
        </AppButton>
      </div>
    </header>

    <p v-if="notice" class="ax-notice" role="status">{{ notice }}</p>

    <div v-if="loading && !loaded" class="ax-state ax-state--center" role="status">正在读取首页配置…</div>
    <div v-else-if="error && !loaded" class="ax-state ax-state--error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="refresh">重试</AppButton>
    </div>

    <template v-else-if="loaded">
      <p v-if="error" class="hp-error" role="alert">{{ error }}</p>

      <div ref="tablistRef" class="hp-tabs" role="tablist" aria-label="首页分区">
        <button
          v-for="(tab, index) in tabs"
          :id="'hp-tab-' + tab.key"
          :key="tab.key"
          type="button"
          class="hp-tab"
          role="tab"
          :aria-selected="activeKey === tab.key"
          aria-controls="hp-panel"
          :tabindex="activeKey === tab.key ? 0 : -1"
          @click="selectTab(tab.key)"
          @keydown="onTabKeydown($event, index)"
        >
          <span>{{ tab.label }}</span>
          <span class="hp-tab-count">{{ tab.count }}</span>
        </button>
      </div>

      <div id="hp-panel" class="hp-panel" role="tabpanel" :aria-labelledby="'hp-tab-' + activeKey">
        <div v-if="isOverview" class="hp-overview">
          <section v-for="group in overviewGroups" :key="group.key" class="hp-preview-group">
            <header class="hp-preview-head">
              <h2 class="hp-preview-title">{{ group.title }}</h2>
              <p v-if="group.subtitle" class="hp-preview-subtitle">{{ group.subtitle }}</p>
            </header>
            <div v-if="group.items.length" class="hp-grid">
              <article v-for="work in group.items" :key="work.id" class="hp-slot">
                <div class="hp-poster">
                  <img v-if="posterUrl(work)" :src="posterUrl(work)" alt="" loading="lazy" />
                  <span v-else class="hp-poster-fallback" aria-hidden="true">{{ workInitial(work) }}</span>
                  <span v-if="work.rating > 0" class="hp-rating">★ {{ work.rating.toFixed(1) }}</span>
                </div>
                <div class="hp-slot-copy">
                  <strong :title="work.title">{{ work.title }}</strong>
                  <span>{{ typeLabel(work) }} · {{ work.release_year || '年份未知' }}</span>
                </div>
              </article>
            </div>
            <p v-else class="hp-preview-empty">暂无作品</p>
          </section>
        </div>

        <template v-else>
          <header class="hp-panel-head">
            <div class="hp-panel-copy">
              <h2 v-if="isHero" class="hp-panel-title">顶部轮播</h2>
              <template v-else>
                <input
                  v-model="activeSectionTitle"
                  class="hp-title-input"
                  :class="{ 'is-invalid': titleInvalid }"
                  type="text"
                  maxlength="60"
                  placeholder="分区标题"
                  title="点击编辑分区标题"
                  aria-label="分区标题"
                  :aria-invalid="titleInvalid"
                  :aria-describedby="titleInvalid ? 'hp-title-error' : undefined"
                />
                <input
                  v-model="activeSectionSubtitle"
                  class="hp-subtitle-input"
                  type="text"
                  maxlength="120"
                  placeholder="分区副标题"
                  title="点击编辑分区副标题"
                  aria-label="分区副标题"
                />
                <p v-if="titleInvalid" id="hp-title-error" class="hp-field-error" role="alert">分区标题不能为空</p>
              </template>
            </div>

            <div class="hp-panel-tools">
              <span class="hp-status">
                <i aria-hidden="true"></i>
                {{ isHero ? '已指定' : '已置顶' }} {{ activeItems.length }}/{{ activeLimit }}<span class="hp-status-extra"> · 其余自动补齐</span>
              </span>

              <div class="hp-view-switch" role="group" aria-label="展示方式">
                <AppButton
                  variant="bare"
                  class="hp-view-btn"
                  :aria-pressed="viewMode === 'grid'"
                  aria-label="网格视图"
                  title="网格视图"
                  @click="viewMode = 'grid'"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="4" y="4" width="6.5" height="6.5" rx="1.2" />
                    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" />
                    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" />
                    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2" />
                  </svg>
                </AppButton>
                <AppButton
                  variant="bare"
                  class="hp-view-btn"
                  :aria-pressed="viewMode === 'list'"
                  aria-label="列表视图"
                  title="列表视图"
                  @click="viewMode = 'list'"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 7h14M5 12h14M5 17h14" />
                  </svg>
                </AppButton>
              </div>

              <AppButton
                variant="plain"
                class="hp-add-btn"
                :disabled="activeItems.length >= activeLimit"
                @click="openPicker(activeKey, $event)"
              >
                <svg class="hp-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>{{ isHero ? '添加轮播作品' : '添加置顶作品' }}</span>
              </AppButton>
            </div>
          </header>

          <div v-if="viewMode === 'grid'" class="hp-grid">
            <div v-for="slot in activeSlots" :key="slot.key" class="hp-slot-wrap">
              <article v-if="slot.kind === 'work'" class="hp-slot">
                <div class="hp-poster">
                  <img v-if="posterUrl(slot.work)" :src="posterUrl(slot.work)" alt="" loading="lazy" />
                  <span v-else class="hp-poster-fallback" aria-hidden="true">{{ workInitial(slot.work) }}</span>
                  <span class="hp-rank" aria-hidden="true">{{ slot.index + 1 }}</span>
                  <span v-if="slot.work.rating > 0" class="hp-rating">★ {{ slot.work.rating.toFixed(1) }}</span>
                </div>
                <div class="hp-slot-copy">
                  <strong :title="slot.work.title">{{ slot.work.title }}</strong>
                  <span>{{ typeLabel(slot.work) }} · {{ slot.work.release_year || '年份未知' }}</span>
                </div>
                <div class="hp-slot-actions">
                  <AppButton
                    variant="bare"
                    class="hp-icon-btn"
                    :disabled="slot.index === 0"
                    :aria-label="'上移 ' + slot.work.title"
                    title="上移"
                    @click="moveWork(activeKey, slot.index, -1)"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" /></svg>
                  </AppButton>
                  <AppButton
                    variant="bare"
                    class="hp-icon-btn"
                    :disabled="slot.index === activeItems.length - 1"
                    :aria-label="'下移 ' + slot.work.title"
                    title="下移"
                    @click="moveWork(activeKey, slot.index, 1)"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6.5 13.5 12 19l5.5-5.5" /></svg>
                  </AppButton>
                  <AppButton
                    variant="bare"
                    class="hp-icon-btn hp-icon-btn--danger"
                    :aria-label="'移除 ' + slot.work.title"
                    title="移除"
                    @click="removeWork(activeKey, slot.index)"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M5 7h14M10 7V5h4v2M7.5 7l.8 12h7.4l.8-12M10.5 11v4.5M13.5 11v4.5" />
                    </svg>
                  </AppButton>
                </div>
              </article>
              <AppButton
                v-else
                variant="bare"
                class="hp-slot-empty"
                :aria-label="isHero ? '添加轮播作品' : '添加置顶作品'"
                @click="openPicker(activeKey, $event)"
              >
                <span class="hp-slot-plus" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
                </span>
                <span>点击添加</span>
              </AppButton>
            </div>
          </div>

          <div v-else class="hp-list">
            <article v-for="(work, index) in activeItems" :key="work.id" class="hp-row">
              <span class="hp-row-index" aria-hidden="true">{{ index + 1 }}</span>
              <div class="hp-row-poster">
                <img v-if="posterUrl(work)" :src="posterUrl(work)" alt="" loading="lazy" />
                <template v-else>{{ workInitial(work) }}</template>
              </div>
              <div class="hp-row-copy">
                <strong :title="work.title">{{ work.title }}</strong>
                <span>
                  {{ typeLabel(work) }} · {{ work.release_year || '年份未知' }}
                  <span v-if="work.rating > 0" class="hp-rating">★ {{ work.rating.toFixed(1) }}</span>
                </span>
              </div>
              <div class="hp-row-actions">
                <AppButton
                  variant="bare"
                  class="hp-icon-btn"
                  :disabled="index === 0"
                  :aria-label="'上移 ' + work.title"
                  title="上移"
                  @click="moveWork(activeKey, index, -1)"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" /></svg>
                </AppButton>
                <AppButton
                  variant="bare"
                  class="hp-icon-btn"
                  :disabled="index === activeItems.length - 1"
                  :aria-label="'下移 ' + work.title"
                  title="下移"
                  @click="moveWork(activeKey, index, 1)"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6.5 13.5 12 19l5.5-5.5" /></svg>
                </AppButton>
                <AppButton
                  variant="bare"
                  class="hp-icon-btn hp-icon-btn--danger"
                  :aria-label="'移除 ' + work.title"
                  title="移除"
                  @click="removeWork(activeKey, index)"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 7h14M10 7V5h4v2M7.5 7l.8 12h7.4l.8-12M10.5 11v4.5M13.5 11v4.5" />
                  </svg>
                </AppButton>
              </div>
            </article>
            <AppButton
              v-if="activeItems.length < activeLimit"
              variant="bare"
              class="hp-add-row"
              @click="openPicker(activeKey, $event)"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              <span>{{ isHero ? '添加轮播作品' : '添加置顶作品' }}</span>
            </AppButton>
          </div>
        </template>
      </div>
    </template>

    <HomepageWorkPicker
      :open="pickerKey !== null"
      :title="pickerTitle"
      :work-type="pickerWorkType"
      :remaining="pickerRemaining"
      :picked-ids="pickerPickedIds"
      @update:open="handlePickerOpen"
      @add="addPicked"
    />
  </main>
</template>

<style scoped>
.hp-page {
  gap: 18px;
}

.hp-head {
  align-items: center;
}

.hp-icon {
  flex: none;
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.hp-error {
  margin: 0;
  color: var(--error);
  font-size: 12.5px;
  line-height: 1.55;
}

.hp-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  overflow-x: auto;
  border-bottom: 1px solid var(--divider);
  scrollbar-width: none;
}

.hp-tabs::-webkit-scrollbar {
  display: none;
}

.hp-tab {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 7px;
  min-height: 40px;
  margin-bottom: -1px;
  padding: 0 12px 10px;
  border-bottom: 2px solid transparent;
  border-radius: 8px 8px 0 0;
  color: var(--text-muted);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
  white-space: nowrap;
  transition: color 160ms ease, border-color 160ms ease, background-color 160ms ease;
}

.hp-tab[aria-selected="true"] {
  border-bottom-color: var(--link);
  color: var(--text);
  font-weight: 680;
}

.hp-tab-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 19px;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.hp-tab[aria-selected="true"] .hp-tab-count {
  background: var(--selection);
  color: var(--link);
}

.hp-tab:focus-visible {
  outline-offset: -2px;
}

.hp-panel {
  min-width: 0;
}

.hp-panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 16px;
  min-width: 0;
  margin-bottom: 18px;
}

.hp-panel-copy {
  display: grid;
  gap: 2px;
  flex: 1 1 260px;
  min-width: 0;
}

.hp-panel-title {
  margin: 0;
  padding: 2px 0;
  color: var(--text);
  font-size: 18px;
  font-weight: 700;
  line-height: 1.35;
  letter-spacing: -.02em;
}

.hp-title-input,
.hp-subtitle-input {
  width: 100%;
  max-width: 480px;
  min-width: 0;
  margin-left: -7px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  font: inherit;
  transition: border-color 160ms ease, background-color 160ms ease;
}

.hp-title-input {
  padding: 1px 6px;
  font-size: 18px;
  font-weight: 700;
  line-height: 1.35;
  letter-spacing: -.02em;
}

.hp-subtitle-input {
  padding: 2px 6px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.5;
}

.hp-title-input:focus,
.hp-subtitle-input:focus {
  border-color: var(--link);
  background: var(--input-bg);
  outline: 2px solid color-mix(in srgb, var(--link) 20%, transparent);
  outline-offset: 1px;
}

.hp-title-input.is-invalid {
  border-color: var(--error);
}

.hp-title-input::placeholder,
.hp-subtitle-input::placeholder {
  color: var(--text-muted);
  opacity: .78;
}

.hp-field-error {
  margin: 2px 0 0;
  color: var(--error);
  font-size: 11.5px;
  line-height: 1.5;
}

.hp-panel-tools {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.hp-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  padding: 3px 10px;
  border: 1px solid color-mix(in srgb, var(--green) 38%, var(--divider));
  border-radius: 999px;
  background: var(--green-bg);
  color: var(--green);
  font-size: 11.5px;
  font-weight: 650;
  line-height: 1.3;
  white-space: nowrap;
}

.hp-status i {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.hp-view-switch {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--divider);
  border-radius: 9px;
  background: var(--surface-2);
}

.hp-view-btn {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  min-height: 28px;
  border-radius: 6px;
  color: var(--text-muted);
  transition: background-color 150ms ease, color 150ms ease;
}

.hp-view-btn svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.hp-view-btn[aria-pressed="true"] {
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 1px 3px light-dark(rgb(15 23 42 / .12), rgb(0 0 0 / .3));
}

.hp-add-btn {
  min-height: 34px;
  padding: 5px 12px;
  border-radius: 9px;
  font-size: 12px;
}

.hp-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px 14px;
  min-width: 0;
}

.hp-slot-wrap {
  min-width: 0;
}

.hp-slot {
  display: grid;
  gap: 7px;
  min-width: 0;
}

.hp-poster {
  position: relative;
  overflow: hidden;
  aspect-ratio: 2 / 3;
  border: 1px solid color-mix(in srgb, var(--divider) 78%, transparent);
  border-radius: 14px;
  background: var(--surface-2);
}

.hp-poster img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: var(--input-bg);
  transition: transform 420ms var(--ease);
}

.hp-poster-fallback {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  background: linear-gradient(150deg, color-mix(in srgb, var(--link) 56%, #111722), #111722);
  color: #f3f7ff;
  font-size: 24px;
  font-weight: 700;
}

.hp-rank {
  position: absolute;
  top: 8px;
  left: 8px;
  display: grid;
  place-items: center;
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  border: 1px solid color-mix(in srgb, var(--divider) 54%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--surface) 84%, transparent);
  color: var(--text);
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  backdrop-filter: blur(6px);
}

.hp-rating {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-height: 21px;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--warn-bg);
  color: var(--warn);
  font-size: 10.5px;
  font-weight: 670;
  line-height: 1.2;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.hp-poster > .hp-rating {
  position: absolute;
  bottom: 8px;
  left: 8px;
  backdrop-filter: blur(6px);
}

.hp-slot-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
  padding: 0 2px;
}

.hp-slot-copy strong {
  overflow: hidden;
  color: var(--text);
  font-size: 12.5px;
  font-weight: 650;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hp-slot-copy span {
  overflow: hidden;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hp-slot-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  margin-top: 1px;
}

.hp-icon-btn {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  min-height: 28px;
  border-radius: 7px;
  color: var(--text-muted);
  transition: background-color 150ms ease, color 150ms ease;
}

.hp-icon-btn svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.hp-icon-btn:disabled {
  opacity: .34;
}

.hp-slot-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  aspect-ratio: 2 / 3;
  border: 1px dashed var(--divider-strong);
  border-radius: 14px;
  background: transparent;
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.4;
  transition: border-color 160ms ease, background-color 160ms ease, color 160ms ease;
}

.hp-slot-plus {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 1px solid var(--divider-strong);
  border-radius: 50%;
  background: color-mix(in srgb, var(--surface-2) 64%, transparent);
  transition: border-color 160ms ease, background-color 160ms ease;
}

.hp-slot-plus svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
}

.hp-list {
  display: grid;
  gap: 0;
  min-width: 0;
}

.hp-row {
  display: grid;
  grid-template-columns: 24px 42px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 10px 2px;
  border-bottom: 1px solid var(--divider);
}

.hp-row:last-child {
  border-bottom: 0;
}

.hp-row-index {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--selection);
  color: var(--link);
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.hp-row-poster {
  display: grid;
  place-items: center;
  width: 42px;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  border-radius: 8px;
  background: linear-gradient(150deg, color-mix(in srgb, var(--link) 56%, #111722), #111722);
  color: #f3f7ff;
  font-size: 15px;
  font-weight: 700;
}

.hp-row-poster img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: var(--input-bg);
}

.hp-row-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.hp-row-copy strong {
  overflow: hidden;
  color: var(--text);
  font-size: 13px;
  font-weight: 650;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hp-row-copy > span {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 3px 6px;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.4;
}

.hp-row-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.hp-add-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  width: 100%;
  min-height: 48px;
  border: 0;
  border-top: 1px dashed var(--divider-strong);
  border-radius: 0;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
  transition: border-color 160ms ease, background-color 160ms ease, color 160ms ease;
}

.hp-add-row svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}

.hp-overview {
  display: grid;
  gap: 28px;
  min-width: 0;
}

.hp-preview-group {
  min-width: 0;
}

.hp-preview-group + .hp-preview-group {
  padding-top: 24px;
  border-top: 1px solid var(--divider);
}

.hp-preview-head {
  display: grid;
  gap: 2px;
  margin-bottom: 12px;
}

.hp-preview-title {
  margin: 0;
  color: var(--text);
  font-size: 16px;
  font-weight: 690;
  line-height: 1.4;
  letter-spacing: -.015em;
}

.hp-preview-subtitle {
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.5;
}

.hp-preview-empty {
  margin: 0;
  padding: 4px 0 6px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.55;
}

@media (hover: hover) {
  .hp-tab:not([aria-selected="true"]):hover {
    background: color-mix(in srgb, var(--selection) 44%, transparent);
    color: var(--text);
  }

  .hp-title-input:hover,
  .hp-subtitle-input:hover {
    border-color: var(--divider);
  }

  .hp-slot:hover .hp-poster img {
    transform: scale(1.025);
  }

  .hp-view-btn:not([aria-pressed="true"]):hover {
    color: var(--text);
  }

  .hp-icon-btn:enabled:hover {
    background: var(--selection);
    color: var(--text);
  }

  .hp-icon-btn--danger:enabled:hover {
    background: var(--danger-bg);
    color: var(--danger);
  }

  .hp-slot-empty:enabled:hover,
  .hp-add-row:enabled:hover {
    border-color: var(--link);
    background: color-mix(in srgb, var(--selection) 54%, transparent);
    color: var(--link);
  }
}

@media (max-width: 1100px) {
  .hp-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .hp-panel-head {
    margin-bottom: 14px;
  }

  .hp-panel-tools {
    width: 100%;
    justify-content: flex-start;
  }

  .hp-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px 10px;
  }

  .hp-overview {
    gap: 22px;
  }

  .hp-preview-group + .hp-preview-group {
    padding-top: 20px;
  }
}

@media (max-width: 560px) {
  .hp-tabs {
    flex-wrap: wrap;
    gap: 2px 4px;
    overflow-x: visible;
    border-bottom: 0;
  }

  .hp-tab {
    min-height: 34px;
    margin-bottom: 0;
    padding: 0 8px 7px;
    font-size: 12.5px;
  }

  .hp-status-extra {
    display: none;
  }

  .hp-title-input,
  .hp-subtitle-input {
    font-size: 16px;
  }

  .hp-status {
    font-size: 11px;
  }

  .hp-row {
    grid-template-columns: 22px 40px minmax(0, 1fr);
  }

  .hp-row-actions {
    grid-column: 2 / -1;
    justify-content: flex-end;
  }
}

@media (pointer: coarse) {
  .hp-tab {
    min-height: 44px;
  }

  .hp-view-btn {
    width: 38px;
    height: 38px;
    min-height: 38px;
  }

  .hp-icon-btn {
    width: 38px;
    height: 38px;
    min-height: 38px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hp-tab,
  .hp-title-input,
  .hp-subtitle-input,
  .hp-view-btn,
  .hp-icon-btn,
  .hp-slot-empty,
  .hp-slot-plus,
  .hp-add-row,
  .hp-poster img {
    transition: none;
  }

  .hp-slot:hover .hp-poster img {
    transform: none;
  }
}
</style>
