<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import AdminPageHeader from '../../features/admin/AdminPageHeader.vue'
import AdminStatePanel from '../../features/admin/AdminStatePanel.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import {
  adminErrorMessage,
  fetchCatalogSyncJobs,
  isRequestAborted,
  triggerCatalogSync,
  type CatalogSyncInput,
  type CatalogSyncJob,
  type CatalogSyncMode,
  type CatalogSyncSort,
  type CatalogSyncWorkType,
} from '../../features/admin/api'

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
  { value: 'animation', label: '动画' },
  { value: 'comedy', label: '喜剧' },
  { value: 'crime', label: '犯罪' },
  { value: 'documentary', label: '纪录片' },
  { value: 'drama', label: '剧情' },
  { value: 'family', label: '家庭' },
  { value: 'fantasy', label: '奇幻' },
  { value: 'mystery', label: '悬疑' },
  { value: 'science_fiction', label: '科幻' },
] as const

const providerLabels: Record<string, string> = { tmdb: 'TMDB', anilist: 'AniList（历史）' }
const typeLabels: Record<CatalogSyncWorkType, string> = { movie: '电影', tv: '剧集', anime: '动漫' }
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
const retryCount = ref(0)
let pollTimer: number | undefined

const pageCount = computed(() => parseWholeNumber(pages.value))
const pageError = computed(() => {
  if (!Number.isInteger(pageCount.value) || pageCount.value < 1 || pageCount.value > 500) {
    return '请输入 1 到 500 之间的整数'
  }
  return ''
})
const normalizedQuery = computed(() => query.value.trim())
const queryError = computed(() => {
  if (mode.value !== 'search') return ''
  if (!normalizedQuery.value) return '请输入要搜索的片名、剧名或原名'
  if ([...normalizedQuery.value].length > 100) return '关键词不能超过 100 个字符'
  return ''
})
const normalizedYearFrom = computed(() => parseOptionalYear(yearFrom.value))
const normalizedYearTo = computed(() => parseOptionalYear(yearTo.value))
const yearError = computed(() => {
  if (mode.value !== 'discover') return ''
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
const canSubmit = computed(() =>
  !isSubmitting.value && !pageError.value && !queryError.value && !yearError.value,
)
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

const sortDescription = computed(() => {
  if (sort.value === 'rating') {
    return '按 TMDB 评分从高到低，仅纳入至少 200 人评分的作品。'
  }
  if (sort.value === 'latest') {
    return workType.value === 'movie'
      ? '按上映日期从新到旧排列。'
      : '按首播日期从新到旧排列。'
  }
  return '按 TMDB 当前热度从高到低排列。'
})

const searchDescription = computed(() => {
  if (workType.value === 'anime') {
    return '搜索按 TMDB 相关度返回，仅保留 TMDB 动画作品。'
  }
  return '搜索按 TMDB 相关度返回，不提供自定义排序或筛选。'
})

const executionSummary = computed(() => {
  const parts = [typeLabels[workType.value]]
  if (mode.value === 'search') {
    parts.push(`关键词“${normalizedQuery.value || '待填写'}”`)
  } else {
    parts.push(sortLabels[sort.value])
    if (region.value !== 'all') {
      parts.push(regionLabels[region.value] || region.value)
    }
    if (normalizedYearFrom.value || normalizedYearTo.value) {
      parts.push(formatYearRange(normalizedYearFrom.value, normalizedYearTo.value))
    }
    if (genre.value !== 'all') parts.push(genreLabels[genre.value] || genre.value)
  }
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

function formatYearRange(from: number, to: number) {
  if (from && to) return from === to ? String(from) : `${from}–${to}`
  if (from) return `${from} 年以后`
  return `${to} 年以前`
}

function setMode(value: string) {
  if (value === 'discover' || value === 'search') mode.value = value
}

function setWorkType(value: string) {
  if (value === 'movie' || value === 'tv' || value === 'anime') {
    workType.value = value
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
  if (!canSubmit.value) return
  const input: CatalogSyncInput = {
    provider: 'tmdb',
    type: workType.value,
    mode: mode.value,
    pages: pageCount.value,
  }
  if (mode.value === 'search') {
    input.query = normalizedQuery.value
  } else {
    input.sort = sort.value
    input.filters = {
      region: region.value !== 'all' ? region.value : undefined,
      genre: genre.value !== 'all' ? genre.value : undefined,
      year_from: normalizedYearFrom.value || undefined,
      year_to: normalizedYearTo.value || undefined,
    }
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
})
</script>

<template>
  <section class="catalog-sync">
    <AdminPageHeader title="目录同步">
      <template #meta>
        <p class="page-lead">增量补充 TMDB 片库</p>
      </template>
      <template #actions>
        <span class="source-badge">
          <i aria-hidden="true" />
          TMDB
        </span>
      </template>
    </AdminPageHeader>

    <form class="sync-panel" aria-label="新建同步任务" @submit.prevent="submitSync">
      <div class="sync-topline">
        <div class="sync-tabs">
          <SlidingSegmented
            :model-value="mode"
            :options="modeOptions"
            label="同步方式"
            @update:model-value="setMode"
          />
          <span class="topline-divider" aria-hidden="true" />
          <SlidingSegmented
            :model-value="workType"
            :options="typeOptions"
            label="作品类型"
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
          <div class="labeled-control region-control">
            <span class="control-prefix">地区:</span>
            <AppSelect
              :value="region"
              :options="regionOptions"
              label="地区"
              @select="region = $event"
            />
          </div>
          <div class="labeled-control genre-control">
            <span class="control-prefix">题材:</span>
            <AppSelect
              :value="genre"
              :options="genreOptions"
              label="题材"
              @select="genre = $event"
            />
          </div>
          <div class="year-range" :class="{ 'is-invalid': Boolean(yearError) }">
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
            placeholder="输入片名、剧名或原名"
            :title="searchDescription"
            :aria-invalid="Boolean(queryError)"
            :aria-describedby="queryError ? 'catalog-sync-query-error' : undefined"
          >
        </label>

        <div class="sync-actions">
          <div class="page-stepper" :class="{ 'is-invalid': Boolean(pageError) }">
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

          <AppButton type="submit" class="submit-button" :busy="isSubmitting" :disabled="!canSubmit">
            <span>开始同步</span>
            <svg class="submit-arrow" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2.5 8h10M8.5 4l4 4-4 4" />
            </svg>
          </AppButton>
        </div>
      </div>

      <div v-if="queryError || yearError || pageError" class="form-errors">
        <p v-if="queryError" id="catalog-sync-query-error" role="alert">{{ queryError }}</p>
        <p v-if="yearError" id="catalog-sync-year-error" role="alert">{{ yearError }}</p>
        <p v-if="pageError" id="catalog-sync-page-error" role="alert">{{ pageError }}</p>
      </div>

      <p v-if="notice" class="feedback is-success" role="status">{{ notice }}</p>
      <p v-if="submitError" class="feedback is-error" role="alert">{{ submitError }}</p>
    </form>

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
        description="在上方选择条件后，可以创建第一次目录同步。"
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
                <span v-if="job.errorMessage" class="error-message">{{ job.errorMessage }}</span>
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
  width: 24%;
}

.job-table th:nth-child(2) {
  width: 12%;
}

.job-table th:nth-child(3) {
  width: 13%;
}

.job-table th:nth-child(4) {
  width: 21%;
}

.job-table th:nth-child(5) {
  width: 22%;
}

.job-table th:nth-child(6) {
  width: 8%;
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
  display: block;
  max-width: 240px;
  color: var(--error);
  overflow-wrap: anywhere;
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
}

@media (max-width: 380px) {
  .job-table td {
    grid-template-columns: 72px minmax(0, 1fr);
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
}

@media (prefers-reduced-motion: reduce) {
  .progress-track span {
    transition: none;
  }
}
</style>
