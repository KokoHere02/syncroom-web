<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import AdminPageHeader from '../../features/admin/AdminPageHeader.vue'
import AdminPagination from '../../features/admin/AdminPagination.vue'
import AdminStatePanel from '../../features/admin/AdminStatePanel.vue'
import AdminStatusPill from '../../features/admin/AdminStatusPill.vue'
import {
  adminErrorMessage,
  fetchAuditLogs,
  isRequestAborted,
  type AdminAuditEntry,
  type AdminAuditFilters,
  type AdminJsonValue,
} from '../../features/admin/api'
import {
  auditActionLabel,
  auditResultLabel,
  auditResultTone,
  auditTargetLink,
  formatCalendarDateInput,
  formatDateTime,
  formatJsonValue,
  roleLabel,
  targetTypeLabel,
} from '../../features/admin/format'
import '../../styles/admin.css'

const route = useRoute()

function queryText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function queryNumber(value: unknown): number | undefined {
  const raw = queryText(value).trim()
  if (!raw) return undefined
  const parsed = Number(raw)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined
}

const targetTypeOptions: readonly { value: string; label: string }[] = [
  { value: 'all', label: '全部目标' },
  { value: 'user', label: '用户' },
  { value: 'media_asset', label: '内容作品' },
  { value: 'room', label: '房间' },
  { value: 'report', label: '举报' },
  { value: 'term', label: '分类标签' },
  { value: 'collection', label: '合集' },
  { value: 'platform_rule', label: '平台规则' },
  { value: 'learning_resource', label: '学习资源' },
  { value: 'learning_sync', label: '学习同步' },
]

const resultOptions: readonly { value: string; label: string }[] = [
  { value: 'all', label: '全部结果' },
  { value: 'success', label: '成功' },
  { value: 'failed', label: '失败' },
  { value: 'denied', label: '已拒绝' },
]

function normalizeOption(value: string, options: readonly { value: string }[]): string {
  return options.some(option => option.value === value) ? value : 'all'
}

const initialActor = queryText(route.query.actor).trim()
const initialAction = queryText(route.query.action).trim()
const initialTargetType = normalizeOption(queryText(route.query.target_type), targetTypeOptions)
const initialTargetId = queryText(route.query.target_id).trim()
const initialResult = normalizeOption(queryText(route.query.result), resultOptions)
const initialFromMs = queryNumber(route.query.from_ms)
const initialToMs = queryNumber(route.query.to_ms)

const actor = ref(initialActor)
const action = ref(initialAction)
const targetType = ref(initialTargetType)
const targetId = ref(initialTargetId)
const result = ref(initialResult)
const fromDate = ref(formatCalendarDateInput(initialFromMs))
const toDate = ref(formatCalendarDateInput(initialToMs, true))

const applied = ref<AdminAuditFilters>({
  actor: initialActor,
  action: initialAction,
  targetType: initialTargetType === 'all' ? '' : initialTargetType,
  targetId: initialTargetId,
  result: initialResult === 'all' ? '' : initialResult,
  fromMs: initialFromMs,
  toMs: initialToMs,
})

const entries = shallowRef<AdminAuditEntry[]>([])
const nextCursor = ref('')
const expandedId = ref('')
const loading = ref(false)
const loadingMore = ref(false)
const error = ref('')
const loadMoreError = ref('')
const validationError = ref('')
let activeController: AbortController | undefined
let requestSequence = 0

const hasActiveFilters = computed(() => {
  const current = applied.value
  return Boolean(current.actor || current.action || current.targetType || current.targetId || current.result || current.fromMs !== undefined || current.toMs !== undefined)
})

function initial(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '系'
  return Array.from(trimmed)[0] ?? '系'
}

function targetText(entry: AdminAuditEntry): string {
  if (entry.targetId) return entry.targetId
  if (typeof entry.target === 'string') return entry.target
  if (entry.target !== null) return '查看详情'
  return '—'
}

function jsonHasContent(value: AdminJsonValue | null): boolean {
  if (value === null) return false
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0
  return Object.keys(value).length > 0
}

function validateDateRange(): { fromMs?: number; toMs?: number } | null {
  validationError.value = ''
  const fromRaw = fromDate.value.trim()
  const toRaw = toDate.value.trim()
  let fromMs: number | undefined
  let toMs: number | undefined
  if (fromRaw) {
    const parsed = Date.parse(fromRaw + 'T00:00:00+08:00')
    if (!Number.isFinite(parsed)) {
      validationError.value = '起始日期格式无效，请重新选择。'
      return null
    }
    fromMs = parsed
  }
  if (toRaw) {
    const parsed = Date.parse(toRaw + 'T00:00:00+08:00')
    if (!Number.isFinite(parsed)) {
      validationError.value = '结束日期格式无效，请重新选择。'
      return null
    }
    toMs = parsed + 86400000
  }
  if (fromMs !== undefined && toMs !== undefined && toMs <= fromMs) {
    validationError.value = '起始日期不能晚于结束日期。'
    return null
  }
  return { fromMs, toMs }
}

function applyFilters() {
  const range = validateDateRange()
  if (!range) return
  applied.value = {
    actor: actor.value.trim(),
    action: action.value.trim(),
    targetType: targetType.value === 'all' ? '' : targetType.value,
    targetId: targetId.value.trim(),
    result: result.value === 'all' ? '' : result.value,
    fromMs: range.fromMs,
    toMs: range.toMs,
  }
  expandedId.value = ''
  void loadFirst()
}

function resetFilters() {
  validationError.value = ''
  actor.value = ''
  action.value = ''
  targetType.value = 'all'
  targetId.value = ''
  result.value = 'all'
  fromDate.value = ''
  toDate.value = ''
  applied.value = {}
  expandedId.value = ''
  void loadFirst()
}

function changeTargetType(value: string) {
  targetType.value = normalizeOption(value, targetTypeOptions)
}

function changeResult(value: string) {
  result.value = normalizeOption(value, resultOptions)
}

async function loadFirst() {
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  const sequence = ++requestSequence
  entries.value = []
  nextCursor.value = ''
  error.value = ''
  loadMoreError.value = ''
  loading.value = true
  loadingMore.value = false
  try {
    const page = await fetchAuditLogs(applied.value, controller.signal)
    if (controller.signal.aborted || sequence !== requestSequence) return
    entries.value = page.items
    nextCursor.value = page.nextCursor
  } catch (cause) {
    if (controller.signal.aborted || sequence !== requestSequence || isRequestAborted(cause)) return
    error.value = adminErrorMessage(cause)
  } finally {
    if (sequence === requestSequence) {
      loading.value = false
      if (activeController === controller) activeController = undefined
    }
  }
}

async function loadMore() {
  if (loading.value || loadingMore.value || !nextCursor.value) return
  const sequence = requestSequence
  const cursor = nextCursor.value
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  loadingMore.value = true
  loadMoreError.value = ''
  try {
    const page = await fetchAuditLogs({ ...applied.value, cursor }, controller.signal)
    if (controller.signal.aborted || sequence !== requestSequence) return
    const knownIds = new Set(entries.value.map(entry => entry.id))
    entries.value = [...entries.value, ...page.items.filter(entry => !knownIds.has(entry.id))]
    nextCursor.value = page.nextCursor
  } catch (cause) {
    if (controller.signal.aborted || sequence !== requestSequence || isRequestAborted(cause)) return
    loadMoreError.value = adminErrorMessage(cause)
  } finally {
    if (sequence === requestSequence) {
      loadingMore.value = false
      if (activeController === controller) activeController = undefined
    }
  }
}

function refresh() {
  if (!loading.value) void loadFirst()
}

function toggleDetail(id: string) {
  expandedId.value = expandedId.value === id ? '' : id
}

onMounted(() => {
  void loadFirst()
})

onUnmounted(() => activeController?.abort())
</script>

<template>
  <main class="admin-page admin-audit-page" :aria-busy="loading || loadingMore">
    <AdminPageHeader
      eyebrow="平台治理"
      title="操作审计"
      lead="检索后台关键操作，核对原因、请求号与脱敏前后值。"
    >
      <template #actions>
        <div class="admin-toolbar">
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

    <form class="admin-filter-bar admin-filter-bar--audit" aria-label="筛选操作审计" @submit.prevent="applyFilters">
      <div class="admin-filter-grid">
        <label class="admin-field">
          <span>操作人账号 ID</span>
          <input
            v-model="actor"
            class="admin-input"
            type="text"
            autocomplete="off"
            maxlength="64"
            placeholder="填写完整账号 ID"
          >
        </label>
        <label class="admin-field">
          <span>动作</span>
          <input
            v-model="action"
            class="admin-input"
            type="text"
            autocomplete="off"
            maxlength="48"
            placeholder="例如 user.role"
          >
        </label>
        <label class="admin-field admin-field--select">
          <span>目标类型</span>
          <AppSelect
            :value="targetType"
            :options="targetTypeOptions"
            label="筛选目标类型"
            @select="changeTargetType"
          />
        </label>
        <label class="admin-field">
          <span>目标 ID</span>
          <input
            v-model="targetId"
            class="admin-input"
            type="text"
            autocomplete="off"
            maxlength="64"
            placeholder="目标业务编号"
          >
        </label>
        <label class="admin-field admin-field--select">
          <span>执行结果</span>
          <AppSelect
            :value="result"
            :options="resultOptions"
            label="筛选执行结果"
            @select="changeResult"
          />
        </label>
        <label class="admin-field">
          <span>起始日期</span>
          <input v-model="fromDate" class="admin-input" type="date" :max="toDate || undefined">
        </label>
        <label class="admin-field">
          <span>结束日期</span>
          <input v-model="toDate" class="admin-input" type="date" :min="fromDate || undefined">
        </label>
        <div class="admin-filter-actions">
          <AppButton type="submit" variant="primary" :busy="loading">查询</AppButton>
          <AppButton variant="plain" :disabled="loading" @click="resetFilters">重置</AppButton>
        </div>
      </div>
      <p v-if="validationError" class="admin-filter-note is-error" role="alert">{{ validationError }}</p>
      <p class="admin-filter-note">操作人按账号 ID 精确检索；时间按 Asia/Shanghai 自然日换算。</p>
    </form>

    <section class="admin-panel admin-list-panel" aria-label="操作审计列表">
      <AdminStatePanel
        v-if="loading"
        state="loading"
        title="正在读取操作审计…"
        description="正在检索符合筛选条件的审计记录。"
      />
      <AdminStatePanel
        v-else-if="error"
        state="error"
        title="暂时无法读取操作审计"
        :description="error"
        retry-label="重新加载"
        @retry="refresh"
      />
      <AdminStatePanel
        v-else-if="entries.length === 0"
        state="empty"
        :title="hasActiveFilters ? '没有符合条件的审计记录' : '暂无操作审计记录'"
        :description="hasActiveFilters ? '请调整时间范围、操作人或目标条件后重新查询。' : '后台关键操作发生后，会在这里留下统一审计记录。'"
      />

      <div v-else class="admin-table-wrap">
        <table class="admin-table admin-table--audit admin-table--cards">
          <caption class="admin-sr-only">按操作时间倒序排列的后台审计记录</caption>
          <thead>
            <tr>
              <th scope="col">时间</th>
              <th scope="col">操作人</th>
              <th scope="col">动作</th>
              <th scope="col">目标</th>
              <th scope="col">原因</th>
              <th scope="col">结果</th>
              <th scope="col"><span class="admin-sr-only">详情</span></th>
            </tr>
          </thead>
          <tbody>
            <template v-for="entry in entries" :key="entry.id">
              <tr :class="{ 'is-expanded': expandedId === entry.id }">
                <td data-label="时间" class="admin-cell-time">
                  <span class="admin-mono">{{ formatDateTime(entry.atMs) }}</span>
                </td>
                <td data-label="操作人">
                  <div class="admin-identity admin-identity--compact">
                    <span class="admin-avatar admin-avatar--small" aria-hidden="true">{{ initial(entry.actorName || entry.actorId) }}</span>
                    <div class="admin-cell-stack">
                      <span class="admin-primary-text">{{ entry.actorName || entry.actorId || '系统' }}</span>
                      <span class="admin-cell-meta">{{ entry.actorRole ? roleLabel(entry.actorRole) : '系统操作' }}</span>
                    </div>
                  </div>
                </td>
                <td data-label="动作">
                  <div class="admin-cell-stack">
                    <strong class="admin-primary-text">{{ auditActionLabel(entry.action) }}</strong>
                    <code class="admin-inline-code">{{ entry.action || '—' }}</code>
                  </div>
                </td>
                <td data-label="目标">
                  <div class="admin-cell-stack">
                    <span class="admin-cell-meta">{{ targetTypeLabel(entry.targetType) }}</span>
                    <RouterLink
                      v-if="auditTargetLink(entry)"
                      :to="auditTargetLink(entry)"
                      class="admin-inline-link"
                    >
                      <code>{{ targetText(entry) }}</code>
                    </RouterLink>
                    <code v-else class="admin-inline-code">{{ targetText(entry) }}</code>
                  </div>
                </td>
                <td data-label="原因" class="admin-cell-reason">
                  <span :class="{ 'admin-muted-dash': !entry.reason }" :title="entry.reason">{{ entry.reason || '—' }}</span>
                </td>
                <td data-label="结果">
                  <AdminStatusPill :label="auditResultLabel(entry.result)" :tone="auditResultTone(entry.result)" />
                </td>
                <td data-label="" class="admin-cell-actions">
                  <AppButton
                    variant="plain"
                    class="admin-compact-button"
                    :aria-expanded="expandedId === entry.id"
                    :aria-controls="'audit-detail-' + entry.id"
                    @click="toggleDetail(entry.id)"
                  >
                    {{ expandedId === entry.id ? '收起详情' : '查看详情' }}
                  </AppButton>
                </td>
              </tr>
              <tr
                v-if="expandedId === entry.id"
                :id="'audit-detail-' + entry.id"
                class="admin-detail-row"
              >
                <td colspan="7" data-label="" class="admin-audit-detail-cell">
                  <Transition name="admin-reveal" appear>
                    <div class="admin-audit-detail">
                      <div class="admin-audit-detail__head">
                        <div>
                          <span class="admin-detail-kicker">审计详情</span>
                          <h3>{{ auditActionLabel(entry.action) }} · {{ targetTypeLabel(entry.targetType) }} {{ targetText(entry) }}</h3>
                        </div>
                        <AdminStatusPill :label="auditResultLabel(entry.result)" :tone="auditResultTone(entry.result)" />
                      </div>

                      <dl class="admin-audit-meta">
                        <div>
                          <dt>原因</dt>
                          <dd>{{ entry.reason || '未记录' }}</dd>
                        </div>
                        <div>
                          <dt>请求号</dt>
                          <dd><code>{{ entry.requestId || '未记录' }}</code></dd>
                        </div>
                        <div>
                          <dt>操作人</dt>
                          <dd>{{ entry.actorName || entry.actorId || '系统' }}{{ entry.actorRole ? ' · ' + roleLabel(entry.actorRole) : '' }}</dd>
                        </div>
                        <div>
                          <dt>发生时间</dt>
                          <dd>{{ formatDateTime(entry.atMs) }}</dd>
                        </div>
                      </dl>

                      <div class="admin-json-grid">
                        <section class="admin-json-card">
                          <h4>变更前 <code>before_json</code></h4>
                          <pre>{{ formatJsonValue(entry.beforeJson) }}</pre>
                        </section>
                        <section class="admin-json-card">
                          <h4>变更后 <code>after_json</code></h4>
                          <pre>{{ formatJsonValue(entry.afterJson) }}</pre>
                        </section>
                      </div>

                      <div v-if="jsonHasContent(entry.details)" class="admin-json-card">
                        <h4>补充详情 <code>details</code></h4>
                        <pre>{{ formatJsonValue(entry.details) }}</pre>
                      </div>
                      <div v-if="jsonHasContent(entry.target)" class="admin-json-card">
                        <h4>目标快照 <code>target</code></h4>
                        <pre>{{ formatJsonValue(entry.target) }}</pre>
                      </div>
                    </div>
                  </Transition>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </section>

    <AdminPagination
      :has-more="!!nextCursor"
      :busy="loadingMore"
      :loaded-count="entries.length"
      :error="loadMoreError"
      noun="条审计"
      @load-more="loadMore"
    />
  </main>
</template>
