<script setup lang="ts">
import { computed, ref } from 'vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import type { AdminTrendPoint } from './api'
import { formatCount, formatLongTrendDate, formatShortDay } from './format'

type SeriesKey = 'active_rooms' | 'submissions' | 'reports'

const props = defineProps<{
  points: readonly AdminTrendPoint[]
  days: 7 | 30
}>()

const selectedSeries = ref<SeriesKey>('active_rooms')

const seriesOptions: readonly { value: SeriesKey; label: string }[] = [
  { value: 'active_rooms', label: '活跃房间' },
  { value: 'submissions', label: '投稿' },
  { value: 'reports', label: '举报' },
]

const seriesMeta: Record<SeriesKey, { label: string; unit: string }> = {
  active_rooms: { label: '活跃房间', unit: '间' },
  submissions: { label: '投稿提交', unit: '次' },
  reports: { label: '收到举报', unit: '件' },
}

function isSeriesKey(value: string): value is SeriesKey {
  return value === 'active_rooms' || value === 'submissions' || value === 'reports'
}

function changeSeries(value: string) {
  if (isSeriesKey(value)) selectedSeries.value = value
}

const currentMeta = computed(() => seriesMeta[selectedSeries.value])

const values = computed(() => props.points.map(point => {
  if (selectedSeries.value === 'submissions') return point.submissions
  if (selectedSeries.value === 'reports') return point.reports
  return point.activeRooms
}))

const chartWidth = 720
const chartHeight = 168
const plotTop = 12
const plotBottom = 150
const plotLeft = 10
const plotRight = 710

const maxValue = computed(() => Math.max(0, ...values.value))
const yMax = computed(() => {
  if (maxValue.value <= 4) return 4
  return Math.ceil(maxValue.value / 4) * 4
})

const yTicks = computed(() => [1, 0.75, 0.5, 0.25, 0].map(ratio => Math.round(yMax.value * ratio)))

const plottedPoints = computed(() => {
  const count = values.value.length
  return values.value.map((value, index) => ({
    x: count <= 1 ? chartWidth / 2 : plotLeft + (plotRight - plotLeft) * index / (count - 1),
    y: plotBottom - (value / yMax.value) * (plotBottom - plotTop),
    value,
    date: props.points[index]?.date ?? '',
  }))
})

function smoothPath(points: readonly { x: number; y: number }[]): string {
  if (!points.length) return ''
  const first = points[0]
  if (!first) return ''
  if (points.length === 1) return `M ${first.x} ${first.y}`
  let path = `M ${first.x} ${first.y}`
  for (let index = 0; index < points.length - 1; index += 1) {
    const previous = points[index - 1] ?? points[index]
    const current = points[index]
    const next = points[index + 1]
    if (!current || !next) continue
    const afterNext = points[index + 2] ?? next
    const controlOneX = current.x + (next.x - previous.x) / 6
    const controlOneY = current.y + (next.y - previous.y) / 6
    const controlTwoX = next.x - (afterNext.x - current.x) / 6
    const controlTwoY = next.y - (afterNext.y - current.y) / 6
    path += ` C ${controlOneX} ${controlOneY}, ${controlTwoX} ${controlTwoY}, ${next.x} ${next.y}`
  }
  return path
}

const linePath = computed(() => smoothPath(plottedPoints.value))

const areaPath = computed(() => {
  const points = plottedPoints.value
  const first = points[0]
  const last = points[points.length - 1]
  if (!first || !last) return ''
  return `${linePath.value} L ${last.x} ${plotBottom} L ${first.x} ${plotBottom} Z`
})

const xTicks = computed(() => {
  const points = plottedPoints.value
  const count = points.length
  if (!count) return []
  if (count <= 7) return points.map((point, index) => ({ index, point }))
  const targetTicks = 6
  const indexes = new Set<number>()
  for (let tick = 0; tick < targetTicks; tick += 1) {
    indexes.add(Math.round((count - 1) * tick / (targetTicks - 1)))
  }
  return [...indexes].sort((left, right) => left - right).flatMap(index => {
    const point = points[index]
    return point ? [{ index, point }] : []
  })
})

const summary = computed(() => {
  if (!values.value.length) return '暂无趋势数据'
  const maximum = Math.max(...values.value)
  const minimum = Math.min(...values.value)
  const average = values.value.reduce((sum, value) => sum + value, 0) / values.value.length
  const averageText = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(average)
  return `最高 ${formatCount(maximum)}，最低 ${formatCount(minimum)}，日均 ${averageText} ${currentMeta.value.unit}`
})

const chartAriaLabel = computed(() => {
  const points = props.points
  if (!points.length) return `近 ${props.days} 天${currentMeta.value.label}暂无数据`
  const first = points[0]
  const last = points[points.length - 1]
  if (!first || !last) return summary.value
  const firstValue = values.value[0] ?? 0
  const lastValue = values.value[values.value.length - 1] ?? 0
  return `近 ${props.days} 天${currentMeta.value.label}趋势：${formatLongTrendDate(first.date)}为 ${firstValue}，${formatLongTrendDate(last.date)}为 ${lastValue}；${summary.value}`
})

const lastPoint = computed(() => plottedPoints.value[plottedPoints.value.length - 1])
</script>

<template>
  <div class="admin-trend-chart" :class="'is-' + selectedSeries">
    <div v-if="points.length" class="admin-trend-chart__top">
      <p class="admin-trend-chart__summary">{{ summary }}</p>
      <SlidingSegmented
        v-if="points.length"
        label="选择趋势指标"
        :model-value="selectedSeries"
        :options="seriesOptions"
        @update:model-value="changeSeries"
      />
    </div>

    <div v-if="!points.length" class="admin-trend-chart__empty">
      <strong>暂无趋势数据</strong>
      <p>所选日期范围内尚未生成按日统计，请稍后刷新。</p>
    </div>

    <template v-else>
      <div class="admin-chart-wrap">
        <div class="admin-chart-y" aria-hidden="true">
          <span v-for="tick in yTicks" :key="tick">{{ formatCount(tick) }}</span>
        </div>
        <div class="admin-chart-area">
          <svg
            class="admin-chart"
            :viewBox="`0 0 ${chartWidth} ${chartHeight}`"
            preserveAspectRatio="none"
            role="img"
            :aria-label="chartAriaLabel"
          >
            <defs>
              <linearGradient id="admin-trend-area" x1="0" y1="0" x2="0" y2="1">
                <stop class="admin-chart-stop" offset="0%" />
                <stop class="admin-chart-stop" offset="100%" stop-opacity=".02" />
              </linearGradient>
            </defs>
            <g class="admin-chart-grid">
              <line
                v-for="(tick, index) in yTicks"
                :key="tick + '-' + index"
                :x1="0"
                :x2="chartWidth"
                :y1="plotTop + (plotBottom - plotTop) * index / (yTicks.length - 1)"
                :y2="plotTop + (plotBottom - plotTop) * index / (yTicks.length - 1)"
              />
            </g>
            <path class="admin-chart-fill" :d="areaPath" fill="url(#admin-trend-area)" />
            <path class="admin-chart-line" :d="linePath" />
            <circle
              v-if="lastPoint"
              class="admin-chart-point"
              :cx="lastPoint.x"
              :cy="lastPoint.y"
              r="4.5"
              vector-effect="non-scaling-stroke"
            />
          </svg>
          <div class="admin-chart-x" aria-hidden="true">
            <span
              v-for="tick in xTicks"
              :key="tick.index"
              :class="{
                'is-first': tick.index === 0,
                'is-last': tick.index === points.length - 1,
              }"
              :style="{ left: (tick.point.x / chartWidth * 100) + '%' }"
            >
              {{ formatShortDay(points[tick.index]?.date ?? '') }}
            </span>
          </div>
        </div>
      </div>

      <details class="admin-chart-table">
        <summary>查看数据表</summary>
        <div class="admin-table-wrap admin-chart-table__scroll">
          <table class="admin-table admin-table--compact">
            <caption class="admin-sr-only">近 {{ days }} 天{{ currentMeta.label }}与投稿、举报分日数据</caption>
            <thead>
              <tr>
                <th scope="col">日期</th>
                <th scope="col">活跃房间</th>
                <th scope="col">投稿</th>
                <th scope="col">举报</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="point in points" :key="point.date">
                <th scope="row">{{ formatLongTrendDate(point.date) }}</th>
                <td>{{ formatCount(point.activeRooms) }}</td>
                <td>{{ formatCount(point.submissions) }}</td>
                <td>{{ formatCount(point.reports) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </template>
  </div>
</template>
