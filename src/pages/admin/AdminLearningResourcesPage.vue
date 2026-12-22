<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import AdminStatePanel from '../../features/admin/AdminStatePanel.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import {
  adminErrorMessage,
  isRequestAborted,
} from '../../features/admin/api'
import { formatDateTime, type AdminTone } from '../../features/admin/format'
import {
  fetchLearningResources,
  fetchLearningSyncJobs,
  learningDecisionLabels,
  learningIssueLabels,
  learningProviderLabels,
  learningReviewLabels,
  learningSubjectFallback,
  learningSyncStatusLabels,
  learningVideoStatusLabels,
  triggerLearningSync,
  updateLearningResourceReview,
  type LearningDecision,
  type LearningProvider,
  type LearningResource,
  type LearningResourcePage,
  type LearningReviewStatus,
  type LearningSubjectSpec,
  type LearningSyncJob,
  type LearningSyncProvider,
  type LearningSyncSource,
  type LearningSyncStatus,
} from '../../features/admin/learning'
import '../../styles/admin-aux.css'

const DEFAULT_PAGE_SIZE = 12

const syncProvider = ref<LearningSyncProvider>('all')
const limitInput = ref('10')
const isSyncing = ref(false)
const syncNotice = ref('')
const syncError = ref('')
const syncSources = ref<LearningSyncSource[]>([])

const keywordDraft = ref('')
const appliedKeyword = ref('')
const subject = ref('all')
const decision = ref('all')
const reviewStatus = ref('all')
const filterProvider = ref('all')
const page = ref(1)
const retry = ref(0)

const pageData = ref<LearningResourcePage | null>(null)
const isLoading = ref(false)
const error = ref('')
const notice = ref('')
const brokenCovers = reactive(new Set<string>())

const jobs = ref<LearningSyncJob[]>([])
const isLoadingJobs = ref(false)
const jobsError = ref('')
const jobsRetry = ref(0)

const reviewTarget = ref<LearningResource | null>(null)
const reviewAction = ref<LearningReviewStatus>('approved')
const reviewNote = ref('')
const isReviewing = ref(false)
const reviewError = ref('')

let activeController: AbortController | undefined
let jobsController: AbortController | undefined
let requestSequence = 0

const syncLimit = computed<number | null>(() => {
  const parsed = Number(limitInput.value)
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 30 ? parsed : null
})

const subjectSpecs = computed<readonly LearningSubjectSpec[]>(() => {
  const provided = pageData.value?.subjectSpecs ?? []
  return provided.length ? provided : learningSubjectFallback
})

const subjectLabels = computed<Record<string, string>>(() => {
  const labels: Record<string, string> = {}
  for (const spec of subjectSpecs.value) labels[spec.code] = spec.label
  return labels
})

const subjectOptions = computed(() => [
  { value: 'all', label: '全部学科' },
  ...subjectSpecs.value.map(spec => ({ value: spec.code, label: spec.label })),
])

const decisionOptions = [
  { value: 'all', label: '全部机器判定' },
  { value: 'shortlist', label: '初筛通过' },
  { value: 'needs_review', label: '待复核' },
  { value: 'rejected', label: '已剔除' },
]

const reviewOptions = [
  { value: 'all', label: '全部复核状态' },
  { value: 'pending', label: '待人工复核' },
  { value: 'approved', label: '人工通过' },
  { value: 'rejected', label: '人工退回' },
]

const providerOptions = [
  { value: 'all', label: '全部来源' },
  { value: 'mit_learn', label: 'MIT Learn' },
  { value: 'oersi', label: 'OERSI' },
]

const syncProviderOptions = [
  { value: 'all', label: '全部来源（MIT + OERSI）' },
  { value: 'mit_learn', label: '仅 MIT Learn' },
  { value: 'oersi', label: '仅 OERSI' },
]

const summary = computed(() => pageData.value?.summary ?? {
  total: 0,
  shortlisted: 0,
  needsReview: 0,
  rejected: 0,
  pendingReview: 0,
  approved: 0,
  reviewRejected: 0,
  videoAvailable: 0,
})

const totalPages = computed(() => {
  if (!pageData.value) return 1
  return Math.max(1, Math.ceil(pageData.value.total / pageData.value.pageSize))
})

const reviewTitle = computed(() => {
  if (reviewAction.value === 'approved') return '人工通过该课程'
  if (reviewAction.value === 'rejected') return '人工退回该课程'
  return '恢复为待人工复核'
})

const reviewDescription = computed(() => {
  if (reviewAction.value === 'approved') {
    return '通过表示人工核对后同意该课程进入后续接入候选；请确认来源、学科、许可和视频入口与当前卡片一致。'
  }
  if (reviewAction.value === 'rejected') {
    return '退回不会删除来源记录，课程仍保留在后台，便于追踪覆盖缺口；再次同步也不会覆盖此次人工结论。'
  }
  return '该操作会清除当前人工审核结论，将课程放回待复核队列。'
})

const reviewConfirmLabel = computed(() => {
  if (reviewAction.value === 'approved') return '确认通过'
  if (reviewAction.value === 'rejected') return '确认退回'
  return '恢复待复核'
})

const reviewVariant = computed(() => {
  if (reviewAction.value === 'rejected') return 'danger' as const
  if (reviewAction.value === 'pending') return 'plain' as const
  return 'primary' as const
})

function httpsURL(value: string): string {
  return /^https:\/\//i.test(value) ? value : ''
}

function safeImage(item: LearningResource): string {
  if (brokenCovers.has(item.id)) return ''
  return httpsURL(item.imageUrl)
}

function subjectLabel(code: string): string {
  return subjectLabels.value[code] ?? code
}

function issueLabel(issue: string): string {
  return learningIssueLabels[issue] ?? issue
}

function freeStatusLabel(value: string): string {
  if (value === 'yes') return '免费'
  if (value === 'no') return '非免费'
  return '费用待核实'
}

function videoLabel(status: string): string {
  return learningVideoStatusLabels[status] ?? status ?? '视频待核实'
}

function videoAccessLabel(value: string): string {
  if (value === 'direct') return 'MP4 直链'
  if (value === 'embed') return '嵌入'
  if (value === 'page') return '课节页'
  return '入口待核实'
}

function languageLabel(value: string): string {
  if (!value) return ''
  const normalized = value.toLowerCase()
  if (normalized === 'en' || normalized === 'en-us') return '英语'
  if (normalized === 'zh' || normalized.startsWith('zh-')) return '中文'
  if (normalized === 'de' || normalized.startsWith('de-')) return '德语'
  return value
}

function resourceMeta(item: LearningResource): string {
  const parts = [
    learningProviderLabels[item.provider],
    subjectLabel(item.subject),
    item.organization,
    item.resourceType,
    languageLabel(item.language),
  ].filter(Boolean)
  return parts.join(' · ')
}

function decisionTone(value: LearningDecision): AdminTone {
  if (value === 'shortlist') return 'green'
  if (value === 'needs_review') return 'warn'
  return 'danger'
}

function reviewTone(value: LearningReviewStatus): AdminTone {
  if (value === 'approved') return 'green'
  if (value === 'rejected') return 'danger'
  return 'warn'
}

function syncTone(value: LearningSyncStatus): AdminTone {
  if (value === 'success') return 'green'
  if (value === 'partial') return 'warn'
  if (value === 'failed') return 'danger'
  return 'blue'
}

function providerTone(provider: LearningProvider): AdminTone {
  return provider === 'mit_learn' ? 'blue' : 'violet'
}

function visibleIssues(item: LearningResource): string[] {
  return item.issues.slice(0, 4).map(issueLabel)
}

async function loadResources(resetPage: boolean, signal: AbortSignal) {
  const sequence = resetPage ? ++requestSequence : requestSequence
  if (resetPage) {
    isLoading.value = true
    error.value = ''
  }
  try {
    const result = await fetchLearningResources({
      q: appliedKeyword.value,
      subject: subject.value,
      decision: decision.value,
      reviewStatus: reviewStatus.value,
      provider: filterProvider.value,
      page: page.value,
      pageSize: DEFAULT_PAGE_SIZE,
    }, signal)
    if (signal.aborted || sequence !== requestSequence) return
    const maximum = Math.max(1, Math.ceil(result.total / result.pageSize))
    if (page.value > maximum) {
      page.value = maximum
      return
    }
    pageData.value = result
  } catch (cause) {
    if (!signal.aborted && sequence === requestSequence && !isRequestAborted(cause)) {
      error.value = adminErrorMessage(cause)
    }
  } finally {
    if (sequence === requestSequence) isLoading.value = false
  }
}

watch([appliedKeyword, subject, decision, reviewStatus, filterProvider, page, retry], async (_, __, cleanup) => {
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  cleanup(() => controller.abort())
  await loadResources(true, controller.signal)
}, { immediate: true })

watch(jobsRetry, async (_, __, cleanup) => {
  jobsController?.abort()
  const controller = new AbortController()
  jobsController = controller
  cleanup(() => controller.abort())
  isLoadingJobs.value = true
  jobsError.value = ''
  try {
    jobs.value = await fetchLearningSyncJobs(controller.signal)
  } catch (cause) {
    if (!controller.signal.aborted && !isRequestAborted(cause)) {
      jobsError.value = adminErrorMessage(cause)
    }
  } finally {
    if (jobsController === controller) isLoadingJobs.value = false
  }
}, { immediate: true })

onUnmounted(() => {
  activeController?.abort()
  jobsController?.abort()
})

function changeFilter(target: 'subject' | 'decision' | 'review' | 'provider', value: string) {
  if (target === 'subject') subject.value = value
  if (target === 'decision') decision.value = value
  if (target === 'review') reviewStatus.value = value
  if (target === 'provider') filterProvider.value = value
  page.value = 1
}

function submitSearch() {
  const next = keywordDraft.value.trim()
  if (next === appliedKeyword.value && page.value === 1) {
    retry.value++
  } else {
    appliedKeyword.value = next
    page.value = 1
  }
}

function resetFilters() {
  const changed = Boolean(keywordDraft.value || appliedKeyword.value || subject.value !== 'all' ||
    decision.value !== 'all' || reviewStatus.value !== 'all' || filterProvider.value !== 'all' ||
    page.value !== 1)
  keywordDraft.value = ''
  appliedKeyword.value = ''
  subject.value = 'all'
  decision.value = 'all'
  reviewStatus.value = 'all'
  filterProvider.value = 'all'
  page.value = 1
  if (!changed) retry.value++
}

function goToPage(next: number) {
  const bounded = Math.min(totalPages.value, Math.max(1, next))
  if (bounded !== page.value) page.value = bounded
}

function reloadAll() {
  notice.value = ''
  retry.value++
  jobsRetry.value++
}

async function syncLearning() {
  const limit = syncLimit.value
  if (isSyncing.value || limit === null) return
  isSyncing.value = true
  syncNotice.value = '正在读取学习资源来源，请保持页面打开…'
  syncError.value = ''
  syncSources.value = []
  notice.value = ''
  try {
    const result = await triggerLearningSync({ provider: syncProvider.value, limit })
    syncSources.value = result.sources
    const counts = `评估 ${result.job.evaluated} 条，初筛通过 ${result.job.shortlisted}，待复核 ${result.job.needsReview}，已剔除 ${result.job.rejected}，写入或更新 ${result.upserted} 条。`
    if (result.job.status === 'success') {
      syncNotice.value = '同步完成：' + counts
    } else if (result.job.status === 'partial') {
      syncNotice.value = '同步部分完成：可用来源已落库。' + counts
      syncError.value = result.job.errorMessage || '部分来源连接失败，可稍后单独重试失败来源。'
    } else {
      syncNotice.value = '本次同步未取得可用资源。'
      syncError.value = result.job.errorMessage || '来源连接失败，请稍后重试。'
    }
    page.value = 1
    retry.value++
    jobsRetry.value++
  } catch (cause) {
    if (!isRequestAborted(cause)) {
      syncNotice.value = ''
      syncError.value = adminErrorMessage(cause)
    }
  } finally {
    isSyncing.value = false
  }
}

function openReview(item: LearningResource, action: LearningReviewStatus) {
  reviewTarget.value = item
  reviewAction.value = action
  reviewNote.value = item.reviewNote
  reviewError.value = ''
}

function closeReview(open: boolean) {
  if (isReviewing.value || open) return
  reviewTarget.value = null
  reviewError.value = ''
}

async function submitReview() {
  const target = reviewTarget.value
  if (!target || isReviewing.value) return
  isReviewing.value = true
  reviewError.value = ''
  try {
    await updateLearningResourceReview(target.id, {
      reviewStatus: reviewAction.value,
      reviewNote: reviewNote.value,
      revision: target.revision,
    })
    const actionLabel = learningReviewLabels[reviewAction.value]
    notice.value = `已将「${target.title}」标记为${actionLabel}。`
    reviewTarget.value = null
    retry.value++
  } catch (cause) {
    if (!isRequestAborted(cause)) {
      reviewError.value = adminErrorMessage(cause)
    }
  } finally {
    isReviewing.value = false
  }
}
</script>

<template>
  <main class="ax-page learning-page">
    <header class="ax-head">
      <div class="ax-head-copy">
        <h1>学习资源</h1>
        <p>接入 MIT Learn 与 OERSI 公开课程元数据；先复核学科、许可和视频证据，再进入后续片库与 COS 导入。</p>
      </div>
      <div class="ax-toolbar">
        <AppButton variant="plain" :busy="isLoading" @click="reloadAll">刷新</AppButton>
      </div>
    </header>

    <section class="ax-panel sync-panel" aria-labelledby="learning-sync-title">
      <div class="sync-heading">
        <div>
          <h2 id="learning-sync-title">同步学习课程目录</h2>
          <p>同步会更新来源字段并保留已有的人工作者结论；同一来源记录内不会跨来源拼凑封面或简介。</p>
        </div>
        <AdminStatusPill label="第三方课程目录" tone="blue" />
      </div>

      <div class="sync-controls">
        <div class="ax-field sync-provider">
          <span>数据来源</span>
          <AppSelect
            label="学习资源数据来源"
            :value="syncProvider"
            :options="syncProviderOptions"
            :disabled="isSyncing"
            @select="value => { if (value === 'all' || value === 'mit_learn' || value === 'oersi') syncProvider = value }"
          />
        </div>
        <label class="ax-field sync-limit">
          <span>每学科上限（1–30）</span>
          <input
            v-model="limitInput"
            type="number"
            inputmode="numeric"
            min="1"
            max="30"
            step="1"
            :disabled="isSyncing"
          >
        </label>
        <div class="sync-action">
          <AppButton :busy="isSyncing" :disabled="syncLimit === null" @click="syncLearning">
            {{ isSyncing ? '正在同步学习资源…' : '同步学习资源' }}
          </AppButton>
        </div>
      </div>

      <p v-if="syncLimit === null" class="field-error" role="alert">每学科上限必须是 1 到 30 的整数。</p>
      <p class="sync-hint">
        OERSI 仅提供聚合元数据，不托管视频；MIT 同步时会尝试从 OCW 课节页解析 MP4 直链，未解析成功的课程保留来源入口。OERSI 连接超时不会丢弃 MIT 已返回的课程。
      </p>
      <p v-if="syncNotice" class="ax-notice" role="status">{{ syncNotice }}</p>
      <p v-if="syncError" class="sync-error" role="alert">{{ syncError }}</p>
      <p v-if="notice" class="ax-notice" role="status">{{ notice }}</p>

      <div v-if="syncSources.length" class="sync-source-list" aria-label="本次同步来源结果">
        <div
          v-for="source in syncSources"
          :key="source.provider"
          class="sync-source-row"
          :class="{ 'has-error': Boolean(source.error) }"
        >
          <strong>{{ learningProviderLabels[source.provider] }}</strong>
          <span>
            评估 {{ source.evaluated }} · 初筛 {{ source.shortlisted }} · 待复核 {{ source.needsReview }} · 剔除 {{ source.rejected }}
          </span>
          <small v-if="source.error">{{ source.error }}</small>
        </div>
      </div>
    </section>

    <dl class="ax-metrics learning-metrics" aria-label="学习资源概览">
      <div class="ax-metric">
        <dt>全部资源</dt>
        <dd>{{ summary.total }}</dd>
      </div>
      <div class="ax-metric">
        <dt>机器初筛通过</dt>
        <dd>{{ summary.shortlisted }}</dd>
      </div>
      <div class="ax-metric is-warn">
        <dt>待人工复核</dt>
        <dd>{{ summary.pendingReview }}</dd>
      </div>
      <div class="ax-metric is-danger">
        <dt>机器已剔除</dt>
        <dd>{{ summary.rejected }}</dd>
      </div>
    </dl>

    <section class="ax-filter-panel" aria-label="学习资源筛选">
      <div class="ax-filter-row">
        <form class="ax-search" role="search" @submit.prevent="submitSearch">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 5 5" />
          </svg>
          <input
            v-model="keywordDraft"
            type="search"
            maxlength="100"
            enterkeyhint="search"
            aria-label="搜索学习资源"
            placeholder="搜索课程标题、机构或简介"
          >
        </form>
        <AppButton variant="plain" @click="submitSearch">搜索</AppButton>
        <div class="filter-select">
          <AppSelect
            label="学科筛选"
            :value="subject"
            :options="subjectOptions"
            @select="value => changeFilter('subject', value)"
          />
        </div>
        <div class="filter-select">
          <AppSelect
            label="机器判定筛选"
            :value="decision"
            :options="decisionOptions"
            @select="value => changeFilter('decision', value)"
          />
        </div>
        <div class="filter-select">
          <AppSelect
            label="人工复核状态筛选"
            :value="reviewStatus"
            :options="reviewOptions"
            @select="value => changeFilter('review', value)"
          />
        </div>
        <div class="filter-select">
          <AppSelect
            label="来源筛选"
            :value="filterProvider"
            :options="providerOptions"
            @select="value => changeFilter('provider', value)"
          />
        </div>
        <AppButton variant="plain" @click="resetFilters">重置</AppButton>
      </div>
    </section>

    <section class="ax-panel learning-list-panel" aria-labelledby="learning-list-title">
      <div class="ax-panel-head">
        <div>
          <h2 id="learning-list-title">课程复核队列</h2>
          <p v-if="pageData">
            当前筛选 {{ pageData.total }} 项 · 视频证据可用 {{ summary.videoAvailable }} 项 · 人工通过 {{ summary.approved }} 项
          </p>
        </div>
        <span class="list-order">初筛通过优先，其次待复核与已剔除</span>
      </div>

      <AdminStatePanel
        v-if="isLoading || error || !pageData || !pageData.items.length"
        :state="isLoading ? 'loading' : error ? 'error' : 'empty'"
        title="学习资源"
        :description="error || (pageData ? '可以调整筛选，或先在上方同步学习课程目录。' : undefined)"
        :retryable="Boolean(error)"
        @retry="retry++"
      />

      <ul v-else class="learning-list ax-stagger">
        <li v-for="(item, index) in pageData.items" :key="item.id" :style="{ '--ax-index': index }">
          <article class="learning-row">
            <div class="learning-cover">
              <img
                v-if="safeImage(item)"
                :src="safeImage(item)"
                alt=""
                loading="lazy"
                referrerpolicy="no-referrer"
                @error="brokenCovers.add(item.id)"
              >
              <span v-else class="cover-fallback" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M4 5.5h6.5A2.5 2.5 0 0 1 13 8v10.5a2.5 2.5 0 0 0-2.5-2.5H4V5.5Z" />
                  <path d="M20 5.5h-6.5A2.5 2.5 0 0 0 11 8v10.5a2.5 2.5 0 0 1 2.5-2.5H20V5.5Z" />
                </svg>
              </span>
            </div>

            <div class="learning-copy">
              <div class="learning-title-row">
                <AdminStatusPill :label="learningProviderLabels[item.provider]" :tone="providerTone(item.provider)" />
                <a
                  v-if="httpsURL(item.url)"
                  class="learning-title"
                  :href="httpsURL(item.url)"
                  target="_blank"
                  rel="noopener noreferrer"
                  :aria-label="'打开来源：' + item.title + '（新窗口）'"
                >{{ item.title }}</a>
                <span v-else class="learning-title learning-title--text">{{ item.title }}</span>
              </div>
              <p class="learning-meta">{{ resourceMeta(item) }}</p>
              <p v-if="item.description" class="learning-description">{{ item.description }}</p>

              <div class="learning-tags">
                <AdminStatusPill :label="learningDecisionLabels[item.decision]" :tone="decisionTone(item.decision)" />
                <AdminStatusPill :label="learningReviewLabels[item.reviewStatus]" :tone="reviewTone(item.reviewStatus)" />
                <span class="tag" :class="{ 'is-available': item.videoStatus === 'available' }">
                  {{ videoLabel(item.videoStatus) }}
                  <template v-if="item.videoSampleCount > 0"> · {{ item.videoSampleCount }} 个样本</template>
                  · {{ videoAccessLabel(item.videoAccess) }}
                </span>
                <span class="tag">{{ freeStatusLabel(item.freeStatus) }}</span>
                <span class="tag">{{ item.licenseCode || '许可待核实' }}</span>
              </div>

              <div class="learning-links">
                <a v-if="httpsURL(item.url)" :href="httpsURL(item.url)" target="_blank" rel="noopener noreferrer">
                  来源页面
                </a>
                <a v-if="httpsURL(item.videoSampleUrl)" :href="httpsURL(item.videoSampleUrl)" target="_blank" rel="noopener noreferrer">
                  {{ item.videoAccess === 'direct' ? 'MP4 直链' : '视频样本' }}
                </a>
                <a v-if="httpsURL(item.videoEmbedUrl)" :href="httpsURL(item.videoEmbedUrl)" target="_blank" rel="noopener noreferrer">
                  视频嵌入
                </a>
                <a v-if="httpsURL(item.licenseUrl)" :href="httpsURL(item.licenseUrl)" target="_blank" rel="noopener noreferrer">
                  许可说明
                </a>
              </div>

              <div v-if="item.topics.length" class="topic-line">
                <span>主题</span>
                <span v-for="topic in item.topics.slice(0, 5)" :key="topic" class="topic-chip">{{ topic }}</span>
                <span v-if="item.topics.length > 5" class="topic-more">+{{ item.topics.length - 5 }}</span>
              </div>

              <div v-if="item.issues.length" class="issue-line">
                <span>风险/缺口</span>
                <span v-for="issue in visibleIssues(item)" :key="issue" class="issue-chip">{{ issue }}</span>
                <span v-if="item.issues.length > 4" class="topic-more">+{{ item.issues.length - 4 }}</span>
              </div>

              <div v-if="item.reviewNotes.length" class="learning-notes">
                <span class="notes-label">回源核对提示</span>
                <ul>
                  <li v-for="line in item.reviewNotes" :key="line">{{ line }}</li>
                </ul>
              </div>

              <p v-if="item.reviewNote" class="learning-review-note">
                <strong>人工备注：</strong>{{ item.reviewNote }}
                <span v-if="item.reviewedAtMs > 0"> · {{ formatDateTime(item.reviewedAtMs) }}</span>
              </p>

              <p class="learning-foot">
                抓取于 {{ formatDateTime(item.fetchedAtMs) }}
                <template v-if="item.updatedAtMs > 0"> · 更新于 {{ formatDateTime(item.updatedAtMs) }}</template>
                · 修订 {{ item.revision }}
              </p>
            </div>

            <div class="learning-actions" aria-label="人工复核操作">
              <AppButton
                v-if="item.reviewStatus !== 'approved'"
                @click="openReview(item, 'approved')"
              >通过</AppButton>
              <AppButton
                v-if="item.reviewStatus !== 'rejected'"
                variant="plain"
                @click="openReview(item, 'rejected')"
              >退回</AppButton>
              <AppButton
                v-if="item.reviewStatus !== 'pending'"
                variant="plain"
                @click="openReview(item, 'pending')"
              >恢复待审</AppButton>
            </div>
          </article>
        </li>
      </ul>

      <div v-if="!isLoading && !error && pageData && pageData.total > 0" class="learning-pager">
        <AppButton variant="plain" :disabled="page <= 1" @click="goToPage(page - 1)">上一页</AppButton>
        <span>第 {{ pageData.page }} / {{ totalPages }} 页</span>
        <AppButton variant="plain" :disabled="page >= totalPages" @click="goToPage(page + 1)">下一页</AppButton>
      </div>
    </section>

    <section class="ax-panel sync-history-panel" aria-labelledby="learning-history-title">
      <div class="ax-panel-head">
        <div>
          <h2 id="learning-history-title">最近同步记录</h2>
          <p>记录来源成功、部分失败与错误信息，便于判断是 MIT Learn 还是 OERSI 不可用。</p>
        </div>
        <AppButton variant="plain" :busy="isLoadingJobs" @click="jobsRetry++">刷新记录</AppButton>
      </div>
      <p v-if="jobsError" class="sync-error" role="alert">{{ jobsError }}</p>
      <p v-else-if="isLoadingJobs && !jobs.length" class="history-empty" role="status">正在读取同步记录…</p>
      <p v-else-if="!jobs.length" class="history-empty">还没有同步记录。点击上方“同步学习资源”开始接入。</p>
      <ul v-else class="sync-history">
        <li v-for="job in jobs.slice(0, 6)" :key="job.id">
          <div class="history-head">
            <AdminStatusPill :label="learningSyncStatusLabels[job.status]" :tone="syncTone(job.status)" />
            <strong>{{ learningProviderLabels[job.provider] }}</strong>
            <span class="history-time">{{ formatDateTime(job.startedAtMs) }}</span>
          </div>
          <p>
            每学科上限 {{ job.limitPerSubject }} · 评估 {{ job.evaluated }} · 初筛 {{ job.shortlisted }}
            · 待复核 {{ job.needsReview }} · 剔除 {{ job.rejected }} · 写入/更新 {{ job.upserted }}
          </p>
          <p v-if="job.errorMessage" class="history-error">{{ job.errorMessage }}</p>
        </li>
      </ul>
    </section>

    <ConfirmDialog
      :open="reviewTarget !== null"
      :title="reviewTitle"
      :description="reviewDescription"
      :busy="isReviewing"
      :confirm-label="reviewConfirmLabel"
      :variant="reviewVariant"
      size="wide"
      @update:open="closeReview"
      @confirm="submitReview"
    >
      <div v-if="reviewTarget" class="review-dialog">
        <div class="review-target">
          <strong>{{ reviewTarget.title }}</strong>
          <span>{{ resourceMeta(reviewTarget) }}</span>
          <small v-if="reviewTarget.decision === 'rejected' && reviewAction === 'approved'">
            注意：机器判定为已剔除，人工通过不会修改机器证据，仅记录人工复核结论。
          </small>
        </div>
        <label class="review-note-field">
          <span>复核备注（可选，最多 1000 字）</span>
          <textarea
            v-model="reviewNote"
            rows="4"
            maxlength="1000"
            placeholder="例如：已核对原始课程页，许可和视频入口一致。"
            :disabled="isReviewing"
          />
          <small>{{ reviewNote.length }} / 1000</small>
        </label>
        <p v-if="reviewError" class="sync-error" role="alert">{{ reviewError }}。如果记录已变化，请关闭后刷新再试。</p>
      </div>
    </ConfirmDialog>
  </main>
</template>

<style scoped>
.learning-page {
  padding-bottom: 8px;
}

.sync-panel {
  display: grid;
  gap: 12px;
}

.sync-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.sync-heading h2 {
  margin: 0;
  font-size: 15px;
  line-height: 1.4;
}

.sync-heading p {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.6;
}

.sync-controls {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 10px;
}

.sync-provider {
  flex: 1 1 240px;
  max-width: 300px;
}

.sync-provider :deep(.select-control) {
  width: 100%;
  min-height: 38px;
  border-radius: 13px;
  font-size: 13px;
}

.sync-limit {
  flex: 0 1 160px;
}

.sync-action {
  flex: none;
  padding-bottom: 1px;
}

.sync-hint {
  margin: 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.6;
}

.field-error,
.sync-error {
  margin: 0;
  color: var(--error);
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.sync-source-list {
  display: grid;
  gap: 6px;
  padding-top: 10px;
  border-top: 1px solid var(--divider);
}

.sync-source-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: 3px 10px;
  align-items: baseline;
  padding: 8px 10px;
  border: 1px solid var(--divider);
  border-radius: 10px;
  background: var(--ax-surface-2);
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.sync-source-row strong {
  color: var(--text);
  font-size: 12px;
}

.sync-source-row small {
  grid-column: 2;
  color: var(--error);
  overflow-wrap: anywhere;
}

.sync-source-row.has-error {
  border-color: color-mix(in srgb, var(--error) 26%, var(--divider));
}

.learning-metrics .ax-metric.is-warn dd {
  color: var(--warn);
}

.learning-metrics .ax-metric.is-danger dd {
  color: var(--danger);
}

.filter-select {
  flex: 0 1 150px;
  min-width: 132px;
}

.filter-select :deep(.select-control) {
  width: 100%;
}

.learning-list-panel {
  padding: 16px 18px 18px;
}

.list-order {
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.5;
}

.learning-list {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.learning-row {
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr) auto;
  gap: 14px;
  align-items: start;
  min-width: 0;
  padding: 14px;
  border: 1px solid var(--divider);
  border-radius: 14px;
  background: var(--surface);
  transition: border-color 180ms ease, transform 200ms var(--ease);
}

.learning-row:hover {
  border-color: var(--divider-strong);
}

.learning-cover {
  display: grid;
  place-items: center;
  width: 112px;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--divider) 72%, transparent);
  border-radius: 10px;
  background: var(--ax-surface-2);
}

.learning-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.cover-fallback {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  color: var(--text-faint);
}

.cover-fallback svg {
  width: 30px;
  height: 30px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.learning-copy {
  display: grid;
  gap: 6px;
  min-width: 0;
}

.learning-title-row {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 5px 8px;
  min-width: 0;
}

.learning-title {
  flex: 1 1 240px;
  min-width: 0;
  color: var(--text);
  font-size: 14px;
  font-weight: 670;
  line-height: 1.45;
  overflow-wrap: anywhere;
  text-decoration: none;
}

a.learning-title:hover {
  color: var(--link);
  text-decoration: underline;
}

.learning-title--text {
  cursor: default;
}

.learning-meta {
  margin: 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.learning-description {
  display: -webkit-box;
  margin: 1px 0 0;
  overflow: hidden;
  color: var(--text-soft);
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.learning-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.tag,
.topic-chip,
.issue-chip {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  max-width: 100%;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--ax-surface-2);
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 620;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.tag.is-available {
  background: var(--ax-green-bg);
  color: var(--ax-green);
}

.learning-links {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
  font-size: 11.5px;
  line-height: 1.5;
}

.learning-links a {
  color: var(--link);
  font-weight: 620;
  text-decoration: none;
}

.learning-links a:hover {
  text-decoration: underline;
}

.topic-line,
.issue-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 6px;
  color: var(--text-muted);
  font-size: 10.5px;
  line-height: 1.55;
}

.topic-line > span:first-child,
.issue-line > span:first-child {
  color: var(--text-faint);
  font-weight: 650;
}

.issue-chip {
  background: color-mix(in srgb, var(--warn-bg) 72%, transparent);
  color: var(--warn);
}

.topic-more {
  color: var(--text-faint);
  font-size: 10.5px;
}

.learning-notes {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 4px 9px;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--warn) 22%, var(--divider));
  border-radius: 10px;
  background: color-mix(in srgb, var(--warn-bg) 38%, transparent);
}

.notes-label {
  color: var(--warn);
  font-size: 10.5px;
  font-weight: 680;
  line-height: 1.55;
  white-space: nowrap;
}

.learning-notes ul {
  display: grid;
  gap: 2px;
  margin: 0;
  padding-left: 1.1em;
  color: var(--text-soft);
  font-size: 11px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.learning-review-note {
  margin: 0;
  padding: 7px 9px;
  border-left: 2px solid color-mix(in srgb, var(--link) 50%, var(--divider));
  border-radius: 0 8px 8px 0;
  background: var(--ax-surface-2);
  color: var(--text-soft);
  font-size: 11.5px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.learning-review-note strong {
  color: var(--text);
  font-weight: 650;
}

.learning-foot {
  margin: 1px 0 0;
  color: var(--text-faint);
  font-size: 10.5px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}

.learning-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
}

.learning-actions :deep(.app-button) {
  min-height: 32px;
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 11.5px;
}

.learning-pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-top: 14px;
  padding-top: 13px;
  border-top: 1px solid var(--divider);
  color: var(--text-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.sync-history-panel {
  display: grid;
  gap: 4px;
}

.history-empty {
  margin: 0;
  padding: 8px 0 4px;
  color: var(--text-muted);
  font-size: 12px;
}

.sync-history {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.sync-history li {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: var(--ax-surface-2);
}

.history-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}

.history-head strong {
  color: var(--text);
  font-size: 12px;
}

.history-time {
  color: var(--text-faint);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.sync-history p {
  margin: 0;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.sync-history .history-error {
  color: var(--error);
}

.review-dialog {
  display: grid;
  gap: 13px;
}

.review-target {
  display: grid;
  gap: 3px;
  padding: 10px 12px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: var(--surface-2);
}

.review-target strong {
  color: var(--text);
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.review-target span,
.review-target small {
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.review-target small {
  color: var(--warn);
}

.review-note-field {
  display: grid;
  gap: 6px;
  color: var(--text-soft);
  font-size: 12px;
  font-weight: 630;
}

.review-note-field textarea {
  width: 100%;
  min-height: 104px;
  padding: 9px 11px;
  border: 1px solid var(--divider);
  border-radius: 12px;
  outline: none;
  background: var(--input-bg);
  color: var(--text);
  font: inherit;
  font-size: 13px;
  font-weight: 400;
  line-height: 1.6;
  resize: vertical;
}

.review-note-field textarea:focus {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 20%, transparent);
  outline-offset: 1px;
}

.review-note-field small {
  justify-self: end;
  color: var(--text-faint);
  font-size: 10.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

@media (hover: hover) {
  .learning-row:hover {
    transform: translateY(-1px);
  }
}

@media (max-width: 900px) {
  .learning-row {
    grid-template-columns: 100px minmax(0, 1fr);
  }

  .learning-cover {
    width: 100px;
  }

  .learning-actions {
    grid-column: 1 / -1;
    justify-content: flex-start;
  }
}

@media (max-width: 640px) {
  .sync-panel,
  .learning-list-panel {
    padding: 14px;
  }

  .sync-provider,
  .sync-limit,
  .sync-action {
    flex: 1 1 100%;
    max-width: none;
  }

  .sync-action :deep(.app-button) {
    width: 100%;
  }

  .filter-select {
    flex: 1 1 140px;
  }

  .learning-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    padding: 12px;
  }

  .learning-cover {
    width: 100%;
    max-height: 168px;
    aspect-ratio: 16 / 7;
  }

  .learning-notes {
    grid-template-columns: minmax(0, 1fr);
  }

  .sync-source-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .sync-source-row small {
    grid-column: 1;
  }

  .learning-pager {
    flex-wrap: wrap;
  }

  .review-note-field textarea {
    font-size: 16px;
  }
}

@media (max-width: 360px) {
  .learning-pager {
    display: grid;
    grid-template-columns: 1fr;
  }

  .learning-pager :deep(.app-button) {
    width: 100%;
  }
}

@media (pointer: coarse) {
  .learning-actions :deep(.app-button),
  .filter-select :deep(.select-control),
  .sync-provider :deep(.select-control) {
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .learning-row {
    transition: none;
  }
}
</style>
