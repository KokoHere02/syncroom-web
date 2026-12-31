import { csrfToken, useAccountStore } from '../auth/account'

export type AdminRole = 'user' | 'operator' | 'admin'
export type AdminUserStatus = 'active' | 'disabled' | 'deleted'
export type AdminJsonValue =
  | null
  | boolean
  | number
  | string
  | AdminJsonValue[]
  | { [key: string]: AdminJsonValue }

export class AdminApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code = '',
    readonly requestId = '',
    readonly field = '',
  ) {
    super(message)
    this.name = 'AdminApiError'
  }
}

export interface AdminOverviewMetrics {
  activeRooms: number
  pendingContent: number
  pendingReports: number
  storageUsedBytes: number
  storageReservedBytes: number
}

export interface AdminOverviewTodos {
  pendingContent: number
  pendingReports: number
  unclaimedReports: number
  abnormalTasks: number
  overdueContent: number
  overdueReports: number
  overdueTasks: number
}

export interface AdminTrendPoint {
  dayStartMs: number
  date: string
  activeRooms: number
  submissions: number
  reports: number
}

export interface AdminQueueItem {
  type: string
  id: string
  assetId: string
  versionId: string
  playbackResourceId: string
  title: string
  submitter: string
  status: string
  createdAtMs: number
  revision: number
  waitMs?: number
}

export interface AdminOverview {
  generatedAtMs?: number
  rangeDays?: number
  fromMs?: number
  toMs?: number
  metrics: AdminOverviewMetrics
  todos: AdminOverviewTodos
  trend: AdminTrendPoint[]
  queue: AdminQueueItem[]
}

export interface AdminUser {
  id: string
  nickname: string
  role: AdminRole
  status: AdminUserStatus
  contact: string
  phoneMasked: string
  emailMasked: string
  createdAtMs: number
  lastSeenAtMs?: number
  updatedAtMs?: number
  revision: number
}

export interface AdminUserCounts {
  activeRooms?: number
  rooms?: number
  videos?: number
  sessions?: number
  reports?: number
  audit?: number
}

export interface AdminUserDetail {
  user: AdminUser
  counts: AdminUserCounts
  audit: AdminAuditEntry[]
  auditAvailable: boolean
}

export interface AdminAuditEntry {
  id: string
  atMs: number
  actorId: string
  actorName: string
  actorRole: string
  action: string
  targetType: string
  targetId: string
  reason: string
  requestId: string
  result: string
  beforeJson: AdminJsonValue | null
  afterJson: AdminJsonValue | null
  target: AdminJsonValue | null
  details: AdminJsonValue | null
}

export interface AdminAuditFilters {
  actor?: string
  action?: string
  targetType?: string
  targetId?: string
  result?: string
  fromMs?: number
  toMs?: number
  cursor?: string
}

export interface AdminUserFilters {
  q?: string
  status?: string
  role?: string
  cursor?: string
}

export interface AdminRoomFilters {
  q?: string
  status?: string
  cursor?: string
}

export interface AdminRoomSummary {
  id: string
  name: string
  status: string
  ownerId: string
  ownerName: string
  memberCount?: number
  capacity?: number
  createdAtMs?: number
  endedAtMs?: number
  reason: string
  operatorId: string
  operatorName: string
  mediaTitle: string
  playbackResourceId: string
  joinPolicy: string
}

export interface AdminRoomArchiveSummary {
  endedAtMs?: number
  endKind: string
  finalEpoch?: number
  finalSeq?: number
  positionMs?: number
  segmentTitles: string[]
  wasForced: boolean
}

export interface AdminRoomForceEnd {
  reason: string
  operatorId: string
  operatorName: string
  atMs?: number
  commandId: string
}

export interface AdminRoomDetail extends AdminRoomSummary {
  playbackStatus: string
  positionMs?: number
  durationMs?: number
  mediaEpoch?: number
  archive?: AdminRoomArchiveSummary
  forceEnd?: AdminRoomForceEnd
}

export interface AdminCursorPage<T> {
  items: T[]
  nextCursor: string
}

export interface AdminForceEndAck {
  roomId: string
  commandId: string
  endedAtMs?: number
  seq?: number
  settingsVersion?: number
}

export type AdminUserUpdate =
  | { revision: number; action: 'disable' | 'restore'; reason: string }
  | {
      revision: number
      action: 'role'
      role: Exclude<AdminRole, 'user'> | AdminRole
      reason: string
      current_password: string
    }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isJsonValue(value: unknown): value is AdminJsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every(isJsonValue)
  if (isRecord(value)) return Object.values(value).every(isJsonValue)
  return false
}

function invalid(label: string): never {
  throw new Error(label + '数据格式无效，请刷新后重试')
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) invalid(label)
  return value
}

function optionalString(row: Record<string, unknown>, key: string): string {
  const value = row[key]
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') invalid('服务器返回的')
  return value
}

function requiredString(row: Record<string, unknown>, key: string): string {
  const value = row[key]
  if (typeof value !== 'string') invalid('服务器返回的')
  return value
}

function identifier(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value)
  if (value === undefined || value === null) return fallback
  invalid('服务器返回的标识')
  return fallback
}

function optionalIdentifier(row: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = row[key]
    if (value === undefined || value === null) continue
    return identifier(value)
  }
  return ''
}

function optionalSafeInteger(row: Record<string, unknown>, keys: readonly string[]): number | undefined {
  for (const key of keys) {
    const value = row[key]
    if (value === undefined || value === null) continue
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) invalid('服务器返回的数值')
    return value
  }
  return undefined
}

function requiredSafeInteger(row: Record<string, unknown>, key: string, minimum = 0): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) {
    invalid('服务器返回的数值')
  }
  return value
}

function optionalNumber(row: Record<string, unknown>, keys: readonly string[], minimum = 0): number | undefined {
  for (const key of keys) {
    const value = row[key]
    if (value === undefined || value === null) continue
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) invalid('服务器返回的数值')
    return value
  }
  return undefined
}

function readNestedString(rows: readonly Record<string, unknown>[], keys: readonly string[]): string {
  for (const row of rows) {
    for (const key of keys) {
      const value = row[key]
      if (typeof value === 'string' && value) return value
    }
  }
  return ''
}

function readNestedNumber(rows: readonly Record<string, unknown>[], keys: readonly string[]): number | undefined {
  for (const row of rows) {
    for (const key of keys) {
      const value = row[key]
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
    }
  }
  return undefined
}

function parseFlexibleJson(value: unknown, field: string): AdminJsonValue | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      if (isJsonValue(parsed)) return parsed
    } catch {
      return value
    }
    return value
  }
  if (!isJsonValue(value)) invalid(field)
  return value
}

function parseCursor(row: Record<string, unknown>): string {
  const direct = row.next_cursor
  const alternate = row.nextCursor
  const value = direct !== undefined ? direct : alternate
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string') invalid('分页游标')
  return value
}

function parsePage<T>(
  value: unknown,
  label: string,
  parseItem: (row: Record<string, unknown>) => T,
): AdminCursorPage<T> {
  const row = requireRecord(value, label)
  if (!Array.isArray(row.items)) invalid(label)
  return {
    items: row.items.map(item => parseItem(requireRecord(item, label))),
    nextCursor: parseCursor(row),
  }
}

function parseRole(value: unknown): AdminRole {
  if (value === 'user' || value === 'operator' || value === 'admin') return value
  invalid('用户角色')
  return 'user'
}

function parseUserStatus(value: unknown): AdminUserStatus {
  if (value === 'active' || value === 'disabled' || value === 'deleted') return value
  invalid('用户状态')
  return 'active'
}

function parseUser(row: Record<string, unknown>): AdminUser {
  const updatedAtMs = optionalSafeInteger(row, ['updated_at_ms', 'last_updated_at_ms'])
  const phoneMasked = optionalString(row, 'phone_masked')
  const emailMasked = optionalString(row, 'email_masked')
  const contact = optionalString(row, 'contact')
    || [phoneMasked, emailMasked].filter(Boolean).join(' · ')
  return {
    id: optionalIdentifier(row, ['id', 'user_id']),
    nickname: optionalString(row, 'nickname'),
    role: parseRole(row.role),
    status: parseUserStatus(row.status),
    contact,
    phoneMasked,
    emailMasked,
    createdAtMs: optionalSafeInteger(row, ['created_at_ms', 'registered_at_ms']) ?? 0,
    lastSeenAtMs: optionalSafeInteger(row, ['last_seen_ms', 'last_seen_at_ms', 'last_active_at_ms']),
    updatedAtMs,
    revision: requiredSafeInteger(row, 'revision', 1),
  }
}

function parseAuditEntry(row: Record<string, unknown>): AdminAuditEntry {
  const atMs = optionalSafeInteger(row, ['at_ms', 'created_at_ms'])
  if (atMs === undefined) invalid('审计记录时间')
  const target = parseFlexibleJson(row.target, '审计目标')
  const nestedTarget = isRecord(target) ? target : undefined
  return {
    id: identifier(row.id ?? row.audit_id),
    atMs,
    actorId: optionalIdentifier(row, ['actor_id', 'operator_id']),
    actorName: optionalString(row, 'actor_name') || optionalString(row, 'operator_name'),
    actorRole: optionalString(row, 'actor_role') || optionalString(row, 'operator_role'),
    action: optionalString(row, 'action') || optionalString(row, 'event'),
    targetType: optionalString(row, 'target_type') || (nestedTarget ? optionalString(nestedTarget, 'type') : ''),
    targetId: identifier(row.target_id ?? (nestedTarget ? nestedTarget.id : undefined)),
    reason: optionalString(row, 'reason'),
    requestId: optionalString(row, 'request_id'),
    result: optionalString(row, 'result') || optionalString(row, 'status'),
    beforeJson: parseFlexibleJson(row.before_json, '审计变更前数据'),
    afterJson: parseFlexibleJson(row.after_json, '审计变更后数据'),
    target,
    details: parseFlexibleJson(row.details, '审计详情'),
  }
}

function parseAuditCollection(root: Record<string, unknown>): { items: AdminAuditEntry[]; available: boolean } {
  for (const key of ['audit', 'audit_logs', 'recent_audit']) {
    const value = root[key]
    if (value === undefined || value === null) continue
    if (Array.isArray(value)) {
      return {
        items: value.filter(isRecord).map(parseAuditEntry),
        available: true,
      }
    }
    if (isRecord(value) && Array.isArray(value.items)) {
      return {
        items: value.items.filter(isRecord).map(parseAuditEntry),
        available: true,
      }
    }
  }
  return { items: [], available: false }
}

function countFrom(
  containers: readonly Record<string, unknown>[],
  keys: readonly string[],
  allowComplex = false,
): number | undefined {
  for (const container of containers) {
    for (const key of keys) {
      const value = container[key]
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
      if (!allowComplex && value !== undefined && value !== null && !isRecord(value) && !Array.isArray(value)) {
        invalid('用户统计')
      }
    }
  }
  return undefined
}

export function parseOverview(value: unknown): AdminOverview {
  const root = requireRecord(value, '运营总览')
  const metricsRow = requireRecord(root.metrics, '运营指标')
  const todosRow = requireRecord(root.todos, '运营待办')
  if (!Array.isArray(root.trend)) invalid('趋势')
  if (!Array.isArray(root.queue)) invalid('处理队列')
  const generatedAtMs = optionalSafeInteger(root, ['generated_at_ms'])
  const rangeDays = optionalSafeInteger(root, ['range_days'])
  const fromMs = optionalSafeInteger(root, ['from_ms'])
  const toMs = optionalSafeInteger(root, ['to_ms'])
  const metrics: AdminOverviewMetrics = {
    activeRooms: requiredSafeInteger(metricsRow, 'active_rooms'),
    pendingContent: requiredSafeInteger(metricsRow, 'pending_content'),
    pendingReports: requiredSafeInteger(metricsRow, 'pending_reports'),
    storageUsedBytes: requiredSafeInteger(metricsRow, 'storage_used_bytes'),
    storageReservedBytes: requiredSafeInteger(metricsRow, 'storage_reserved_bytes'),
  }
  const todos: AdminOverviewTodos = {
    pendingContent: requiredSafeInteger(todosRow, 'pending_content'),
    pendingReports: requiredSafeInteger(todosRow, 'pending_reports'),
    unclaimedReports: requiredSafeInteger(todosRow, 'unclaimed_reports'),
    abnormalTasks: requiredSafeInteger(todosRow, 'abnormal_tasks'),
    overdueContent: optionalSafeInteger(todosRow, ['overdue_content']) ?? 0,
    overdueReports: optionalSafeInteger(todosRow, ['overdue_reports']) ?? 0,
    overdueTasks: optionalSafeInteger(todosRow, ['overdue_tasks'])
      ?? ((optionalSafeInteger(todosRow, ['overdue_content']) ?? 0) + (optionalSafeInteger(todosRow, ['overdue_reports']) ?? 0)),
  }
  const trend = root.trend.map(item => {
    const row = requireRecord(item, '趋势')
    const dayStartMs = optionalSafeInteger(row, ['day_start_ms'])
    const legacyDate = optionalString(row, 'date')
    let resolvedStart = dayStartMs
    let resolvedDate = legacyDate
    if (resolvedStart === undefined && /^\d{4}-\d{2}-\d{2}$/.test(legacyDate)) {
      resolvedStart = Date.parse(legacyDate + 'T00:00:00+08:00')
    }
    if (resolvedStart === undefined || !Number.isFinite(resolvedStart)) invalid('趋势日期')
    if (!resolvedDate) {
      resolvedDate = new Date((resolvedStart ?? 0) + 8 * 3600000).toISOString().slice(0, 10)
    }
    return {
      dayStartMs: resolvedStart ?? 0,
      date: resolvedDate,
      activeRooms: requiredSafeInteger(row, 'active_rooms'),
      submissions: requiredSafeInteger(row, 'submissions'),
      reports: requiredSafeInteger(row, 'reports'),
    }
  })
  const queue = root.queue.map(item => {
    const row = requireRecord(item, '队列事项')
    const type = optionalString(row, 'type') || optionalString(row, 'kind')
    if (!type) invalid('队列事项类型')
    const id = identifier(row.id)
    const legacyTarget = optionalIdentifier(row, ['target_id'])
    const assetId = optionalIdentifier(row, ['asset_id'])
      || (type === 'content' || type === 'version' ? legacyTarget : '')
    const versionId = optionalIdentifier(row, ['version_id'])
      || optionalString(row, 'version')
    return {
      type,
      id,
      assetId,
      versionId,
      playbackResourceId: optionalIdentifier(row, ['playback_resource_id']),
      title: requiredString(row, 'title'),
      submitter: optionalString(row, 'submitter') || optionalString(row, 'subtitle'),
      status: requiredString(row, 'status'),
      createdAtMs: requiredSafeInteger(row, 'created_at_ms'),
      revision: optionalSafeInteger(row, ['revision']) ?? 0,
      waitMs: optionalSafeInteger(row, ['wait_ms']),
    }
  })
  return {
    generatedAtMs,
    rangeDays,
    fromMs,
    toMs,
    metrics,
    todos,
    trend,
    queue,
  }
}

export function parseUsersPage(value: unknown): AdminCursorPage<AdminUser> {
  return parsePage(value, '用户列表', parseUser)
}

export function parseUserDetail(value: unknown): AdminUserDetail {
  const root = requireRecord(value, '用户详情')
  const userRow = isRecord(root.user) ? root.user : root
  const countContainers = [root.counts, root.stats, root.summary, root].filter(isRecord)
  const audit = parseAuditCollection(root)
  return {
    user: parseUser(userRow),
    counts: {
      activeRooms: countFrom(countContainers, ['active_rooms', 'active_room_count', 'rooms_active']),
      rooms: countFrom(countContainers, ['owned_rooms', 'rooms_count', 'room_count', 'total_rooms', 'rooms']),
      videos: countFrom(countContainers, ['owned_assets', 'videos', 'assets', 'video_count', 'asset_count', 'videos_count', 'total_videos']),
      sessions: countFrom(countContainers, ['active_sessions', 'sessions', 'devices', 'session_count', 'device_count']),
      reports: countFrom(countContainers, ['reports_count', 'report_count', 'reports']),
      audit: countFrom(countContainers, ['audit_count', 'audit_records', 'audit_logs_count', 'audit'], true),
    },
    audit: audit.items,
    auditAvailable: audit.available,
  }
}

export function parseAuditPage(value: unknown): AdminCursorPage<AdminAuditEntry> {
  return parsePage(value, '操作审计', parseAuditEntry)
}

function parseRoomBase(row: Record<string, unknown>, root?: Record<string, unknown>): AdminRoomSummary {
  const owner = isRecord(row.owner) ? row.owner : undefined
  const sources = root ? [row, root] : [row]
  const id = optionalIdentifier(row, ['id', 'room_id'])
  const name = optionalString(row, 'name') || optionalString(row, 'title')
  const status = optionalString(row, 'status') || (row.ended_at_ms !== undefined ? 'ended' : '')
  const ownerId = optionalIdentifier(row, ['owner_id']) || (owner ? optionalIdentifier(owner, ['id']) : '')
  const ownerName = optionalString(row, 'owner_name')
    || (owner ? optionalString(owner, 'nickname') || optionalString(owner, 'name') : '')
    || optionalString(row, 'host_name')
  const forceSources = [row.force_end, row.forced_end, row].filter(isRecord)
  const memberCount = optionalSafeInteger(row, ['member_count', 'members_count', 'active_member_count'])
  const capacity = optionalSafeInteger(row, ['capacity', 'max_members', 'member_limit'])
  const createdAtMs = optionalSafeInteger(row, ['created_at_ms', 'started_at_ms', 'created_at'])
  const endedAtMs = optionalSafeInteger(row, ['ended_at_ms', 'finished_at_ms'])
    ?? forceSources.map(source => optionalSafeInteger(source, ['ended_at_ms', 'at_ms', 'created_at_ms'])).find(value => value !== undefined)
  return {
    id,
    name,
    status,
    ownerId,
    ownerName,
    memberCount,
    capacity,
    createdAtMs,
    endedAtMs,
    reason: optionalString(row, 'reason') || forceSources.map(source => optionalString(source, 'reason')).find(Boolean) || '',
    operatorId: optionalIdentifier(row, ['operator_id', 'ended_by'])
      || forceSources.map(source => optionalIdentifier(source, ['operator_id', 'actor_id', 'ended_by'])).find(Boolean)
      || '',
    operatorName: optionalString(row, 'operator_name')
      || optionalString(row, 'ended_by_name')
      || forceSources.map(source => optionalString(source, 'operator_name') || optionalString(source, 'actor_name')).find(Boolean)
      || '',
    mediaTitle: readNestedString(
      [row.current_media, ...sources].filter(isRecord),
      ['media_title', 'current_media_title', 'asset_title', 'title'],
    ),
    playbackResourceId: readNestedString(
      [row.current_media, ...sources].filter(isRecord),
      ['playback_resource_id'],
    ),
    joinPolicy: optionalString(row, 'join_policy'),
  }
}

export function parseRoomsPage(value: unknown): AdminCursorPage<AdminRoomSummary> {
  return parsePage(value, '房间列表', row => parseRoomBase(row))
}

export function parseRoomDetail(value: unknown): AdminRoomDetail {
  const root = requireRecord(value, '房间详情')
  const roomRow = isRecord(root.room) ? root.room : root
  const base = parseRoomBase(roomRow, root)
  const archiveRow = [roomRow.archive, root.archive].find(isRecord)
  const forceSources = [
    roomRow.force_end,
    roomRow.forced_end,
    root.force_end,
    root.forced_end,
    root.disposition,
    root.latest_force_end,
    roomRow,
    root,
  ].filter(isRecord)
  const hasForceData = forceSources.some(source =>
    source !== roomRow && source !== root
    || optionalString(source, 'reason') !== ''
    || optionalString(source, 'operator_id') !== ''
    || optionalString(source, 'operator_name') !== ''
    || optionalString(source, 'ended_by_name') !== '',
  )
  const playback = isRecord(roomRow.playback) ? roomRow.playback : isRecord(root.playback) ? root.playback : undefined
  const mediaSources = [roomRow.current_media, roomRow, playback, root].filter(isRecord)
  const forceEnd = hasForceData
    ? {
        reason: base.reason || readNestedString(forceSources, ['reason']),
        operatorId: base.operatorId || readNestedString(forceSources, ['operator_id', 'actor_id', 'ended_by']),
        operatorName: base.operatorName || readNestedString(forceSources, ['operator_name', 'actor_name', 'ended_by_name']),
        atMs: readNestedNumber(forceSources, ['at_ms', 'ended_at_ms', 'created_at_ms']),
        commandId: readNestedString(forceSources, ['command_id']),
      }
    : undefined
  const endKind = readNestedString(
    [archiveRow, roomRow, root].filter(isRecord),
    ['end_kind', 'archive_kind', 'kind'],
  )
  const segments = archiveRow && Array.isArray(archiveRow.segments)
    ? archiveRow.segments
        .map(segment => typeof segment === 'string'
          ? segment
          : isRecord(segment) && typeof segment.title === 'string' ? segment.title : '')
        .filter(Boolean)
    : []
  const archive = archiveRow || endKind || base.endedAtMs !== undefined
    ? {
        endedAtMs: base.endedAtMs ?? readNestedNumber([archiveRow].filter(isRecord), ['ended_at_ms']),
        endKind,
        finalEpoch: readNestedNumber([archiveRow, roomRow, root].filter(isRecord), ['final_epoch', 'media_epoch']),
        finalSeq: readNestedNumber([archiveRow, roomRow, root].filter(isRecord), ['final_seq', 'last_seq', 'event_count']),
        positionMs: readNestedNumber([archiveRow, roomRow, playback, root].filter(isRecord), ['position_ms']),
        segmentTitles: segments,
        wasForced: base.reason !== '' || endKind === 'admin' || endKind === 'forced' || isRecord(root.force_end),
      }
    : undefined
  return {
    ...base,
    playbackStatus: readNestedString(mediaSources, ['playback_status', 'status']),
    positionMs: readNestedNumber([roomRow, playback, root].filter(isRecord), ['position_ms']),
    durationMs: readNestedNumber([roomRow, playback, root].filter(isRecord), ['duration_ms']),
    mediaEpoch: readNestedNumber([roomRow, playback, root].filter(isRecord), ['media_epoch']),
    archive,
    forceEnd,
  }
}

export function parseForceEndAck(
  value: unknown,
  expectedRoomId: string,
  expectedCommandId: string,
): AdminForceEndAck {
  const row = requireRecord(value, '结束房间回执')
  const roomId = identifier(row.room_id, '')
  if (!roomId || roomId !== expectedRoomId) invalid('结束房间回执')
  if (row.type !== undefined && row.type !== 'ack') invalid('结束房间回执')
  const commandId = identifier(row.command_id, expectedCommandId)
  if (commandId !== expectedCommandId) invalid('结束房间回执')
  return {
    roomId,
    commandId,
    endedAtMs: optionalSafeInteger(row, ['ended_at_ms', 'at_ms']),
    seq: optionalSafeInteger(row, ['seq', 'final_seq']),
    settingsVersion: optionalSafeInteger(row, ['settings_version']),
  }
}

function extractError(value: unknown): { code: string; message: string; requestId: string; field: string } {
  if (!isRecord(value)) return { code: '', message: '', requestId: '', field: '' }
  return {
    code: optionalString(value, 'code'),
    message: optionalString(value, 'message'),
    requestId: optionalString(value, 'request_id'),
    field: optionalString(value, 'field'),
  }
}

function fallbackStatusMessage(status: number): string {
  if (status === 400) return '提交内容有误，请检查后重试'
  if (status === 401) return '登录状态已失效，请重新登录'
  if (status === 403) return '当前账号无权执行此操作'
  if (status === 404) return '未找到对应内容，可能已被移除'
  if (status === 409) return '数据已发生变化，请刷新后重试'
  if (status === 429) return '操作过于频繁，请稍后重试'
  if (status >= 500) return '后台服务暂时不可用，请稍后重试'
  return '请求失败，请稍后重试'
}

function isAbortError(cause: unknown): cause is DOMException {
  return cause instanceof DOMException && (cause.name === 'AbortError' || cause.name === 'TimeoutError')
}

async function refreshIdentityOnDenied(status: number) {
  if (status !== 401 && status !== 403) return
  const account = useAccountStore()
  if (!account.user) return
  try {
    await account.restore()
  } catch {
    // Keep the server error as the primary feedback; route guard handles session loss.
  }
}

export async function adminRequest(
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'GET',
  body?: object,
  signal?: AbortSignal,
  timeoutMs = 15000,
): Promise<unknown> {
  let response: Response
  try {
    const headers = new Headers()
    const actor = useAccountStore().user?.id
    if (actor) headers.set('X-Account-ID', actor)
    if (method !== 'GET') {
      headers.set('X-CSRF-Token', await csrfToken(signal))
      if (body) headers.set('Content-Type', 'application/json')
    }
    const timeout = AbortSignal.timeout(Math.max(1000, timeoutMs))
    response = await fetch('/api/v1' + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
  } catch (cause) {
    if (signal?.aborted) throw cause
    if (isAbortError(cause) && cause.name === 'AbortError') throw cause
    if (cause instanceof AdminApiError) throw cause
    if (isAbortError(cause)) throw new AdminApiError('请求超时，请稍后重试', 0, 'TIMEOUT')
    if (cause instanceof Error && !(cause instanceof TypeError)) {
      throw new AdminApiError(cause.message || '连接失败，请检查网络后重试', 0, 'NETWORK_ERROR')
    }
    throw new AdminApiError('连接失败，请检查网络后重试', 0, 'NETWORK_ERROR')
  }
  if (response.status === 204 || response.status === 202) return null
  const text = await response.text().catch(() => '')
  let payload: unknown = null
  if (text.trim()) {
    try {
      payload = JSON.parse(text)
    } catch {
      if (response.ok) throw new Error('服务器返回了无效的数据')
    }
  }
  if (!response.ok) {
    void refreshIdentityOnDenied(response.status)
    const error = extractError(payload)
    throw new AdminApiError(
      error.message || fallbackStatusMessage(response.status),
      response.status,
      error.code,
      error.requestId,
      error.field,
    )
  }
  return payload
}

function queryString(params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams()
  for (const key of Object.keys(params)) {
    const value = params[key]
    if (value === undefined || value === '') continue
    query.set(key, String(value))
  }
  const result = query.toString()
  return result ? '?' + result : ''
}

export async function fetchOverview(days: 7 | 30, signal: AbortSignal): Promise<AdminOverview> {
  const value = await adminRequest('/admin/overview?days=' + days, 'GET', undefined, signal)
  return parseOverview(value)
}

export type CatalogSyncProvider = 'tmdb' | 'anilist'
export type CatalogSyncMode = 'discover' | 'search'
export type CatalogSyncWorkType = 'movie' | 'tv' | 'anime'
export type CatalogSyncSort = 'popularity' | 'rating' | 'latest'
export type CatalogSyncStatus = 'queued' | 'running' | 'success' | 'failed'

export interface CatalogSyncFilters {
  region?: string
  genre?: string
  yearFrom?: number
  yearTo?: number
}

export interface CatalogSyncFilterInput {
  region?: string
  genre?: string
  year_from?: number
  year_to?: number
}

export interface CatalogSyncInput {
  provider: CatalogSyncProvider
  type: CatalogSyncWorkType
  mode: CatalogSyncMode
  query?: string
  sort?: CatalogSyncSort
  filters?: CatalogSyncFilterInput
  pages: number
}

export interface CatalogSyncAccepted {
  jobId: string
  status: 'queued'
}

export interface CatalogSyncJob {
  id: string
  provider: CatalogSyncProvider
  workType: CatalogSyncWorkType
  mode: CatalogSyncMode
  query: string
  sort: CatalogSyncSort | ''
  filters: CatalogSyncFilters
  status: CatalogSyncStatus
  pagesRequested: number
  pagesDone: number
  itemsScanned: number
  worksUpserted: number
  worksCreated: number
  worksUpdated: number
  errorMessage: string
  startedAtMs: number
  finishedAtMs: number
}

export interface CatalogCandidate {
  externalId: string
  workType: CatalogSyncWorkType
  format: string
  title: string
  originalTitle: string
  overview: string
  releaseYear: number
  releaseDate: string
  posterUrl: string
  backdropUrl: string
  popularity: number
  rating: number
  genres: string[]
  region: string
  airStatus: string
  episodeCount: number
  sourceUrl: string
  alreadyImported: boolean
  workId: string
}

export interface CatalogSearchResult {
  provider: CatalogSyncProvider
  workType: CatalogSyncWorkType
  query: string
  page: number
  totalPages: number
  totalResults: number
  items: CatalogCandidate[]
}

export interface CatalogImportFailure {
  externalId: string
  title: string
  message: string
}

export interface CatalogImportResult {
  requested: number
  created: number
  updated: number
  importedIds: string[]
  failed: CatalogImportFailure[]
}

function isCatalogWorkType(value: string): value is CatalogSyncWorkType {
  return value === 'movie' || value === 'tv' || value === 'anime'
}

function optionalFiniteNumber(row: Record<string, unknown>, key: string): number {
  const value = row[key]
  if (value === undefined || value === null) return 0
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) invalid('服务器返回的数值')
  return value
}

function optionalBoolean(row: Record<string, unknown>, key: string): boolean {
  const value = row[key]
  if (value === undefined || value === null) return false
  if (typeof value !== 'boolean') invalid('服务器返回的标记')
  return value
}

function stringList(value: unknown, label: string): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) invalid(label)
  return value.map((item) => {
    if (typeof item !== 'string') invalid(label)
    return item
  })
}

function parseCatalogCandidate(value: unknown): CatalogCandidate {
  const row = requireRecord(value, '候选作品')
  const workType = requiredString(row, 'work_type')
  if (!isCatalogWorkType(workType)) invalid('候选作品类型')
  return {
    externalId: requiredString(row, 'external_id'),
    workType,
    format: optionalString(row, 'format'),
    title: requiredString(row, 'title'),
    originalTitle: optionalString(row, 'original_title'),
    overview: optionalString(row, 'overview'),
    releaseYear: optionalSafeInteger(row, ['release_year']) ?? 0,
    releaseDate: optionalString(row, 'release_date'),
    posterUrl: optionalString(row, 'poster_url'),
    backdropUrl: optionalString(row, 'backdrop_url'),
    popularity: optionalFiniteNumber(row, 'popularity'),
    rating: optionalFiniteNumber(row, 'rating'),
    genres: stringList(row.genres, '候选作品题材'),
    region: optionalString(row, 'region'),
    airStatus: optionalString(row, 'air_status'),
    episodeCount: optionalSafeInteger(row, ['episode_count']) ?? 0,
    sourceUrl: optionalString(row, 'source_url'),
    alreadyImported: optionalBoolean(row, 'already_imported'),
    workId: optionalString(row, 'work_id'),
  }
}

function parseCatalogSearchResult(value: unknown): CatalogSearchResult {
  const row = requireRecord(value, '搜索结果')
  const provider = requiredString(row, 'provider')
  if (provider !== 'tmdb' && provider !== 'anilist') invalid('搜索来源')
  const workType = requiredString(row, 'work_type')
  if (!isCatalogWorkType(workType)) invalid('搜索作品类型')
  if (!Array.isArray(row.items)) invalid('搜索结果')
  return {
    provider,
    workType,
    query: optionalString(row, 'query'),
    page: requiredSafeInteger(row, 'page', 1),
    totalPages: requiredSafeInteger(row, 'total_pages'),
    totalResults: requiredSafeInteger(row, 'total_results'),
    items: row.items.map(parseCatalogCandidate),
  }
}

function parseCatalogImportFailure(value: unknown): CatalogImportFailure {
  const row = requireRecord(value, '导入失败项')
  return {
    externalId: requiredString(row, 'external_id'),
    title: optionalString(row, 'title'),
    message: requiredString(row, 'message'),
  }
}

function parseCatalogImportResult(value: unknown): CatalogImportResult {
  const row = requireRecord(value, '导入结果')
  if (!Array.isArray(row.failed)) invalid('导入失败项')
  if (!Array.isArray(row.imported_ids)) invalid('导入结果')
  return {
    requested: requiredSafeInteger(row, 'requested'),
    created: requiredSafeInteger(row, 'created'),
    updated: requiredSafeInteger(row, 'updated'),
    importedIds: row.imported_ids.map((item) => {
      if (typeof item !== 'string') invalid('导入结果')
      return item
    }),
    failed: row.failed.map(parseCatalogImportFailure),
  }
}

function parseCatalogSyncFilters(value: unknown): CatalogSyncFilters {
  if (value === undefined || value === null) return {}
  const row = requireRecord(value, '同步条件')
  return {
    region: optionalString(row, 'region') || undefined,
    genre: optionalString(row, 'genre') || undefined,
    yearFrom: optionalSafeInteger(row, ['year_from']),
    yearTo: optionalSafeInteger(row, ['year_to']),
  }
}

function parseCatalogSyncJob(value: unknown): CatalogSyncJob {
  const row = requireRecord(value, '同步任务')
  const provider = requiredString(row, 'provider')
  const workType = requiredString(row, 'work_type')
  const mode = optionalString(row, 'mode') || 'discover'
  const sort = optionalString(row, 'sort') || (mode === 'discover' ? 'popularity' : '')
  const status = requiredString(row, 'status')
  if (provider !== 'tmdb' && provider !== 'anilist') invalid('同步任务来源')
  if (workType !== 'movie' && workType !== 'tv' && workType !== 'anime') invalid('同步任务类型')
  if (mode !== 'discover' && mode !== 'search') invalid('同步任务方式')
  let syncSort: CatalogSyncSort | '' = ''
  if (mode === 'discover') {
    if (sort !== 'popularity' && sort !== 'rating' && sort !== 'latest') invalid('同步任务排序')
    syncSort = sort
  } else if (sort !== '') {
    invalid('同步任务排序')
  }
  if (status !== 'queued' && status !== 'running' && status !== 'success' && status !== 'failed') invalid('同步任务状态')
  const pagesDone = requiredSafeInteger(row, 'pages_done')
  return {
    id: requiredString(row, 'id'),
    provider,
    workType,
    mode,
    query: optionalString(row, 'query'),
    sort: syncSort,
    filters: parseCatalogSyncFilters(row.filters),
    status,
    pagesRequested: optionalSafeInteger(row, ['pages_requested']) ?? Math.max(pagesDone, 1),
    pagesDone,
    itemsScanned: optionalSafeInteger(row, ['items_scanned']) ?? 0,
    worksUpserted: requiredSafeInteger(row, 'works_upserted'),
    worksCreated: optionalSafeInteger(row, ['works_created']) ?? 0,
    worksUpdated: optionalSafeInteger(row, ['works_updated']) ?? 0,
    errorMessage: optionalString(row, 'error_message'),
    startedAtMs: requiredSafeInteger(row, 'started_at_ms'),
    finishedAtMs: optionalSafeInteger(row, ['finished_at_ms']) ?? 0,
  }
}

export async function fetchCatalogSyncJobs(signal: AbortSignal): Promise<CatalogSyncJob[]> {
  const value = await adminRequest('/admin/catalog-sync', 'GET', undefined, signal)
  if (!Array.isArray(value)) invalid('同步任务')
  return value.map(parseCatalogSyncJob)
}

export async function triggerCatalogSync(
  input: CatalogSyncInput,
  signal?: AbortSignal,
): Promise<CatalogSyncAccepted> {
  const value = await adminRequest('/admin/catalog-sync', 'POST', input, signal)
  const row = requireRecord(value, '同步任务')
  const status = requiredString(row, 'status')
  if (status !== 'queued') invalid('同步任务状态')
  return { jobId: requiredString(row, 'job_id'), status }
}

export async function searchCatalogCandidates(
  input: { provider: CatalogSyncProvider; type: CatalogSyncWorkType; query: string; page: number },
  signal?: AbortSignal,
): Promise<CatalogSearchResult> {
  const query = queryString({
    provider: input.provider,
    type: input.type,
    query: input.query,
    page: input.page,
  })
  const value = await adminRequest('/admin/catalog-sync/search' + query, 'GET', undefined, signal, 60_000)
  return parseCatalogSearchResult(value)
}

export async function importCatalogSelection(
  input: { provider: CatalogSyncProvider; type: CatalogSyncWorkType; externalIds: readonly string[] },
  signal?: AbortSignal,
): Promise<CatalogImportResult> {
  const value = await adminRequest(
    '/admin/catalog-sync/import',
    'POST',
    {
      provider: input.provider,
      type: input.type,
      external_ids: [...input.externalIds],
    },
    signal,
    90_000,
  )
  return parseCatalogImportResult(value)
}

export async function fetchUsers(filters: AdminUserFilters, signal: AbortSignal): Promise<AdminCursorPage<AdminUser>> {
  const query = queryString({
    q: filters.q?.trim(),
    status: filters.status,
    role: filters.role,
    cursor: filters.cursor,
  })
  return parseUsersPage(await adminRequest('/admin/users' + query, 'GET', undefined, signal))
}

export async function fetchUserDetail(userId: string, signal: AbortSignal): Promise<AdminUserDetail> {
  const value = await adminRequest('/admin/users/' + encodeURIComponent(userId), 'GET', undefined, signal)
  return parseUserDetail(value)
}

export async function updateUser(
  userId: string,
  input: AdminUserUpdate,
  signal?: AbortSignal,
): Promise<unknown> {
  return adminRequest('/admin/users/' + encodeURIComponent(userId), 'PATCH', input, signal)
}

export async function fetchAuditLogs(
  filters: AdminAuditFilters,
  signal: AbortSignal,
): Promise<AdminCursorPage<AdminAuditEntry>> {
  const query = queryString({
    actor: filters.actor?.trim(),
    action: filters.action?.trim(),
    target_type: filters.targetType,
    target_id: filters.targetId?.trim(),
    result: filters.result,
    from_ms: filters.fromMs,
    to_ms: filters.toMs,
    cursor: filters.cursor,
  })
  return parseAuditPage(await adminRequest('/admin/audit-logs' + query, 'GET', undefined, signal))
}

export async function fetchRooms(filters: AdminRoomFilters, signal: AbortSignal): Promise<AdminCursorPage<AdminRoomSummary>> {
  const query = queryString({
    q: filters.q?.trim(),
    status: filters.status,
    cursor: filters.cursor,
  })
  return parseRoomsPage(await adminRequest('/admin/rooms' + query, 'GET', undefined, signal))
}

export async function fetchRoomDetail(roomId: string, signal: AbortSignal): Promise<AdminRoomDetail> {
  const value = await adminRequest('/admin/rooms/' + encodeURIComponent(roomId), 'GET', undefined, signal)
  return parseRoomDetail(value)
}

export async function forceEndRoom(
  roomId: string,
  reason: string,
  commandId: string,
  signal?: AbortSignal,
): Promise<AdminForceEndAck> {
  const value = await adminRequest(
    '/admin/rooms/' + encodeURIComponent(roomId) + '/force-end',
    'POST',
    { reason, command_id: commandId },
    signal,
  )
  return parseForceEndAck(value, roomId, commandId)
}

export function adminErrorMessage(cause: unknown): string {
  if (cause instanceof AdminApiError) return cause.message
  if (cause instanceof Error && !(cause instanceof TypeError)) return cause.message
  return '连接失败，请检查网络后重试'
}

export function isRequestAborted(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === 'AbortError'
}

export function createCommandId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] ?? 0) & 15 | 64
  bytes[8] = (bytes[8] ?? 0) & 63 | 128
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-')
}
