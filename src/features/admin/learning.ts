import { adminRequest } from './api'

export type LearningProvider = 'mit_learn' | 'oersi' | 'bilibili'
export type LearningSyncProvider = 'all' | 'mit_learn' | 'oersi'
export type LearningDecision = 'shortlist' | 'needs_review' | 'rejected'
export type LearningReviewStatus = 'pending' | 'approved' | 'rejected'
export type LearningSyncStatus = 'running' | 'success' | 'partial' | 'failed'

export interface LearningResource {
  id: string
  provider: LearningProvider
  externalId: string
  tags: string[]
  decision: LearningDecision
  title: string
  episodeTitle: string
  description: string
  url: string
  imageUrl: string
  resourceType: string
  organization: string
  language: string
  freeStatus: string
  licenseCode: string
  licenseUrl: string
  videoStatus: string
  videoSampleCount: number
  videoSampleUrl: string
  videoEmbedUrl: string
  videoAccess: string
  topics: string[]
  evidence: string[]
  issues: string[]
  reviewNotes: string[]
  bundleHash: string
  fetchedAtMs: number
  reviewStatus: LearningReviewStatus
  reviewNote: string
  reviewedBy: string
  reviewedAtMs: number
  createdAtMs: number
  updatedAtMs: number
  revision: number
}

export interface LearningResourceGroup {
  collectionId: string
  provider: LearningProvider
  subject: string
  tags: string[]
  decision: LearningDecision
  title: string
  description: string
  url: string
  imageUrl: string
  resourceType: string
  organization: string
  language: string
  freeStatus: string
  licenseCode: string
  licenseUrl: string
  topics: string[]
  evidence: string[]
  issues: string[]
  reviewNotes: string[]
  reviewStatus: LearningReviewStatus
  reviewNote: string
  reviewedBy: string
  reviewedAtMs: number
  fetchedAtMs: number
  updatedAtMs: number
  revision: number
  episodeCount: number
  pendingCount: number
  approvedCount: number
  rejectedCount: number
  videoAvailableCount: number
  episodes: LearningResource[]
}

export interface LearningResourceSummary {
  total: number
  shortlisted: number
  needsReview: number
  rejected: number
  pendingReview: number
  approved: number
  reviewRejected: number
  videoAvailable: number
}

export interface LearningResourcePage {
  items: LearningResourceGroup[]
  total: number
  page: number
  pageSize: number
  summary: LearningResourceSummary
  availableTags: string[]
}

export interface LearningResourceFilters {
  q?: string
  tag?: string
  decision?: string
  reviewStatus?: string
  provider?: string
  page?: number
  pageSize?: number
}

export interface LearningSyncJob {
  id: string
  provider: LearningSyncProvider
  status: LearningSyncStatus
  limitPerSubject: number
  evaluated: number
  shortlisted: number
  needsReview: number
  rejected: number
  upserted: number
  errorMessage: string
  startedAtMs: number
  finishedAtMs: number
}

export interface LearningSyncSource {
  provider: LearningProvider
  evaluated: number
  shortlisted: number
  needsReview: number
  rejected: number
  error: string
  notes: string[]
}

export interface LearningSyncResult {
  job: LearningSyncJob
  sources: LearningSyncSource[]
  upserted: number
}

export interface LearningResourceReviewInput {
  reviewStatus: LearningReviewStatus
  reviewNote: string
  revision: number
}

export interface LearningResourceCollectionReviewResult {
  collectionId: string
  reviewStatus: LearningReviewStatus
  reviewNote: string
  reviewedBy: string
  reviewedAtMs: number
  revision: number
  episodeCount: number
}

export interface LearningResourceCollectionTagsResult {
  collectionId: string
  tags: string[]
  revision: number
  episodeCount: number
}

export const learningProviderLabels: Record<LearningProvider | 'all', string> = {
  all: '全部来源',
  mit_learn: 'MIT Learn',
  oersi: 'OERSI',
  bilibili: '哔哩哔哩',
}

export const learningDecisionLabels: Record<LearningDecision, string> = {
  shortlist: '初筛通过',
  needs_review: '待复核',
  rejected: '已剔除',
}

export const learningReviewLabels: Record<LearningReviewStatus, string> = {
  pending: '待人工复核',
  approved: '人工通过',
  rejected: '人工退回',
}

export const learningSyncStatusLabels: Record<LearningSyncStatus, string> = {
  running: '同步中',
  success: '同步成功',
  partial: '部分成功',
  failed: '同步失败',
}

export const learningVideoStatusLabels: Record<string, string> = {
  available: '有视频证据',
  unknown: '视频待核实',
  none: '未发现视频',
}

export const learningIssueLabels: Record<string, string> = {
  missing_title: '缺少标题',
  missing_url: '缺少链接',
  subject_mismatch: '分类不匹配',
  subject_needs_review: '分类需复核',
  unsupported_subject: '暂不支持该分类',
  not_course: '不是课程',
  not_free: '非免费',
  not_cc_license: '缺少 CC 许可',
  license_restricted: '许可受限',
  license_missing: '许可未注明',
  no_video: '未发现视频',
  missing_cover: '缺少封面',
  missing_description: '缺少简介',
  cover_host_unverified: '封面域名待核实',
  resource_type_unverified: '课程类型待核实',
  video_unverified: '视频待核实',
  video_unverified_bilibili: 'B 站视频待播放验证',
  manual_import: '管理员手工导入',
  video_lookup_failed: '视频查询失败',
  video_lookup_incomplete: '视频查询未完成',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalid(label: string): never {
  throw new Error(label + '数据格式无效，请刷新后重试')
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) invalid(label)
  return value
}

function requireString(row: Record<string, unknown>, key: string, label: string): string {
  const value = row[key]
  if (typeof value !== 'string') invalid(label)
  return value
}

function optionalString(row: Record<string, unknown>, key: string, label: string): string {
  const value = row[key]
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') invalid(label)
  return value
}

function requireInteger(row: Record<string, unknown>, key: string, label: string, minimum = 0): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) invalid(label)
  return value
}

function requireStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) invalid(label)
  const items: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') invalid(label)
    items.push(item)
  }
  return items
}

function parseProvider(value: unknown): LearningProvider {
  if (value === 'mit_learn' || value === 'oersi' || value === 'bilibili') return value
  invalid('学习资源来源')
  return 'mit_learn'
}

function parseSyncProvider(value: unknown): LearningSyncProvider {
  if (value === 'all' || value === 'mit_learn' || value === 'oersi') return value
  invalid('同步来源')
  return 'all'
}

function parseDecision(value: unknown): LearningDecision {
  if (value === 'shortlist' || value === 'needs_review' || value === 'rejected') return value
  invalid('机器判定')
  return 'shortlist'
}

function parseReviewStatus(value: unknown): LearningReviewStatus {
  if (value === 'pending' || value === 'approved' || value === 'rejected') return value
  invalid('人工复核状态')
  return 'pending'
}

function parseSyncStatus(value: unknown): LearningSyncStatus {
  if (value === 'running' || value === 'success' || value === 'partial' || value === 'failed') return value
  invalid('同步状态')
  return 'failed'
}

function parseSummary(value: unknown): LearningResourceSummary {
  const row = requireRecord(value, '学习资源统计')
  return {
    total: requireInteger(row, 'total', '学习资源统计'),
    shortlisted: requireInteger(row, 'shortlisted', '学习资源统计'),
    needsReview: requireInteger(row, 'needs_review', '学习资源统计'),
    rejected: requireInteger(row, 'rejected', '学习资源统计'),
    pendingReview: requireInteger(row, 'pending_review', '学习资源统计'),
    approved: requireInteger(row, 'approved', '学习资源统计'),
    reviewRejected: requireInteger(row, 'review_rejected', '学习资源统计'),
    videoAvailable: requireInteger(row, 'video_available', '学习资源统计'),
  }
}

function parseResource(value: unknown): LearningResource {
  const row = requireRecord(value, '学习资源')
  return {
    id: requireString(row, 'id', '学习资源'),
    provider: parseProvider(row.provider),
    externalId: requireString(row, 'external_id', '学习资源'),
    tags: requireStringArray(row.tags, '学习资源标签'),
    decision: parseDecision(row.machine_decision),
    title: requireString(row, 'title', '学习资源'),
    episodeTitle: optionalString(row, 'episode_title', '学习资源'),
    description: optionalString(row, 'description', '学习资源'),
    url: requireString(row, 'url', '学习资源'),
    imageUrl: optionalString(row, 'image_url', '学习资源'),
    resourceType: optionalString(row, 'resource_type', '学习资源'),
    organization: optionalString(row, 'organization', '学习资源'),
    language: optionalString(row, 'language', '学习资源'),
    freeStatus: optionalString(row, 'free_status', '学习资源'),
    licenseCode: optionalString(row, 'license_code', '学习资源'),
    licenseUrl: optionalString(row, 'license_url', '学习资源'),
    videoStatus: optionalString(row, 'video_status', '学习资源'),
    videoSampleCount: requireInteger(row, 'video_sample_count', '学习资源'),
    videoSampleUrl: optionalString(row, 'video_sample_url', '学习资源'),
    videoEmbedUrl: optionalString(row, 'video_embed_url', '学习资源'),
    videoAccess: optionalString(row, 'video_access', '学习资源'),
    topics: requireStringArray(row.topics, '学习资源主题'),
    evidence: requireStringArray(row.evidence, '学习资源证据'),
    issues: requireStringArray(row.issues, '学习资源问题'),
    reviewNotes: requireStringArray(row.review_notes, '学习资源复核提示'),
    bundleHash: requireString(row, 'bundle_hash', '学习资源'),
    fetchedAtMs: requireInteger(row, 'fetched_at_ms', '学习资源'),
    reviewStatus: parseReviewStatus(row.review_status),
    reviewNote: optionalString(row, 'review_note', '学习资源'),
    reviewedBy: optionalString(row, 'reviewed_by', '学习资源'),
    reviewedAtMs: requireInteger(row, 'reviewed_at_ms', '学习资源'),
    createdAtMs: requireInteger(row, 'created_at_ms', '学习资源'),
    updatedAtMs: requireInteger(row, 'updated_at_ms', '学习资源'),
    revision: requireInteger(row, 'revision', '学习资源', 1),
  }
}

function parseResourceGroup(value: unknown): LearningResourceGroup {
  const row = requireRecord(value, '学习资源合集')
  if (!Array.isArray(row.episodes)) invalid('学习资源合集')
  const episodes = row.episodes.map(parseResource)
  const episodeCount = requireInteger(row, 'episode_count', '学习资源合集', 1)
  if (episodeCount !== episodes.length) invalid('学习资源合集')
  return {
    collectionId: requireString(row, 'collection_id', '学习资源合集'),
    provider: parseProvider(row.provider),
    subject: optionalString(row, 'subject', '学习资源合集'),
    tags: requireStringArray(row.tags, '学习资源合集标签'),
    decision: parseDecision(row.machine_decision),
    title: requireString(row, 'title', '学习资源合集'),
    description: optionalString(row, 'description', '学习资源合集'),
    url: requireString(row, 'url', '学习资源合集'),
    imageUrl: optionalString(row, 'image_url', '学习资源合集'),
    resourceType: optionalString(row, 'resource_type', '学习资源合集'),
    organization: optionalString(row, 'organization', '学习资源合集'),
    language: optionalString(row, 'language', '学习资源合集'),
    freeStatus: optionalString(row, 'free_status', '学习资源合集'),
    licenseCode: optionalString(row, 'license_code', '学习资源合集'),
    licenseUrl: optionalString(row, 'license_url', '学习资源合集'),
    topics: requireStringArray(row.topics, '学习资源合集主题'),
    evidence: requireStringArray(row.evidence, '学习资源合集证据'),
    issues: requireStringArray(row.issues, '学习资源合集问题'),
    reviewNotes: requireStringArray(row.review_notes, '学习资源合集复核提示'),
    reviewStatus: parseReviewStatus(row.review_status),
    reviewNote: optionalString(row, 'review_note', '学习资源合集'),
    reviewedBy: optionalString(row, 'reviewed_by', '学习资源合集'),
    reviewedAtMs: requireInteger(row, 'reviewed_at_ms', '学习资源合集'),
    fetchedAtMs: requireInteger(row, 'fetched_at_ms', '学习资源合集'),
    updatedAtMs: requireInteger(row, 'updated_at_ms', '学习资源合集'),
    revision: requireInteger(row, 'revision', '学习资源合集', 1),
    episodeCount,
    pendingCount: requireInteger(row, 'pending_count', '学习资源合集'),
    approvedCount: requireInteger(row, 'approved_count', '学习资源合集'),
    rejectedCount: requireInteger(row, 'rejected_count', '学习资源合集'),
    videoAvailableCount: requireInteger(row, 'video_available_count', '学习资源合集'),
    episodes,
  }
}

function parseSyncJob(value: unknown): LearningSyncJob {
  const row = requireRecord(value, '学习同步任务')
  return {
    id: requireString(row, 'id', '学习同步任务'),
    provider: parseSyncProvider(row.provider),
    status: parseSyncStatus(row.status),
    limitPerSubject: requireInteger(row, 'limit_per_subject', '学习同步任务', 1),
    evaluated: requireInteger(row, 'evaluated', '学习同步任务'),
    shortlisted: requireInteger(row, 'shortlisted', '学习同步任务'),
    needsReview: requireInteger(row, 'needs_review', '学习同步任务'),
    rejected: requireInteger(row, 'rejected', '学习同步任务'),
    upserted: requireInteger(row, 'upserted', '学习同步任务'),
    errorMessage: optionalString(row, 'error_message', '学习同步任务'),
    startedAtMs: requireInteger(row, 'started_at_ms', '学习同步任务'),
    finishedAtMs: requireInteger(row, 'finished_at_ms', '学习同步任务'),
  }
}

function parseSyncSource(value: unknown): LearningSyncSource {
  const row = requireRecord(value, '同步来源')
  const notesValue = row.notes
  return {
    provider: parseProvider(row.provider),
    evaluated: requireInteger(row, 'evaluated', '同步来源'),
    shortlisted: requireInteger(row, 'shortlisted', '同步来源'),
    needsReview: requireInteger(row, 'needs_review', '同步来源'),
    rejected: requireInteger(row, 'rejected', '同步来源'),
    error: optionalString(row, 'error', '同步来源'),
    notes: notesValue === undefined || notesValue === null ? [] : requireStringArray(notesValue, '同步来源说明'),
  }
}

export async function fetchLearningResources(
  filters: LearningResourceFilters,
  signal: AbortSignal,
): Promise<LearningResourcePage> {
  const query = new URLSearchParams()
  if (filters.q?.trim()) query.set('q', filters.q.trim())
  if (filters.tag && filters.tag !== 'all') query.set('tag', filters.tag)
  if (filters.decision && filters.decision !== 'all') query.set('decision', filters.decision)
  if (filters.reviewStatus && filters.reviewStatus !== 'all') query.set('review_status', filters.reviewStatus)
  if (filters.provider && filters.provider !== 'all') query.set('provider', filters.provider)
  if (filters.page && filters.page > 1) query.set('page', String(filters.page))
  if (filters.pageSize) query.set('page_size', String(filters.pageSize))
  const suffix = query.toString()
  const value = await adminRequest('/admin/learning-resources' + (suffix ? '?' + suffix : ''), 'GET', undefined, signal)
  const root = requireRecord(value, '学习资源列表')
  if (!Array.isArray(root.items)) invalid('学习资源列表')
  if (!Array.isArray(root.available_tags)) invalid('学习资源标签配置')
  return {
    items: root.items.map(parseResourceGroup),
    total: requireInteger(root, 'total', '学习资源列表'),
    page: requireInteger(root, 'page', '学习资源列表', 1),
    pageSize: requireInteger(root, 'page_size', '学习资源列表', 1),
    summary: parseSummary(root.summary),
    availableTags: requireStringArray(root.available_tags, '学习资源标签配置'),
  }
}

export async function triggerLearningSync(
  input: { provider: LearningSyncProvider; limit: number },
  signal?: AbortSignal,
): Promise<LearningSyncResult> {
  const value = await adminRequest('/admin/learning-sync', 'POST', {
    provider: input.provider,
    limit: input.limit,
  }, signal, 70000)
  const root = requireRecord(value, '学习同步结果')
  if (!Array.isArray(root.sources)) invalid('学习同步结果')
  return {
    job: parseSyncJob(root.job),
    sources: root.sources.map(parseSyncSource),
    upserted: requireInteger(root, 'upserted', '学习同步结果'),
  }
}

export async function fetchLearningSyncJobs(signal: AbortSignal): Promise<LearningSyncJob[]> {
  const value = await adminRequest('/admin/learning-sync-jobs', 'GET', undefined, signal)
  const root = requireRecord(value, '学习同步记录')
  if (!Array.isArray(root.items)) invalid('学习同步记录')
  return root.items.map(parseSyncJob)
}

export async function updateLearningCollectionReview(
  collectionId: string,
  input: LearningResourceReviewInput,
  signal?: AbortSignal,
): Promise<LearningResourceCollectionReviewResult> {
  const value = await adminRequest(
    '/admin/learning-resources/collections/' + encodeURIComponent(collectionId),
    'PATCH',
    {
      review_status: input.reviewStatus,
      review_note: input.reviewNote,
      revision: input.revision,
    },
    signal,
  )
  const row = requireRecord(value, '学习资源合集复核结果')
  return {
    collectionId: requireString(row, 'collection_id', '学习资源合集复核结果'),
    reviewStatus: parseReviewStatus(row.review_status),
    reviewNote: optionalString(row, 'review_note', '学习资源合集复核结果'),
    reviewedBy: optionalString(row, 'reviewed_by', '学习资源合集复核结果'),
    reviewedAtMs: requireInteger(row, 'reviewed_at_ms', '学习资源合集复核结果'),
    revision: requireInteger(row, 'revision', '学习资源合集复核结果', 1),
    episodeCount: requireInteger(row, 'episode_count', '学习资源合集复核结果', 1),
  }
}

export async function listAdminLearningTags(signal?: AbortSignal): Promise<string[]> {
  const value = await adminRequest('/admin/terms', 'GET', undefined, signal)
  if (!Array.isArray(value)) invalid('标签词条')
  return value
    .filter((item): item is Record<string, unknown> =>
      isRecord(item) && item.kind === 'tag' && (item.active === true || item.active === 1))
    .sort((left, right) => Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0) ||
      String(left.name ?? '').localeCompare(String(right.name ?? '')))
    .map(item => requireString(item, 'name', '标签词条'))
}

export async function updateLearningCollectionTags(
  collectionId: string,
  input: { tags: readonly string[]; revision: number },
  signal?: AbortSignal,
): Promise<LearningResourceCollectionTagsResult> {
  const value = await adminRequest(
    '/admin/learning-resources/collections/' + encodeURIComponent(collectionId) + '/tags',
    'PUT',
    { tags: [...input.tags], revision: input.revision },
    signal,
  )
  const row = requireRecord(value, '学习资源合集标签更新结果')
  return {
    collectionId: requireString(row, 'collection_id', '学习资源合集标签更新结果'),
    tags: requireStringArray(row.tags, '学习资源合集标签更新结果'),
    revision: requireInteger(row, 'revision', '学习资源合集标签更新结果', 1),
    episodeCount: requireInteger(row, 'episode_count', '学习资源合集标签更新结果', 1),
  }
}
