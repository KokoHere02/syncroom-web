<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import { message } from '../../features/media/api'
import { bytes, date, num, object, rows, spaceRequest } from '../../features/operations/api'
import '../../styles/admin-aux.css'

const DAY_MS = 86400000
const SHANGHAI_OFFSET_MS = 28800000

const ranges = [
  { value: '7', label: '近 7 天' },
  { value: '30', label: '近 30 天' },
]
const rangeDays = ref('7')
const loading = ref(true)
const error = ref('')
const retry = ref(0)
const current = ref<Record<string, unknown>>({})
const queue = ref<Record<string, unknown>>({})
const days = ref<Record<string, unknown>[]>([])
const fromMs = ref(0)
const toMs = ref(0)
const generatedAtMs = ref(0)

const metricFields = [
  { key: 'users_count', label: '有效账号' },
  { key: 'rooms_count', label: '进行中房间' },
  { key: 'videos_count', label: '持久作品' },
  { key: 'published_count', label: '已发布作品', source: 'queue' },
  { key: 'ready_versions', label: '就绪版本', source: 'queue' },
  { key: 'pending_reports', label: '未结举报', source: 'queue' },
  { key: 'pending_cleanup', label: '待清理任务', source: 'queue' },
  { key: 'used_bytes', label: '专属视频已用', bytes: true },
  { key: 'reserved_bytes', label: '上传预留', bytes: true },
  { key: 'shared_bytes', label: '共享预置文件', source: 'queue', bytes: true },
] as const

const flowFields = [
  { key: 'registered', label: '注册' },
  { key: 'rooms_created', label: '建房' },
  { key: 'rooms_ended', label: '结束房间' },
  { key: 'rooms_active', label: '活跃房间' },
  { key: 'versions', label: '新增版本' },
  { key: 'failed', label: '失败任务' },
  { key: 'reported', label: '收到举报' },
  { key: 'closed', label: '结案' },
] as const

function shanghaiMidnight(ms: number) {
  return Math.floor((ms + SHANGHAI_OFFSET_MS) / DAY_MS) * DAY_MS - SHANGHAI_OFFSET_MS
}

function rangeQuery(daysValue: string) {
  const daysCount = daysValue === '30' ? 30 : 7
  const to = shanghaiMidnight(Date.now()) + DAY_MS
  const from = to - daysCount * DAY_MS
  return '?from_ms=' + from + '&to_ms=' + to
}

function metricValue(field: typeof metricFields[number]) {
  const source = 'source' in field && field.source === 'queue' ? queue.value : current.value
  const value = source[field.key]
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  const isBytes = 'bytes' in field && field.bytes
  return isBytes ? bytes(value) : value.toLocaleString('zh-CN')
}

function flowValue(day: Record<string, unknown>, key: string) {
  const value = day[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function dayLabel(ms: number) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
  }).format(ms)
}

function wholeDayLabel(ms: number) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
  }).format(ms - 1)
}

const peakActive = computed(() => Math.max(1, ...days.value.map(day => flowValue(day, 'rooms_active'))))
const totalActive = computed(() => days.value.reduce((sum, day) => sum + flowValue(day, 'rooms_active'), 0))
const totalSubmissions = computed(() => days.value.reduce((sum, day) => sum + flowValue(day, 'versions'), 0))
const totalReports = computed(() => days.value.reduce((sum, day) => sum + flowValue(day, 'reported'), 0))

async function load(signal: AbortSignal) {
  loading.value = true
  error.value = ''
  try {
    const data = object(await spaceRequest('/admin/statistics' + rangeQuery(rangeDays.value), 'GET', undefined, signal))
    if (signal.aborted) return
    current.value = object(data.current)
    queue.value = object(data.queue)
    days.value = rows(data.days)
    fromMs.value = num(data, 'from_ms')
    toMs.value = num(data, 'to_ms')
    generatedAtMs.value = num(data, 'generated_at_ms')
  } catch (cause) {
    if (!signal.aborted) error.value = message(cause)
  } finally {
    if (!signal.aborted) loading.value = false
  }
}

watch([rangeDays, retry], async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  await load(controller.signal)
}, { immediate: true })
</script>

<template>
  <main class="ax-page">
    <header class="ax-head">
      <div class="ax-head-copy">
        <h1>统计数据</h1>
        <p v-if="generatedAtMs">更新于 {{ date(generatedAtMs) }} · 上海时间</p>
      </div>
      <div class="ax-toolbar">
        <SlidingSegmented v-model="rangeDays" :options="ranges" label="统计范围" />
        <AppButton variant="plain" :busy="loading" @click="retry++">刷新</AppButton>
      </div>
    </header>

    <div v-if="loading" class="ax-state ax-state--center" role="status">正在汇总统计数据…</div>
    <div v-else-if="error" class="ax-state ax-state--error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="retry++">重试</AppButton>
    </div>
    <template v-else>
      <section class="ax-metrics" aria-label="当前存量">
        <dl v-for="field in metricFields" :key="field.key" class="ax-metric">
          <dt class="ax-metric-label">{{ field.label }}</dt>
          <dd class="ax-metric-value">{{ metricValue(field) }}</dd>
        </dl>
      </section>

      <div class="stats-summary">
        <span><strong>{{ totalActive }}</strong> 期间活跃房间次</span>
        <span><strong>{{ totalSubmissions }}</strong> 新增版本</span>
        <span><strong>{{ totalReports }}</strong> 收到举报</span>
      </div>

      <section class="ax-panel">
        <div class="ax-panel-head">
          <h2>活跃房间趋势</h2>
          <span class="stats-range">{{ wholeDayLabel(fromMs) }} 至 {{ wholeDayLabel(toMs) }}</span>
        </div>
        <div class="bar-chart-scroll" tabindex="0" aria-label="活跃房间趋势图">
          <div
            class="bar-chart"
            :style="{ '--bar-count': String(Math.max(1, days.length)) }"
            role="img"
            :aria-label="'每日活跃房间：' + days.map(day => dayLabel(num(day, 'day_start_ms')) + ' ' + flowValue(day, 'rooms_active')).join('，')"
          >
            <div v-for="day in days" :key="num(day, 'day_start_ms')" class="bar-column">
              <span class="bar-value">{{ flowValue(day, 'rooms_active') }}</span>
              <span
                class="bar-fill"
                :style="{ height: Math.max(2, Math.round(flowValue(day, 'rooms_active') / peakActive * 100)) + '%' }"
              ></span>
              <span class="bar-label">{{ dayLabel(num(day, 'day_start_ms')) }}</span>
            </div>
          </div>
        </div>
      </section>

      <section class="ax-panel">
        <div class="ax-panel-head">
          <h2>分日明细</h2>
        </div>
        <div class="ax-table-wrap" tabindex="0" aria-label="按日统计数据表">
          <table class="ax-table stats-table">
            <thead>
              <tr>
                <th scope="col">日期</th>
                <th v-for="field in flowFields" :key="field.key" scope="col">{{ field.label }}</th>
                <th scope="col">已用快照</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="day in days" :key="num(day, 'day_start_ms')">
                <th scope="row">{{ dayLabel(num(day, 'day_start_ms')) }}</th>
                <td v-for="field in flowFields" :key="field.key">{{ flowValue(day, field.key) }}</td>
                <td>
                  <template v-if="day.snapshot && typeof day.snapshot === 'object'">
                    {{ bytes(num(object(day.snapshot), 'used_bytes')) }}
                  </template>
                  <span v-else class="stats-no-snapshot">暂无快照</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </main>
</template>

<style scoped>
.stats-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 22px;
  padding: 12px 15px;
  border: 1px solid var(--divider);
  border-radius: 13px;
  background: var(--surface);
  color: var(--text-muted);
  font-size: 11.5px;
}

.stats-summary strong {
  margin-right: 4px;
  color: var(--text);
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}

.stats-range {
  color: var(--text-muted);
  font-size: 11.5px;
}

.bar-chart-scroll {
  width: 100%;
  overflow-x: auto;
  padding-bottom: 3px;
}

.bar-chart {
  display: grid;
  grid-template-columns: repeat(var(--bar-count), minmax(24px, 1fr));
  align-items: end;
  gap: 5px;
  min-width: calc(var(--bar-count) * 28px);
  height: 210px;
  padding-top: 14px;
}

.bar-column {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  align-items: end;
  justify-items: center;
  gap: 5px;
  height: 100%;
  min-width: 0;
}

.bar-value {
  color: var(--text-muted);
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
}

.bar-fill {
  width: min(22px, 72%);
  min-height: 2px;
  border-radius: 5px 5px 2px 2px;
  background: linear-gradient(180deg, var(--link), color-mix(in srgb, var(--link) 35%, transparent));
  transform-origin: bottom;
  animation: stat-bar-in 480ms var(--ease) both;
}

.bar-label {
  color: var(--text-muted);
  font-size: 9px;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

@keyframes stat-bar-in {
  from {
    transform: scaleY(.15);
    opacity: .35;
  }
}

.stats-table th[scope="row"] {
  position: static;
  z-index: auto;
  background: transparent;
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
}

.stats-no-snapshot {
  color: var(--text-muted);
}

@media (max-width: 640px) {
  .bar-chart {
    height: 180px;
  }

  .stats-range {
    width: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bar-fill {
    animation: none;
  }
}
</style>
