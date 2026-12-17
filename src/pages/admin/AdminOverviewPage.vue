<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import AdminPageHeader from '../../features/admin/AdminPageHeader.vue'
import AdminStatePanel from '../../features/admin/AdminStatePanel.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import AdminTrendChart from '../../features/admin/AdminTrendChart.vue'
import {
  adminErrorMessage,
  fetchOverview,
  isRequestAborted,
  type AdminOverview,
  type AdminQueueItem,
} from '../../features/admin/api'
import {
  clampWaitTone,
  formatCalendarDateInput,
  formatBytes,
  formatBytesParts,
  formatCount,
  formatDateTime,
  formatLongDate,
  formatTime,
  formatWait,
  queueKindMeta,
  queueStatusLabel,
  queueStatusTone,
} from '../../features/admin/format'
import '../../styles/admin.css'

type PeriodValue = '7' | '30'
type QueueFilter = 'all' | 'content' | 'report' | 'room' | 'task'
type TodoIcon = 'content' | 'flag' | 'alert' | 'clock'

interface TodoDisplayItem {
  key: string
  label: string
  description: string
  count: number
  tone: 'warn' | 'danger'
  icon: TodoIcon
  to: string
}

const period = ref<PeriodValue>('7')
const queueFilter = ref<QueueFilter>('all')
const overview = ref<AdminOverview>()
const loading = ref(false)
const error = ref('')
let activeController: AbortController | undefined
let requestSequence = 0

const periodOptions: readonly { value: PeriodValue; label: string }[] = [
  { value: '7', label: '7 天' },
  { value: '30', label: '30 天' },
]

const days = computed<7 | 30>(() => period.value === '30' ? 30 : 7)
const referenceTime = computed(() => overview.value?.generatedAtMs ?? Date.now())

const dateLine = computed(() => formatLongDate(referenceTime.value))
const updatedText = computed(() => overview.value?.generatedAtMs
  ? `数据更新于 ${formatTime(overview.value.generatedAtMs)} · 上海时间`
  : '按 Asia/Shanghai 自然日汇总')

const rangeText = computed(() => {
  const data = overview.value
  if (!data?.fromMs || !data.toMs) return `最近 ${days.value} 个自然日 · Asia/Shanghai`
  const from = formatCalendarDateInput(data.fromMs)
  const to = formatCalendarDateInput(data.toMs, true)
  return `${from} 至 ${to} · Asia/Shanghai`
})

const storageParts = computed(() => formatBytesParts(overview.value?.metrics.storageUsedBytes ?? 0))
const storageTotal = computed(() => {
  const metrics = overview.value?.metrics
  if (!metrics) return formatBytes(0)
  return formatBytes(metrics.storageUsedBytes + metrics.storageReservedBytes)
})

const todoItems = computed<TodoDisplayItem[]>(() => {
  const todos = overview.value?.todos
  if (!todos) return []
  const items: TodoDisplayItem[] = [
    {
      key: 'content',
      label: '待审内容',
      description: todos.pendingContent > 0 ? '首次投稿与替换版本等待审核' : '当前没有待审内容',
      count: todos.pendingContent,
      tone: 'warn',
      icon: 'content',
      to: '/admin/content?status=pending',
    },
    {
      key: 'reports',
      label: '待处理举报',
      description: todos.unclaimedReports > 0
        ? `其中 ${formatCount(todos.unclaimedReports)} 件尚未领取`
        : '当前举报均已进入受理流程',
      count: todos.pendingReports,
      tone: 'warn',
      icon: 'flag',
      to: '/admin/reports?status=open',
    },
    {
      key: 'abnormal',
      label: '异常任务',
      description: todos.abnormalTasks > 0 ? '上传失败、待清理或处理停滞' : '媒体任务运行正常',
      count: todos.abnormalTasks,
      tone: 'danger',
      icon: 'alert',
      to: '/admin/statistics',
    },
  ]
  if (todos.overdueContent > 0 || todos.overdueReports > 0) {
    items.push(
      {
        key: 'overdue-content',
        label: '超时内容',
        description: '等待审核已超过 24 小时',
        count: todos.overdueContent,
        tone: 'danger',
        icon: 'clock',
        to: '/admin/content?status=pending',
      },
      {
        key: 'overdue-reports',
        label: '超时举报',
        description: '受理已超过 24 小时',
        count: todos.overdueReports,
        tone: 'danger',
        icon: 'clock',
        to: '/admin/reports?status=open',
      },
    )
  } else if (todos.overdueTasks > 0) {
    items.push({
      key: 'overdue',
      label: '超时待办',
      description: '处理已超过 24 小时',
      count: todos.overdueTasks,
      tone: 'danger',
      icon: 'clock',
      to: '/admin/statistics',
    })
  }
  return items
})

const queueFilterOptions = computed<readonly { value: QueueFilter; label: string }[]>(() => {
  const queue = overview.value?.queue ?? []
  let contentCount = 0
  let reportCount = 0
  let roomCount = 0
  let taskCount = 0
  for (const item of queue) {
    const category = queueKindMeta(item.type).category
    if (category === 'content') contentCount += 1
    else if (category === 'report') reportCount += 1
    else if (category === 'room') roomCount += 1
    else taskCount += 1
  }
  const options: { value: QueueFilter; label: string }[] = [
    { value: 'all', label: `全部 ${queue.length}` },
    { value: 'content', label: `内容 ${contentCount}` },
    { value: 'report', label: `举报 ${reportCount}` },
    { value: 'task', label: `异常 ${taskCount}` },
  ]
  if (roomCount > 0) options.splice(3, 0, { value: 'room', label: `房间 ${roomCount}` })
  return options
})

const filteredQueue = computed(() => {
  const queue = overview.value?.queue ?? []
  if (queueFilter.value === 'all') return queue
  return queue.filter(item => queueKindMeta(item.type).category === queueFilter.value)
})

const longestWait = computed(() => {
  const data = overview.value
  if (!data || data.queue.length === 0) return undefined
  return Math.max(...data.queue.map(item => waitFor(item, referenceTime.value)))
})

function changePeriod(value: string) {
  if (value === '7' || value === '30') period.value = value
}

function changeQueueFilter(value: string) {
  if (queueFilterOptions.value.some(option => option.value === value)) {
    if (value === 'all' || value === 'content' || value === 'report' || value === 'room' || value === 'task') {
      queueFilter.value = value
    }
  }
}

function waitFor(item: AdminQueueItem, reference: number): number {
  if (item.waitMs !== undefined) return item.waitMs
  return Math.max(0, reference - item.createdAtMs)
}

function shortId(value: string): string {
  if (!value) return '—'
  return value.length > 12 ? value.slice(0, 8) + '…' : value
}

function initial(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '·'
  return Array.from(trimmed)[0] ?? '·'
}

function queueItemLink(item: AdminQueueItem): string {
  const type = item.type.toLowerCase()
  if (type.includes('report')) return '/admin/reports/' + encodeURIComponent(item.id)
  if (type.includes('room')) return '/admin/rooms/' + encodeURIComponent(item.id)
  if (type.includes('version')) {
    if (item.assetId) {
      const base = '/admin/content/assets/' + encodeURIComponent(item.assetId)
      return item.versionId ? base + '/versions/' + encodeURIComponent(item.versionId) : base
    }
    return '/admin/content?status=pending'
  }
  if (type.includes('content') || type.includes('asset')) {
    return item.assetId
      ? '/admin/content/assets/' + encodeURIComponent(item.assetId)
      : '/admin/content?status=pending'
  }
  if (type.includes('abnormal') || type.includes('task') || type.includes('cleanup')) {
    if (item.assetId) {
      const base = '/admin/content/assets/' + encodeURIComponent(item.assetId)
      return item.versionId ? base + '/versions/' + encodeURIComponent(item.versionId) : base
    }
    return '/admin/statistics'
  }
  return '/admin/content?status=pending'
}

function queueActionLabel(item: AdminQueueItem): string {
  const type = item.type.toLowerCase()
  if (type.includes('report')) return '查看工单'
  if (type.includes('abnormal') || type.includes('task')) return '查看版本'
  return '查看审核'
}

function queueMetaLine(item: AdminQueueItem): string {
  const parts: string[] = []
  if (item.type.toLowerCase().includes('version')) {
    if (item.versionId) parts.push('版本 ' + shortId(item.versionId))
  } else if (item.type.toLowerCase().includes('report')) {
    parts.push('受理编号 ' + shortId(item.id))
  } else if (item.id) {
    parts.push('事项编号 ' + shortId(item.id))
  }
  if (item.revision > 0) parts.push('修订 #' + item.revision)
  return parts.join(' · ') || '等待处理'
}

async function load(preserve = false) {
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  const sequence = ++requestSequence
  if (!preserve) overview.value = undefined
  loading.value = true
  error.value = ''
  try {
    const result = await fetchOverview(days.value, controller.signal)
    if (controller.signal.aborted || sequence !== requestSequence) return
    overview.value = result
  } catch (cause) {
    if (controller.signal.aborted || sequence !== requestSequence || isRequestAborted(cause)) return
    error.value = adminErrorMessage(cause)
  } finally {
    if (sequence === requestSequence) loading.value = false
  }
}

function refresh() {
  if (!loading.value) void load(true)
}

watch(period, () => {
  queueFilter.value = 'all'
  void load(false)
}, { immediate: true })

onUnmounted(() => activeController?.abort())
</script>

<template>
  <main class="admin-page admin-overview-page" :aria-busy="loading">
    <AdminPageHeader
      eyebrow="运营工作台"
      title="运营总览"
      lead="掌握平台运行状态，优先处理待审内容、举报与异常任务。"
    >
      <template #meta>
        <p class="admin-date-line">
          <span class="admin-live-dot" aria-hidden="true" />
          <span>{{ dateLine }}</span>
          <span aria-hidden="true">·</span>
          <span>{{ updatedText }}</span>
        </p>
      </template>
      <template #actions>
        <div class="admin-toolbar">
          <SlidingSegmented
            label="选择趋势时间范围"
            :model-value="period"
            :options="periodOptions"
            @update:model-value="changePeriod"
          />
          <AppButton variant="plain" :busy="loading" @click="refresh">
            <svg class="admin-button-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20 6v5h-5M4 18v-5h5" />
              <path d="M18.5 9A7.5 7.5 0 0 0 5.7 6.2L4 11m16 2-1.7 4.8A7.5 7.5 0 0 1 5.5 15" />
            </svg>
            刷新
          </AppButton>
        </div>
      </template>
    </AdminPageHeader>

    <AdminStatePanel
      v-if="!overview && loading"
      state="loading"
      title="正在汇总运营总览…"
      description="正在读取指标、分日趋势和统一处理队列。"
    />
    <AdminStatePanel
      v-else-if="!overview && error"
      state="error"
      title="暂时无法读取运营总览"
      :description="error"
      retry-label="重新加载"
      @retry="load(false)"
    />

    <template v-else-if="overview">
      <div v-if="error" class="admin-inline-banner is-error" role="alert">
        <span>刷新失败：{{ error }}。当前展示上一次成功读取的数据。</span>
        <AppButton variant="plain" :busy="loading" @click="refresh">重试</AppButton>
      </div>

      <section class="admin-metrics-band" aria-label="核心运营指标">
        <article class="admin-metric">
          <div class="admin-metric__top">
            <span class="admin-metric__icon is-blue" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M4 21V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v16" />
                <path d="M2 21h20M13 12h.01M17 21v-5h3a2 2 0 0 1 2 2v3" />
              </svg>
            </span>
            <span class="admin-metric__label">活跃房间</span>
          </div>
          <p class="admin-metric__value">{{ formatCount(overview.metrics.activeRooms) }}<small>间</small></p>
          <p class="admin-metric__foot">
            <span>当前进行中</span>
            <span>近 {{ days }} 天活跃趋势见下图</span>
          </p>
        </article>

        <article class="admin-metric">
          <div class="admin-metric__top">
            <span class="admin-metric__icon is-warn" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <rect x="3" y="4" width="18" height="14" rx="3" />
                <path d="m10 8 5 3-5 3zM8 21h8" />
              </svg>
            </span>
            <span class="admin-metric__label">待审内容</span>
          </div>
          <p class="admin-metric__value">{{ formatCount(overview.metrics.pendingContent) }}<small>项</small></p>
          <p class="admin-metric__foot">
            <span v-if="overview.todos.overdueContent > 0" class="is-warn">{{ formatCount(overview.todos.overdueContent) }} 项超时</span>
            <span>{{ overview.todos.overdueContent > 0 ? '等待超过 24 小时' : '等待内容审核' }}</span>
          </p>
        </article>

        <article class="admin-metric">
          <div class="admin-metric__top">
            <span class="admin-metric__icon is-orange" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M6 21V4M6 5h11l-2 4 2 4H6" />
              </svg>
            </span>
            <span class="admin-metric__label">待处理举报</span>
          </div>
          <p class="admin-metric__value">{{ formatCount(overview.metrics.pendingReports) }}<small>件</small></p>
          <p class="admin-metric__foot">
            <span v-if="overview.todos.unclaimedReports > 0" class="is-warn">{{ formatCount(overview.todos.unclaimedReports) }} 件未领取</span>
            <span v-if="overview.todos.overdueReports > 0" class="is-danger">{{ formatCount(overview.todos.overdueReports) }} 件超时</span>
            <span v-if="overview.todos.unclaimedReports === 0 && overview.todos.overdueReports === 0">均已进入受理流程</span>
          </p>
        </article>

        <article class="admin-metric" :title="`已用 ${formatBytes(overview.metrics.storageUsedBytes)}，预留 ${formatBytes(overview.metrics.storageReservedBytes)}`">
          <div class="admin-metric__top">
            <span class="admin-metric__icon is-teal" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <ellipse cx="12" cy="5" rx="8" ry="3" />
                <path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7" />
              </svg>
            </span>
            <span class="admin-metric__label">专属存储已用</span>
          </div>
          <p class="admin-metric__value">{{ storageParts.value }}<small>{{ storageParts.unit }}</small></p>
          <p class="admin-metric__foot">
            <span>预留 {{ formatBytes(overview.metrics.storageReservedBytes) }}</span>
            <span>合计 {{ storageTotal }}</span>
          </p>
        </article>
      </section>

      <div class="admin-overview-grid">
        <section class="admin-panel admin-trend-panel" aria-labelledby="admin-trend-heading">
          <header class="admin-panel-head">
            <div>
              <h2 id="admin-trend-heading">分日趋势</h2>
              <p>{{ rangeText }}</p>
            </div>
          </header>
          <AdminTrendChart :points="overview.trend" :days="days" />
        </section>

        <section class="admin-panel admin-todo-panel" aria-labelledby="admin-todo-heading">
          <header class="admin-panel-head">
            <div>
              <h2 id="admin-todo-heading">待办事项</h2>
              <p>按责任与等待时长优先处理</p>
            </div>
          </header>
          <div class="admin-todo-list">
            <RouterLink
              v-for="item in todoItems"
              :key="item.key"
              :to="item.to"
              class="admin-todo-item"
            >
              <span class="admin-todo-item__icon" :class="'is-' + item.tone" aria-hidden="true">
                <svg v-if="item.icon === 'content'" viewBox="0 0 24 24">
                  <rect x="3" y="4" width="18" height="14" rx="3" />
                  <path d="m10 8 5 3-5 3zM8 21h8" />
                </svg>
                <svg v-else-if="item.icon === 'flag'" viewBox="0 0 24 24">
                  <path d="M6 21V4M6 5h11l-2 4 2 4H6" />
                </svg>
                <svg v-else-if="item.icon === 'alert'" viewBox="0 0 24 24">
                  <path d="M12 3 2.7 20h18.6zM12 9v5m0 3h.01" />
                </svg>
                <svg v-else viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </svg>
              </span>
              <span class="admin-todo-item__copy">
                <strong>{{ item.label }}</strong>
                <small>{{ item.description }}</small>
              </span>
              <b>{{ formatCount(item.count) }}</b>
              <svg class="admin-todo-item__arrow" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 12h14m-5-5 5 5-5 5" />
              </svg>
            </RouterLink>
          </div>
          <p class="admin-todo-note">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
            {{ longestWait === undefined ? '当前队列没有待处理事项' : '最久待办已等待 ' + formatWait(longestWait) }}
          </p>
        </section>
      </div>

      <section class="admin-panel admin-queue-panel" aria-labelledby="admin-queue-heading">
        <header class="admin-panel-head admin-queue-head">
          <div>
            <h2 id="admin-queue-heading">处理队列</h2>
            <p>跨内容审核、举报受理与异常任务的统一工作入口</p>
          </div>
          <SlidingSegmented
            v-if="overview.queue.length"
            wrap
            class="admin-queue-filter"
            label="筛选处理队列"
            :model-value="queueFilter"
            :options="queueFilterOptions"
            @update:model-value="changeQueueFilter"
          />
        </header>

        <AdminStatePanel
          v-if="overview.queue.length === 0"
          state="empty"
          title="当前没有待处理事项"
          description="内容审核、举报和媒体任务均暂无积压。"
          compact
        />
        <AdminStatePanel
          v-else-if="filteredQueue.length === 0"
          state="empty"
          title="该分类暂无待处理事项"
          description="切换到“全部”查看其他事项。"
          compact
        />
        <div v-else class="admin-table-wrap admin-queue-table-wrap">
          <table class="admin-table admin-table--queue admin-table--cards">
            <caption class="admin-sr-only">按等待时长排序的统一处理队列</caption>
            <thead>
              <tr>
                <th scope="col">事项</th>
                <th scope="col">提交者 / 房主</th>
                <th scope="col">状态</th>
                <th scope="col">已等待</th>
                <th scope="col"><span class="admin-sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in filteredQueue" :key="item.type + ':' + item.id">
                <td data-label="" class="admin-cell-primary">
                  <div class="admin-queue-title">
                    <span class="admin-kind-tag" :class="'is-' + queueKindMeta(item.type).tone">
                      {{ queueKindMeta(item.type).label }}
                    </span>
                    <RouterLink :to="queueItemLink(item)" class="admin-item-link">
                      {{ item.title || '未命名事项' }}
                    </RouterLink>
                  </div>
                  <p class="admin-cell-meta">{{ queueMetaLine(item) }}</p>
                </td>
                <td data-label="提交者">
                  <span class="admin-person">
                    <i aria-hidden="true">{{ initial(item.submitter) }}</i>
                    <span>{{ item.submitter || '未记录' }}</span>
                  </span>
                </td>
                <td data-label="状态">
                  <AdminStatusPill
                    :label="queueStatusLabel(item.type, item.status)"
                    :tone="queueStatusTone(item.status, queueKindMeta(item.type).category)"
                  />
                </td>
                <td data-label="已等待" class="admin-cell-wait">
                  <div class="admin-cell-stack">
                    <span class="admin-wait" :class="'is-' + clampWaitTone(waitFor(item, referenceTime))">
                      {{ formatWait(waitFor(item, referenceTime)) }}
                    </span>
                    <span class="admin-cell-meta">{{ formatDateTime(item.createdAtMs) }}</span>
                  </div>
                </td>
                <td data-label="" class="admin-cell-actions">
                  <RouterLink :to="queueItemLink(item)" class="admin-link-button">
                    {{ queueActionLabel(item) }}
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M5 12h14m-5-5 5 5-5 5" />
                    </svg>
                  </RouterLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </main>
</template>
