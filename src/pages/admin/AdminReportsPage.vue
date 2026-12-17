<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import { useAccountStore } from '../../features/auth/account'
import { message } from '../../features/media/api'
import { date } from '../../features/operations/api'
import {
  listAdminReports,
  reportReasons,
  reportStateTone,
  reportStates,
  type AdminReport,
} from '../../features/admin-content/reports'
import '../../styles/admin-aux.css'

const route = useRoute()
const router = useRouter()
const account = useAccountStore()
const rows = ref<AdminReport[]>([])
const loading = ref(false)
const loadingMore = ref(false)
const error = ref('')
const nextCursor = ref('')
const hasMore = ref(false)
const retry = ref(0)
const fromDate = ref('')
const toDate = ref('')
let activeController: AbortController | undefined
let requestSequence = 0

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function dateValue(value: unknown) {
  const raw = text(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : ''
}

const status = computed(() => {
  const value = text(route.query.status)
  return value in reportStates || value === 'all' ? value : 'open'
})
const kind = computed(() => {
  const value = text(route.query.kind)
  return ['all', 'asset', 'room'].includes(value) ? value : 'all'
})
const reason = computed(() => {
  const value = text(route.query.reason)
  return value in reportReasons || value === 'all' ? value : 'all'
})
const assignee = computed(() => {
  const value = text(route.query.assignee)
  return ['all', 'none', 'me'].includes(value) ? value : 'all'
})

const statusOptions = computed(() => [
  { value: 'all', label: '全部状态' },
  ...Object.entries(reportStates).map(([value, label]) => ({ value, label })),
])
const reasonOptions = computed(() => [
  { value: 'all', label: '全部原因' },
  ...Object.entries(reportReasons).map(([value, label]) => ({ value, label })),
])
const assigneeOptions = [
  { value: 'all', label: '全部经办人' },
  { value: 'none', label: '尚未领取' },
  { value: 'me', label: '由我处理' },
]
const kindOptions = [
  { value: 'all', label: '全部对象' },
  { value: 'asset', label: '视频' },
  { value: 'room', label: '房间' },
]

watch(() => [route.query.from, route.query.to], () => {
  fromDate.value = dateValue(route.query.from)
  toDate.value = dateValue(route.query.to)
}, { immediate: true })

function queryFromDate(value: string) {
  return value ? Date.parse(value + 'T00:00:00+08:00') : undefined
}

function queryToDate(value: string) {
  return value ? Date.parse(value + 'T00:00:00+08:00') + 86400000 : undefined
}

function updateQuery(patch: Record<string, string | undefined>) {
  const next = { ...route.query, ...patch }
  for (const key of Object.keys(next)) if (!next[key]) delete next[key]
  void router.replace({ path: '/admin/reports', query: next })
}

function buildParams(cursor: string) {
  const params = new URLSearchParams()
  if (status.value !== 'all') params.set('status', status.value)
  if (kind.value !== 'all') params.set('kind', kind.value)
  if (reason.value !== 'all') params.set('reason', reason.value)
  if (assignee.value === 'none') params.set('assignee', 'none')
  if (assignee.value === 'me' && account.user?.id) params.set('assignee', account.user.id)
  const from = queryFromDate(fromDate.value)
  const to = queryToDate(toDate.value)
  if (from !== undefined) params.set('from_ms', String(from))
  if (to !== undefined) params.set('to_ms', String(to))
  if (cursor) params.set('cursor', cursor)
  return params
}

async function load(reset: boolean) {
  if (!reset && (loading.value || loadingMore.value || !nextCursor.value)) return
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  const sequence = reset ? ++requestSequence : requestSequence
  if (reset) {
    loading.value = true
    loadingMore.value = false
  } else {
    loadingMore.value = true
  }
  error.value = ''
  try {
    const page = await listAdminReports(buildParams(reset ? '' : nextCursor.value), controller.signal)
    if (controller.signal.aborted || sequence !== requestSequence) return
    if (reset) {
      rows.value = page.items
    } else {
      const known = new Set(rows.value.map(report => report.id))
      rows.value = [...rows.value, ...page.items.filter(report => !known.has(report.id))]
    }
    hasMore.value = page.nextCursor !== ''
    nextCursor.value = page.nextCursor
  } catch (cause) {
    if (!controller.signal.aborted && sequence === requestSequence) error.value = message(cause)
  } finally {
    if (sequence === requestSequence) {
      if (reset) loading.value = false
      else loadingMore.value = false
      if (activeController === controller) activeController = undefined
    }
  }
}

watch([status, kind, reason, assignee, () => route.query.from, () => route.query.to, retry], () => {
  void load(true)
}, { immediate: true })

onUnmounted(() => activeController?.abort())

function applyDates() {
  if (fromDate.value && toDate.value && toDate.value < fromDate.value) {
    error.value = '结束日期不能早于起始日期'
    return
  }
  updateQuery({
    from: fromDate.value || undefined,
    to: toDate.value || undefined,
    status: status.value === 'open' ? undefined : status.value,
    kind: kind.value === 'all' ? undefined : kind.value,
  })
}

function resetFilters() {
  fromDate.value = ''
  toDate.value = ''
  if (route.fullPath === '/admin/reports') retry.value++
  else void router.replace({ path: '/admin/reports' })
}

function kindLabel(value: string) {
  return value === 'asset' ? '视频' : '房间'
}

function assigneeLabel(value: string) {
  if (!value) return '未领取'
  if (value === account.user?.id) return '由我处理'
  return '已分配'
}

function evidenceSummary(report: AdminReport) {
  const parts: string[] = []
  if (report.positionMs > 0) parts.push('时间点 ' + Math.floor(report.positionMs / 1000) + ' 秒')
  if (report.eventSeq > 0) parts.push('事件序号 ' + report.eventSeq)
  if (report.versionId) parts.push('版本 ' + report.versionId.slice(0, 8))
  return parts.join(' · ')
}
</script>

<template>
  <main class="ax-page">
    <header class="ax-head">
      <div class="ax-head-copy">
        <h1>举报受理</h1>
        <p v-if="!loading && !error">当前列表 {{ rows.length }} 项</p>
      </div>
      <div class="ax-toolbar">
        <AppButton variant="plain" :busy="loading" @click="retry++">刷新</AppButton>
      </div>
    </header>

    <section class="ax-filter-panel" aria-label="举报筛选">
      <div class="ax-filter-row">
        <div class="report-select">
          <AppSelect
            label="工单状态"
            :value="status"
            :options="statusOptions"
            @select="value => updateQuery({ status: value === 'open' ? undefined : value })"
          />
        </div>
        <div class="report-select">
          <AppSelect
            label="举报对象"
            :value="kind"
            :options="kindOptions"
            @select="value => updateQuery({ kind: value === 'all' ? undefined : value })"
          />
        </div>
        <div class="report-select">
          <AppSelect
            label="举报原因"
            :value="reason"
            :options="reasonOptions"
            @select="value => updateQuery({ reason: value === 'all' ? undefined : value })"
          />
        </div>
        <div class="report-select">
          <AppSelect
            label="经办人"
            :value="assignee"
            :options="assigneeOptions"
            @select="value => updateQuery({ assignee: value === 'all' ? undefined : value })"
          />
        </div>
        <label class="ax-date-field">
          起始日期
          <input v-model="fromDate" type="date">
        </label>
        <label class="ax-date-field">
          结束日期
          <input v-model="toDate" type="date">
        </label>
        <AppButton variant="plain" @click="applyDates">查询</AppButton>
        <AppButton variant="plain" @click="resetFilters">重置</AppButton>
      </div>
    </section>

    <section class="ax-panel" aria-label="举报队列">
      <div class="ax-panel-head">
        <h2>受理队列</h2>
        <span class="ax-pill" :class="reportStateTone(status === 'all' ? '' : status)">
          {{ status === 'all' ? '全部' : reportStates[status] || status }}
        </span>
      </div>

      <div v-if="loading" class="ax-state ax-state--center" role="status">正在读取举报队列…</div>
      <div v-else-if="error && !rows.length" class="ax-state ax-state--error" role="alert">
        <span>{{ error }}</span>
        <AppButton variant="plain" @click="retry++">重试</AppButton>
      </div>
      <div v-else-if="!rows.length" class="ax-state ax-state--center">
        <strong>暂无符合条件的举报</strong>
        <span>调整筛选后再试</span>
      </div>
      <template v-else>
        <ul class="ax-list ax-stagger">
          <li v-for="(report, index) in rows" :key="report.id" :style="{ '--ax-index': index }">
            <article class="ax-row">
              <div class="ax-row-main">
                <span class="ax-row-icon" :class="report.kind === 'room' ? 'is-green' : 'is-warn'" aria-hidden="true">
                  {{ report.kind === 'room' ? '房' : '片' }}
                </span>
                <div class="ax-row-copy">
                  <RouterLink class="ax-row-title" :to="'/admin/reports/' + encodeURIComponent(report.id)">
                    {{ report.title || '未命名对象' }}
                  </RouterLink>
                  <div class="ax-row-meta">
                    <span>{{ kindLabel(report.kind) }}</span>
                    <span aria-hidden="true">·</span>
                    <span>{{ reportReasons[report.reason] || report.reason }}</span>
                    <span aria-hidden="true">·</span>
                    <code>{{ report.id }}</code>
                    <template v-if="report.createdAtMs > 0">
                      <span aria-hidden="true">·</span>
                      <span>{{ date(report.createdAtMs) }}</span>
                    </template>
                  </div>
                  <div class="ax-row-meta report-secondary">
                    <span>{{ assigneeLabel(report.assignee) }}</span>
                    <template v-if="evidenceSummary(report)">
                      <span aria-hidden="true">·</span>
                      <span>{{ evidenceSummary(report) }}</span>
                    </template>
                  </div>
                  <p v-if="report.outcome" class="report-outcome">{{ report.outcome }}</p>
                </div>
              </div>
              <div class="ax-row-actions">
                <span class="ax-pill" :class="reportStateTone(report.status)">
                  {{ reportStates[report.status] || report.status }}
                </span>
                <AppButton
                  :variant="report.status === 'open' ? 'primary' : 'plain'"
                  @click="router.push('/admin/reports/' + encodeURIComponent(report.id))"
                >{{ report.status === 'open' ? '领取处理' : '查看' }}</AppButton>
              </div>
            </article>
          </li>
        </ul>
        <p v-if="error" class="report-load-error" role="alert">{{ error }}</p>
        <div v-if="hasMore" class="ax-pager">
          <AppButton variant="plain" :busy="loadingMore" @click="load(false)">加载更多</AppButton>
        </div>
      </template>
    </section>
  </main>
</template>

<style scoped>
.report-select {
  min-width: 132px;
}

.report-select :deep(.select-control) {
  width: 100%;
}

.ax-date-field {
  display: grid;
  gap: 3px;
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 600;
}

.ax-date-field input {
  min-height: 35px;
  padding: 5px 9px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: var(--input-bg);
  color: var(--text);
  font: inherit;
  font-size: 12px;
}

.report-secondary {
  margin-top: 1px;
}

.report-outcome {
  margin: 5px 0 0;
  padding: 6px 9px;
  border-left: 2px solid color-mix(in srgb, var(--link) 45%, var(--divider));
  border-radius: 0 7px 7px 0;
  background: var(--ax-surface-2, var(--selection));
  color: var(--text);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.report-load-error {
  margin: 10px 0 0;
  color: var(--error);
  font-size: 12px;
}

@media (max-width: 640px) {
  .report-select {
    flex: 1 1 135px;
  }

  .ax-date-field {
    flex: 1 1 135px;
  }

  .ax-date-field input {
    font-size: 16px;
  }
}
</style>
