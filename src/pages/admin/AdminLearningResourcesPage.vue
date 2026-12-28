<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import AdminPageHeader from '../../features/admin/AdminPageHeader.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import BilibiliImportPanel from '../../features/admin/BilibiliImportPanel.vue'
import LearningCollectionDrawer from '../../features/admin/LearningCollectionDrawer.vue'
import LearningTagEditor from '../../features/admin/LearningTagEditor.vue'
import {
  adminErrorMessage,
  isRequestAborted,
} from '../../features/admin/api'
import { formatDateTime, type AdminTone } from '../../features/admin/format'
import { verifyBilibiliPlayback } from '../../features/admin/bilibili'
import {
  fetchLearningResources,
  fetchLearningSyncJobs,
  learningDecisionLabels,
  learningIssueLabels,
  learningProviderLabels,
  learningReviewLabels,
  learningSyncStatusLabels,
  learningVideoStatusLabels,
  listAdminLearningTags,
  triggerLearningSync,
  updateLearningCollectionReview,
  type LearningDecision,
  type LearningResource,
  type LearningResourceGroup,
  type LearningResourcePage,
  type LearningReviewStatus,
  type LearningSyncJob,
  type LearningSyncProvider,
  type LearningSyncSource,
  type LearningSyncStatus,
} from '../../features/admin/learning'

type Scope = 'all' | 'pending' | 'shortlist' | 'rejected'
type LearningTab = 'review' | 'import'

const DEFAULT_PAGE_SIZE = 12
const activeTab = ref<LearningTab>('review')
const syncProvider = ref<LearningSyncProvider>('all')
const limitInput = ref('10')
const syncOpen = ref(false)
const isSyncing = ref(false)
const syncNotice = ref('')
const syncError = ref('')
const syncSources = ref<LearningSyncSource[]>([])

const tagTerms = ref<string[]>([])
const termsRetry = ref(0)
let termsController: AbortController | undefined

const keywordDraft = ref('')
const appliedKeyword = ref('')
const scope = ref<Scope>('all')
const decision = ref('all')
const reviewStatus = ref('all')
const tagFilter = ref('all')
const filterProvider = ref('all')
const page = ref(1)
const retry = ref(0)

const pageData = ref<LearningResourcePage | null>(null)
const isLoading = ref(false)
const error = ref('')
const notice = ref('')
const detailCollectionId = ref('')
const detailSnapshot = ref<LearningResourceGroup | null>(null)
const brokenCovers = reactive(new Set<string>())

const jobs = ref<LearningSyncJob[]>([])
const isLoadingJobs = ref(false)
const jobsError = ref('')
const jobsRetry = ref(0)

const reviewTarget = ref<LearningResourceGroup | null>(null)
const reviewAction = ref<LearningReviewStatus>('approved')
const reviewNote = ref('')
const isReviewing = ref(false)
const reviewError = ref('')
const verification = reactive<Record<string, { state: 'busy' | 'ok' | 'error'; message: string }>>({})

let activeController: AbortController | undefined
let jobsController: AbortController | undefined
const verifyControllers = new Map<string, AbortController>()
let requestSequence = 0

const syncLimit = computed<number | null>(() => {
  const parsed = Number(limitInput.value)
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 30 ? parsed : null
})

const detailGroup = computed(() => {
  if (!detailCollectionId.value) return null
  return pageData.value?.items.find(item => item.collectionId === detailCollectionId.value)
    ?? detailSnapshot.value
})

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

const primaryTabs = computed(() => [
  {
    value: 'review',
    label: '资源审核',
    badge: summary.value.total,
    id: 'learning-tab-review',
    controls: 'learning-review-panel',
  },
  {
    value: 'import',
    label: '资源导入',
    id: 'learning-tab-import',
    controls: 'learning-import-panel',
  },
])

const scopeOptions = computed(() => [
  { value: 'all', label: '全部', badge: summary.value.total },
  { value: 'pending', label: '待人工复核', badge: summary.value.pendingReview },
  { value: 'shortlist', label: '机器初筛通过', badge: summary.value.shortlisted },
  { value: 'rejected', label: '机器已剔除', badge: summary.value.rejected },
])

const tagOptions = computed(() => {
  const names = new Set<string>([
    ...(pageData.value?.availableTags ?? []),
    ...tagTerms.value,
  ])
  if (tagFilter.value !== 'all') names.add(tagFilter.value)
  return [
    { value: 'all', label: '全部标签' },
    ...[...names].map(name => ({ value: name, label: name })),
  ]
})

const tagDictionary = computed(() => [...new Set([
  ...tagTerms.value,
  ...(pageData.value?.availableTags ?? []),
])])

const providerOptions = [
  { value: 'all', label: '全部来源' },
  { value: 'mit_learn', label: 'MIT Learn' },
  { value: 'oersi', label: 'OERSI' },
  { value: 'bilibili', label: '哔哩哔哩' },
]

const syncProviderOptions = [
  { value: 'all', label: 'MIT Learn + OERSI' },
  { value: 'mit_learn', label: '仅 MIT Learn' },
  { value: 'oersi', label: '仅 OERSI' },
]

const totalPages = computed(() => {
  if (!pageData.value) return 1
  return Math.max(1, Math.ceil(pageData.value.total / pageData.value.pageSize))
})

const reviewTitle = computed(() => {
  const count = reviewTarget.value?.episodeCount ?? 1
  const isCollection = count > 1
  if (reviewAction.value === 'approved') {
    return isCollection ? `人工通过该合集（共 ${count} 集）` : '人工通过该学习资源'
  }
  if (reviewAction.value === 'rejected') {
    return isCollection ? `退回该合集（共 ${count} 集）` : '退回该学习资源'
  }
  return isCollection ? `恢复该合集为待人工复核（共 ${count} 集）` : '恢复为待人工复核'
})

const reviewDescription = computed(() => {
  const target = reviewTarget.value
  const count = target?.episodeCount ?? 1
  const isCollection = count > 1
  if (reviewAction.value === 'approved') {
    if (target?.provider === 'bilibili') {
      if (isCollection) {
        return `通过后合集内全部 ${count} 集都会进入用户端学习资源列表，不再自动做播放验证；如需确认播放可用，请展开分集明细逐集点击“验证播放”。请同时确认合集来源、标签和原视频信息。`
      }
      return '通过后资源会进入用户端学习资源列表，不再自动做播放验证；如需确认播放可用，请展开分集明细点击“验证播放”。请同时确认来源、标签和原视频信息。'
    }
    if (isCollection) {
      return `通过后合集内全部 ${count} 集都会进入用户端学习资源列表，请确认来源、标签、许可和视频入口与合集记录一致。`
    }
    return '通过后资源会进入用户端学习资源列表，请确认来源、标签、许可和视频入口与当前记录一致。'
  }
  if (reviewAction.value === 'rejected') {
    if (isCollection) {
      return `退回不会删除来源记录，合集内全部 ${count} 集都会标记为人工退回并保留在后台，便于追踪覆盖缺口。`
    }
    return '退回不会删除来源记录，资源仍保留在后台，便于追踪覆盖缺口。'
  }
  if (isCollection) {
    return `该操作会清除合集内全部 ${count} 集当前的人工审核结论，将整个合集放回待复核队列。`
  }
  return '该操作会清除当前人工审核结论，将资源放回待复核队列。'
})

const reviewConfirmLabel = computed(() => {
  const count = reviewTarget.value?.episodeCount ?? 1
  const suffix = count > 1 ? `（${count} 集）` : ''
  if (reviewAction.value === 'approved') return '确认通过' + suffix
  if (reviewAction.value === 'rejected') return '确认退回' + suffix
  return '恢复待复核' + suffix
})

const reviewVariant = computed(() => {
  if (reviewAction.value === 'rejected') return 'danger' as const
  if (reviewAction.value === 'pending') return 'plain' as const
  return 'primary' as const
})

function httpsURL(value: string): string {
  return /^https:\/\//i.test(value) ? value : ''
}

function safeImage(group: LearningResourceGroup): string {
  if (brokenCovers.has(group.collectionId)) return ''
  return httpsURL(group.imageUrl)
}

function issueLabel(issue: string): string {
  return learningIssueLabels[issue] ?? issue
}

function freeStatusLabel(value: string): string {
  if (value === 'yes') return '免费'
  if (value === 'no') return '非免费'
  return '费用待核实'
}

function videoLabel(item: LearningResource): string {
  if (item.provider === 'bilibili') {
    return item.videoStatus === 'available' ? '播放已验证' : '待播放验证'
  }
  return learningVideoStatusLabels[item.videoStatus] ?? item.videoStatus ?? '视频待核实'
}

function videoAccessLabel(item: LearningResource): string {
  if (item.provider === 'bilibili') return '房间内实时解析'
  if (item.videoAccess === 'direct') return 'MP4 直链'
  if (item.videoAccess === 'embed') return '嵌入'
  if (item.videoAccess === 'page') return '课节页'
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

function resourceMeta(
  item: Pick<LearningResourceGroup, 'provider' | 'organization' | 'resourceType' | 'language'>,
): string {
  return [
    learningProviderLabels[item.provider],
    item.organization,
    item.resourceType,
    languageLabel(item.language),
  ].filter(Boolean).join(' · ')
}

function groupKindLabel(group: LearningResourceGroup): string {
  if (group.provider === 'bilibili') return `合集 · ${group.episodeCount} 集`
  return '单资源'
}

function coverCountLabel(group: LearningResourceGroup): string {
  if (group.provider === 'bilibili') return `${group.episodeCount} 集`
  return '单资源'
}

function groupReviewLabel(group: LearningResourceGroup): string {
  if (group.reviewStatus === 'pending' && group.episodeCount > 1) {
    if (group.pendingCount > 0 && group.pendingCount < group.episodeCount) {
      return `待人工复核（${group.pendingCount}/${group.episodeCount} 待审）`
    }
    if (group.pendingCount === 0 && group.approvedCount > 0 && group.rejectedCount > 0) {
      return `待人工复核（${group.approvedCount} 通过 · ${group.rejectedCount} 退回）`
    }
  }
  return learningReviewLabels[group.reviewStatus]
}

function hasGroupVideo(group: LearningResourceGroup): boolean {
  if (group.provider === 'bilibili') return group.videoAvailableCount > 0
  return group.episodes[0]?.videoStatus === 'available'
}

function groupVideoEvidence(group: LearningResourceGroup): string {
  if (group.provider === 'bilibili') {
    return `视频可用 ${group.videoAvailableCount} / ${group.episodeCount} 集`
  }
  const first = group.episodes[0]
  return first ? videoLabel(first) : '视频状态待核实'
}

function groupVideoAccess(group: LearningResourceGroup): string {
  if (group.provider === 'bilibili') return '房间内实时解析'
  const first = group.episodes[0]
  return first ? videoAccessLabel(first) : '入口待核实'
}

function openCollectionDrawer(group: LearningResourceGroup) {
  detailCollectionId.value = group.collectionId
  detailSnapshot.value = group
}

function closeCollectionDrawer(open: boolean) {
  if (open) return
  detailCollectionId.value = ''
  detailSnapshot.value = null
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

async function loadResources(signal: AbortSignal) {
  const sequence = ++requestSequence
  isLoading.value = true
  error.value = ''
  try {
    const result = await fetchLearningResources({
      q: appliedKeyword.value,
      tag: tagFilter.value,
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

watch([appliedKeyword, scope, decision, reviewStatus, tagFilter, filterProvider, page, retry], async (_, __, cleanup) => {
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  cleanup(() => controller.abort())
  await loadResources(controller.signal)
}, { immediate: true })

watch(termsRetry, async (_, __, cleanup) => {
  termsController?.abort()
  const controller = new AbortController()
  termsController = controller
  cleanup(() => controller.abort())
  try {
    const result = await listAdminLearningTags(controller.signal)
    if (!controller.signal.aborted) tagTerms.value = result
  } catch {
    // 标签词条读取失败不阻塞资源列表，仍可使用资源已有标签筛选。
  }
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
    if (!controller.signal.aborted && !isRequestAborted(cause)) jobsError.value = adminErrorMessage(cause)
  } finally {
    if (jobsController === controller) isLoadingJobs.value = false
  }
}, { immediate: true })

onUnmounted(() => {
  activeController?.abort()
  termsController?.abort()
  jobsController?.abort()
  for (const controller of verifyControllers.values()) controller.abort()
  verifyControllers.clear()
})

function changeTab(value: string) {
  if (value === 'review' || value === 'import') activeTab.value = value
}

function changeScope(value: string) {
  if (value !== 'all' && value !== 'pending' && value !== 'shortlist' && value !== 'rejected') return
  scope.value = value
  page.value = 1
  if (value === 'all') {
    decision.value = 'all'
    reviewStatus.value = 'all'
  } else if (value === 'pending') {
    decision.value = 'all'
    reviewStatus.value = 'pending'
  } else if (value === 'shortlist') {
    decision.value = 'shortlist'
    reviewStatus.value = 'all'
  } else {
    decision.value = 'rejected'
    reviewStatus.value = 'all'
  }
}

function submitSearch() {
  const next = keywordDraft.value.trim()
  if (next === appliedKeyword.value && page.value === 1) retry.value++
  else {
    appliedKeyword.value = next
    page.value = 1
  }
}

function resetFilters() {
  keywordDraft.value = ''
  appliedKeyword.value = ''
  tagFilter.value = 'all'
  filterProvider.value = 'all'
  changeScope('all')
  retry.value++
}

function reloadAll() {
  notice.value = ''
  retry.value++
  termsRetry.value++
  jobsRetry.value++
}

function handleBilibiliImported() {
  page.value = 1
  retry.value++
  termsRetry.value++
  notice.value = '已导入 B 站学习资源，手动导入已记为人工审核通过。'
}

async function verifyPlayback(item: LearningResource) {
  if (verification[item.id]?.state === 'busy') return
  verifyControllers.get(item.id)?.abort()
  const controller = new AbortController()
  verifyControllers.set(item.id, controller)
  verification[item.id] = { state: 'busy', message: '正在解析并探测播放地址…' }
  try {
    const result = await verifyBilibiliPlayback(item.id, controller.signal)
    const seconds = Math.round(result.durationMs / 1000)
    verification[item.id] = {
      state: result.playable ? 'ok' : 'error',
      message: result.playable
        ? `播放验证通过：${result.delivery.toUpperCase()}${result.qualityLabel ? ' · ' + result.qualityLabel : ''} · ${seconds} 秒`
        : '当前视频没有可播放的媒体地址',
    }
    if (result.playable) retry.value++
  } catch (cause) {
    if (!controller.signal.aborted && !isRequestAborted(cause)) {
      verification[item.id] = { state: 'error', message: adminErrorMessage(cause) }
    }
  } finally {
    if (verifyControllers.get(item.id) === controller) verifyControllers.delete(item.id)
  }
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
    const counts = `评估 ${result.job.evaluated} 条，初筛 ${result.job.shortlisted}，待复核 ${result.job.needsReview}，剔除 ${result.job.rejected}，写入或更新 ${result.upserted} 条。`
    if (result.job.status === 'success') syncNotice.value = '同步完成：' + counts
    else if (result.job.status === 'partial') {
      syncNotice.value = '同步部分完成：可用来源已落库。' + counts
      syncError.value = result.job.errorMessage || '部分来源连接失败，可稍后重试。'
    } else {
      syncNotice.value = '本次同步未取得可用资源。'
      syncError.value = result.job.errorMessage || '来源连接失败，请稍后重试。'
    }
    page.value = 1
    retry.value++
    termsRetry.value++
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

function openReview(group: LearningResourceGroup, action: LearningReviewStatus) {
  reviewTarget.value = group
  reviewAction.value = action
  reviewNote.value = group.reviewNote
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
    await updateLearningCollectionReview(target.collectionId, {
      reviewStatus: reviewAction.value,
      reviewNote: reviewNote.value,
      revision: target.revision,
    })
    const scope = target.episodeCount > 1
      ? `合集「${target.title}」内 ${target.episodeCount} 集`
      : `「${target.title}」`
    notice.value = `已将${scope}标记为${learningReviewLabels[reviewAction.value]}。`
    reviewTarget.value = null
    retry.value++
  } catch (cause) {
    if (!isRequestAborted(cause)) reviewError.value = adminErrorMessage(cause)
  } finally {
    isReviewing.value = false
  }
}

function handleTagsSaved(payload: { collectionId: string; tags: string[]; revision: number }) {
  const data = pageData.value
  if (data) {
    let changed = false
    const items = data.items.map(item => {
      if (item.collectionId !== payload.collectionId) return item
      changed = true
      return { ...item, tags: [...payload.tags], revision: payload.revision }
    })
    if (changed) pageData.value = { ...data, items }
  }
  if (detailSnapshot.value?.collectionId === payload.collectionId) {
    detailSnapshot.value = { ...detailSnapshot.value, tags: [...payload.tags], revision: payload.revision }
  }
  termsRetry.value++
}

function goToPage(next: number) {
  const bounded = Math.min(totalPages.value, Math.max(1, next))
  if (bounded !== page.value) page.value = bounded
}
</script>

<template>
  <main class="learning-admin">
    <AdminPageHeader title="学习资源">
      <template #meta>
        <p class="learning-header-meta">
          <span class="learning-live-dot" aria-hidden="true"></span>
          <span>后台工作台</span>
          <span aria-hidden="true">·</span>
          <span>共 {{ summary.total }} 个审核单元</span>
          <span aria-hidden="true">·</span>
          <span>{{ summary.videoAvailable }} 个含可用视频</span>
        </p>
      </template>
      <template #actions>
        <AppButton
          variant="bare"
          class="learning-refresh"
          :class="{ 'is-spinning': isLoading }"
          :aria-label="isLoading ? '正在刷新学习资源' : '刷新学习资源'"
          title="刷新"
          @click="reloadAll"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M20 11a8 8 0 1 0-2.3 6.7" />
            <path d="M20 4v7h-7" />
          </svg>
        </AppButton>
      </template>
    </AdminPageHeader>

    <div class="learning-tabs">
      <SlidingSegmented
        :model-value="activeTab"
        :options="primaryTabs"
        label="学习资源功能"
        variant="underline"
        layout="auto"
        @update:model-value="changeTab"
      />
    </div>

    <div v-if="notice || (error && activeTab === 'review')" class="learning-feedback">
      <p v-if="notice" class="learning-notice" role="status">{{ notice }}</p>
      <p v-if="error && activeTab === 'review'" class="learning-error" role="alert">{{ error }}</p>
    </div>

    <section
      v-show="activeTab === 'import'"
      id="learning-import-panel"
      class="learning-panel import-panel"
      role="tabpanel"
      aria-labelledby="learning-tab-import"
    >
      <BilibiliImportPanel
        :available-tags="tagDictionary"
        @imported="handleBilibiliImported"
      >
        <template #sync>
          <div class="sync-launcher">
            <button
              type="button"
              class="sync-trigger"
              :aria-expanded="syncOpen"
              aria-controls="learning-sync-panel"
              @click="syncOpen = !syncOpen"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M20 11a8 8 0 1 0-2.3 6.7" />
                <path d="M20 4v7h-7" />
              </svg>
              <span>同步 MIT / OERSI 目录</span>
              <svg class="sync-chevron" :class="{ 'is-open': syncOpen }" viewBox="0 0 24 24" aria-hidden="true">
                <path d="m7 10 5 5 5-5" />
              </svg>
            </button>
          </div>

          <section
            v-if="syncOpen"
            id="learning-sync-panel"
            class="sync-section"
            aria-labelledby="learning-sync-title"
          >
            <h2 id="learning-sync-title">同步目录</h2>
            <div class="sync-controls">
              <div class="sync-field">
                <span>数据来源</span>
                <AppSelect
                  label="学习资源数据来源"
                  :value="syncProvider"
                  :options="syncProviderOptions"
                  :disabled="isSyncing"
                  @select="value => { if (value === 'all' || value === 'mit_learn' || value === 'oersi') syncProvider = value }"
                />
              </div>
              <label class="sync-field sync-limit">
                <span>每类上限（1–30）</span>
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
              <AppButton :busy="isSyncing" :disabled="syncLimit === null" @click="syncLearning">
                {{ isSyncing ? '正在同步…' : '开始同步' }}
              </AppButton>
            </div>
            <p v-if="syncLimit === null" class="learning-error" role="alert">每类抓取上限必须是 1 到 30 的整数。</p>
            <p v-if="syncNotice" class="learning-notice" role="status">{{ syncNotice }}</p>
            <p v-if="syncError" class="learning-error" role="alert">{{ syncError }}</p>
            <div v-if="syncSources.length" class="sync-source-list" aria-label="本次同步来源结果">
              <div v-for="source in syncSources" :key="source.provider" class="sync-source-row">
                <strong>{{ learningProviderLabels[source.provider] }}</strong>
                <span>评估 {{ source.evaluated }} · 初筛 {{ source.shortlisted }} · 待复核 {{ source.needsReview }} · 剔除 {{ source.rejected }}</span>
                <small v-if="source.error">{{ source.error }}</small>
              </div>
            </div>
            <details class="sync-history">
              <summary>最近同步记录（{{ jobs.length }}）</summary>
              <p v-if="jobsError" class="learning-error" role="alert">{{ jobsError }}</p>
              <p v-else-if="isLoadingJobs && !jobs.length" class="sync-empty">正在读取同步记录…</p>
              <p v-else-if="!jobs.length" class="sync-empty">暂无同步记录。</p>
              <ul v-else>
                <li v-for="job in jobs.slice(0, 5)" :key="job.id">
                  <AdminStatusPill :label="learningSyncStatusLabels[job.status]" :tone="syncTone(job.status)" />
                  <strong>{{ learningProviderLabels[job.provider] }}</strong>
                  <span>{{ formatDateTime(job.startedAtMs) }}</span>
                  <small>评估 {{ job.evaluated }} · 写入 {{ job.upserted }} · 待复核 {{ job.needsReview }}</small>
                </li>
              </ul>
            </details>
          </section>
        </template>
      </BilibiliImportPanel>
    </section>

    <section
      v-show="activeTab === 'review'"
      id="learning-review-panel"
      class="learning-panel review-panel"
      role="tabpanel"
      aria-labelledby="learning-tab-review"
    >
      <div class="review-toolbar">
        <div class="status-tabs">
          <SlidingSegmented
            :model-value="scope"
            :options="scopeOptions"
            label="学习资源状态"
            variant="underline"
            layout="auto"
            mode="toggle"
            @update:model-value="changeScope"
          />
        </div>

        <form class="filter-bar" role="search" @submit.prevent="submitSearch">
          <div class="resource-search">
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
              placeholder="筛选标题、机构、来源编号或简介"
            >
            <AppButton v-if="keywordDraft || appliedKeyword" variant="bare" @click="keywordDraft = ''; submitSearch()">清除</AppButton>
          </div>
          <div class="filter-select">
            <AppSelect
              label="来源筛选"
              :value="filterProvider"
              :options="providerOptions"
              @select="value => { filterProvider = value; page = 1 }"
            />
          </div>
          <div class="filter-select filter-tag">
            <AppSelect
              label="标签筛选"
              :value="tagFilter"
              :options="tagOptions"
              @select="value => { tagFilter = value; page = 1 }"
            />
          </div>
          <AppButton variant="plain" type="submit">搜索</AppButton>
          <AppButton variant="plain" @click="resetFilters">重置</AppButton>
        </form>
      </div>

      <div class="result-summary">
        <span>当前筛选 {{ pageData?.total ?? 0 }} 个审核单元 · 第 {{ page }} / {{ totalPages }} 页</span>
        <span>审核与标签按合集统一生效，展开可逐集核对</span>
      </div>

      <div v-if="isLoading && !pageData" class="learning-state" role="status">正在读取学习资源…</div>
      <div v-else-if="error && !pageData" class="learning-state is-error" role="alert">
        <span>{{ error }}</span>
        <AppButton variant="plain" @click="retry++">重试</AppButton>
      </div>
      <div v-else-if="pageData && !pageData.items.length" class="learning-state">
        <span>当前条件下没有学习资源。</span>
        <AppButton variant="plain" @click="resetFilters">清除筛选</AppButton>
      </div>
      <ul v-else-if="pageData" class="resource-list" :class="{ 'is-refreshing': isLoading }">
        <li v-for="group in pageData.items" :key="group.collectionId" class="resource-row">
          <article class="resource-entry">
            <div class="resource-cover">
              <img
                v-if="safeImage(group)"
                :src="safeImage(group)"
                alt=""
                loading="lazy"
                referrerpolicy="no-referrer"
                @error="brokenCovers.add(group.collectionId)"
              >
              <span v-else class="cover-fallback" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M4 5.5h6.5A2.5 2.5 0 0 1 13 8v10.5a2.5 2.5 0 0 0-2.5-2.5H4V5.5Z" />
                  <path d="M20 5.5h-6.5A2.5 2.5 0 0 0 11 8v10.5a2.5 2.5 0 0 1 2.5-2.5H20V5.5Z" />
                </svg>
              </span>
              <span class="cover-provider" :class="'is-' + group.provider">
                {{ learningProviderLabels[group.provider] }}
              </span>
              <span class="cover-count">{{ coverCountLabel(group) }}</span>
            </div>

            <div class="resource-main">
              <div class="resource-heading">
                <h2>
                  <a
                    v-if="httpsURL(group.url)"
                    :href="httpsURL(group.url)"
                    target="_blank"
                    rel="noopener noreferrer"
                    :aria-label="'打开来源：' + group.title + '（新窗口）'"
                  >{{ group.title }}</a>
                  <span v-else>{{ group.title }}</span>
                </h2>
                <div class="resource-state-line">
                  <AdminStatusPill
                    :label="learningDecisionLabels[group.decision]"
                    :tone="decisionTone(group.decision)"
                  />
                  <AdminStatusPill
                    :label="groupReviewLabel(group)"
                    :tone="reviewTone(group.reviewStatus)"
                  />
                </div>
              </div>

              <p class="resource-meta">
                <span class="provider-name">{{ groupKindLabel(group) }}</span>
                <span>{{ group.organization || '机构待核实' }}</span>
                <span>{{ group.resourceType || '类型待核实' }}</span>
                <span v-if="languageLabel(group.language)">{{ languageLabel(group.language) }}</span>
                <span>{{ freeStatusLabel(group.freeStatus) }}</span>
                <span>{{ group.licenseCode || '许可待核实' }}</span>
              </p>

              <p class="resource-description">{{ group.description || '该学习资源暂未提供简介。' }}</p>

              <p class="resource-evidence">
                <span class="video-status" :class="{ 'is-available': hasGroupVideo(group) }">
                  <i aria-hidden="true"></i>{{ groupVideoEvidence(group) }}
                </span>
                <span>{{ groupVideoAccess(group) }}</span>
                <span v-if="group.topics.length" class="resource-topics">来源主题：{{ group.topics.slice(0, 3).join('、') }}</span>
              </p>

              <div class="resource-footer">
                <div class="resource-tags">
                  <LearningTagEditor
                    :group="group"
                    :options="tagDictionary"
                    @saved="handleTagsSaved"
                  />
                </div>
                <div class="resource-links">
                  <AppButton
                    variant="bare"
                    aria-haspopup="dialog"
                    aria-controls="learning-collection-drawer"
                    :aria-expanded="detailGroup?.collectionId === group.collectionId"
                    @click="openCollectionDrawer(group)"
                  >
                    分集明细（{{ group.episodeCount }}）
                  </AppButton>
                </div>
              </div>
            </div>

            <div class="resource-actions" :aria-label="group.title + '人工复核操作'">
              <AppButton
                v-if="group.reviewStatus !== 'approved'"
                :aria-label="'人工通过：' + group.title + (group.episodeCount > 1 ? '（全合集）' : '')"
                @click="openReview(group, 'approved')"
              >{{ group.episodeCount > 1 ? '通过合集' : '通过' }}</AppButton>
              <AppButton
                v-if="group.reviewStatus !== 'rejected'"
                variant="plain"
                :aria-label="'退回：' + group.title + (group.episodeCount > 1 ? '（全合集）' : '')"
                @click="openReview(group, 'rejected')"
              >{{ group.episodeCount > 1 ? '退回合集' : '退回' }}</AppButton>
              <AppButton
                v-if="group.reviewStatus !== 'pending'"
                variant="bare"
                :aria-label="'恢复待审：' + group.title + (group.episodeCount > 1 ? '（全合集）' : '')"
                @click="openReview(group, 'pending')"
              >恢复待审</AppButton>
              <span v-if="group.episodeCount > 1" class="group-scope-hint">作用于全 {{ group.episodeCount }} 集</span>
            </div>
          </article>
        </li>
      </ul>

      <nav v-if="pageData && pageData.total > pageData.pageSize" class="resource-pager" aria-label="学习资源分页">
        <AppButton variant="plain" :disabled="page <= 1 || isLoading" @click="goToPage(page - 1)">上一页</AppButton>
        <span>第 {{ page }} / {{ totalPages }} 页</span>
        <AppButton variant="plain" :disabled="page >= totalPages || isLoading" @click="goToPage(page + 1)">下一页</AppButton>
      </nav>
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
          <span>{{ groupKindLabel(reviewTarget) }} · {{ groupReviewLabel(reviewTarget) }}</span>
          <span class="review-target-tags">
            <template v-if="reviewTarget.tags.length">{{ reviewTarget.tags.join(' · ') }}</template>
            <template v-else>{{ reviewTarget.episodeCount > 1 ? '尚未设置统一标签' : '尚未设置标签' }}</template>
          </span>
          <small v-if="reviewTarget.decision === 'rejected' && reviewAction === 'approved'">
            机器判定为已剔除，人工通过不会修改机器证据，仅记录人工复核结论。
          </small>
          <small v-if="reviewTarget.episodeCount > 1" class="review-target-scope">
            本次操作将同时覆盖合集内全部 {{ reviewTarget.episodeCount }} 集。
          </small>
        </div>
        <label class="review-note-field">
          <span>复核备注（可选，最多 1000 字）</span>
          <textarea
            v-model="reviewNote"
            rows="4"
            maxlength="1000"
            placeholder="例如：已核对原始课程页，标签、许可和视频入口一致。"
            :disabled="isReviewing"
          />
          <small>{{ reviewNote.length }} / 1000</small>
        </label>
        <p v-if="reviewError" class="learning-error" role="alert">{{ reviewError }}。如果记录已变化，请关闭后刷新再试。</p>
      </div>
    </ConfirmDialog>

    <LearningCollectionDrawer
      :open="detailGroup !== null"
      :group="detailGroup"
      :verification="verification"
      @update:open="closeCollectionDrawer"
      @verify="verifyPlayback"
    />
  </main>
</template>

<style scoped>
.learning-admin {
  display: grid;
  gap: 12px;
  min-width: 0;
}

.learning-admin :deep(.admin-page-header) {
  align-items: center;
  gap: 8px 14px;
}

.learning-admin :deep(.admin-page-header h1) {
  font-size: 18px;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -.02em;
}

.learning-header-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 6px;
  margin: 5px 0 0;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.45;
  font-variant-numeric: tabular-nums;
}

.learning-live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--green);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--green) 14%, transparent);
}

.learning-refresh {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 1px solid var(--divider);
  border-radius: 9px;
  color: var(--text-muted);
}

.learning-refresh svg {
  width: 16px;
  height: 16px;
}

.learning-refresh.is-spinning svg {
  animation: learning-refresh-spin .8s linear infinite;
}

@keyframes learning-refresh-spin {
  to { transform: rotate(360deg); }
}

.learning-tabs {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 14px;
  min-width: 0;
}

.learning-tabs :deep(.sliding-segments) {
  width: max-content;
  max-width: 100%;
}

.learning-tabs :deep(.segment-button) {
  min-height: 36px;
  padding: 0 12px 8px;
  font-size: 12.5px;
}

.learning-tabs :deep(.segment-badge) {
  background: var(--surface-2);
}

.learning-feedback {
  display: grid;
  gap: 6px;
}

.learning-notice,
.learning-error {
  margin: 0;
  padding: 7px 10px;
  border-left: 2px solid color-mix(in srgb, var(--green) 62%, transparent);
  border-radius: 0 6px 6px 0;
  background: color-mix(in srgb, var(--green-bg) 48%, transparent);
  color: var(--green);
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.learning-error {
  border-left-color: color-mix(in srgb, var(--danger) 68%, transparent);
  background: color-mix(in srgb, var(--danger-bg) 48%, transparent);
  color: var(--danger);
}

.learning-panel {
  display: grid;
  gap: 10px;
  min-width: 0;
}

.sync-launcher {
  display: flex;
  align-items: center;
  min-width: 0;
}

.sync-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 4px 10px;
  border: 1px solid var(--divider);
  border-radius: 9px;
  background: var(--surface);
  color: var(--text-soft);
  font: inherit;
  font-size: 11.5px;
  font-weight: 620;
  line-height: 1.2;
  transition: border-color 160ms ease, background-color 160ms ease, color 160ms ease;
}

.sync-trigger > svg:first-child {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.sync-chevron {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 180ms var(--ease);
}

.sync-chevron.is-open {
  transform: rotate(180deg);
}

.sync-trigger:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}

.sync-section {
  display: grid;
  gap: 9px;
  min-width: 0;
  padding: 11px 12px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: color-mix(in srgb, var(--surface) 64%, transparent);
}

.sync-section h2 {
  margin: 0;
  color: var(--text);
  font-size: 12.5px;
  font-weight: 680;
  line-height: 1.4;
}

.sync-controls {
  display: grid;
  grid-template-columns: minmax(170px, 1fr) 132px auto;
  align-items: end;
  gap: 9px;
}

.sync-field {
  display: grid;
  gap: 5px;
  min-width: 0;
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 620;
}

.sync-field :deep(.select-control) {
  width: 100%;
  min-height: 36px;
  border-radius: 10px;
  font-size: 12px;
}

.sync-field input {
  width: 100%;
  min-height: 36px;
  padding: 4px 10px;
  border: 1px solid var(--divider);
  border-radius: 10px;
  outline: none;
  background: var(--input-bg);
  color: var(--text);
  font: inherit;
  font-size: 13px;
}

.sync-field input:focus {
  border-color: var(--link);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 13%, transparent);
}

.sync-source-list {
  display: grid;
  gap: 4px;
}

.sync-source-row {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 9px;
  padding: 7px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 74%, transparent);
  color: var(--text-muted);
  font-size: 11px;
}

.sync-source-row strong {
  color: var(--text);
}

.sync-source-row small {
  flex-basis: 100%;
  color: var(--danger);
}

.sync-history {
  padding-top: 7px;
  border-top: 1px solid var(--divider);
  color: var(--text-muted);
  font-size: 11px;
}

.sync-history summary {
  width: fit-content;
  color: var(--text-soft);
  cursor: pointer;
}

.sync-history ul {
  display: grid;
  gap: 2px;
  margin: 7px 0 0;
  padding: 0;
  list-style: none;
}

.sync-history li {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  padding: 7px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 68%, transparent);
}

.sync-history li strong {
  color: var(--text);
}

.sync-history li small {
  flex-basis: 100%;
}

.sync-empty {
  margin: 8px 0 0;
}

.review-toolbar {
  display: grid;
  gap: 10px;
  min-width: 0;
}

.status-tabs {
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.status-tabs::-webkit-scrollbar {
  display: none;
}

.status-tabs :deep(.sliding-segments) {
  width: max-content;
}

.filter-bar {
  display: grid;
  grid-template-columns: minmax(220px, 1fr) 144px 144px auto auto;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding-top: 2px;
}

.resource-search {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  min-height: 38px;
  padding: 0 9px 0 12px;
  border: 1px solid var(--divider);
  border-radius: 13px;
  background: var(--input-bg);
}

.resource-search:focus-within {
  border-color: var(--link);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 12%, transparent);
}

.resource-search svg {
  width: 14px;
  height: 14px;
  flex: none;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.8;
  stroke-linecap: round;
}

.resource-search input {
  flex: 1;
  align-self: stretch;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
}

.resource-search input::placeholder {
  color: var(--text-faint);
}

.resource-search :deep(.bare-control) {
  flex: none;
  min-height: 26px;
  padding: 2px 5px;
  color: var(--link);
  font-size: 11px;
}

.filter-select {
  min-width: 0;
}

.filter-select :deep(.select-control) {
  width: 100%;
  min-height: 38px;
  border-radius: 13px;
  font-size: 12px;
}

.filter-bar > :deep(.app-button) {
  min-height: 38px;
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 12px;
}

.result-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 12px;
  padding-top: 2px;
  color: var(--text-muted);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.learning-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 180px;
  padding: 24px;
  border-top: 1px solid var(--divider);
  border-bottom: 1px solid var(--divider);
  color: var(--text-muted);
  font-size: 13px;
  text-align: center;
}

.learning-state.is-error {
  color: var(--danger);
}

.resource-list {
  margin: 0;
  padding: 0;
  border-top: 1px solid var(--divider);
  list-style: none;
  transition: opacity 180ms ease;
}

.resource-list.is-refreshing {
  opacity: .55;
  pointer-events: none;
}

.resource-row {
  min-width: 0;
  border-bottom: 1px solid var(--divider);
}

.resource-entry {
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr) 96px;
  gap: 14px;
  align-items: start;
  min-width: 0;
  padding: 13px 4px;
  transition: background-color 160ms ease;
}

.resource-cover {
  position: relative;
  display: grid;
  place-items: center;
  width: 112px;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border-radius: 7px;
  background: var(--surface-2);
}

.resource-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.cover-fallback {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  color: var(--text-faint);
}

.cover-fallback svg {
  width: 26px;
  height: 26px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.cover-provider {
  position: absolute;
  left: 5px;
  bottom: 5px;
  max-width: calc(100% - 10px);
  padding: 1px 5px;
  overflow: hidden;
  border-radius: 4px;
  background: rgba(8, 12, 18, .76);
  color: #f4f7fb;
  font-size: 8.5px;
  font-weight: 700;
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
  backdrop-filter: blur(5px);
}

.cover-provider.is-bilibili {
  background: rgba(157, 34, 68, .88);
}

.cover-provider.is-oersi {
  background: rgba(78, 55, 132, .88);
}

.cover-provider.is-mit_learn {
  background: rgba(20, 82, 155, .9);
}

.cover-count {
  position: absolute;
  top: 5px;
  right: 5px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(8, 12, 18, .76);
  color: #f4f7fb;
  font-size: 8.5px;
  font-weight: 700;
  line-height: 1.5;
  white-space: nowrap;
  backdrop-filter: blur(5px);
}

.resource-main {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.resource-heading {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 4px 8px;
  min-width: 0;
}

.resource-heading h2 {
  flex: 1 1 220px;
  min-width: 0;
  margin: 0;
  font-size: 14px;
  font-weight: 680;
  line-height: 1.45;
  letter-spacing: -.01em;
  overflow-wrap: anywhere;
}

.resource-heading h2 a {
  color: var(--text);
  text-decoration: none;
}

.resource-state-line {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  flex: none;
  gap: 5px;
}

.resource-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 7px;
  margin: 0;
  color: var(--text-muted);
  font-size: 10.5px;
  line-height: 1.5;
}

.resource-meta span + span::before {
  margin-right: 7px;
  color: var(--text-faint);
  content: '·';
}

.resource-meta .provider-name {
  color: var(--link);
  font-weight: 680;
}

.resource-description {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  color: var(--text-soft);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.resource-evidence {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 3px 9px;
  margin: 0;
  color: var(--text-faint);
  font-size: 10.5px;
  line-height: 1.5;
}

.video-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--warn);
  font-weight: 620;
}

.video-status i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.video-status.is-available {
  color: var(--green);
}

.verify-needed {
  color: var(--warn);
}

.resource-topics {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.resource-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 5px 12px;
  min-width: 0;
  padding-top: 1px;
}

.resource-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.resource-links {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px;
  margin-left: auto;
}

.resource-links :deep(.bare-control),
.resource-links :deep(.app-button) {
  min-height: 26px;
  padding: 2px 6px;
  border-radius: 7px;
  color: var(--link);
  font-size: 10.5px;
  font-weight: 600;
}

.resource-actions {
  display: grid;
  gap: 6px;
  align-content: start;
}

.resource-actions :deep(.app-button) {
  width: 100%;
  min-height: 32px;
  padding: 3px 8px;
  border-radius: 8px;
  font-size: 11.5px;
  white-space: nowrap;
}

.resource-actions :deep(.bare-control) {
  min-height: 28px;
  padding: 2px 4px;
  color: var(--text-muted);
  font-size: 10.5px;
}

.group-scope-hint {
  color: var(--text-faint);
  font-size: 10px;
  line-height: 1.45;
  text-align: center;
}

.resource-pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding-top: 4px;
  color: var(--text-muted);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.review-dialog {
  display: grid;
  gap: 13px;
}

.review-target {
  display: grid;
  gap: 4px;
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

.review-target-tags {
  color: var(--link) !important;
  font-weight: 620;
}

.review-target small {
  color: var(--warn);
}

.review-target .review-target-scope {
  color: var(--link);
  font-weight: 620;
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
  border-radius: 13px;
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
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 13%, transparent);
}

.review-note-field small {
  justify-self: end;
  color: var(--text-faint);
  font-size: 10.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

@media (hover: hover) {
  .resource-row:hover .resource-entry {
    background: color-mix(in srgb, var(--selection) 24%, transparent);
  }

  .resource-heading h2 a:hover {
    color: var(--link);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

}

@media (max-width: 1024px) {
  .filter-bar {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto auto;
  }

  .resource-search {
    grid-column: 1 / -1;
  }
}

@media (max-width: 900px) {
  .resource-entry {
    grid-template-columns: 96px minmax(0, 1fr);
  }

  .resource-cover {
    width: 96px;
  }

  .resource-actions {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    padding-left: 110px;
  }

  .resource-actions :deep(.app-button) {
    width: auto;
    min-width: 76px;
  }

  .group-scope-hint {
    flex-basis: 100%;
    text-align: left;
  }
}

@media (max-width: 720px) {
  .learning-admin {
    gap: 12px;
  }

  .sync-controls {
    grid-template-columns: minmax(0, 1fr);
  }

  .filter-bar {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }

  .filter-bar > :deep(.app-button) {
    width: 100%;
  }

  .resource-entry {
    grid-template-columns: 88px minmax(0, 1fr);
    gap: 11px;
    padding: 12px 2px;
  }

  .resource-cover {
    width: 88px;
  }

  .resource-heading h2 {
    flex-basis: 100%;
  }

  .resource-actions {
    grid-column: auto;
    padding-left: 99px;
  }

  .resource-search input,
  .sync-field input,
  .review-note-field textarea {
    font-size: 16px;
  }
}

@media (max-width: 480px) {
  .resource-entry {
    grid-template-columns: minmax(0, 1fr);
  }

  .resource-cover {
    width: 100%;
    max-height: 180px;
    aspect-ratio: 16 / 7;
  }

  .resource-actions {
    padding-left: 0;
  }

  .group-scope-hint {
    grid-column: 1 / -1;
  }

  .filter-bar {
    grid-template-columns: minmax(0, 1fr);
  }

  .resource-links {
    margin-left: 0;
  }
}

@media (pointer: coarse) {
  .resource-links :deep(.bare-control),
  .resource-actions :deep(.app-button),
  .resource-actions :deep(.bare-control),
  .filter-bar > :deep(.app-button),
  .sync-field :deep(.select-control),
  .filter-select :deep(.select-control) {
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .resource-list,
  .resource-entry {
    transition: none;
  }
}
</style>
