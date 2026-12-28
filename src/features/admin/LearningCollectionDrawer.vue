<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import AppButton from '../../components/ui/AppButton.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import AdminStatusPill from './AdminStatusPill.vue'
import { formatDateTime, type AdminTone } from './format'
import {
  learningIssueLabels,
  learningProviderLabels,
  learningReviewLabels,
  learningVideoStatusLabels,
  type LearningResource,
  type LearningResourceGroup,
  type LearningReviewStatus,
} from './learning'

export interface EpisodeVerificationState {
  state: 'busy' | 'ok' | 'error'
  message: string
}

type EpisodeFilter = 'all' | 'pending' | 'verified'

const props = defineProps<{
  open: boolean
  group: LearningResourceGroup | null
  verification: Readonly<Record<string, EpisodeVerificationState>>
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  verify: [episode: LearningResource]
}>()

const query = ref('')
const episodeFilter = ref<EpisodeFilter>('all')
const searchInput = ref<HTMLInputElement | null>(null)
let returnTarget: HTMLElement | null = null

watch(() => props.open, open => {
  if (open) returnTarget = document.activeElement instanceof HTMLElement ? document.activeElement : null
}, { flush: 'sync' })

watch(() => props.group?.collectionId, () => {
  query.value = ''
  episodeFilter.value = 'all'
})

const episodeEntries = computed(() => {
  const group = props.group
  if (!group) return []
  return group.episodes.map((episode, index) => ({
    episode,
    index,
    ordinal: episodeOrdinal(episode, index, group.episodeCount),
  }))
})

const totalEpisodes = computed(() => props.group?.episodeCount ?? 0)
const isBilibili = computed(() => props.group?.provider === 'bilibili')
const verifiedCount = computed(() =>
  episodeEntries.value.filter(entry => entry.episode.videoStatus === 'available').length)
const pendingCount = computed(() => Math.max(0, totalEpisodes.value - verifiedCount.value))
const verifiedPercent = computed(() => {
  if (totalEpisodes.value === 0) return 0
  return Math.round((verifiedCount.value / totalEpisodes.value) * 100)
})

const progressTitle = computed(() => isBilibili.value ? '播放验证进度' : '视频证据进度')
const progressLabel = computed(() => isBilibili.value ? '已验证播放' : '有视频证据')
const pendingFilterLabel = computed(() => isBilibili.value ? '待播放验证' : '视频待核实')
const verifiedFilterLabel = computed(() => isBilibili.value ? '播放已验证' : '有视频证据')

const filterOptions = computed(() => [
  { value: 'all', label: '全部', badge: totalEpisodes.value },
  { value: 'pending', label: pendingFilterLabel.value, badge: pendingCount.value },
  { value: 'verified', label: verifiedFilterLabel.value, badge: verifiedCount.value },
])

const visibleEpisodes = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase()
  return episodeEntries.value.filter(({ episode, ordinal }) => {
    if (episodeFilter.value === 'pending' && episode.videoStatus === 'available') return false
    if (episodeFilter.value === 'verified' && episode.videoStatus !== 'available') return false
    if (!needle) return true
    return [
      episodeTitle(episode),
      episode.title,
      episode.externalId,
      ordinal,
    ].join(' ').toLocaleLowerCase().includes(needle)
  })
})

const approvedCount = computed(() =>
  episodeEntries.value.filter(entry => entry.episode.reviewStatus === 'approved').length)
const pendingReviewCount = computed(() =>
  episodeEntries.value.filter(entry => entry.episode.reviewStatus === 'pending').length)
const rejectedCount = computed(() =>
  episodeEntries.value.filter(entry => entry.episode.reviewStatus === 'rejected').length)

const groupReviewSummary = computed(() => {
  const group = props.group
  if (!group) return ''
  if (group.episodeCount > 1 && group.reviewStatus === 'pending') {
    if (pendingReviewCount.value > 0 && pendingReviewCount.value < group.episodeCount) {
      return `待人工复核（${pendingReviewCount.value}/${group.episodeCount} 待审）`
    }
    if (pendingReviewCount.value === 0 && approvedCount.value > 0 && rejectedCount.value > 0) {
      return `待人工复核（${approvedCount.value} 通过 · ${rejectedCount.value} 退回）`
    }
  }
  return learningReviewLabels[group.reviewStatus]
})

const hasActiveFilter = computed(() => query.value.trim().length > 0 || episodeFilter.value !== 'all')

function focusSearch(event: Event) {
  event.preventDefault()
  void nextTick(() => searchInput.value?.focus())
}

function restoreFocus(event: Event) {
  if (!returnTarget?.isConnected) return
  event.preventDefault()
  returnTarget.focus()
  returnTarget = null
}

function updateOpen(open: boolean) {
  emit('update:open', open)
}

function updateFilter(value: string) {
  if (value === 'all' || value === 'pending' || value === 'verified') {
    episodeFilter.value = value
  }
}

function resetEpisodeFilters() {
  query.value = ''
  episodeFilter.value = 'all'
}

function reviewTone(value: LearningReviewStatus): AdminTone {
  if (value === 'approved') return 'green'
  if (value === 'rejected') return 'danger'
  return 'warn'
}

function issueLabel(issue: string): string {
  return learningIssueLabels[issue] ?? issue
}

function languageLabel(value: string): string {
  if (!value) return ''
  const normalized = value.toLowerCase()
  if (normalized === 'en' || normalized === 'en-us') return '英语'
  if (normalized === 'zh' || normalized.startsWith('zh-')) return '中文'
  if (normalized === 'de' || normalized.startsWith('de-')) return '德语'
  return value
}

function resourceMeta(group: LearningResourceGroup): string {
  return [
    learningProviderLabels[group.provider],
    group.organization,
    group.resourceType,
    languageLabel(group.language),
  ].filter(Boolean).join(' · ')
}

function videoLabel(item: LearningResource): string {
  if (item.provider === 'bilibili') {
    return item.videoStatus === 'available' ? '播放已验证' : '待播放验证'
  }
  return learningVideoStatusLabels[item.videoStatus] ?? item.videoStatus ?? '视频待核实'
}

function videoAccessLabel(item: LearningResource): string {
  if (item.provider === 'bilibili') return '房间内实时解析'
  if (item.videoAccess === 'direct') return 'MP4 直链'
  if (item.videoAccess === 'embed') return '嵌入'
  if (item.videoAccess === 'page') return '课节页'
  return '入口待核实'
}

function episodePage(episode: LearningResource): number {
  const match = /^bv:[^:]+:p:(\d+)$/i.exec(episode.externalId.trim())
  if (!match) return 0
  const page = Number(match[1])
  return Number.isSafeInteger(page) && page > 0 ? page : 0
}

function stripPageSuffix(title: string): string {
  const stripped = title.replace(/\s*·\s*P\d+$/, '').trim()
  return stripped || title
}

function episodeTitle(episode: LearningResource): string {
  const partTitle = episode.episodeTitle.trim()
  if (partTitle) return partTitle
  if (episode.provider === 'bilibili') return stripPageSuffix(episode.title)
  return episode.title || episode.externalId
}

function episodeOrdinal(episode: LearningResource, index: number, count: number): string {
  const page = episodePage(episode)
  if (page > 0) return `P${page}`
  return count > 1 ? `#${index + 1}` : '单集'
}

function episodeIssues(episode: LearningResource): string {
  if (!episode.issues.length) return ''
  const labels = episode.issues.slice(0, 3).map(issueLabel)
  if (episode.issues.length > 3) return `${labels.join('、')} 等 ${episode.issues.length} 项`
  return labels.join('、')
}

function httpsURL(value: string): string {
  return /^https:\/\//i.test(value) ? value : ''
}
</script>

<template>
  <DialogRoot :open="open" @update:open="updateOpen">
    <DialogPortal>
      <DialogOverlay class="learning-drawer-overlay" />
      <DialogContent
        v-if="group"
        id="learning-collection-drawer"
        class="learning-drawer"
        @open-auto-focus="focusSearch"
        @close-auto-focus="restoreFocus"
      >
        <header class="drawer-head">
          <div class="drawer-heading-row">
            <div class="drawer-badges">
              <span class="drawer-mode-pill">合集审核抽屉</span>
              <AdminStatusPill
                :label="`共 ${totalEpisodes} 集 · ${groupReviewSummary}`"
                :tone="reviewTone(group.reviewStatus)"
              />
            </div>
            <DialogClose as-child>
              <button type="button" class="drawer-close" aria-label="关闭分集明细">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </DialogClose>
          </div>

          <DialogTitle class="drawer-title">{{ group.title }}</DialogTitle>
          <DialogDescription class="sr-only">
            查看合集内全部 {{ totalEpisodes }} 集的审核状态、播放验证与来源信息。
          </DialogDescription>

          <div class="drawer-progress">
            <div class="drawer-progress-copy">
              <span>{{ progressTitle }}</span>
              <strong>{{ progressLabel }} {{ verifiedCount }} / {{ totalEpisodes }}（{{ verifiedPercent }}%）</strong>
            </div>
            <div
              class="drawer-progress-track"
              role="progressbar"
              :aria-label="progressTitle"
              aria-valuemin="0"
              :aria-valuemax="totalEpisodes"
              :aria-valuenow="verifiedCount"
            >
              <span :style="{ width: verifiedPercent + '%' }" />
            </div>
          </div>
        </header>

        <div class="drawer-tools">
          <div class="drawer-search">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 5 5" />
            </svg>
            <label class="sr-only" for="collection-episode-search">搜索合集分集</label>
            <input
              ref="searchInput"
              id="collection-episode-search"
              v-model="query"
              type="search"
              maxlength="100"
              autocomplete="off"
              enterkeyhint="search"
              placeholder="搜索分集（如 P12、标题或来源编号）…"
            >
            <AppButton
              v-if="query"
              variant="bare"
              aria-label="清空分集搜索"
              @click="query = ''"
            >清空</AppButton>
          </div>

          <div class="drawer-filter-scroll">
            <SlidingSegmented
              :model-value="episodeFilter"
              :options="filterOptions"
              label="分集视频验证状态"
              variant="plain"
              layout="auto"
              mode="toggle"
              @update:model-value="updateFilter"
            />
          </div>
        </div>

        <div class="drawer-body">
          <details class="collection-overview">
            <summary>
              <span>合集核对信息</span>
              <small>通过 {{ approvedCount }} · 待审 {{ pendingReviewCount }} · 退回 {{ rejectedCount }}</small>
            </summary>
            <div class="overview-content">
              <div class="overview-grid">
                <div>
                  <span class="overview-label">来源与标识</span>
                  <p>{{ resourceMeta(group) }}</p>
                  <p class="overview-code">{{ group.provider }} · {{ group.collectionId }}</p>
                </div>
                <div>
                  <span class="overview-label">风险与缺口</span>
                  <p v-if="!group.issues.length">暂无机器缺口。</p>
                  <p v-else class="overview-issues">
                    <span v-for="issue in group.issues.slice(0, 8)" :key="issue">{{ issueLabel(issue) }}</span>
                    <span v-if="group.issues.length > 8" class="issue-more">等 {{ group.issues.length }} 项</span>
                  </p>
                </div>
                <div>
                  <span class="overview-label">时间与修订</span>
                  <p>抓取于 {{ formatDateTime(group.fetchedAtMs) }}</p>
                  <p v-if="group.updatedAtMs > 0">
                    更新于 {{ formatDateTime(group.updatedAtMs) }} · 合集修订 {{ group.revision }}
                  </p>
                </div>
              </div>
              <div v-if="group.reviewNotes.length" class="overview-review-notes">
                <span class="overview-label">回源核对提示</span>
                <ul>
                  <li v-for="line in group.reviewNotes" :key="line">{{ line }}</li>
                </ul>
              </div>
              <p v-if="group.reviewNote" class="overview-note">
                <strong>{{ group.episodeCount > 1 ? '合集人工备注：' : '人工备注：' }}</strong>{{ group.reviewNote }}
                <span v-if="group.reviewedAtMs > 0"> · {{ formatDateTime(group.reviewedAtMs) }}</span>
              </p>
              <div class="overview-links">
                <a v-if="httpsURL(group.url)" :href="httpsURL(group.url)" target="_blank" rel="noopener noreferrer">来源页面</a>
                <a v-if="httpsURL(group.licenseUrl)" :href="httpsURL(group.licenseUrl)" target="_blank" rel="noopener noreferrer">许可说明</a>
              </div>
            </div>
          </details>

          <div class="drawer-list-note">
            <span>逐集核对审核状态与播放验证，验证结果会回写到当前合集。</span>
            <span v-if="hasActiveFilter">当前显示 {{ visibleEpisodes.length }} 集</span>
          </div>

          <ol v-if="visibleEpisodes.length" class="drawer-episodes" :aria-label="group.title + '分集明细'">
            <li v-for="{ episode, index, ordinal } in visibleEpisodes" :key="episode.id" class="drawer-episode">
              <span class="episode-index">{{ ordinal }}</span>
              <div class="episode-main">
                <strong>{{ episodeTitle(episode) }}</strong>
                <p v-if="group.episodeCount > 1 && episode.issues.length" class="episode-issues">
                  待核对：{{ episodeIssues(episode) }}
                </p>
                <p v-if="episode.reviewNote && episode.reviewNote !== group.reviewNote" class="episode-note">
                  人工备注：{{ episode.reviewNote }}
                </p>
                <p
                  v-if="verification[episode.id]"
                  class="verification-line"
                  :class="'is-' + verification[episode.id]?.state"
                  :role="verification[episode.id]?.state === 'error' ? 'alert' : 'status'"
                >{{ verification[episode.id]?.message }}</p>
              </div>

              <div class="episode-side">
                <div class="episode-states">
                  <AdminStatusPill
                    :label="learningReviewLabels[episode.reviewStatus]"
                    :tone="reviewTone(episode.reviewStatus)"
                  />
                  <span class="episode-video" :class="{ 'is-available': episode.videoStatus === 'available' }">
                    <i aria-hidden="true"></i>{{ videoLabel(episode) }}
                  </span>
                </div>
                <div class="episode-actions">
                  <a
                    v-if="httpsURL(episode.url)"
                    :href="httpsURL(episode.url)"
                    target="_blank"
                    rel="noopener noreferrer"
                    :aria-label="'打开第 ' + (index + 1) + ' 集来源页（新窗口）'"
                  >来源页</a>
                  <AppButton
                    v-if="episode.provider === 'bilibili'"
                    variant="bare"
                    :busy="verification[episode.id]?.state === 'busy'"
                    :aria-label="'验证播放：' + episodeTitle(episode) + ' · ' + videoAccessLabel(episode)"
                    @click="emit('verify', episode)"
                  >
                    {{ verification[episode.id]?.state === 'busy' ? '验证中…' : '验证播放' }}
                  </AppButton>
                </div>
              </div>
            </li>
          </ol>

          <div v-else class="drawer-empty" role="status">
            <span>没有匹配的分集，请调整关键词或视频验证状态。</span>
            <AppButton variant="plain" @click="resetEpisodeFilters">清除筛选</AppButton>
          </div>
        </div>

        <footer class="drawer-footer">
          <span>当前显示 {{ visibleEpisodes.length }} 集 · {{ verifiedFilterLabel }} {{ verifiedCount }} 集</span>
          <DialogClose as-child>
            <AppButton>完成并关闭</AppButton>
          </DialogClose>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.learning-drawer-overlay {
  position: fixed;
  z-index: 40;
  inset: 0;
  background: rgba(5, 8, 12, .62);
  backdrop-filter: blur(4px);
}

.learning-drawer {
  position: fixed;
  z-index: 41;
  top: 8px;
  right: 8px;
  bottom: 8px;
  display: flex;
  flex-direction: column;
  width: min(760px, calc(100vw - 16px));
  min-width: 0;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--divider) 86%, var(--text-muted));
  border-radius: 18px;
  background: var(--surface);
  color: var(--text);
  box-shadow:
    -24px 0 70px light-dark(rgb(15 23 42 / .26), rgb(0 0 0 / .58)),
    inset 0 1px 0 var(--button-highlight);
  outline: none;
}

.drawer-head {
  display: grid;
  flex: none;
  gap: 7px;
  padding: 14px 18px 12px;
}

.drawer-heading-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.drawer-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.drawer-mode-pill {
  display: inline-flex;
  align-items: center;
  min-height: 23px;
  padding: 2px 9px;
  border: 1px solid color-mix(in srgb, var(--link) 28%, var(--divider));
  border-radius: 999px;
  background: color-mix(in srgb, var(--link) 14%, var(--surface));
  color: var(--link);
  font-size: 10.5px;
  font-weight: 680;
  line-height: 1.3;
}

.drawer-close {
  display: grid;
  flex: none;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--surface-2);
  color: var(--text-muted);
  transition: background-color 160ms ease, color 160ms ease, transform 160ms var(--ease);
}

.drawer-close svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}

.drawer-title {
  margin: 0;
  color: var(--text);
  font-size: 20px;
  font-weight: 720;
  line-height: 1.35;
  letter-spacing: -.02em;
  overflow-wrap: anywhere;
}

.drawer-progress {
  display: grid;
  gap: 6px;
  padding-top: 1px;
}

.drawer-progress-copy {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 2px 12px;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.45;
  font-variant-numeric: tabular-nums;
}

.drawer-progress-copy strong {
  color: var(--green);
  font-weight: 680;
}

.drawer-progress-track {
  height: 7px;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--text) 10%, transparent);
}

.drawer-progress-track span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--link), var(--green));
  transition: width 260ms var(--ease);
}

.drawer-tools {
  display: grid;
  flex: none;
  gap: 8px;
  padding: 0 18px 10px;
}

.drawer-search {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  min-height: 38px;
  padding: 0 8px 0 11px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: var(--input-bg);
  transition: border-color 160ms ease, box-shadow 160ms ease;
}

.drawer-search:focus-within {
  border-color: var(--link);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 12%, transparent);
}

.drawer-search > svg {
  width: 15px;
  height: 15px;
  flex: none;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.drawer-search input {
  flex: 1 1 auto;
  align-self: stretch;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
}

.drawer-search input::placeholder {
  color: var(--text-faint);
}

.drawer-search :deep(.bare-control) {
  flex: none;
  min-height: 28px;
  padding: 2px 6px;
  color: var(--link);
  font-size: 11px;
}

.drawer-filter-scroll {
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.drawer-filter-scroll::-webkit-scrollbar {
  display: none;
}

.drawer-filter-scroll :deep(.sliding-segments) {
  width: max-content;
}

.drawer-filter-scroll :deep(.segment-button) {
  min-height: 31px;
  padding-inline: 11px;
  border: 1px solid transparent;
  font-size: 11.5px;
}

.drawer-filter-scroll :deep(.segment-button.is-selected) {
  border-color: color-mix(in srgb, var(--link) 30%, var(--divider));
  border-radius: 999px;
  background: color-mix(in srgb, var(--selection) 88%, transparent);
  color: var(--link);
}

.drawer-filter-scroll :deep(.segment-thumb) {
  border-radius: 999px;
}

.drawer-filter-scroll :deep(.segment-badge) {
  margin-left: 5px;
  padding-inline: 5px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--text) 7%, transparent);
  font-size: 10px;
}

.drawer-body {
  flex: 1;
  min-height: 0;
  padding: 10px 14px 12px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border-top: 1px solid var(--divider);
  background: color-mix(in srgb, var(--page-bg) 48%, var(--surface));
  scrollbar-gutter: stable;
}

.collection-overview {
  margin-bottom: 8px;
  border: 1px solid var(--divider);
  border-radius: 10px;
  background: color-mix(in srgb, var(--surface) 82%, transparent);
}

.collection-overview summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 34px;
  padding: 6px 10px;
  color: var(--text-soft);
  font-size: 11.5px;
  line-height: 1.45;
  cursor: pointer;
  list-style: none;
}

.collection-overview summary::-webkit-details-marker {
  display: none;
}

.collection-overview summary span {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--text);
  font-weight: 650;
}

.collection-overview summary span::before {
  width: 0;
  height: 0;
  border-top: 4px solid transparent;
  border-bottom: 4px solid transparent;
  border-left: 5px solid var(--text-muted);
  content: '';
  transition: transform 160ms ease;
}

.collection-overview[open] summary span::before {
  transform: rotate(90deg);
}

.collection-overview summary small {
  color: var(--text-muted);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.overview-content {
  display: grid;
  gap: 9px;
  padding: 10px;
  border-top: 1px solid color-mix(in srgb, var(--divider) 76%, transparent);
}

.overview-grid {
  display: grid;
  grid-template-columns: 1.1fr 1.15fr .85fr;
  gap: 12px;
}

.overview-grid > div,
.overview-review-notes {
  display: grid;
  align-content: start;
  gap: 3px;
  min-width: 0;
}

.overview-label {
  color: var(--text-faint);
  font-size: 10px;
  font-weight: 680;
  letter-spacing: .03em;
}

.overview-grid p,
.overview-review-notes ul,
.overview-note {
  margin: 0;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.overview-code {
  color: var(--text-faint) !important;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 10px !important;
}

.overview-issues {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.overview-issues span {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--warn-bg);
  color: var(--warn);
  font-size: 10px;
}

.overview-issues .issue-more {
  background: var(--surface-2);
  color: var(--text-muted);
}

.overview-review-notes ul {
  padding-left: 16px;
}

.overview-note {
  padding: 6px 9px;
  border-left: 2px solid var(--link);
  background: color-mix(in srgb, var(--surface-2) 60%, transparent);
  color: var(--text-soft);
}

.overview-note strong {
  color: var(--text);
}

.overview-links {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-size: 11px;
}

.overview-links a {
  color: var(--link);
  font-weight: 620;
  text-decoration: none;
}

.drawer-list-note {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 3px 10px;
  margin-bottom: 8px;
  padding: 0 2px;
  color: var(--text-muted);
  font-size: 10.5px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}

.drawer-episodes {
  display: grid;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--divider);
  border-radius: 12px;
  background: color-mix(in srgb, var(--surface) 82%, transparent);
  list-style: none;
}

.drawer-episode {
  display: grid;
  grid-template-columns: 46px minmax(0, 1fr) auto;
  align-items: start;
  gap: 8px 10px;
  min-width: 0;
  padding: 9px 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 68%, transparent);
  transition: background-color 150ms ease;
}

.drawer-episode:last-child {
  border-bottom: 0;
}

.episode-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 22px;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--text-muted);
  font-size: 10px;
  font-weight: 700;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.episode-main {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.episode-main > strong {
  color: var(--text);
  font-size: 12.5px;
  font-weight: 630;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.episode-side {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 5px 10px;
  min-width: 0;
}

.episode-states {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.episode-video {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 21px;
  padding: 1px 8px;
  border: 1px solid color-mix(in srgb, var(--warn) 28%, var(--divider));
  border-radius: 999px;
  background: var(--warn-bg);
  color: var(--warn);
  font-size: 10px;
  font-weight: 650;
  line-height: 1.3;
  white-space: nowrap;
}

.episode-video i {
  width: 5px;
  height: 5px;
  flex: none;
  border-radius: 50%;
  background: currentColor;
}

.episode-video.is-available {
  border-color: color-mix(in srgb, var(--green) 28%, var(--divider));
  background: var(--green-bg);
  color: var(--green);
}

.episode-issues,
.episode-note {
  margin: 0;
  color: var(--text-muted);
  font-size: 10px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.episode-note {
  color: var(--text-soft);
}

.verification-line {
  margin: 1px 0 0;
  padding: 4px 7px;
  border-left: 2px solid var(--divider);
  background: color-mix(in srgb, var(--surface-2) 60%, transparent);
  color: var(--text-muted);
  font-size: 10px;
  line-height: 1.5;
}

.verification-line.is-ok {
  border-left-color: var(--green);
  background: color-mix(in srgb, var(--green-bg) 55%, transparent);
  color: var(--green);
}

.verification-line.is-error {
  border-left-color: var(--danger);
  color: var(--danger);
}

.episode-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 1px 7px;
}

.episode-actions a {
  display: inline-flex;
  align-items: center;
  min-height: 26px;
  padding: 2px 4px;
  border-radius: 7px;
  color: var(--link);
  font-size: 10.5px;
  font-weight: 640;
  text-decoration: none;
  white-space: nowrap;
}

.episode-actions :deep(.bare-control) {
  min-height: 26px;
  padding: 2px 5px;
  border-radius: 7px;
  color: var(--link);
  font-size: 10.5px;
  font-weight: 640;
  white-space: nowrap;
}

.drawer-empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 34px 16px;
  border: 1px dashed var(--divider);
  border-radius: 12px;
  color: var(--text-muted);
  font-size: 12px;
  text-align: center;
}

.drawer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  flex: none;
  gap: 8px 12px;
  padding: 11px 18px 13px;
  border-top: 1px solid var(--divider);
  background: var(--surface);
}

.drawer-footer > span {
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}

.drawer-footer :deep(.app-button) {
  min-height: 38px;
  padding-inline: 16px;
  border-radius: 10px;
  font-size: 12.5px;
}

@media (hover: hover) {
  .drawer-close:hover {
    background: var(--selection);
    color: var(--text);
    transform: rotate(3deg);
  }

  .drawer-episode:hover {
    background: color-mix(in srgb, var(--selection) 32%, transparent);
  }

  .episode-actions a:hover,
  .overview-links a:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .learning-drawer-overlay[data-state="open"] {
    animation: learning-overlay-in 160ms ease;
  }

  .learning-drawer-overlay[data-state="closed"] {
    animation: learning-overlay-out 130ms ease;
  }

  .learning-drawer[data-state="open"] {
    animation: learning-drawer-in 260ms var(--ease);
  }

  .learning-drawer[data-state="closed"] {
    animation: learning-drawer-out 180ms ease;
  }

  @keyframes learning-overlay-in {
    from { opacity: 0; }
  }

  @keyframes learning-overlay-out {
    to { opacity: 0; }
  }

  @keyframes learning-drawer-in {
    from { opacity: .65; transform: translateX(30px); }
  }

  @keyframes learning-drawer-out {
    to { opacity: 0; transform: translateX(22px); }
  }
}

@media (max-width: 680px) {
  .learning-drawer {
    top: 0;
    right: 0;
    bottom: 0;
    width: 100vw;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }

  .drawer-head {
    padding: 12px 14px 10px;
  }

  .drawer-title {
    font-size: 17px;
  }

  .drawer-tools {
    padding: 0 14px 9px;
  }

  .drawer-search input {
    font-size: 16px;
  }

  .drawer-body {
    padding: 9px 10px 10px;
  }

  .overview-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 9px;
  }

  .drawer-episode {
    grid-template-columns: 40px minmax(0, 1fr);
    gap: 7px 8px;
    padding: 9px 8px;
  }

  .episode-side {
    grid-column: 2;
    justify-content: flex-start;
  }

  .drawer-footer {
    padding: 10px 14px 12px;
  }
}

@media (max-width: 390px) {
  .drawer-heading-row {
    gap: 8px;
  }

  .drawer-tools {
    padding-inline: 10px;
  }

  .drawer-badges {
    align-items: flex-start;
    flex-direction: column;
  }

  .drawer-filter-scroll :deep(.segment-button) {
    padding-inline: 7px;
    font-size: 10.5px;
  }

  .drawer-filter-scroll :deep(.segment-badge) {
    margin-left: 3px;
    padding-inline: 4px;
  }

  .drawer-list-note > span:first-child {
    display: none;
  }

  .episode-side {
    grid-column: 1 / -1;
  }
}

@media (pointer: coarse) {
  .drawer-close,
  .overview-links a,
  .episode-actions a,
  .episode-actions :deep(.bare-control),
  .drawer-search :deep(.bare-control) {
    min-height: 44px;
  }

  .drawer-close {
    width: 44px;
    height: 44px;
  }

  .drawer-filter-scroll :deep(.sliding-segments.is-plain .segment-button) {
    min-height: 44px;
  }

  .drawer-footer :deep(.app-button) {
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .drawer-close,
  .drawer-progress-track span,
  .drawer-search,
  .drawer-episode,
  .collection-overview summary span::before {
    transition: none;
  }
}
</style>
