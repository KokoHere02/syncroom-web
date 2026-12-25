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
  { key: 'used_bytes', label: '专属视频已用', bytes: true },
  { key: 'reserved_bytes', label: '上传预留', bytes: true },
  { key: 'shared_bytes', label: '共享预置文件', source: 'queue', bytes: true },
  { key: 'pending_reports', label: '未结举报', source: 'queue' },
  { key: 'pending_cleanup', label: '待清理任务', source: 'queue' },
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

function barHeight(day: Record<string, unknown>) {
  const percent = flowValue(day, 'rooms_active') / peakActive.value * 100
  return Math.max(2, Number(percent.toFixed(1))) + '%'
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
  <main class="ax-page stats-page">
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

    <div v-if="loading" class="stats-state" role="status">正在汇总统计数据…</div>
    <div v-else-if="error" class="stats-state stats-state--error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="retry++">重试</AppButton>
    </div>
    <template v-else>
      <section class="stats-metrics" aria-label="当前存量">
        <dl v-for="field in metricFields" :key="field.key" class="stats-metric">
          <dt>{{ field.label }}</dt>
          <dd>{{ metricValue(field) }}</dd>
        </dl>
      </section>

      <section class="stats-section" aria-labelledby="stats-trend-heading">
        <header class="stats-section-head">
          <div class="stats-section-heading">
            <h2 id="stats-trend-heading">活跃房间趋势</h2>
            <span class="stats-range">{{ dayLabel(fromMs) }} 至 {{ wholeDayLabel(toMs) }}</span>
          </div>
          <div class="stats-summary">
            <span><strong>{{ totalActive }}</strong> 期间活跃房间次</span>
            <span><strong>{{ totalSubmissions }}</strong> 新增版本</span>
            <span><strong>{{ totalReports }}</strong> 收到举报</span>
          </div>
        </header>
        <div class="bar-chart-scroll" tabindex="0" aria-label="活跃房间趋势图">
          <div
            class="bar-chart"
            :class="{ 'is-dense': days.length > 14 }"
            :style="{ '--bar-count': String(Math.max(1, days.length)) }"
            role="img"
            :aria-label="'每日活跃房间：' + days.map(day => dayLabel(num(day, 'day_start_ms')) + ' ' + flowValue(day, 'rooms_active')).join('，')"
          >
            <div v-for="day in days" :key="num(day, 'day_start_ms')" class="bar-column">
              <div class="bar-track">
                <div class="bar-bar" :style="{ height: barHeight(day) }">
                  <span class="bar-value">{{ flowValue(day, 'rooms_active') }}</span>
                  <span class="bar-fill"></span>
                </div>
              </div>
              <span class="bar-label">{{ dayLabel(num(day, 'day_start_ms')) }}</span>
            </div>
          </div>
        </div>
      </section>

      <section class="stats-section" aria-labelledby="stats-daily-heading">
        <header class="stats-section-head">
          <h2 id="stats-daily-heading">分日明细</h2>
        </header>
        <div class="stats-table-wrap" tabindex="0" aria-label="按日统计数据表">
          <table class="stats-table">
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
.stats-page {
  gap: 20px;
}

.stats-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 140px;
  color: var(--text-muted);
  font-size: 12.5px;
  text-align: center;
}

.stats-state--error {
  color: var(--error);
  flex-wrap: wrap;
}

.stats-metrics {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 18px 20px;
  margin: 0;
  padding: 16px 0;
  border-top: 1px solid var(--divider);
  border-bottom: 1px solid var(--divider);
}

.stats-metric {
  min-width: 0;
}

.stats-metric dt {
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.45;
}

.stats-metric dd {
  margin: 6px 0 0;
  color: var(--text);
  font-size: clamp(22px, 2.1vw, 28px);
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -.035em;
  font-variant-numeric: tabular-nums;
}

.stats-section {
  min-width: 0;
  padding-top: 18px;
  border-top: 1px solid var(--divider);
}

.stats-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 20px;
  min-width: 0;
  margin-bottom: 14px;
}

.stats-section-heading {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 12px;
  min-width: 0;
}

.stats-section-head h2 {
  margin: 0;
  color: var(--text);
  font-size: 15px;
  font-weight: 690;
  line-height: 1.35;
  letter-spacing: -.015em;
}

.stats-range {
  color: var(--text-muted);
  font-size: 11.5px;
  white-space: nowrap;
}

.stats-summary {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 18px;
  color: var(--text-muted);
  font-size: 11.5px;
}

.stats-summary strong {
  margin-right: 4px;
  color: var(--text);
  font-size: 14px;
  font-weight: 680;
  font-variant-numeric: tabular-nums;
}

.bar-chart-scroll {
  position: relative;
  width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  padding-bottom: 4px;
}

.bar-chart {
  --bar-column: 48px;
  --bar-gap: 10px;
  display: grid;
  grid-template-columns: repeat(var(--bar-count), minmax(0, var(--bar-column)));
  justify-content: center;
  gap: var(--bar-gap);
  width: max-content;
  min-width: 100%;
  height: 232px;
  margin-inline: auto;
}

.bar-chart.is-dense {
  --bar-column: 34px;
  --bar-gap: 2px;
}

.bar-column {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  justify-items: center;
  gap: 8px;
  height: 100%;
  min-width: 0;
}

.bar-track {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  width: 100%;
  height: 100%;
  min-height: 0;
  padding-top: 24px;
}

.bar-bar {
  position: relative;
  display: flex;
  align-items: flex-end;
  width: min(40px, 80%);
  min-height: 3px;
}

.bar-value {
  position: absolute;
  bottom: 100%;
  left: 50%;
  margin-bottom: 5px;
  color: var(--text);
  font-size: 12px;
  font-weight: 660;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  transform: translateX(-50%);
}

.bar-fill {
  display: block;
  width: 100%;
  height: 100%;
  min-height: 2px;
  border-radius: 6px 6px 2px 2px;
  background: linear-gradient(180deg, var(--link), color-mix(in srgb, var(--link) 55%, transparent));
  transform-origin: bottom;
  animation: stat-bar-in 480ms var(--ease) both;
}

.bar-label {
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.bar-chart.is-dense .bar-value {
  font-size: 11px;
}

.bar-chart.is-dense .bar-label {
  font-size: 10.5px;
}

@keyframes stat-bar-in {
  from {
    transform: scaleY(.15);
    opacity: .35;
  }
}

.stats-table-wrap {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
}

.stats-table {
  width: 100%;
  border-collapse: collapse;
  color: var(--text);
  font-size: 12.5px;
  text-align: left;
}

.stats-table th,
.stats-table td {
  padding: 10px 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 68%, transparent);
  white-space: nowrap;
}

.stats-table thead th {
  border-bottom-color: var(--divider);
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 650;
  letter-spacing: .01em;
}

.stats-table th:first-child,
.stats-table td:first-child {
  padding-left: 0;
}

.stats-table th:last-child,
.stats-table td:last-child {
  padding-right: 0;
  text-align: right;
}

.stats-table tbody th {
  color: var(--text);
  font-size: 12px;
  font-weight: 620;
}

.stats-table tbody td {
  font-variant-numeric: tabular-nums;
}

.stats-table tbody tr:hover th,
.stats-table tbody tr:hover td {
  background: color-mix(in srgb, var(--selection) 38%, transparent);
}

.stats-table th[scope="row"] {
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
}

.stats-no-snapshot {
  color: var(--text-muted);
}

@media (max-width: 700px) {
  .stats-page {
    gap: 16px;
  }

  .stats-metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 15px 18px;
    padding: 14px 0;
  }

  .stats-metric dd {
    font-size: 23px;
  }

  .stats-section {
    padding-top: 15px;
  }

  .stats-section-head {
    align-items: flex-start;
    margin-bottom: 12px;
  }

  .stats-summary {
    gap: 5px 14px;
  }

  .bar-chart {
    --bar-column: 38px;
    --bar-gap: 6px;
    height: 204px;
  }

  .bar-chart.is-dense {
    --bar-column: 34px;
    --bar-gap: 2px;
  }

  .bar-track {
    padding-top: 22px;
  }

  .bar-value {
    font-size: 11.5px;
  }

  .bar-label {
    font-size: 11px;
  }

  .stats-table th,
  .stats-table td {
    padding: 9px 11px;
  }
}

@media (max-width: 360px) {
  .stats-metric dd {
    font-size: 21px;
  }

  .bar-chart {
    --bar-column: 36px;
    --bar-gap: 4px;
  }

  .bar-chart.is-dense {
    --bar-column: 34px;
    --bar-gap: 2px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bar-fill {
    animation: none;
  }
}
</style>
