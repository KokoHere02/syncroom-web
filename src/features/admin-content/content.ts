import { object, rows, spaceRequest, str } from '../operations/api'
import { publicationLabels, type Publication } from '../media/api'

export interface PendingVersion {
  assetId: string
  versionId: string
  playbackResourceId: string
  title: string
  versionNo: number
  note: string
  provider: string
  rightsSource: string
  submittedAtMs: number
  sizeBytes: number
  durationMs: number
  status: string
}

export interface AssetVersion {
  versionId: string
  playbackResourceId: string
  versionNo: number
  lifecycle: string
  status: string
  blocked: boolean
  wasPublic: boolean
  sizeBytes: number
  hash: string
  durationMs: number
  createdAtMs: number
  note: string
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function integer(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : 0
}

function publication(value: string): Publication {
  return value in publicationLabels ? value as Publication : 'private'
}

export function publicationLabel(value: string) {
  return publicationLabels[publication(value)] ?? value
}

export async function pendingVersions(signal?: AbortSignal): Promise<PendingVersion[]> {
  const data = await spaceRequest('/admin/version-reviews', 'GET', undefined, signal)
  return rows(data).map((row) => ({
    assetId: str(row, 'id'),
    versionId: str(row, 'version_id'),
    playbackResourceId: str(row, 'playback_resource_id'),
    title: str(row, 'title'),
    versionNo: integer(row.version_no),
    note: text(row.review_note),
    provider: text(row.provider),
    rightsSource: text(row.rights_source),
    submittedAtMs: integer(row.submitted_at_ms) || integer(row.created_at_ms),
    sizeBytes: integer(row.size_bytes),
    durationMs: integer(row.duration_ms),
    status: text(row.status),
  }))
}

export async function assetVersions(assetId: string, signal?: AbortSignal): Promise<AssetVersion[]> {
  const data = await spaceRequest('/media/' + encodeURIComponent(assetId) + '/versions', 'GET', undefined, signal)
  return rows(data).map((row) => ({
    versionId: str(row, 'version_id'),
    playbackResourceId: str(row, 'playback_resource_id'),
    versionNo: integer(row.version_no),
    lifecycle: text(row.lifecycle),
    status: text(row.status),
    blocked: row.blocked === true,
    wasPublic: row.was_public === true,
    sizeBytes: integer(row.expected_size_bytes),
    hash: text(row.file_sha256),
    durationMs: integer(row.duration_ms),
    createdAtMs: integer(row.created_at_ms),
    note: text(row.review_note),
  }))
}

export function versionStageLabel(stage: string, blocked: boolean) {
  if (blocked) return '已禁播'
  const labels: Record<string, string> = {
    active: '当前版本',
    history: '历史版本',
    candidate: '候选版本',
    pending: '待审核',
    rejected: '已退回',
    cancelled: '已取消',
  }
  return labels[stage] ?? stage
}

export function contentTypeLabel(kind: 'asset' | 'version') {
  return kind === 'asset' ? '首次投稿' : '替换版本'
}

export function parseActionError(cause: unknown) {
  if (cause instanceof Error && !(cause instanceof TypeError)) return cause.message
  return '请求失败，请重试'
}

export { object }
