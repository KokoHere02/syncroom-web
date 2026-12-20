<script setup lang="ts">
import { computed } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import type { SourceHealthStatus, WorkPlaybackOptions, WorkPlaybackStatus } from './sources'

const props = withDefaults(defineProps<{
  workTitle: string
  options?: WorkPlaybackOptions
  selectedSourceId: string
  selectedMatchVodId?: string
  detail?: import('./sources').WorkPlaybackSourceDetail
  selectedLineName: string
  selectedEpisodeIndex: number
  sourcesLoading?: boolean
  sourcesError?: string
  detailLoading?: boolean
  detailError?: string
  showCandidates?: boolean
  confirmingId?: string
  resetting?: boolean
  preparing?: boolean
  prepareError?: string
}>(), {
  sourcesLoading: false,
  sourcesError: '',
  detailLoading: false,
  detailError: '',
  showCandidates: false,
  confirmingId: '',
  resetting: false,
  preparing: false,
  prepareError: '',
})

const emit = defineEmits<{
  refresh: []
  selectSource: [source: import('./sources').WorkPlaybackSourceOption]
  showCandidates: [open: boolean]
  chooseCandidate: [match: import('./sources').WorkPlaybackMatch]
  resetConfirmation: []
  retryDetail: []
  selectLine: [name: string]
  selectEpisode: [index: number]
  retryPlayback: []
}>()

const statusLabels: Record<WorkPlaybackStatus, string> = {
  matched: '已匹配',
  ambiguous: '待确认',
  unmatched: '未找到',
  unavailable: '不可用',
}

const healthLabels: Record<SourceHealthStatus, string> = {
  healthy: '接口正常',
  unavailable: '接口不可用',
  unknown: '待检测',
}

const sourceList = computed(() => props.options?.sources ?? [])
const selectedSource = computed(() =>
  sourceList.value.find(source => source.source_id === props.selectedSourceId),
)
const matched = computed(() => selectedSource.value?.matched)
const candidates = computed(() => selectedSource.value?.candidates ?? [])
const candidateOpen = computed(() =>
  Boolean(candidates.value.length)
  && (props.showCandidates || selectedSource.value?.status === 'ambiguous'),
)
const episodes = computed(() =>
  props.detail?.lines.find(line => line.name === props.selectedLineName)?.episodes ?? [],
)
const busy = computed(() =>
  props.preparing || props.resetting || props.detailLoading || Boolean(props.confirmingId),
)
const sourceLocked = computed(() => props.resetting || Boolean(props.confirmingId))

function statusTone(status: WorkPlaybackStatus) {
  if (status === 'matched') return 'is-ok'
  if (status === 'ambiguous') return 'is-warn'
  if (status === 'unavailable') return 'is-danger'
  return 'is-muted'
}

function healthTone(status: SourceHealthStatus) {
  if (status === 'healthy') return 'is-ok'
  if (status === 'unavailable') return 'is-danger'
  return 'is-warn'
}

function episodeLabel(name: string, index: number, total: number) {
  if (total <= 1) return name.trim() || '正片'
  return String(index + 1)
}

function sourceLabel(source: import('./sources').WorkPlaybackSourceOption) {
  return [
    source.source_name,
    statusLabels[source.status],
    healthLabels[source.health_status],
  ].join('，')
}
</script>

<template>
  <section class="catalog" aria-labelledby="watch-catalog-title">
    <header class="catalog-head">
      <div>
        <p class="eyebrow">播放资源</p>
        <h2 id="watch-catalog-title">数据源、线路与剧集</h2>
      </div>
      <AppButton variant="plain" :busy="sourcesLoading" @click="emit('refresh')">刷新数据源</AppButton>
    </header>

    <div v-if="sourcesError && !options" class="inline-state is-error" role="alert">
      <div>
        <strong>无法读取播放数据源</strong>
        <p>{{ sourcesError }}</p>
      </div>
      <AppButton variant="plain" @click="emit('refresh')">重试</AppButton>
    </div>
    <div v-else-if="sourcesLoading && !options" class="inline-state" role="status">
      <span class="spinner" aria-hidden="true" />
      <div>
        <strong>正在查询数据源…</strong>
        <p>服务端会按作品标题、原名和别名匹配片源。</p>
      </div>
    </div>
    <div v-else-if="options && !sourceList.length" class="inline-state">
      <div>
        <strong>还没有启用的 CMS 数据源</strong>
        <p>请由管理员在后台添加并启用数据源，客户端无需逐部导入作品。</p>
      </div>
    </div>

    <template v-else-if="options">
      <p v-if="sourcesError" class="inline-alert" role="alert">
        刷新数据源失败：{{ sourcesError }}
      </p>

      <div class="source-tabs" role="group" aria-label="数据源">
        <button
          v-for="source in sourceList"
          :key="source.source_id"
          type="button"
          class="source-tab"
          :class="{ 'is-selected': selectedSourceId === source.source_id }"
          :aria-pressed="selectedSourceId === source.source_id"
          :aria-label="sourceLabel(source)"
          :disabled="sourceLocked"
          @click="emit('selectSource', source)"
        >
          <span class="health-dot" :class="healthTone(source.health_status)" aria-hidden="true" />
          <span class="source-name">{{ source.source_name }}</span>
          <small :class="statusTone(source.status)">{{ statusLabels[source.status] }}</small>
        </button>
      </div>

      <template v-if="selectedSource">
        <div class="source-summary">
          <div class="source-copy">
            <template v-if="matched">
              <p class="eyebrow">
                {{ selectedSource.source_name }}
                <span>· {{ healthLabels[selectedSource.health_status] }}</span>
                <span v-if="selectedSource.confirmed">· 已确认</span>
              </p>
              <h3>{{ matched.title }}</h3>
              <p class="source-meta">
                {{ [matched.year, matched.remarks].filter(Boolean).join(' · ') || '暂无年份与备注' }}
                <span v-if="matched.title !== workTitle" class="title-warning">
                  · 名称与作品标题不一致，请核对
                </span>
              </p>
            </template>
            <template v-else>
              <p class="eyebrow">
                {{ selectedSource.source_name }}
                <span>· {{ statusLabels[selectedSource.status] }}</span>
                <span>· {{ healthLabels[selectedSource.health_status] }}</span>
              </p>
              <p class="source-message">
                {{ selectedSource.message || '该数据源当前没有可直接使用的匹配片源。' }}
              </p>
            </template>
          </div>
          <div v-if="matched" class="source-actions">
            <AppButton
              v-if="candidates.length > 1 && !showCandidates"
              variant="plain"
              :disabled="sourceLocked"
              @click="emit('showCandidates', true)"
            >
              更换片源
            </AppButton>
            <AppButton
              v-if="showCandidates && selectedSource.status === 'matched'"
              variant="plain"
              :disabled="sourceLocked"
              @click="emit('showCandidates', false)"
            >
              收起候选
            </AppButton>
            <AppButton
              v-if="selectedSource.confirmed"
              variant="plain"
              :busy="resetting"
              @click="emit('resetConfirmation')"
            >
              重新匹配
            </AppButton>
          </div>
        </div>

        <section v-if="candidateOpen" class="candidate-section" aria-label="候选片源">
          <header>
            <h3>选择要使用的片源</h3>
            <p>不同数据源可能使用译名或别名，请核对片名、年份和备注。</p>
          </header>
          <ul class="candidate-list">
            <li v-for="candidate in candidates" :key="candidate.vod_id">
              <button
                type="button"
                class="candidate-row"
                :class="{ 'is-current': selectedMatchVodId === candidate.vod_id }"
                :aria-pressed="selectedMatchVodId === candidate.vod_id"
                :disabled="Boolean(confirmingId) || resetting || preparing"
                @click="emit('chooseCandidate', candidate)"
              >
                <span class="candidate-copy">
                  <strong>{{ candidate.title }}</strong>
                  <small>{{ [candidate.year, candidate.remarks].filter(Boolean).join(' · ') || '暂无年份与备注' }}</small>
                </span>
                <span class="candidate-action">
                  <template v-if="confirmingId === candidate.vod_id">确认中…</template>
                  <template v-else-if="selectedMatchVodId === candidate.vod_id">当前使用</template>
                  <template v-else>使用此片源</template>
                </span>
              </button>
            </li>
          </ul>
        </section>

        <div v-if="detailLoading" class="inline-state" role="status">
          <span class="spinner" aria-hidden="true" />
          <div>
            <strong>正在读取线路与剧集…</strong>
            <p>这里只读取剧集结构，播放时再探测实际媒体地址。</p>
          </div>
        </div>
        <div v-else-if="detailError" class="inline-state is-error" role="alert">
          <div>
            <strong>无法读取该片源</strong>
            <p>{{ detailError }}</p>
          </div>
          <AppButton variant="plain" @click="emit('retryDetail')">重试</AppButton>
        </div>

        <template v-else-if="detail">
          <div class="selector-block">
            <div class="selector-heading">
              <h3>播放线路</h3>
              <small>{{ detail.lines.length }} 条线路</small>
            </div>
            <div class="line-list" role="group" aria-label="播放线路">
              <button
                v-for="line in detail.lines"
                :key="line.name"
                type="button"
                class="line-chip"
                :class="{ 'is-selected': line.name === selectedLineName }"
                :aria-pressed="line.name === selectedLineName"
                :disabled="busy"
                @click="emit('selectLine', line.name)"
              >
                <span>{{ line.name }}</span>
                <small>{{ line.episode_count }} 集</small>
              </button>
            </div>
          </div>

          <div class="selector-block">
            <div class="selector-heading">
              <h3>剧集</h3>
              <small>{{ episodes.length }} 集 · {{ selectedLineName || '未选择线路' }}</small>
            </div>
            <div class="episode-grid" role="group" aria-label="剧集">
              <button
                v-for="episode in episodes"
                :key="episode.index"
                type="button"
                class="episode-button"
                :class="{
                  'is-current': episode.index === selectedEpisodeIndex,
                  'is-loading': preparing && episode.index === selectedEpisodeIndex,
                }"
                :aria-pressed="episode.index === selectedEpisodeIndex"
                :aria-label="episode.name || '第 ' + (episode.index + 1) + ' 集'"
                :title="episode.name"
                :disabled="busy"
                @click="emit('selectEpisode', episode.index)"
              >
                <span
                  v-if="preparing && episode.index === selectedEpisodeIndex"
                  class="episode-spinner"
                  aria-hidden="true"
                />
                <template v-else>{{ episodeLabel(episode.name, episode.index, episodes.length) }}</template>
              </button>
            </div>
          </div>

          <p class="fallback-note">
            主线路不可用时会自动切换该集已探测的备用线路；若全部不可用，将显示具体原因。
          </p>

          <div v-if="prepareError" class="prepare-error" role="alert">
            <div>
              <strong>播放准备失败</strong>
              <p>{{ prepareError }}</p>
            </div>
            <AppButton variant="plain" @click="emit('retryPlayback')">重试播放</AppButton>
          </div>
          <p v-else-if="preparing" class="prepare-status" role="status">
            <span class="spinner" aria-hidden="true" />
            正在解析线路并检测播放地址…
          </p>
        </template>
      </template>
    </template>
  </section>
</template>

<style scoped>
.catalog {
  min-width: 0;
  padding: 22px 0 8px;
  border-top: 1px solid var(--divider);
}

.catalog-head,
.source-summary,
.selector-heading,
.candidate-section header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px 16px;
}

.catalog-head {
  align-items: center;
}

.eyebrow {
  margin: 0;
  color: var(--link);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: .04em;
}

.eyebrow span {
  color: var(--text-muted);
  font-weight: 500;
  letter-spacing: 0;
}

.catalog-head h2 {
  margin: 3px 0 0;
  font-size: 18px;
  line-height: 1.4;
}

.source-tabs {
  display: flex;
  gap: 4px 24px;
  margin-top: 16px;
  overflow-x: auto;
  border-bottom: 1px solid var(--divider);
  scrollbar-width: thin;
  overscroll-behavior-x: contain;
}

.source-tab {
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 7px;
  min-height: 42px;
  padding: 7px 1px 9px;
  border-bottom: 2px solid transparent;
  color: var(--text-muted);
  font-size: 13px;
  white-space: nowrap;
  transition: color 160ms ease, border-color 160ms ease;
}

.source-tab.is-selected {
  border-bottom-color: var(--link);
  color: var(--text);
  font-weight: 650;
}

.source-tab:disabled {
  opacity: .58;
}

.source-name {
  max-width: 24ch;
  overflow: hidden;
  text-overflow: ellipsis;
}

.source-tab small {
  font-size: 11px;
  font-weight: 600;
}

.health-dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-muted);
}

.is-ok {
  color: var(--ink);
}

.health-dot.is-ok {
  background: var(--ink);
}

.is-warn {
  color: var(--caution-text);
}

.health-dot.is-warn {
  background: var(--caution-text);
}

.is-danger {
  color: var(--danger-text);
}

.health-dot.is-danger {
  background: var(--danger-text);
}

.is-muted {
  color: var(--text-muted);
}

.source-summary {
  padding: 15px 0 4px;
}

.source-copy {
  min-width: 0;
}

.source-copy h3,
.candidate-section h3,
.selector-heading h3 {
  margin: 3px 0 0;
  color: var(--text);
  font-size: 15px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.source-meta,
.source-message,
.candidate-section header p,
.fallback-note,
.prepare-error p {
  margin: 4px 0 0;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

.title-warning {
  color: var(--caution-text);
}

.source-actions {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px 10px;
}

.candidate-section {
  margin-top: 10px;
  padding: 13px 0 8px;
  border-top: 1px solid var(--divider);
}

.candidate-section header {
  align-items: baseline;
}

.candidate-section header p {
  margin: 0;
  text-align: right;
}

.candidate-list {
  display: grid;
  gap: 0;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}

.candidate-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  width: 100%;
  min-height: 54px;
  padding: 10px 2px;
  border-bottom: 1px solid var(--divider);
  color: var(--text);
  text-align: left;
  transition: background-color 150ms ease;
}

.candidate-row.is-current {
  color: var(--link);
}

.candidate-row:disabled {
  cursor: progress;
  opacity: .64;
}

.candidate-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.candidate-copy strong {
  font-size: 13.5px;
  overflow-wrap: anywhere;
}

.candidate-copy small {
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.candidate-action {
  flex: none;
  color: var(--link);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}

.selector-block {
  margin-top: 15px;
}

.selector-heading {
  align-items: baseline;
}

.selector-heading h3 {
  margin: 0;
}

.selector-heading small {
  color: var(--text-muted);
  font-size: 11.5px;
}

.line-list {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 8px;
}

.line-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 4px 11px;
  border: 1px solid var(--divider);
  border-radius: 999px;
  background: transparent;
  color: var(--text-muted);
  font-size: 12.5px;
  transition: color 150ms ease, background-color 150ms ease, border-color 150ms ease;
}

.line-chip small {
  font-size: 10.5px;
  opacity: .8;
}

.line-chip.is-selected {
  border-color: color-mix(in srgb, var(--link) 52%, var(--divider));
  background: var(--selection);
  color: var(--link);
  font-weight: 650;
}

.episode-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(50px, 1fr));
  gap: 7px;
  max-height: min(42dvh, 340px);
  margin-top: 9px;
  padding: 1px 3px 1px 1px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

.episode-button {
  display: grid;
  place-items: center;
  min-width: 0;
  min-height: 38px;
  padding: 5px 6px;
  border: 1px solid var(--divider);
  border-radius: 8px;
  background: color-mix(in srgb, var(--surface) 70%, transparent);
  color: var(--text);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color 150ms ease, background-color 150ms ease, border-color 150ms ease;
}

.episode-button.is-current {
  border-color: color-mix(in srgb, var(--link) 58%, var(--divider));
  background: var(--selection);
  color: var(--link);
  font-weight: 700;
}

.episode-button:disabled {
  opacity: .62;
}

.episode-button.is-loading {
  opacity: 1;
}

.episode-spinner {
  width: 14px;
  height: 14px;
  border: 2px solid color-mix(in srgb, var(--link) 24%, transparent);
  border-top-color: var(--link);
  border-radius: 50%;
}

.fallback-note {
  margin-top: 13px;
  padding-left: 10px;
  border-left: 2px solid color-mix(in srgb, var(--link) 55%, transparent);
}

.prepare-error,
.prepare-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
  padding: 11px 0 0;
  border-top: 1px solid color-mix(in srgb, var(--danger-text) 30%, var(--divider));
}

.prepare-error strong {
  color: var(--danger-text);
  font-size: 13px;
}

.prepare-status {
  justify-content: flex-start;
  border-top-color: var(--divider);
  color: var(--link);
  font-size: 12.5px;
}

.inline-state {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 0;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.6;
}

.inline-state strong {
  color: var(--text);
  font-size: 13.5px;
}

.inline-state p {
  margin: 2px 0 0;
  color: var(--text-muted);
  font-size: 12.5px;
}

.inline-state.is-error {
  color: var(--danger-text);
}

.inline-state.is-error strong {
  color: var(--danger-text);
}

.inline-alert {
  margin: 12px 0 0;
  padding-left: 10px;
  border-left: 2px solid var(--danger-text);
  color: var(--danger-text);
  font-size: 12.5px;
  line-height: 1.6;
}

.spinner {
  flex: none;
  width: 18px;
  height: 18px;
  border: 2px solid color-mix(in srgb, var(--link) 24%, transparent);
  border-top-color: var(--link);
  border-radius: 50%;
}

@media (hover: hover) {
  .source-tab:enabled:hover,
  .line-chip:enabled:hover,
  .episode-button:enabled:hover {
    color: var(--link);
  }

  .candidate-row:enabled:hover {
    background: color-mix(in srgb, var(--selection) 58%, transparent);
  }

  .episode-button:enabled:hover {
    border-color: color-mix(in srgb, var(--link) 38%, var(--divider));
  }
}

@media (pointer: coarse) {
  .source-tab,
  .line-chip,
  .episode-button,
  .candidate-row {
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .spinner,
  .episode-spinner {
    animation: spin .8s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }
}

@media (prefers-reduced-motion: reduce) {
  .source-tab,
  .line-chip,
  .episode-button,
  .candidate-row {
    transition: none;
  }
}

@media (max-width: 700px) {
  .catalog-head,
  .source-summary,
  .candidate-section header {
    align-items: flex-start;
  }

  .source-summary,
  .candidate-section header {
    flex-direction: column;
  }

  .source-actions {
    justify-content: flex-start;
  }

  .candidate-section header p {
    text-align: left;
  }

  .candidate-row {
    align-items: flex-start;
  }

  .prepare-error {
    align-items: flex-start;
    flex-direction: column;
  }
}

@media (max-width: 420px) {
  .source-tabs {
    gap: 4px 18px;
  }

  .candidate-row {
    flex-direction: column;
    gap: 5px;
  }

  .episode-grid {
    grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
  }

  .inline-state {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
