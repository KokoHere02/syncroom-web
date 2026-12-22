<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import SlidingSegmented from '../components/ui/SlidingSegmented.vue'
import { useAccountStore } from '../features/auth/account'
import {
  enterLearningRoom,
  fallbackLearningSubjects,
  learningProviderLabels,
  learningVideoStatusLabels,
  isMITOCWResourcePage,
  LearningApiError,
  listLearningResources,
  mp4URL,
  type LearningCatalogItem,
  type LearningCatalogPage,
  type LearningSubjectSpec,
} from '../features/learning/api'

const DEFAULT_PAGE_SIZE = 12

const route = useRoute()
const router = useRouter()
const account = useAccountStore()

const pageData = ref<LearningCatalogPage | null>(null)
const isLoading = ref(true)
const error = ref('')
const retryCount = ref(0)
const keywordDraft = ref('')
const brokenCovers = reactive(new Set<string>())
const openingId = ref('')
const openError = ref('')
const openErrorItemId = ref('')
let roomRequest: AbortController | undefined

const subjectSpecs = computed<readonly LearningSubjectSpec[]>(() => {
  const provided = pageData.value?.subjectSpecs ?? []
  return provided.length ? provided : fallbackLearningSubjects
})
const subjectLabels = computed<Record<string, string>>(() => {
  const labels: Record<string, string> = {}
  for (const spec of subjectSpecs.value) labels[spec.code] = spec.label
  return labels
})
const subjectOptions = computed(() => [
  { value: 'all', label: '全部' },
  ...subjectSpecs.value.map(spec => ({ value: spec.code, label: spec.label })),
])
const subject = computed(() => {
  const value = queryText(route.query.subject)
  return subjectSpecs.value.some(spec => spec.code === value) ? value : 'all'
})
const keyword = computed(() => queryText(route.query.q).trim())
const page = computed(() => positivePage(route.query.page))
const totalPages = computed(() => Math.max(1, Math.ceil((pageData.value?.total ?? 0) / DEFAULT_PAGE_SIZE)))
const hasFilters = computed(() => Boolean(keyword.value || subject.value !== 'all'))
const isStaff = computed(() => account.user?.role === 'operator' || account.user?.role === 'admin')
const resultLabel = computed(() => {
  if (isLoading.value) return pageData.value ? '正在更新学习资源…' : '正在读取学习资源…'
  if (error.value) return '读取失败'
  return `共 ${pageData.value?.total ?? 0} 门已审核课程`
})

function queryText(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function positivePage(value: unknown) {
  const parsed = typeof value === 'string' ? Number(value) : 0
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 10000 ? parsed : 1
}

function httpsURL(value: string) {
  return /^https:\/\//i.test(value) ? value : ''
}

function safeImage(item: LearningCatalogItem) {
  if (brokenCovers.has(item.id)) return ''
  return httpsURL(item.imageUrl)
}

function canPlayVideo(item: LearningCatalogItem) {
  return Boolean(mp4URL(item.videoSampleUrl)) ||
    (item.provider === 'mit_learn' && isMITOCWResourcePage(item.videoSampleUrl))
}

function subjectLabel(code: string) {
  return subjectLabels.value[code] ?? code
}

function providerLabel(item: Pick<LearningCatalogItem, 'provider'>) {
  return learningProviderLabels[item.provider]
}

function videoLabel(item: LearningCatalogItem) {
  if (canPlayVideo(item)) return 'MP4 可房间播放'
  if (item.videoStatus === 'available') return '暂无 MP4 直链'
  return learningVideoStatusLabels[item.videoStatus] ?? '视频待核实'
}

function freeStatusLabel(value: string) {
  if (value === 'yes') return '免费'
  if (value === 'no') return '非免费'
  return '费用待核实'
}

function courseMeta(item: LearningCatalogItem) {
  return [item.organization, item.resourceType, languageLabel(item.language)].filter(Boolean).join(' · ')
}

function languageLabel(value: string) {
  if (!value) return ''
  const normalized = value.toLowerCase()
  if (normalized === 'en' || normalized === 'en-us') return '英语'
  if (normalized === 'zh' || normalized.startsWith('zh-')) return '中文'
  if (normalized === 'de' || normalized.startsWith('de-')) return '德语'
  return value
}

function updateQuery(patch: Record<string, string | undefined>) {
  const next: Record<string, string | undefined> = {
    subject: subject.value === 'all' ? undefined : subject.value,
    q: keyword.value || undefined,
    page: page.value > 1 ? String(page.value) : undefined,
    ...patch,
  }
  for (const key of Object.keys(next)) if (!next[key]) delete next[key]
  void router.replace({ name: 'learning', query: next })
}

function selectSubject(value: string) {
  if (value === subject.value) return
  updateQuery({ subject: value === 'all' ? undefined : value, page: undefined })
}

function submitSearch() {
  keywordDraft.value = keywordDraft.value.trim()
  updateQuery({ q: keywordDraft.value || undefined, page: undefined })
}

function clearKeywordDraft() {
  keywordDraft.value = ''
  if (route.query.q) updateQuery({ q: undefined, page: undefined })
}

function resetFilters() {
  keywordDraft.value = ''
  updateQuery({ subject: undefined, q: undefined, page: undefined })
}

function goToPage(next: number) {
  const bounded = Math.min(totalPages.value, Math.max(1, next))
  if (bounded !== page.value) updateQuery({ page: bounded > 1 ? String(bounded) : undefined })
}

async function playVideo(item: LearningCatalogItem) {
  if (openingId.value) return
  openError.value = ''
  openErrorItemId.value = ''
  if (!account.user) {
    await router.push({ name: 'login', query: { redirect: route.fullPath } })
    return
  }
  openingId.value = item.id
  const controller = new AbortController()
  roomRequest = controller
  try {
    const roomId = await enterLearningRoom(item.id, controller.signal)
    if (controller.signal.aborted) return
    await router.push({ name: 'room', params: { id: roomId } })
  } catch (cause) {
    if (controller.signal.aborted) return
    if (cause instanceof LearningApiError && cause.status === 401) {
      await router.push({ name: 'login', query: { redirect: route.fullPath } })
      return
    }
    openError.value = cause instanceof Error && cause.message
      ? cause.message
      : '暂时无法进入学习房间，请稍后重试'
    openErrorItemId.value = item.id
  } finally {
    if (roomRequest === controller) {
      roomRequest = undefined
      openingId.value = ''
    }
  }
}

watch(keyword, value => {
  keywordDraft.value = value
}, { immediate: true })

watch([() => route.fullPath, retryCount], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  const requestKey = route.fullPath
  isLoading.value = true
  error.value = ''
  try {
    const result = await listLearningResources({
      q: keyword.value,
      subject: subject.value,
      page: page.value,
      pageSize: DEFAULT_PAGE_SIZE,
    }, controller.signal)
    if (!controller.signal.aborted && requestKey === route.fullPath) {
      pageData.value = result
    }
  } catch (cause) {
    if (!controller.signal.aborted && requestKey === route.fullPath) {
      error.value = cause instanceof Error && cause.message ? cause.message : '连接失败，请检查网络后重试'
    }
  } finally {
    if (!controller.signal.aborted && requestKey === route.fullPath) isLoading.value = false
  }
}, { immediate: true })

onBeforeUnmount(() => {
  roomRequest?.abort()
})
</script>

<template>
  <main class="learning-index">
    <div class="learning-frame">
      <header class="learning-intro">
        <div class="intro-copy">
          <p class="eyebrow">第三方公开课程</p>
          <h1>学习资源</h1>
          <p class="lead">
            汇集 MIT Learn 与 OERSI 的公开课程元数据。每门课程经人工复核后展示，已解析到 MP4 直链的课程可进入共学房间，由房间播放器同步观看。
          </p>
        </div>
        <div class="intro-note">
          <strong>来源可追溯</strong>
          <span>房间播放器加载课程提供的 MP4 文件；具体许可与课程条件仍以来源页为准。</span>
        </div>
      </header>

      <section class="learning-toolbar" aria-label="学习资源筛选">
        <div class="subject-scroll">
          <SlidingSegmented
            :model-value="subject"
            :options="subjectOptions"
            label="学习学科"
            variant="plain"
            @update:model-value="selectSubject"
          />
        </div>
        <form class="learning-search" role="search" @submit.prevent="submitSearch">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 5 5" />
          </svg>
          <input
            v-model="keywordDraft"
            type="search"
            maxlength="100"
            enterkeyhint="search"
            placeholder="搜索课程、机构或简介"
            aria-label="搜索学习资源"
          >
          <AppButton
            v-if="keywordDraft"
            variant="bare"
            class="search-clear"
            aria-label="清空搜索内容"
            title="清空搜索"
            @click="clearKeywordDraft"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m7 7 10 10M17 7 7 17" />
            </svg>
          </AppButton>
        </form>
      </section>

      <div class="learning-context">
        <span role="status">{{ resultLabel }}</span>
        <span class="context-note">仅展示人工复核通过的课程</span>
      </div>

      <section class="learning-stage" :aria-busy="isLoading">
        <div v-if="error" class="state-panel state-panel--error" role="alert">
          <span class="state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M12 8v5" />
              <circle cx="12" cy="16.5" r=".8" />
              <path d="M10.2 4.2 2.8 17a2 2 0 0 0 1.8 3h14.8a2 2 0 0 0 1.8-3L13.8 4.2a2 2 0 0 0-3.6 0Z" />
            </svg>
          </span>
          <p>暂时无法读取学习资源</p>
          <small>{{ error }}</small>
          <AppButton variant="bare" class="state-link" @click="retryCount++">重新加载</AppButton>
        </div>

        <template v-else-if="isLoading && !pageData">
          <p class="sr-only" role="status">正在读取学习资源…</p>
          <ul class="course-grid skeleton-grid" aria-hidden="true">
            <li v-for="index in 6" :key="index" class="skeleton-card">
              <span class="skeleton-cover"></span>
              <span class="skeleton-line skeleton-line--short"></span>
              <span class="skeleton-line"></span>
              <span class="skeleton-line skeleton-line--long"></span>
            </li>
          </ul>
        </template>

        <div v-else-if="!pageData?.items.length" class="state-panel" role="status">
          <span class="state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M4 5.5h6.5A2.5 2.5 0 0 1 13 8v10.5a2.5 2.5 0 0 0-2.5-2.5H4V5.5Z" />
              <path d="M20 5.5h-6.5A2.5 2.5 0 0 0 11 8v10.5a2.5 2.5 0 0 1 2.5-2.5H20V5.5Z" />
            </svg>
          </span>
          <template v-if="hasFilters">
            <p>没有找到匹配的学习资源</p>
            <small>可以尝试其他关键词或学科分类。</small>
            <AppButton variant="bare" class="state-link" @click="resetFilters">清除筛选</AppButton>
          </template>
          <template v-else>
            <p>暂时还没有已审核的学习资源</p>
            <small>课程同步后需在后台完成人工复核，通过后会显示在这里。</small>
            <RouterLink v-if="isStaff" class="state-link" :to="{ name: 'admin-learning' }">前往后台复核</RouterLink>
          </template>
        </div>

        <template v-else>
          <p class="sr-only" role="status">{{ isLoading ? '正在更新学习资源…' : `已显示 ${pageData.items.length} 门课程` }}</p>
          <ul class="course-grid" :class="{ 'is-refreshing': isLoading }">
            <li v-for="item in pageData.items" :key="item.id">
              <article class="course-card">
                <div class="course-cover">
                  <img
                    v-if="safeImage(item)"
                    :src="safeImage(item)"
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerpolicy="no-referrer"
                    @error="brokenCovers.add(item.id)"
                  >
                  <span v-else class="cover-fallback" aria-hidden="true">
                    <svg viewBox="0 0 24 24">
                      <path d="M4 5.5h6.5A2.5 2.5 0 0 1 13 8v10.5a2.5 2.5 0 0 0-2.5-2.5H4V5.5Z" />
                      <path d="M20 5.5h-6.5A2.5 2.5 0 0 0 11 8v10.5a2.5 2.5 0 0 1 2.5-2.5H20V5.5Z" />
                    </svg>
                  </span>
                  <div class="cover-pills">
                    <span class="source-pill" :class="{ 'is-oersi': item.provider === 'oersi' }">{{ providerLabel(item) }}</span>
                    <span class="subject-pill">{{ subjectLabel(item.subject) }}</span>
                  </div>
                </div>

                <div class="course-body">
                  <p v-if="courseMeta(item)" class="course-meta">{{ courseMeta(item) }}</p>
                  <h2>
                    <a
                      v-if="httpsURL(item.url)"
                      :href="httpsURL(item.url)"
                      target="_blank"
                      rel="noopener noreferrer"
                      :aria-label="'打开来源课程：' + item.title + '（新窗口）'"
                    >{{ item.title }}</a>
                    <span v-else>{{ item.title }}</span>
                  </h2>
                  <p class="course-description">{{ item.description || '该课程暂未提供来源简介。' }}</p>

                  <div class="course-tags">
                    <span class="tag" :class="{ 'is-available': item.videoStatus === 'available' }">
                      {{ videoLabel(item) }}
                      <template v-if="item.videoSampleCount > 0"> · {{ item.videoSampleCount }} 个样本</template>
                    </span>
                    <span class="tag">{{ freeStatusLabel(item.freeStatus) }}</span>
                    <span class="tag">{{ item.licenseCode || '许可以来源页为准' }}</span>
                  </div>

                  <div v-if="item.topics.length" class="course-topics">
                    <span v-for="topic in item.topics.slice(0, 3)" :key="topic">{{ topic }}</span>
                    <small v-if="item.topics.length > 3">+{{ item.topics.length - 3 }}</small>
                  </div>

                  <footer class="course-actions">
                    <AppButton
                      v-if="canPlayVideo(item)"
                      class="play-video-button"
                      variant="plain"
                      :busy="openingId === item.id"
                      :disabled="Boolean(openingId) && openingId !== item.id"
                      :data-play-resource="item.id"
                      :aria-label="'进入共学房间播放：' + item.title"
                      @click="playVideo(item)"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m9 7 8 5-8 5V7Z" />
                      </svg>
                      {{ openingId === item.id ? '正在进入学习房间…' : '播放视频' }}
                    </AppButton>
                    <a
                      v-if="httpsURL(item.url)"
                      class="secondary-link"
                      :href="httpsURL(item.url)"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      来源课程
                    </a>
                    <a
                      v-if="httpsURL(item.licenseUrl)"
                      class="secondary-link"
                      :href="httpsURL(item.licenseUrl)"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      许可说明
                    </a>
                  </footer>
                  <p
                    v-if="openError && openErrorItemId === item.id"
                    class="play-error"
                    role="alert"
                  >
                    {{ openError }}
                  </p>
                </div>
              </article>
            </li>
          </ul>
        </template>
      </section>

      <nav v-if="!error && pageData && pageData.total > 0" class="learning-pagination" aria-label="学习资源分页">
        <AppButton variant="plain" :disabled="page <= 1 || isLoading" @click="goToPage(page - 1)">上一页</AppButton>
        <span>第 {{ page }} / {{ totalPages }} 页</span>
        <AppButton variant="plain" :disabled="page >= totalPages || isLoading" @click="goToPage(page + 1)">下一页</AppButton>
      </nav>
    </div>
  </main>
</template>

<style scoped>
.learning-index {
  --learning-canvas: light-dark(#f8fafc, #090a0f);
  --learning-elevated: light-dark(#eef3f9, #111217);
  --learning-cover: light-dark(#e8eef5, #15191f);
  --learning-active-bg: light-dark(#e5edf7, #24262f);
  --learning-active-edge: light-dark(#c8d6e6, rgba(255, 255, 255, .1));
  min-height: calc(100dvh - 65px);
  background: var(--learning-canvas);
  color: var(--text);
}

.learning-frame {
  width: 100%;
  max-width: 1440px;
  margin: 0 auto;
  padding: 0 clamp(16px, 3vw, 48px) 72px;
}

.learning-intro {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  padding: 32px 0 24px;
  border-bottom: 1px solid var(--divider);
}

.intro-copy {
  min-width: 0;
}

.eyebrow {
  margin: 0 0 7px;
  color: var(--link);
  font-size: 11.5px;
  font-weight: 650;
  letter-spacing: .08em;
}

.learning-intro h1 {
  margin: 0;
  font-size: clamp(30px, 4vw, 44px);
  font-weight: 720;
  line-height: 1.12;
  letter-spacing: -.045em;
}

.lead {
  max-width: 720px;
  margin: 10px 0 0;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.7;
}

.intro-note {
  display: grid;
  flex: 0 1 260px;
  gap: 4px;
  padding-left: 15px;
  border-left: 2px solid color-mix(in srgb, var(--link) 55%, var(--divider));
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.intro-note strong {
  color: var(--text);
  font-size: 12px;
  font-weight: 650;
}

.learning-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 20px;
  padding: 16px 0 14px;
  border-bottom: 1px solid var(--divider);
}

.subject-scroll {
  --segment-active-bg: var(--learning-active-bg);
  --segment-active-shadow: inset 0 0 0 1px var(--learning-active-edge);
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
}

.subject-scroll::-webkit-scrollbar {
  display: none;
}

.subject-scroll :deep(.sliding-segments) {
  width: max-content;
}

.learning-search {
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
  background: var(--learning-elevated);
}

.learning-search:focus-within {
  border-color: color-mix(in srgb, var(--link) 44%, transparent);
  background: var(--learning-canvas);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 10%, transparent);
}

.learning-search > svg {
  width: 16px;
  height: 16px;
  flex: none;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.8;
  stroke-linecap: round;
  opacity: .72;
}

.learning-search input {
  min-width: 0;
  flex: 1;
  align-self: stretch;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 13px;
}

.learning-search input::placeholder {
  color: var(--text-muted);
}

.learning-search input::-webkit-search-cancel-button {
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
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.learning-context {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;
  min-height: 48px;
  padding: 12px 0 14px;
  color: var(--text-muted);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.context-note {
  color: var(--text-faint);
  font-size: 11.5px;
}

.learning-stage {
  position: relative;
  min-height: 260px;
}

.course-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.course-grid > li {
  min-width: 0;
}

.course-grid:not(.skeleton-grid) {
  animation: learning-results-in 180ms var(--ease) both;
}

.course-grid.is-refreshing {
  opacity: .45;
  pointer-events: none;
}

.course-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: 100%;
  overflow: hidden;
  border: 1px solid var(--divider);
  border-radius: 16px;
  background: var(--surface);
  transition: transform 200ms var(--ease), border-color 180ms ease, box-shadow 220ms ease;
}

.course-cover {
  position: relative;
  display: grid;
  place-items: center;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: var(--learning-cover);
}

.course-cover img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.cover-fallback {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  color: var(--text-muted);
  opacity: .46;
}

.cover-fallback svg {
  width: 38px;
  height: 38px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.45;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.cover-pills {
  position: absolute;
  z-index: 1;
  top: 10px;
  left: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.source-pill,
.subject-pill {
  display: inline-flex;
  align-items: center;
  min-height: 23px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(9, 14, 22, .74);
  color: #f4f7fb;
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1.35;
  backdrop-filter: blur(8px);
}

.source-pill {
  background: rgba(14, 82, 164, .84);
}

.source-pill.is-oersi {
  background: rgba(77, 52, 130, .86);
}

.course-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 9px;
  min-width: 0;
  padding: 16px;
}

.course-meta {
  margin: 0;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.course-body h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 670;
  line-height: 1.42;
  letter-spacing: -.015em;
  overflow-wrap: anywhere;
}

.course-body h2 a {
  color: var(--text);
  text-decoration: none;
}

.course-body h2 a:hover {
  color: var(--link);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.course-description {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  color: var(--text-soft);
  font-size: 12.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.course-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}

.tag {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 620;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.tag.is-available {
  background: var(--green-bg);
  color: var(--green);
}

.course-topics {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 6px;
  color: var(--text-faint);
  font-size: 10.5px;
  line-height: 1.45;
}

.course-topics span {
  color: var(--text-muted);
}

.course-topics span + span::before {
  margin-right: 6px;
  color: var(--text-faint);
  content: '·';
}

.course-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid color-mix(in srgb, var(--divider) 70%, transparent);
  font-size: 12px;
  line-height: 1.45;
}

.course-actions .play-video-button {
  min-height: 34px;
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 650;
}

.play-video-button svg {
  width: 13px;
  height: 13px;
  flex: none;
  fill: currentColor;
  stroke: none;
}

.play-error {
  margin: -1px 0 0;
  color: var(--error);
  font-size: 11.5px;
  line-height: 1.55;
}

.secondary-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-muted);
  font-weight: 550;
  text-decoration: none;
}

.secondary-link:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
  color: var(--link);
}

.state-panel {
  display: grid;
  justify-items: center;
  gap: 9px;
  padding: clamp(56px, 8vw, 96px) 12px;
  text-align: center;
}

.state-icon {
  display: grid;
  place-items: center;
  color: var(--text-muted);
  opacity: .46;
}

.state-icon svg {
  width: 38px;
  height: 38px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.35;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.state-panel--error .state-icon {
  color: var(--error);
  opacity: .7;
}

.state-panel p {
  margin: 0;
  color: var(--text);
  font-size: 14px;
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
  min-height: 32px;
  margin-top: 2px;
  padding: 2px 0;
  border-bottom: 1px solid currentColor;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 550;
  line-height: 1.5;
  text-decoration: none;
}

.state-link:hover {
  color: var(--link);
}

.learning-pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin-top: 26px;
  padding-top: 18px;
  border-top: 1px solid var(--divider);
  color: var(--text-muted);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.learning-pagination :deep(.app-button) {
  min-height: 36px;
  border-radius: 999px;
  font-size: 12.5px;
}

.skeleton-card {
  display: grid;
  gap: 10px;
  align-content: start;
  min-height: 300px;
  padding: 0 0 16px;
  overflow: hidden;
  border: 1px solid var(--divider);
  border-radius: 16px;
  background: var(--surface);
}

.skeleton-cover,
.skeleton-line {
  background-color: color-mix(in srgb, var(--selection) 70%, var(--learning-canvas));
  background-image: linear-gradient(
    100deg,
    transparent 30%,
    color-mix(in srgb, var(--text) 7%, transparent) 50%,
    transparent 70%
  );
  background-repeat: no-repeat;
  background-size: 220% 100%;
}

.skeleton-cover {
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 0;
}

.skeleton-line {
  height: 11px;
  margin: 0 16px;
  border-radius: 999px;
}

.skeleton-line--short {
  width: 34%;
}

.skeleton-line--long {
  width: 58%;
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

@media (hover: hover) {
  .course-card:hover {
    border-color: var(--divider-strong);
    box-shadow: var(--shadow-soft);
    transform: translateY(-1.5px);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .skeleton-cover,
  .skeleton-line {
    animation: learning-skeleton 1.3s linear infinite;
  }
}

@keyframes learning-results-in {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes learning-skeleton {
  from { background-position: 120% 0; }
  to { background-position: -120% 0; }
}

@media (prefers-reduced-motion: reduce) {
  .course-grid,
  .course-card {
    animation: none;
    transition: none;
  }
}

@media (max-width: 1100px) {
  .course-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .learning-frame {
    padding: 0 16px 52px;
  }

  .learning-intro {
    align-items: flex-start;
    flex-direction: column;
    gap: 16px;
    padding: 24px 0 18px;
  }

  .intro-note {
    flex: none;
    max-width: 100%;
  }

  .learning-toolbar {
    align-items: stretch;
    flex-direction: column;
    gap: 10px;
  }

  .learning-search {
    flex: none;
    max-width: none;
  }

  .learning-context {
    padding: 10px 0 12px;
  }

  .course-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }

  .course-body {
    padding: 14px;
  }
}

@media (max-width: 360px) {
  .learning-pagination {
    display: grid;
    grid-template-columns: 1fr;
  }

  .learning-pagination :deep(.app-button) {
    width: 100%;
  }
}

@media (pointer: coarse) {
  .subject-scroll :deep(.segment-button) {
    min-height: 40px;
  }

  .course-actions .play-video-button {
    min-height: 44px;
  }
}
</style>
