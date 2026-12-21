<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import { useAccountStore } from '../auth/account'
import CreateRoomDialog from '../rooms/CreateRoomDialog.vue'
import { message } from './api'
import {
  confirmWorkPlaybackSource,
  isUsableWorkSource,
  loadWorkPlaybackSourceDetail,
  loadWorkPlaybackSources,
  prepareWorkPlayback,
  resetWorkPlaybackSource,
  type DynamicPlaybackResult,
  type SourceHealthStatus,
  type WorkPlaybackMatch,
  type WorkPlaybackOptions,
  type WorkPlaybackSourceDetail,
  type WorkPlaybackSourceOption,
  type WorkPlaybackStatus,
} from './sources'

const RoomPlayer = defineAsyncComponent(() => import('./RoomPlayer.vue'))

const props = withDefaults(defineProps<{
  workId: string
  workTitle: string
  purpose?: 'all' | 'online' | 'room'
  autoPlay?: boolean
}>(), { purpose: 'all', autoPlay: false })
const emit = defineEmits<{ closePlayer: [] }>()

const route = useRoute()
const router = useRouter()
const account = useAccountStore()

const root = ref<HTMLElement>()
const focusTarget = ref<HTMLElement>()
const roomDialog = ref<InstanceType<typeof CreateRoomDialog>>()
const options = ref<WorkPlaybackOptions>()
const isLoading = ref(false)
const loadError = ref('')
const selectedSourceId = ref('')
const selectedMatch = ref<WorkPlaybackMatch>()
const detail = ref<WorkPlaybackSourceDetail>()
const detailLoading = ref(false)
const detailError = ref('')
const selectedLineName = ref('')
const selectedEpisodeIndex = ref(0)
const showCandidates = ref(false)
const confirmationBusyId = ref('')
const resetting = ref(false)
const preparing = ref(false)
const prepareError = ref('')
const startHint = ref('')
const pendingStart = ref<'online' | 'room' | ''>('')
const prepared = ref<DynamicPlaybackResult>()
const playing = ref<{ key: number; title: string; resourceId: string }>()

const lifetime = new AbortController()
let sourceController: AbortController | undefined
let detailController: AbortController | undefined
let sourceSequence = 0
let detailSequence = 0
let playbackKey = 0

const statusLabels: Record<WorkPlaybackStatus, string> = {
  matched: '已匹配',
  ambiguous: '待确认',
  unmatched: '未找到',
  unavailable: '暂时不可用',
}

const healthLabels: Record<SourceHealthStatus, string> = {
  healthy: '接口正常',
  unavailable: '接口不可用',
  unknown: '待检测',
}

const allSources = computed(() => options.value?.sources ?? [])
const sourceList = computed(() => allSources.value.filter(isUsableWorkSource))
const selectedOption = computed(() => sourceList.value.find(source => source.source_id === selectedSourceId.value))
const selectedLine = computed(() => detail.value?.lines.find(line => line.name === selectedLineName.value))
const lineOptions = computed<readonly { value: string; label: string }[]>(() =>
  (detail.value?.lines ?? []).map(line => ({
    value: line.name,
    label: line.name + '（' + line.episode_count + ' 集）',
  })),
)
const episodeOptions = computed<readonly { value: string; label: string }[]>(() =>
  (selectedLine.value?.episodes ?? []).map(episode => ({
    value: String(episode.index),
    label: episode.name || '第 ' + (episode.index + 1) + ' 集',
  })),
)
const candidateMatches = computed(() => selectedOption.value?.candidates ?? [])
const hasMatchedSource = computed(() => sourceList.value.some(source => source.status === 'matched'))
const isOnlineWatch = computed(() => props.purpose === 'online' && props.autoPlay)
const isRoomPicker = computed(() => props.purpose === 'room')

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

function sourceMeta(source: WorkPlaybackSourceOption) {
  return '优先级 ' + source.priority
}

function mergeCandidates(source: WorkPlaybackSourceOption, match: WorkPlaybackMatch) {
  const seen = new Set<string>()
  const merged: WorkPlaybackMatch[] = []
  for (const item of [match, ...source.candidates]) {
    if (seen.has(item.vod_id)) continue
    seen.add(item.vod_id)
    merged.push(item)
  }
  return merged
}

function prefersReducedMotion() {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

async function scrollToPanel(focus = false) {
  await nextTick()
  const target = focus ? focusTarget.value ?? root.value : root.value
  target?.scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    block: focus ? 'center' : 'start',
  })
  if (focus) target?.focus({ preventScroll: true })
}

async function loadDetail(source: WorkPlaybackSourceOption, match: WorkPlaybackMatch) {
  detailController?.abort()
  const controller = new AbortController()
  detailController = controller
  const sequence = ++detailSequence
  let loaded = false
  selectedSourceId.value = source.source_id
  selectedMatch.value = match
  detail.value = undefined
  detailError.value = ''
  prepareError.value = ''
  detailLoading.value = true
  try {
    const result = await loadWorkPlaybackSourceDetail(props.workId, source.source_id, match.vod_id, controller.signal)
    if (controller.signal.aborted || sequence !== detailSequence) return
    if (result.source_id !== source.source_id || result.vod_id !== match.vod_id) {
      throw new Error('数据源返回了不一致的片源，请刷新后重试')
    }
    if (!result.lines.length) throw new Error('该数据源片源没有可解析的播放线路')
    detail.value = result
    const firstLine = result.lines[0]
    selectedLineName.value = firstLine?.name ?? ''
    selectedEpisodeIndex.value = firstLine?.episodes[0]?.index ?? 0
    loaded = true
  } catch (cause) {
    if (!controller.signal.aborted && sequence === detailSequence) detailError.value = message(cause)
  } finally {
    if (sequence === detailSequence) {
      detailLoading.value = false
      if (detailController === controller) detailController = undefined
    }
  }
  if (loaded && isOnlineWatch.value && !resetting.value && !controller.signal.aborted && sequence === detailSequence) {
    await nextTick()
    if (
      !controller.signal.aborted
      && sequence === detailSequence
      && selectedSourceId.value === source.source_id
      && selectedMatch.value?.vod_id === match.vod_id
    ) {
      void prepare('online')
    }
  }
}

async function selectSource(source: WorkPlaybackSourceOption, focusCandidate = true) {
  const current = selectedOption.value
  if (current && current.source_id !== source.source_id) prepared.value = undefined
  prepareError.value = ''
  startHint.value = ''
  if (source.status === 'matched' && source.matched) {
    showCandidates.value = false
    await loadDetail(source, source.matched)
    return
  }
  if (source.status === 'ambiguous') {
    detailController?.abort()
    selectedSourceId.value = source.source_id
    selectedMatch.value = undefined
    detail.value = undefined
    detailError.value = ''
    selectedLineName.value = ''
    selectedEpisodeIndex.value = 0
    showCandidates.value = true
    if (focusCandidate) await scrollToPanel(true)
  }
}

async function selectLine(value: string) {
  selectedLineName.value = value
  if (!isOnlineWatch.value) return
  await nextTick()
  if (detail.value && selectedLineName.value === value) void prepare('online')
}

function selectEpisode(value: string) {
  selectedEpisodeIndex.value = Number(value)
  if (isOnlineWatch.value) void prepare('online')
}

function handlePlayerClose() {
  if (props.autoPlay) emit('closePlayer')
  else playing.value = undefined
}

async function applySelection(preferredId?: string) {
  const preferred = sourceList.value.find(source => source.source_id === preferredId)
  if (preferred?.status === 'matched' && preferred.matched) {
    await selectSource(preferred, false)
    return
  }
  if (preferred?.status === 'ambiguous') {
    await selectSource(preferred, false)
    return
  }
  const firstMatched = sourceList.value.find(source => source.status === 'matched' && source.matched)
  if (firstMatched) {
    await selectSource(firstMatched, false)
    return
  }
  const firstAmbiguous = sourceList.value.find(source => source.status === 'ambiguous')
  if (firstAmbiguous) {
    await selectSource(firstAmbiguous, false)
    return
  }
  selectedSourceId.value = ''
  selectedMatch.value = undefined
  detail.value = undefined
  showCandidates.value = false
}

async function loadSources(preferredId = selectedSourceId.value) {
  sourceController?.abort()
  const controller = new AbortController()
  sourceController = controller
  const sequence = ++sourceSequence
  isLoading.value = true
  loadError.value = ''
  try {
    const result = await loadWorkPlaybackSources(props.workId, controller.signal)
    if (controller.signal.aborted || sequence !== sourceSequence) return
    options.value = result
    await applySelection(preferredId)
  } catch (cause) {
    if (!controller.signal.aborted && sequence === sourceSequence) loadError.value = message(cause)
  } finally {
    if (sequence === sourceSequence) {
      isLoading.value = false
      if (sourceController === controller) sourceController = undefined
    }
  }
}

async function refreshSources() {
  if (isLoading.value) return
  await loadSources(selectedSourceId.value)
}

async function chooseCandidate(match: WorkPlaybackMatch) {
  if (confirmationBusyId.value || !selectedOption.value) return
  const source = selectedOption.value
  confirmationBusyId.value = match.vod_id
  detailError.value = ''
  prepareError.value = ''
  try {
    let resolved = match
    let confirmed = false
    if (account.user) {
      resolved = await confirmWorkPlaybackSource(props.workId, source.source_id, match.vod_id, lifetime.signal)
      confirmed = true
    }
    const updated: WorkPlaybackSourceOption = {
      ...source,
      status: 'matched',
      matched: resolved,
      candidates: mergeCandidates(source, resolved),
      confirmed,
      message: confirmed
        ? '已记住你的选择，下次进入本作品时会优先复用。'
        : '已选择此片源；登录后可保存匹配，后续自动复用。',
    }
    options.value = {
      ...(options.value ?? { work_id: props.workId, sources: [] }),
      sources: sourceList.value.map(item => item.source_id === source.source_id ? updated : item),
    }
    showCandidates.value = false
    await loadDetail(updated, resolved)
  } catch (cause) {
    if (!lifetime.signal.aborted) detailError.value = message(cause)
  } finally {
    confirmationBusyId.value = ''
  }
}

async function resetConfirmation() {
  const source = selectedOption.value
  if (!source || resetting.value) return
  resetting.value = true
  detailError.value = ''
  try {
    await resetWorkPlaybackSource(props.workId, source.source_id, lifetime.signal)
    await loadSources(source.source_id)
    showCandidates.value = true
  } catch (cause) {
    if (!lifetime.signal.aborted) detailError.value = message(cause)
  } finally {
    resetting.value = false
  }
}

async function prepare(kind: 'online' | 'room') {
  if (preparing.value) return
  if (!account.user) {
    await router.push({ name: 'login', query: { redirect: route.fullPath } })
    return
  }
  const source = selectedOption.value
  const match = selectedMatch.value
  if (!source || !match || !detail.value || detail.value.vod_id !== match.vod_id) {
    await attemptStart(kind)
    return
  }
  preparing.value = true
  prepareError.value = ''
  startHint.value = ''
  try {
    const result = await prepareWorkPlayback(props.workId, {
      source_id: source.source_id,
      vod_id: match.vod_id,
      episode_index: selectedEpisodeIndex.value,
      line_name: selectedLineName.value,
    }, lifetime.signal)
    if (lifetime.signal.aborted) return
    prepared.value = result
    if (kind === 'online') {
      playing.value = {
        key: ++playbackKey,
        title: props.workTitle + ' · ' + result.episode_name,
        resourceId: result.resource.id,
      }
      await scrollToPanel()
    } else {
      await nextTick()
      roomDialog.value?.open()
    }
  } catch (cause) {
    if (!lifetime.signal.aborted) prepareError.value = message(cause)
  } finally {
    preparing.value = false
  }
}

async function attemptStart(kind: 'online' | 'room') {
  pendingStart.value = ''
  if (!account.user) {
    await router.push({ name: 'login', query: { redirect: route.fullPath } })
    return
  }
  if (isLoading.value) {
    pendingStart.value = kind
    return
  }
  if (!sourceList.value.length) {
    startHint.value = allSources.value.length
      ? '当前数据源中未找到匹配此作品的片源。'
      : '服务端尚未配置可用的 CMS 数据源。'
    await scrollToPanel(true)
    return
  }
  let source = selectedOption.value
  if (!source || source.status !== 'matched' || !source.matched) {
    source = sourceList.value.find(item => item.status === 'matched' && item.matched)
  }
  if (!source?.matched) {
    const ambiguous = sourceList.value.find(item => item.status === 'ambiguous')
    if (ambiguous) {
      await selectSource(ambiguous, false)
      startHint.value = '当前没有自动匹配结果，请先从候选中确认要使用的片源。'
      await scrollToPanel(true)
      return
    }
    startHint.value = '当前各数据源都未找到匹配片源，请查看下方状态说明。'
    await scrollToPanel(true)
    return
  }
  if (selectedSourceId.value !== source.source_id || detail.value?.vod_id !== source.matched.vod_id) {
    await selectSource(source, false)
  }
  if (!detail.value || detailError.value || detailLoading.value) return
  await prepare(kind)
}

async function start(kind: 'online' | 'room') {
  startHint.value = ''
  prepareError.value = ''
  await scrollToPanel()
  await attemptStart(kind)
}

defineExpose({ start, refresh: refreshSources })

watch(() => props.workId, () => {
  detailController?.abort()
  detailSequence += 1
  playing.value = undefined
  prepared.value = undefined
  selectedSourceId.value = ''
  selectedMatch.value = undefined
  detail.value = undefined
  showCandidates.value = false
  pendingStart.value = ''
  startHint.value = ''
  prepareError.value = ''
  options.value = undefined
  void loadSources('')
}, { immediate: true })

watch(selectedLineName, () => {
  const episodes = selectedLine.value?.episodes ?? []
  if (!episodes.some(episode => episode.index === selectedEpisodeIndex.value)) {
    selectedEpisodeIndex.value = episodes[0]?.index ?? 0
  }
})

watch(() => detail.value?.lines, () => {
  if (!selectedLine.value && detail.value?.lines.length) {
    const firstLine = detail.value.lines[0]
    selectedLineName.value = firstLine?.name ?? ''
    selectedEpisodeIndex.value = firstLine?.episodes[0]?.index ?? 0
  }
})

watch(isLoading, loading => {
  if (!loading && pendingStart.value) {
    const kind = pendingStart.value
    void attemptStart(kind)
  }
})

onUnmounted(() => {
  lifetime.abort()
  sourceController?.abort()
  detailController?.abort()
})
</script>

<template>
  <section id="playback-sources" ref="root" class="source-panel" tabindex="-1" aria-labelledby="playback-sources-heading">
    <header class="panel-heading">
      <div>
        <p class="eyebrow">{{ isRoomPicker ? '建房观看' : '在线播放' }}</p>
        <h2 id="playback-sources-heading">选择数据源与剧集</h2>
        <p class="lead">
          {{ isRoomPicker
            ? '选择要带入房间的数据源、线路和剧集，确认后创建共学房间。'
            : '从已配置的 CMS 数据源中匹配本作品。服务端只解析并校验播放地址，不加载第三方网页脚本或广告。' }}
        </p>
      </div>
      <AppButton variant="plain" :busy="isLoading" @click="refreshSources">刷新来源</AppButton>
    </header>

    <section v-if="playing" class="player-panel" aria-label="在线播放">
      <RoomPlayer
        :key="playing.key"
        :video="{ title: playing.title, playback_resource_id: playing.resourceId }"
        @close="handlePlayerClose"
      />
    </section>

    <p v-if="startHint" class="panel-hint" role="status">{{ startHint }}</p>
    <div v-if="loadError && !options" class="state-card is-error" role="alert">
      <div>
        <strong>无法读取可播放数据源</strong>
        <p>{{ loadError }}</p>
      </div>
      <AppButton variant="plain" @click="refreshSources">重试</AppButton>
    </div>
    <div v-else-if="isLoading && !options" class="state-card" role="status">
      <span class="spinner" aria-hidden="true" />
      <div>
        <strong>正在查询各数据源…</strong>
        <p>服务端会按作品名称、类型、年份和季数筛选对应资源，稍后显示结果。</p>
      </div>
    </div>
    <div v-else-if="!isLoading && !sourceList.length" class="state-card">
      <div>
        <strong>{{ allSources.length ? '没有找到匹配当前作品的片源' : '服务端还没有启用 CMS 数据源' }}</strong>
        <p v-if="allSources.length">
          已查询 {{ allSources.length }} 个数据源，但未找到名称、类型、年份相符的资源；不相关的剧场版或其他季不会显示。
        </p>
        <p v-else>请先由有权限的管理员在后台添加并启用数据源。客户端不需要逐部导入作品。</p>
      </div>
    </div>
    <template v-else>
      <p v-if="loadError" class="panel-error" role="alert">刷新来源失败：{{ loadError }}</p>
      <div class="source-grid" role="list" aria-label="数据源匹配结果">
        <button
          v-for="source in sourceList"
          :key="source.source_id"
          type="button"
          class="source-card"
          :class="{ 'is-selected': selectedSourceId === source.source_id }"
          :aria-pressed="selectedSourceId === source.source_id"
          :disabled="preparing || resetting || Boolean(confirmationBusyId) || source.status === 'unmatched' || source.status === 'unavailable'"
          @click="selectSource(source)"
        >
          <span class="source-card-top">
            <strong>{{ source.source_name }}</strong>
            <span class="status-chip" :class="statusTone(source.status)">{{ statusLabels[source.status] }}</span>
          </span>
          <span class="source-card-meta">{{ sourceMeta(source) }}</span>
          <span v-if="source.matched" class="source-match-title">《{{ source.matched.title }}》</span>
          <span class="source-card-message">{{ source.message || '点击查看该来源的线路与剧集。' }}</span>
          <span class="health-row">
            <span class="health-dot" :class="healthTone(source.health_status)" aria-hidden="true" />
            {{ healthLabels[source.health_status] }}
            <template v-if="source.confirmed"> · 已确认</template>
          </span>
        </button>
      </div>

      <p v-if="!selectedSourceId && !isLoading" class="selection-hint">
        {{ hasMatchedSource ? '请选择一个数据源查看线路与剧集。' : '暂无可直接播放的自动匹配结果，请选择“待确认”的来源核对候选片源。' }}
      </p>

      <section
        v-if="selectedOption && (showCandidates || selectedOption.status === 'ambiguous') && candidateMatches.length"
        class="candidate-section"
        aria-labelledby="candidate-heading"
      >
        <div class="section-heading">
          <div>
            <h3 id="candidate-heading">确认要使用的片源</h3>
            <p>不同数据源可能使用译名或别名。请核对片名、类型、年份和备注；确认后会记住你的选择。</p>
          </div>
          <AppButton
            v-if="selectedOption.status === 'matched'"
            variant="plain"
            @click="showCandidates = false"
          >
            收起候选
          </AppButton>
        </div>
        <ul class="candidate-list">
          <li v-for="candidate in candidateMatches" :key="candidate.vod_id">
            <button
              type="button"
              class="candidate-card"
              :class="{ 'is-current': selectedMatch?.vod_id === candidate.vod_id && !showCandidates }"
              :aria-pressed="selectedMatch?.vod_id === candidate.vod_id"
              :disabled="preparing || resetting || Boolean(confirmationBusyId)"
              @click="chooseCandidate(candidate)"
            >
              <span class="candidate-copy">
                <strong>{{ candidate.title }}</strong>
                <span>{{ [candidate.type_name, candidate.year, candidate.remarks].filter(Boolean).join(' · ') || '暂无类型、年份与备注' }}</span>
              </span>
              <span class="candidate-action">
                <template v-if="confirmationBusyId === candidate.vod_id">确认中…</template>
                <template v-else-if="selectedMatch?.vod_id === candidate.vod_id">当前使用</template>
                <template v-else>使用此片源</template>
              </span>
            </button>
          </li>
        </ul>
      </section>

      <div v-if="detailLoading" class="state-card is-compact" role="status">
        <span class="spinner" aria-hidden="true" />
        <div>
          <strong>正在读取该来源的线路与剧集…</strong>
          <p>这里只读取结构信息，真正的媒体地址会在点击播放时探测。</p>
        </div>
      </div>

      <div v-else-if="detailError" class="state-card is-error" role="alert">
        <div>
          <strong>无法读取该片源</strong>
          <p>{{ detailError }}</p>
        </div>
        <AppButton v-if="selectedOption && selectedMatch" variant="plain" @click="loadDetail(selectedOption, selectedMatch)">
          重试
        </AppButton>
      </div>

      <div v-else-if="detail" class="playback-config">
        <div class="match-summary">
          <div>
            <p class="eyebrow">{{ detail.source_name }}</p>
            <h3>来源片名：《{{ detail.work.title }}》</h3>
            <p>
              <template v-if="detail.work.title !== workTitle">该名称与作品标题不完全一致，请结合年份和集数核对。</template>
              <template v-else>来源标题与本作品一致。</template>
              <span v-if="detail.work.type_name || detail.work.year || detail.work.remarks"> {{ [detail.work.type_name, detail.work.year, detail.work.remarks].filter(Boolean).join(' · ') }}</span>
            </p>
          </div>
          <div class="summary-actions">
            <AppButton
              v-if="selectedOption?.candidates.length && selectedOption.candidates.length > 1 && !showCandidates"
              variant="plain"
              @click="showCandidates = true"
            >
              更换候选
            </AppButton>
            <AppButton
              v-if="selectedOption?.confirmed"
              variant="plain"
              :busy="resetting"
              @click="resetConfirmation"
            >
              重新匹配
            </AppButton>
          </div>
        </div>

        <div class="selectors">
          <div class="field">
            <span>播放线路</span>
            <AppSelect
              :value="selectedLineName"
              :options="lineOptions"
              label="播放线路"
              :disabled="preparing || resetting"
              @select="selectLine"
            />
          </div>
          <div class="field">
            <span>剧集</span>
            <AppSelect
              :value="String(selectedEpisodeIndex)"
              :options="episodeOptions"
              label="剧集"
              :disabled="preparing || resetting"
              @select="selectEpisode"
            />
          </div>
        </div>

        <p class="fallback-note">
          将优先使用所选线路；播放失败时会自动切换其他通过探测的备用线路。若所有线路均不可用，本次会返回明确原因。
        </p>

        <div v-if="prepareError" class="prepare-error" role="alert">
          <strong>播放准备失败</strong>
          <p>{{ prepareError }}</p>
        </div>
        <p v-if="preparing" class="prepare-status" role="status">
          服务端正在校验媒体地址并探测候选线路，首次打开可能需要几秒，请不要重复提交。
        </p>

        <div v-if="!isRoomPicker && (!autoPlay || !playing || prepareError)" class="primary-actions">
          <AppButton
            v-if="account.user"
            variant="primary"
            :busy="preparing"
            :disabled="!selectedLineName || !episodeOptions.length"
            @click="prepare('online')"
          >
            {{ autoPlay && prepareError ? '重试在线播放' : '在线观看' }}
          </AppButton>
          <RouterLink v-else class="app-button" data-variant="primary" :to="{ name: 'login', query: { redirect: route.fullPath } }">
            登录后在线观看
          </RouterLink>
        </div>
        <div v-if="purpose !== 'online'" class="primary-actions">
          <AppButton
            v-if="account.user"
            variant="plain"
            :busy="preparing"
            :disabled="!selectedLineName || !episodeOptions.length"
            @click="prepare('room')"
          >
            建房观看
          </AppButton>
          <RouterLink v-else class="app-button" data-variant="plain" :to="{ name: 'login', query: { redirect: route.fullPath } }">
            登录后建房观看
          </RouterLink>
        </div>
      </div>
    </template>

    <CreateRoomDialog
      v-if="purpose !== 'online'"
      ref="roomDialog"
      :preselected="prepared?.resource"
      :show-trigger="false"
      variant="plain"
    />
  </section>
</template>

<style scoped>
.source-panel {
  scroll-margin-top: 82px;
  margin-top: 34px;
  padding: 24px;
  border: 1px solid var(--divider);
  border-radius: 20px;
  background: var(--surface);
}

.panel-heading,
.section-heading,
.match-summary {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.panel-heading h2 {
  margin: 4px 0 0;
  font-size: 21px;
  line-height: 1.35;
}

.eyebrow {
  margin: 0;
  color: var(--link);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: .04em;
}

.lead,
.section-heading p,
.match-summary p,
.fallback-note,
.selection-hint,
.panel-hint,
.prepare-status,
.prepare-error p {
  margin: 6px 0 0;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

.panel-hint {
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--link) 28%, var(--divider));
  border-radius: 12px;
  background: color-mix(in srgb, var(--link) 8%, var(--surface));
  color: var(--text);
}

.panel-error {
  margin: 14px 0 0;
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--danger) 34%, var(--divider));
  border-radius: 11px;
  background: var(--danger-bg);
  color: var(--danger);
  font-size: 12.5px;
  line-height: 1.55;
}

.source-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(228px, 1fr));
  gap: 12px;
  margin-top: 18px;
}

.source-card {
  display: grid;
  align-content: start;
  gap: 7px;
  min-width: 0;
  min-height: 148px;
  padding: 15px;
  border: 1px solid var(--divider);
  border-radius: 15px;
  background: color-mix(in srgb, var(--surface-2) 42%, var(--surface));
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 160ms ease, background-color 160ms ease, transform 180ms var(--ease);
}

.source-card.is-selected {
  border-color: color-mix(in srgb, var(--link) 55%, var(--divider));
  background: var(--selection);
}

.source-card:disabled {
  cursor: default;
  opacity: .72;
}

.source-card:focus-visible,
.candidate-card:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}

.source-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.source-card-top strong {
  min-width: 0;
  font-size: 15px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.source-card-meta,
.source-card-message,
.health-row {
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.source-match-title {
  font-size: 13px;
  font-weight: 650;
  overflow-wrap: anywhere;
}

.source-card-message {
  flex: 1;
}

.status-chip,
.health-row {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  width: fit-content;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}

.status-chip.is-ok {
  background: var(--green-bg);
  color: var(--green);
}

.status-chip.is-warn {
  background: var(--warn-bg);
  color: var(--warn);
}

.status-chip.is-danger {
  background: var(--danger-bg);
  color: var(--danger);
}

.status-chip.is-muted {
  background: var(--surface-2);
  color: var(--text-muted);
}

.health-row {
  background: var(--surface-2);
  color: var(--text-muted);
}

.health-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-muted);
}

.health-dot.is-ok {
  background: var(--green);
}

.health-dot.is-warn {
  background: var(--warn);
}

.health-dot.is-danger {
  background: var(--danger);
}

.state-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-top: 16px;
  padding: 16px;
  border: 1px solid var(--divider);
  border-radius: 14px;
  background: color-mix(in srgb, var(--surface-2) 35%, var(--surface));
}

.state-card.is-compact {
  margin-top: 18px;
  padding: 13px 15px;
}

.state-card.is-error {
  border-color: color-mix(in srgb, var(--danger) 38%, var(--divider));
  background: color-mix(in srgb, var(--danger-bg) 42%, var(--surface));
}

.state-card strong {
  font-size: 14px;
}

.state-card p {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.spinner {
  flex: none;
  width: 20px;
  height: 20px;
  border: 2px solid color-mix(in srgb, var(--link) 24%, transparent);
  border-top-color: var(--link);
  border-radius: 50%;
}

.candidate-section {
  margin-top: 18px;
  padding: 18px;
  border: 1px solid color-mix(in srgb, var(--warn) 30%, var(--divider));
  border-radius: 15px;
  background: color-mix(in srgb, var(--warn-bg) 28%, var(--surface));
}

.section-heading h3,
.match-summary h3 {
  margin: 3px 0 0;
  font-size: 16px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.candidate-list {
  display: grid;
  gap: 8px;
  margin: 13px 0 0;
  padding: 0;
  list-style: none;
}

.candidate-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  width: 100%;
  min-height: 58px;
  padding: 10px 12px;
  border: 1px solid var(--divider);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.candidate-card.is-current {
  border-color: color-mix(in srgb, var(--link) 50%, var(--divider));
  background: var(--selection);
}

.candidate-card:disabled {
  cursor: progress;
  opacity: .72;
}

.candidate-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.candidate-copy strong {
  font-size: 14px;
  overflow-wrap: anywhere;
}

.candidate-copy span,
.candidate-action {
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.5;
}

.candidate-action {
  flex: none;
  color: var(--link);
  font-weight: 650;
  white-space: nowrap;
}

.playback-config {
  margin-top: 20px;
  padding-top: 20px;
  border-top: 1px solid var(--divider);
}

.summary-actions,
.primary-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.selectors {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin-top: 18px;
}

.field {
  display: grid;
  gap: 6px;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 650;
}

.field :deep(.select-control) {
  width: 100%;
}

.fallback-note {
  padding: 10px 12px;
  border-left: 3px solid color-mix(in srgb, var(--link) 55%, transparent);
  background: color-mix(in srgb, var(--link) 5%, transparent);
}

.prepare-error {
  margin-top: 14px;
  padding: 12px 14px;
  border: 1px solid color-mix(in srgb, var(--danger) 38%, var(--divider));
  border-radius: 12px;
  background: color-mix(in srgb, var(--danger-bg) 38%, var(--surface));
}

.prepare-error strong {
  color: var(--danger);
  font-size: 13px;
}

.prepare-status {
  color: var(--link);
}

.primary-actions {
  margin-top: 16px;
}

.player-panel {
  margin: 18px 0 4px;
}

.player-panel :deep(.viewer) {
  margin: 0;
}

@media (hover: hover) {
  .source-card:not(:disabled):hover,
  .candidate-card:not(:disabled):hover {
    transform: translateY(-1px);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .spinner {
    animation: spin .8s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }
}

@media (max-width: 700px) {
  .source-panel {
    padding: 18px;
    border-radius: 17px;
  }

  .panel-heading,
  .section-heading,
  .match-summary {
    display: grid;
  }

  .selectors {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 420px) {
  .source-panel {
    padding: 15px;
  }

  .source-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .candidate-card {
    align-items: flex-start;
    flex-direction: column;
    gap: 6px;
  }

  .primary-actions :deep(.app-button),
  .primary-actions :deep(a.app-button) {
    width: 100%;
  }

  .state-card {
    align-items: flex-start;
    flex-direction: column;
  }
}

@media (pointer: coarse) {
  .source-card,
  .candidate-card,
  .primary-actions :deep(.app-button),
  .primary-actions :deep(a.app-button) {
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .source-card {
    transition: none;
  }
}
</style>
