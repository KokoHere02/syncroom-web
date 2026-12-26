import type { AdminJsonValue, AdminRole, AdminUserStatus } from './api'

export type AdminTone = 'blue' | 'teal' | 'green' | 'warn' | 'danger' | 'violet' | 'muted'

const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const longDateFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
})

const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export function formatDateTime(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms)) return '—'
  return dateTimeFormatter.format(ms).replace(/\//g, '-')
}

export function formatLongDate(value = Date.now()): string {
  return longDateFormatter.format(value)
}

export function formatTime(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms)) return '—'
  return timeFormatter.format(ms)
}

export function formatShortDay(date: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(date)
  if (match) return (match[1] ?? '') + '/' + (match[2] ?? '')
  const parsed = Date.parse(date)
  if (!Number.isFinite(parsed)) return date
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed).replace(/\//g, '/')
}

export function formatLongTrendDate(date: string): string {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? Date.parse(date + 'T00:00:00+08:00')
    : Date.parse(date)
  if (!Number.isFinite(parsed)) return date
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'numeric',
    day: 'numeric',
  }).format(parsed)
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(value)
}

export function formatBytesParts(bytes: number): { value: string; unit: string } {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'] as const
  let value = Math.max(0, bytes)
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  const digits = index === 0 ? 0 : value >= 100 ? 1 : 2
  return {
    value: new Intl.NumberFormat('zh-CN', {
      minimumFractionDigits: 0,
      maximumFractionDigits: digits,
    }).format(value),
    unit: units[index] ?? 'B',
  }
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined) return '—'
  const parts = formatBytesParts(bytes)
  return parts.value + ' ' + parts.unit
}

export function formatWait(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms)) return '—'
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  if (totalSeconds < 60) return totalSeconds + ' 秒'
  const totalMinutes = Math.floor(totalSeconds / 60)
  if (totalMinutes < 60) return totalMinutes + ' 分钟'
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours < 24) return minutes ? hours + ' 小时 ' + minutes + ' 分' : hours + ' 小时'
  const days = Math.floor(hours / 24)
  const remainingHours = hours % 24
  return remainingHours ? days + ' 天 ' + remainingHours + ' 小时' : days + ' 天'
}

export function formatDurationMs(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms)) return '—'
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor(totalSeconds % 3600 / 60)
  const seconds = totalSeconds % 60
  const pad = (value: number) => String(value).padStart(2, '0')
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`
}

export function roleLabel(role: string): string {
  const labels: Record<string, string> = {
    user: '普通用户',
    operator: '运营人员',
    admin: '平台管理员',
    system: '系统操作',
  }
  return labels[role] ?? (role || '未知角色')
}

export function roleTone(role: string): AdminTone {
  if (role === 'admin') return 'violet'
  if (role === 'operator') return 'teal'
  return 'blue'
}

export function roleOptionLabel(role: AdminRole): string {
  if (role === 'admin') return '平台管理员'
  if (role === 'operator') return '运营人员'
  return '普通用户'
}

export function userStatusLabel(status: AdminUserStatus | string): string {
  const labels: Record<string, string> = {
    active: '正常',
    disabled: '已停用',
    deleted: '已注销',
  }
  return labels[status] ?? (status || '未知状态')
}

export function userStatusTone(status: AdminUserStatus | string): AdminTone {
  if (status === 'active') return 'green'
  if (status === 'disabled') return 'warn'
  if (status === 'deleted') return 'danger'
  return 'muted'
}

export function roomStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    active: '进行中',
    ended: '已结束',
    closed: '已结束',
  }
  return labels[status] ?? (status || '未知状态')
}

export function roomStatusTone(status: string): AdminTone {
  if (status === 'active') return 'green'
  if (status === 'ended' || status === 'closed') return 'muted'
  return 'warn'
}

export function joinPolicyLabel(policy: string): string {
  const labels: Record<string, string> = {
    invite_only: '仅邀请加入',
    paused: '暂停加入',
    owner: '仅房主邀请',
    invite: '凭邀请加入',
    link: '持链接加入',
    public: '公开加入',
    code: '凭口令加入',
    approval: '需审批加入',
  }
  return labels[policy] ?? (policy || '未提供')
}

export function playbackStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    playing: '播放中',
    paused: '已暂停',
    idle: '未开始',
    ready: '已就绪',
    archived: '已归档',
    ended: '已结束',
  }
  return labels[status] ?? (status || '未提供')
}

export function auditResultLabel(result: string): string {
  const normalized = result.toLowerCase()
  const labels: Record<string, string> = {
    success: '成功',
    succeeded: '成功',
    ok: '成功',
    allowed: '成功',
    failure: '失败',
    failed: '失败',
    error: '失败',
    denied: '已拒绝',
    rejected: '已拒绝',
    blocked: '已阻止',
  }
  return labels[normalized] ?? (result || '未记录')
}

export function auditResultTone(result: string): AdminTone {
  const normalized = result.toLowerCase()
  if (['success', 'succeeded', 'ok', 'allowed'].includes(normalized)) return 'green'
  if (['failure', 'failed', 'error', 'denied', 'rejected', 'blocked'].includes(normalized)) return 'danger'
  return 'warn'
}

export function auditActionLabel(action: string): string {
  const normalized = action.toLowerCase()
  const exact: Record<string, string> = {
    'admin.bootstrap': '初始化管理员',
    'user.disable': '停用用户',
    'user.restore': '恢复用户',
    'user.role': '调整角色',
    'room.force_end': '强制结束房间',
    'room.force-end': '强制结束房间',
    'learning.sync': '同步学习资源',
    'learning_resource.review': '复核学习资源',
    'content.approve': '通过内容审核',
    'content.publish': '通过并发布内容',
    'content.reject': '退回内容',
    'content.takedown': '下架内容',
    'content.delete': '删除失败视频',
    'version.approve': '通过版本审核',
    'version.publish': '发布替换版本',
    'version.reject': '退回替换版本',
    'version.block': '禁播版本',
    'version.cancel': '清理失败版本',
    'report.claim': '领取举报',
    'report.resolve': '处理举报',
    'report.dismiss': '驳回举报',
    'report.block': '禁播举报版本',
    'report.takedown': '下架举报作品',
    'report.end': '发起强制结束',
    'report.duplicate': '关联重复举报',
    'report.transfer': '转交举报',
    'report.ended': '结束举报关联房间',
    'migration.public_version': '迁移公开版本',
    'term.save': '保存分类标签',
    'collection.save': '保存合集草稿',
    'collection.publish': '发布合集',
    'rule.update': '修改规则配额',
    'rules.update': '修改规则配额',
    'user.recovery': '发起受控找回',
  }
  if (exact[normalized]) return exact[normalized] ?? action
  if (normalized.includes('user') && normalized.includes('disable')) return '停用用户'
  if (normalized.includes('user') && normalized.includes('restore')) return '恢复用户'
  if (normalized.includes('user') && normalized.includes('role')) return '调整角色'
  if (normalized.includes('force') && normalized.includes('end')) return '强制结束房间'
  if (normalized.includes('takedown')) return '下架内容'
  if (normalized.includes('block')) return '禁播版本'
  if (normalized.includes('approve')) return '审核通过'
  if (normalized.includes('reject')) return '审核退回'
  if (normalized.includes('rule')) return '修改规则配额'
  return action || '未记录动作'
}

export function targetTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    user: '用户',
    users: '用户',
    account: '用户',
    asset: '内容',
    content: '内容',
    media_asset: '内容作品',
    version: '版本',
    room: '房间',
    report: '举报',
    rule: '规则',
    rules: '规则',
    platform_rule: '平台规则',
    term: '分类标签',
    collection: '合集',
    config: '系统配置',
    learning_resource: '学习资源',
    learning_sync: '学习同步',
    session: '会话',
    system: '系统',
  }
  return labels[type] ?? (type || '未记录')
}

export function queueKindMeta(kind: string): { category: 'content' | 'report' | 'room' | 'task'; label: string; tone: AdminTone } {
  const normalized = kind.toLowerCase()
  if (normalized.includes('report')) return { category: 'report', label: '举报工单', tone: 'warn' }
  if (normalized.includes('room')) return { category: 'room', label: '房间事项', tone: 'teal' }
  if (normalized.includes('abnormal') || normalized.includes('task') || normalized.includes('upload') || normalized.includes('cleanup')) {
    return { category: 'task', label: '异常任务', tone: 'danger' }
  }
  if (normalized.includes('version')) return { category: 'content', label: '替换版本', tone: 'violet' }
  if (normalized.includes('asset') || normalized.includes('content') || normalized === 'content') {
    return { category: 'content', label: '投稿审核', tone: 'blue' }
  }
  return { category: 'content', label: '内容事项', tone: 'blue' }
}

export function queueStatusLabel(type: string, status: string): string {
  const labels: Record<string, string> = {
    open: '待领取',
    processing: '处理中',
    ending: '结束房间待回执',
    pending: '待审核',
    published: '已发布',
    rejected: '已退回',
    offline: '已下架',
    failed: '上传失败',
    cleanup: '待清理',
    stalled: '处理停滞',
    active: '进行中',
    ended: '已结束',
    closed: '已处理',
    dismissed: '已驳回',
  }
  const normalized = status.toLowerCase()
  if (normalized === 'pending' && type === 'version') return '待审版本'
  if (normalized === 'pending' && type === 'content') return '待审投稿'
  return labels[normalized] ?? (status || '未记录')
}

export function queueStatusTone(status: string, category: 'content' | 'report' | 'room' | 'task'): AdminTone {
  const normalized = status.toLowerCase()
  if (['pending', 'open', 'waiting', 'unclaimed', 'review', 'abnormal', 'failed', 'overdue'].some(value => normalized.includes(value))) {
    return category === 'room' ? 'teal' : category === 'task' ? 'danger' : 'warn'
  }
  if (['active', 'processing', 'claimed', 'running', 'published', 'ready', 'done', 'success', 'closed'].some(value => normalized.includes(value))) {
    return 'green'
  }
  if (['disabled', 'blocked', 'rejected'].some(value => normalized.includes(value))) return 'danger'
  return category === 'content' ? 'blue' : 'muted'
}

export function auditTargetLink(entry: { targetType: string; targetId: string }): string {
  if (!entry.targetId) return ''
  const type = entry.targetType.toLowerCase()
  if (type === 'user' || type === 'users' || type === 'account') {
    return '/admin/users/' + encodeURIComponent(entry.targetId)
  }
  if (type === 'room') return '/admin/rooms/' + encodeURIComponent(entry.targetId)
  if (type === 'asset' || type === 'content' || type === 'media_asset') return '/admin/content/assets/' + encodeURIComponent(entry.targetId)
  if (type === 'report') return '/admin/reports/' + encodeURIComponent(entry.targetId)
  if (type === 'platform_rule' || type === 'rule' || type === 'rules') return '/admin/rules'
  if (type === 'term') return '/admin/catalog/terms'
  if (type === 'collection') return '/admin/catalog/collections/' + encodeURIComponent(entry.targetId)
  if (type === 'config') return '/admin/catalog/homepage'
  if (type === 'learning_resource') return '/admin/learning'
  return ''
}

export function formatJsonValue(value: AdminJsonValue | null): string {
  if (value === null) return '无'
  if (typeof value === 'string') return value || '无'
  return JSON.stringify(value, null, 2)
}

export function formatCalendarDateInput(ms: number | undefined, exclusiveEnd = false): string {
  if (ms === undefined || !Number.isFinite(ms)) return ''
  const adjusted = exclusiveEnd ? ms - 86400000 : ms
  return new Date(adjusted + 8 * 3600000).toISOString().slice(0, 10)
}

export function clampWaitTone(ms?: number): 'normal' | 'warn' | 'danger' {
  if (ms === undefined) return 'normal'
  if (ms >= 24 * 3600000) return 'danger'
  if (ms >= 4 * 3600000) return 'warn'
  return 'normal'
}
