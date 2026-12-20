import { computed, onScopeDispose, ref, watch } from 'vue'
import { message } from './api'
import {
  confirmWorkPlaybackSource,
  loadWorkPlaybackSourceDetail,
  loadWorkPlaybackSources,
  prepareWorkPlayback,
  resetWorkPlaybackSource,
  type DynamicPlaybackResult,
  type WorkPlaybackMatch,
  type WorkPlaybackOptions,
  type WorkPlaybackSourceDetail,
  type WorkPlaybackSourceOption,
} from './sources'

function mergeCandidates(source: WorkPlaybackSourceOption, resolved: WorkPlaybackMatch) {
  const seen = new Set<string>()
  const merged: WorkPlaybackMatch[] = []
  for (const item of [resolved, ...source.candidates]) {
    if (seen.has(item.vod_id)) continue
    seen.add(item.vod_id)
    merged.push(item)
  }
  return merged
}

export function useOnlineWatchSources(workId: () => string) {
  const lifetime = new AbortController()
  const options = ref<WorkPlaybackOptions>()
  const sourcesLoading = ref(false)
  const sourcesError = ref('')
  const selectedSourceId = ref('')
  const selectedMatch = ref<WorkPlaybackMatch>()
  const showCandidates = ref(false)
  const detail = ref<WorkPlaybackSourceDetail>()
  const detailLoading = ref(false)
  const detailError = ref('')
  const selectedLineName = ref('')
  const selectedEpisodeIndex = ref(0)
  const confirmingId = ref('')
  const resetting = ref(false)
  const preparing = ref(false)
  const prepareError = ref('')
  const prepared = ref<DynamicPlaybackResult>()
  const playbackKey = ref(0)

  let sourceController: AbortController | undefined
  let detailController: AbortController | undefined
  let playbackController: AbortController | undefined
  let sourceSequence = 0
  let detailSequence = 0
  let playbackSequence = 0

  const sourceList = computed(() => options.value?.sources ?? [])
  const selectedSource = computed(() =>
    sourceList.value.find(source => source.source_id === selectedSourceId.value),
  )
  const selectedMatched = computed(() => selectedMatch.value ?? selectedSource.value?.matched)
  const selectedLine = computed(() =>
    detail.value?.lines.find(line => line.name === selectedLineName.value),
  )
  const selectedEpisode = computed(() =>
    selectedLine.value?.episodes.find(episode => episode.index === selectedEpisodeIndex.value),
  )
  const currentSourceName = computed(() =>
    prepared.value?.source_name || selectedSource.value?.source_name || detail.value?.source_name || '',
  )
  const currentLineName = computed(() => prepared.value?.line_name || selectedLineName.value)
  const currentEpisodeName = computed(() =>
    prepared.value?.episode_name || selectedEpisode.value?.name || '',
  )

  function scoped(signal: AbortSignal) {
    return AbortSignal.any([signal, lifetime.signal])
  }

  function abortPlayback() {
    playbackController?.abort()
    playbackController = undefined
    playbackSequence += 1
    preparing.value = false
  }

  function clearSelection() {
    selectedSourceId.value = ''
    selectedMatch.value = undefined
    showCandidates.value = false
    detail.value = undefined
    detailLoading.value = false
    detailError.value = ''
    selectedLineName.value = ''
    selectedEpisodeIndex.value = 0
    prepareError.value = ''
    prepared.value = undefined
  }

  function resetAll() {
    sourceController?.abort()
    detailController?.abort()
    abortPlayback()
    sourceController = undefined
    detailController = undefined
    sourceSequence += 1
    detailSequence += 1
    options.value = undefined
    sourcesLoading.value = false
    sourcesError.value = ''
    confirmingId.value = ''
    resetting.value = false
    prepared.value = undefined
    clearSelection()
  }

  async function prepare() {
    const source = selectedSource.value
    const match = selectedMatch.value
    const currentDetail = detail.value
    const line = selectedLine.value
    const episode = selectedEpisode.value
    if (!source || !match || !currentDetail || currentDetail.vod_id !== match.vod_id) return
    if (!line || !episode) {
      prepareError.value = '请选择播放线路和剧集'
      return
    }
    abortPlayback()
    const controller = new AbortController()
    playbackController = controller
    const sequence = ++playbackSequence
    preparing.value = true
    prepareError.value = ''
    prepared.value = undefined
    const request = {
      source_id: source.source_id,
      vod_id: match.vod_id,
      episode_index: episode.index,
      line_name: line.name,
    }
    try {
      const result = await prepareWorkPlayback(workId(), request, scoped(controller.signal))
      if (controller.signal.aborted || sequence !== playbackSequence || lifetime.signal.aborted) return
      if (
        result.source_id !== request.source_id
        || result.line_name !== request.line_name
        || result.episode_index !== request.episode_index
      ) {
        throw new Error('播放准备结果与当前选择不一致，请重试')
      }
      prepared.value = result
      playbackKey.value += 1
    } catch (cause) {
      if (!controller.signal.aborted && sequence === playbackSequence && !lifetime.signal.aborted) {
        prepareError.value = message(cause)
      }
    } finally {
      if (sequence === playbackSequence) {
        preparing.value = false
        if (playbackController === controller) playbackController = undefined
      }
    }
  }

  async function loadDetail(
    source: WorkPlaybackSourceOption,
    match: WorkPlaybackMatch,
    autoPrepare = true,
  ) {
    detailController?.abort()
    abortPlayback()
    const controller = new AbortController()
    detailController = controller
    const sequence = ++detailSequence
    const sourceId = source.source_id
    selectedSourceId.value = sourceId
    selectedMatch.value = match
    detail.value = undefined
    detailLoading.value = true
    detailError.value = ''
    prepareError.value = ''
    prepared.value = undefined
    selectedLineName.value = ''
    selectedEpisodeIndex.value = 0
    let loaded = false
    try {
      const result = await loadWorkPlaybackSourceDetail(
        workId(),
        sourceId,
        match.vod_id,
        scoped(controller.signal),
      )
      if (controller.signal.aborted || sequence !== detailSequence || lifetime.signal.aborted) return
      if (result.source_id !== sourceId || result.vod_id !== match.vod_id) {
        throw new Error('数据源返回了不一致的片源，请刷新后重试')
      }
      const firstLine = result.lines.find(line => line.episodes.length > 0)
      if (!firstLine) throw new Error('该数据源片源没有可解析的播放线路')
      detail.value = result
      selectedLineName.value = firstLine.name
      selectedEpisodeIndex.value = firstLine.episodes[0]?.index ?? 0
      loaded = true
    } catch (cause) {
      if (!controller.signal.aborted && sequence === detailSequence && !lifetime.signal.aborted) {
        detailError.value = message(cause)
      }
    } finally {
      if (sequence === detailSequence) {
        detailLoading.value = false
        if (detailController === controller) detailController = undefined
      }
    }
    if (loaded && autoPrepare && !controller.signal.aborted && sequence === detailSequence) {
      await prepare()
    }
  }

  async function chooseSource(source: WorkPlaybackSourceOption, autoPrepare = true) {
    detailController?.abort()
    abortPlayback()
    detailSequence += 1
    detailLoading.value = false
    detailError.value = ''
    prepareError.value = ''
    selectedSourceId.value = source.source_id
    selectedMatch.value = source.status === 'matched' ? source.matched : undefined
    detail.value = undefined
    selectedLineName.value = ''
    selectedEpisodeIndex.value = 0
    prepared.value = undefined
    if (source.status === 'matched' && source.matched) {
      showCandidates.value = false
      await loadDetail(source, source.matched, autoPrepare)
      return
    }
    showCandidates.value = source.status === 'ambiguous'
  }

  async function loadSources(preferredId = '', revealCandidates = false) {
    sourceController?.abort()
    detailController?.abort()
    abortPlayback()
    const controller = new AbortController()
    sourceController = controller
    const sequence = ++sourceSequence
    sourcesLoading.value = true
    sourcesError.value = ''
    try {
      const result = await loadWorkPlaybackSources(workId(), scoped(controller.signal))
      if (controller.signal.aborted || sequence !== sourceSequence || lifetime.signal.aborted) return
      options.value = result
      sourcesLoading.value = false
      const preferred = result.sources.find(source => source.source_id === preferredId)
      const usablePreferred = preferred && preferred.status !== 'unmatched' && preferred.status !== 'unavailable'
        ? preferred
        : undefined
      const chosen = usablePreferred
        ?? result.sources.find(source => source.status === 'matched' && source.matched)
        ?? result.sources.find(source => source.status === 'ambiguous')
        ?? preferred
        ?? result.sources[0]
      if (!chosen) {
        clearSelection()
        return
      }
      await chooseSource(chosen, true)
      if (revealCandidates && chosen.candidates.length > 0) showCandidates.value = true
    } catch (cause) {
      if (!controller.signal.aborted && sequence === sourceSequence && !lifetime.signal.aborted) {
        sourcesError.value = message(cause)
      }
    } finally {
      if (sequence === sourceSequence) {
        sourcesLoading.value = false
        if (sourceController === controller) sourceController = undefined
      }
    }
  }

  async function selectSource(source: WorkPlaybackSourceOption) {
    if (confirmingId.value || resetting.value) return
    if (
      source.source_id === selectedSourceId.value
      && detail.value
      && !detailLoading.value
      && !detailError.value
    ) return
    await chooseSource(source, true)
  }

  async function selectLine(name: string) {
    if (preparing.value || resetting.value || detailLoading.value) return
    if (name === selectedLineName.value) return
    selectedLineName.value = name
    const line = selectedLine.value
    const kept = line?.episodes.find(episode => episode.index === selectedEpisodeIndex.value)
    selectedEpisodeIndex.value = kept?.index ?? line?.episodes[0]?.index ?? 0
    await prepare()
  }

  async function selectEpisode(index: number) {
    if (preparing.value || resetting.value || detailLoading.value) return
    if (index === selectedEpisodeIndex.value && prepared.value && !prepareError.value) return
    selectedEpisodeIndex.value = index
    await prepare()
  }

  async function chooseCandidate(match: WorkPlaybackMatch) {
    const source = selectedSource.value
    if (!source || confirmingId.value || resetting.value) return
    abortPlayback()
    prepared.value = undefined
    confirmingId.value = match.vod_id
    detailError.value = ''
    prepareError.value = ''
    try {
      const resolved = await confirmWorkPlaybackSource(
        workId(),
        source.source_id,
        match.vod_id,
        lifetime.signal,
      )
      if (lifetime.signal.aborted) return
      const updated: WorkPlaybackSourceOption = {
        ...source,
        status: 'matched',
        matched: resolved,
        candidates: mergeCandidates(source, resolved),
        confirmed: true,
        message: '已记住你的选择，下次进入本作品时会优先复用。',
      }
      if (options.value) {
        options.value = {
          ...options.value,
          sources: options.value.sources.map(item =>
            item.source_id === source.source_id ? updated : item,
          ),
        }
      }
      showCandidates.value = false
      await loadDetail(updated, resolved, true)
    } catch (cause) {
      if (!lifetime.signal.aborted) detailError.value = message(cause)
    } finally {
      confirmingId.value = ''
    }
  }

  async function resetConfirmation() {
    const source = selectedSource.value
    if (!source || resetting.value || confirmingId.value) return
    resetting.value = true
    detailError.value = ''
    prepareError.value = ''
    try {
      await resetWorkPlaybackSource(workId(), source.source_id, lifetime.signal)
      if (lifetime.signal.aborted) return
      await loadSources(source.source_id, true)
    } catch (cause) {
      if (!lifetime.signal.aborted) detailError.value = message(cause)
    } finally {
      resetting.value = false
    }
  }

  async function refresh() {
    if (sourcesLoading.value) return
    await loadSources(selectedSourceId.value)
  }

  async function retryDetail() {
    const source = selectedSource.value
    const match = selectedMatch.value
    if (source && match) {
      await loadDetail(source, match, true)
      return
    }
    await loadSources(selectedSourceId.value)
  }

  watch(workId, () => {
    resetAll()
    void loadSources('')
  }, { immediate: true })

  onScopeDispose(() => {
    lifetime.abort()
    sourceController?.abort()
    detailController?.abort()
    playbackController?.abort()
  })

  return {
    options,
    sourcesLoading,
    sourcesError,
    sourceList,
    selectedSource,
    selectedSourceId,
    selectedMatch,
    selectedMatched,
    showCandidates,
    detail,
    detailLoading,
    detailError,
    selectedLine,
    selectedLineName,
    selectedEpisodeIndex,
    selectedEpisode,
    confirmingId,
    resetting,
    preparing,
    prepareError,
    prepared,
    playbackKey,
    currentSourceName,
    currentLineName,
    currentEpisodeName,
    loadSources,
    refresh,
    selectSource,
    selectLine,
    selectEpisode,
    chooseCandidate,
    resetConfirmation,
    prepare,
    retryDetail,
  }
}
