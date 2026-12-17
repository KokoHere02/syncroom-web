import { record } from '../media/api'
import { object, rows, spaceRequest, str } from '../operations/api'

export interface AdminReport {
  id: string
  kind: string
  title: string
  reason: string
  status: string
  outcome: string
  detail: string
  assignee: string
  targetId: string
  versionId: string
  positionMs: number
  eventSeq: number
  createdAtMs: number
  closedAtMs: number
  revision: number
  history: ReportHistory[]
}

export interface ReportHistory {
  id: number
  action: string
  atMs: number
  actor: string
  note: string
}

export interface AdminStaffMember {
  id: string
  nickname: string
  role: string
}

export interface AdminReportPage {
  items: AdminReport[]
  nextCursor: string
}

export const reportStates: Record<string, string> = {
  open: '待领取',
  processing: '处理中',
  ending: '结束房间待回执',
  closed: '已处理',
  dismissed: '已驳回',
}

export const reportReasons: Record<string, string> = {
  rights: '版权或授权',
  unsafe: '有害内容',
  abuse: '骚扰或不当行为',
  other: '其他',
}

export const reportActions: Record<string, string> = {
  claim: '领取',
  resolve: '结案',
  dismiss: '驳回',
  block: '禁播该版本',
  takedown: '下架作品',
  end: '强制结束房间',
  transfer: '转交',
  duplicate: '关联重复举报',
}

export const reportHistoryLabels: Record<string, string> = {
  claim: '领取工单',
  resolve: '结案',
  dismiss: '驳回',
  block: '禁播版本',
  takedown: '下架作品',
  end: '发起强制结束',
  ended: '房间已结束',
  transfer: '转交工单',
  duplicate: '关联重复举报',
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function integer(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : 0
}

function parseHistory(value: unknown): ReportHistory[] {
  if (!Array.isArray(value)) return []
  return value.filter(record).map((entry) => ({
    id: integer(entry.id),
    action: text(entry.action).replace(/^report\./, ''),
    atMs: integer(entry.at_ms),
    actor: text(entry.actor),
    note: text(entry.note),
  }))
}

function parseReport(value: unknown, withHistory = false): AdminReport {
  if (!record(value)) throw new Error('服务器返回了无效的举报数据')
  return {
    id: str(value, 'id'),
    kind: str(value, 'kind'),
    title: str(value, 'title'),
    reason: str(value, 'reason'),
    status: str(value, 'status'),
    outcome: text(value.outcome),
    detail: text(value.detail),
    assignee: text(value.assignee),
    targetId: text(value.target_id),
    versionId: text(value.version_id),
    positionMs: integer(value.position_ms),
    eventSeq: integer(value.event_seq),
    createdAtMs: integer(value.created_at_ms),
    closedAtMs: integer(value.closed_at_ms),
    revision: integer(value.revision),
    history: withHistory ? parseHistory(value.history) : [],
  }
}

export function reportStateTone(status: string) {
  if (status === 'open') return 'ax-pill--warn'
  if (status === 'processing' || status === 'ending') return 'ax-pill--blue'
  if (status === 'closed') return 'ax-pill--green'
  if (status === 'dismissed') return 'ax-pill--danger'
  return ''
}

export async function listAdminReports(params: URLSearchParams, signal?: AbortSignal): Promise<AdminReportPage> {
  const data = await spaceRequest('/admin/reports?' + params, 'GET', undefined, signal)
  const root = object(data)
  if (!Array.isArray(root.items)) throw new Error('服务器返回了无效的举报列表')
  const cursor = root.next_cursor
  if (cursor !== undefined && cursor !== null && typeof cursor !== 'string') {
    throw new Error('服务器返回了无效的分页游标')
  }
  return {
    items: rows(root.items).map(item => parseReport(item)),
    nextCursor: typeof cursor === 'string' ? cursor : '',
  }
}

export async function getAdminReport(id: string, signal?: AbortSignal) {
  const data = await spaceRequest('/admin/reports/' + encodeURIComponent(id), 'GET', undefined, signal)
  return parseReport(data, true)
}

export async function listAdminStaff(signal?: AbortSignal): Promise<AdminStaffMember[]> {
  const data = await spaceRequest('/admin/staff', 'GET', undefined, signal)
  const root = object(data)
  if (!('items' in root)) throw new Error('服务器返回了无效的员工目录')
  return rows(root.items).map(item => ({
    id: str(item, 'id'),
    nickname: str(item, 'nickname'),
    role: str(item, 'role'),
  }))
}

export async function decideAdminReport(
  id: string,
  payload: { revision: number; action: string; note: string; outcome: string; target: string },
  signal?: AbortSignal,
) {
  await spaceRequest('/admin/reports/' + encodeURIComponent(id) + '/actions', 'POST', payload, signal)
}
