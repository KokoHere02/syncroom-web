<script setup lang="ts">
import Artplayer from 'artplayer'
import Hls from 'hls.js'
import { usePreferences } from '../personal/preferences'
import { useStudyPlayback } from '../personal/useStudyPlayback'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, useSlots, watch, watchEffect } from 'vue'
import NoteEditor from '../notes/NoteEditor.vue'
import type { Anchor } from '../notes/api'
import { captureFrame } from '../notes/frame'
import AmbientBackdrop from './AmbientBackdrop.vue'
import RoomFullscreenButton from '../rooms/RoomFullscreenButton.vue'
import PlaybackControls from '../rooms/PlaybackControls.vue'
import type { Mark } from '../rooms/useRoomAnnotations'
import type { Snapshot } from '../rooms/api'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import { isPlaybackRate, PLAYBACK_RATE_OPTIONS } from './playbackRate'
import {
  MediaError,
  createSourceReportId,
  message,
  playbackSession,
  providerLabel,
  reportSourceFailure,
  type PlaybackDelivery,
  type PlaybackSession,
  type SourceFailureReport,
} from './api'

// Renewal and retry are owned here so the player cannot reconnect with an expired URL.
Artplayer.RECONNECT_TIME_MAX = 0

type PlayerOption = ConstructorParameters<typeof Artplayer>[0]
interface PlayerVideo { title: string; playback_resource_id: string }

const props = defineProps<{ studySource?: 'review'; peerUrl?: string; video: PlayerVideo; review?: boolean; roomId?: string; solo?: boolean; personalRoom?: string; noteActor?:string; captureNote?: () => {anchor:Anchor;title:string} | undefined; initialMs?: number; marks?: ReadonlyMap<string,Mark>; chatCloseSignal?:number; screening?:boolean; screenDocked?:boolean; cameraMain?:boolean; hasCameras?:boolean
  sync?: { room: Snapshot; live: boolean; clock: {offset:number;rtt:number}; control:(kind:string,payload?:object)=>Promise<number | undefined> } }>()
const emit = defineEmits<{
  close: []; notesChanged: []; chatHost: [host: HTMLElement | undefined]; openChat: [];
  chatWillOpen: []; noteWillOpen: []
}>()
const stage = ref<HTMLDivElement>()
const host = ref<HTMLDivElement>()
const chatHost = ref<HTMLDivElement>()
const annotationActionHost = ref<HTMLDivElement>()
const clean = ref(false)
const theater = ref(false)
const viewer = ref<HTMLElement>()
const controls = ref<HTMLElement>()
const callSlot = ref<HTMLElement>()
const nativeFull = ref(false)
const chatTrigger = ref<InstanceType<typeof AppButton>>()
const slots = useSlots()
const full = computed(() => theater.value || nativeFull.value)
const immersive = computed(() => full.value && !!props.sync)
const embedded = computed(() => Boolean(props.roomId || props.solo))
const videoDocked = computed(() => !!props.cameraMain || (!!props.screening && !props.screenDocked))
const hasCall = computed(() => Boolean(slots.call))
const chatVisible = ref(false)
const idle = ref(false)
const holding = ref(false)
const ratio = ref(16 / 9)
const controlsHeight = ref(0)
const callHeight = ref(0)
const stageBottomClearance = computed(() => full.value
  ? controlsHeight.value + (hasCall.value ? callHeight.value + 66 : 58)
  : 0)
let timeout: number | undefined
function hideActivity() {
  window.clearTimeout(timeout)
  idle.value = Boolean(props.roomId)
}
function activity() {
  idle.value = false
  window.clearTimeout(timeout)
  if (!props.roomId || clean.value) return
  timeout = window.setTimeout(() => {
    const interaction = viewer.value?.querySelector('[data-hold-controls], [role="dialog"], [aria-haspopup][aria-expanded="true"], .diagnosis [aria-expanded="true"], :focus-visible')
    if (holding.value || interaction) activity()
    else idle.value = true
  }, 3000)
}
function mouseActivity(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return
  if (clean.value) clean.value = false
  activity()
}
function fullscreenChanged() { nativeFull.value = !!viewer.value && document.fullscreenElement === viewer.value }
async function returnToRoom() {
  if (nativeFull.value) await document.exitFullscreen()
  theater.value = false
}
function toggleChat() {
  if (!full.value) {
    emit('chatWillOpen')
    emit('openChat')
  } else {
    if (!chatVisible.value) {
      quickOpen.value = false
      emit('chatWillOpen')
    }
    chatVisible.value = !chatVisible.value
    clean.value = false
    activity()
  }
}
function closeChat() {
  chatVisible.value = false
  activity()
  void nextTick(() => chatTrigger.value?.$el.focus())
}
watch(() => props.chatCloseSignal, () => {
  if (chatVisible.value) closeChat()
})
function releasePointer() { if (holding.value) { holding.value = false; activity() } }
const quickOpen = ref(false)
const quickTrigger = ref<InstanceType<typeof AppButton>>()
function closeQuick() {
  quickOpen.value = false
  void nextTick(() => quickTrigger.value?.$el.focus())
}
function toggleQuick() {
  if (quickOpen.value) {
    closeQuick()
    return
  }
  if (chatVisible.value) closeChat()
  emit('noteWillOpen')
  quickOpen.value = true
  clean.value = false
  activity()
}
watch(full, visible => {
  hideActivity()
  if (!visible) {
    quickOpen.value = false
    chatVisible.value = false
  }
})
watchEffect(() => emit('chatHost', full.value && chatVisible.value ? chatHost.value : undefined))
function keyActivity(e:KeyboardEvent) {
  if (props.roomId) activity()
  if (!full.value || !props.noteActor || e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return
  if (e.key.toLowerCase() !== 'n' || e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable=true],[role=dialog],[role=listbox]') || viewer.value?.querySelector('[role=dialog]')) return
  e.preventDefault()
  toggleQuick()
}
watch([() => props.roomId,clean], () => hideActivity(), { immediate:true })
watchEffect(cleanup => {
  if (!controls.value || !props.roomId) return
  const observer = new ResizeObserver(entries => { controlsHeight.value = entries[0].target.getBoundingClientRect().height })
  observer.observe(controls.value)
  cleanup(() => observer.disconnect())
})
watchEffect(cleanup => {
  if (!callSlot.value || !props.roomId) return
  const measure = () => { callHeight.value = callSlot.value?.getBoundingClientRect().height ?? 0 }
  const observer = new ResizeObserver(measure)
  observer.observe(callSlot.value)
  measure()
  cleanup(() => observer.disconnect())
})
const error = ref('')
const element = shallowRef<HTMLVideoElement>()
const preferences = usePreferences()
const studyFeedback = useStudyPlayback(element,() => props.review ? undefined : ({
  playback_resource_id: props.video.playback_resource_id, room_id: props.roomId || props.personalRoom || '',
  source: props.studySource ?? (props.sync ? 'live' : props.roomId ? 'archive' : props.personalRoom ? 'note' : 'video'),
}))
watch([element,() => preferences.settings.volume_percent,()=>preferences.ready], ([video,volume,ready]) => {
  if (video && ready) { video.volume=volume/100; video.muted=volume===0 }
})
watch(element,(video,_,cleanup) => {
  if (!video || props.sync || props.review) return
  const changed = () => {
    const volume = video.muted ? 0 : Math.round(video.volume * 100)
    if (preferences.ready && preferences.settings.volume_percent !== volume) preferences.change({ volume_percent:volume })
  }
  video.addEventListener('volumechange',changed)
  cleanup(()=>video.removeEventListener('volumechange',changed))
})
const sourceHost = ref('')
const sourceStatus = ref('')
const switchingSource = ref(false)
const busy = ref(false)
const rate = ref(1)
const rateSlot = shallowRef<HTMLElement>()
const lifetime = new AbortController()
interface PlaybackCandidate {
  sourceId: string
  provider: string
  delivery: PlaybackDelivery
  variantLabel: string
  url: string
  priority: number
}
let player: Artplayer | undefined
let hls: Hls | undefined
let renewal: number | undefined
let expires = 0
let position = (props.initialMs ?? 0) / 1000
let resumePlaying = false
let candidates: PlaybackCandidate[] = []
let candidateIndex = 0
let failedPlayer: Artplayer | undefined

function destroyHls() {
  hls?.destroy()
  hls = undefined
}
function destroyPlayer() {
  destroyHls()
  rateSlot.value = undefined
  const current = player
  player = undefined
  current?.destroy()
}
function gatePlayerHotkeys(event: KeyboardEvent) {
  if (event.target instanceof Element && event.target.closest('.local-rate, .app-select-menu')) event.stopPropagation()
}
function selectRate(value: string) {
  const next = Number(value)
  if (!isPlaybackRate(next)) return
  rate.value = next
  if (player) player.playbackRate = next
}
function candidateHost(candidate: PlaybackCandidate) {
  const provider = providerLabel(candidate.provider)
  const variant = candidate.variantLabel && candidate.variantLabel !== 'default' ? candidate.variantLabel : ''
  return variant ? provider + ' · ' + variant : provider
}
function sessionCandidates(session: PlaybackSession): PlaybackCandidate[] {
  const mapped: PlaybackCandidate[] = session.sources?.length
    ? session.sources.map(source => ({
        sourceId: source.id,
        provider: source.provider,
        delivery: source.delivery,
        variantLabel: source.variant_label ?? '',
        url: source.url,
        priority: source.priority ?? 0,
      }))
    : [{
        sourceId: session.source_id ?? '',
        provider: session.provider,
        delivery: session.delivery,
        variantLabel: '',
        url: session.url,
        priority: 0,
      }]
  if (!mapped.length) return []
  let primaryIndex = session.source_id ? mapped.findIndex(source => source.sourceId === session.source_id) : -1
  if (primaryIndex < 0) primaryIndex = mapped.findIndex(source => source.url === session.url)
  if (primaryIndex < 0) {
    mapped.unshift({
      sourceId: session.source_id ?? '',
      provider: session.provider,
      delivery: session.delivery,
      variantLabel: '',
      url: session.url,
      priority: 0,
    })
  } else if (primaryIndex > 0) {
    const [primary] = mapped.splice(primaryIndex, 1)
    if (primary) mapped.unshift(primary)
  }
  return mapped
}
function captureBeforeReplace() {
  const current = player
  if (!current) return
  const video = current.video
  if (video && Number.isFinite(video.currentTime) && video.readyState >= 1) position = video.currentTime
  if (current.playing || video && !video.paused && !video.ended) resumePlaying = true
  element.value = undefined
  destroyPlayer()
}
function reportCandidateFailure(candidate: PlaybackCandidate, report?: SourceFailureReport) {
  if (!candidate.sourceId || !report || props.peerUrl) return
  void reportSourceFailure(
    props.video.playback_resource_id,
    candidate.sourceId,
    { ...report, report_id: createSourceReportId() },
    lifetime.signal,
  ).catch(() => undefined)
}
function hlsFailureReport(type: string, details: string): SourceFailureReport | undefined {
  const normalized = details.toLowerCase()
  const network = type.toLowerCase() === 'networkerror'
  if (normalized.includes('codec')) return undefined
  if (normalized.includes('manifest')) {
    if (normalized.includes('pars')) return { error_code: 'HLS_MANIFEST_PARSE', stage: 'manifest' }
    if (normalized.includes('load') || normalized.includes('timeout') || normalized.includes('network') || network) {
      return { error_code: 'HLS_MANIFEST_LOAD', stage: 'manifest' }
    }
    return undefined
  }
  if (normalized.includes('key')) {
    if (normalized.includes('load') || normalized.includes('timeout') || normalized.includes('network') || network) {
      return { error_code: 'HLS_KEY_LOAD', stage: 'key' }
    }
    return undefined
  }
  if (normalized.includes('pars') && (normalized.includes('frag') || normalized.includes('segment') || normalized.includes('level'))) {
    return { error_code: 'HLS_SEGMENT_PARSE', stage: 'segment' }
  }
  if (normalized.includes('frag') || normalized.includes('segment') || normalized.includes('level') || normalized.includes('track') || normalized.includes('initsegment')) {
    if (normalized.includes('load') || normalized.includes('timeout') || normalized.includes('network') || network) {
      return { error_code: 'HLS_SEGMENT_LOAD', stage: 'segment' }
    }
  }
  if (network) return { error_code: 'HLS_NETWORK', stage: 'segment' }
  return undefined
}
function failCurrent(art: Artplayer, failureText: string, report?: SourceFailureReport) {
  if (player !== art) return
  if (failedPlayer === art) return
  failedPlayer = art
  const failedCandidate = candidates[candidateIndex]
  captureBeforeReplace()
  if (failedCandidate) reportCandidateFailure(failedCandidate, report)
  if (candidateIndex + 1 < candidates.length) {
    candidateIndex += 1
    const next = candidates[candidateIndex]
    if (next) {
      switchingSource.value = true
      sourceStatus.value = '当前线路不可用，正在切换备用线路…'
      error.value = ''
      try {
        mountCandidate(next)
        sourceStatus.value = '原线路不可用，已切换至 ' + candidateHost(next)
      } catch (cause) {
        error.value = message(cause)
        sourceStatus.value = ''
      } finally {
        switchingSource.value = false
      }
      return
    }
  }
  error.value = candidates.length > 1 ? '所有播放线路均不可用，请检查网络后重试' : failureText || '所有播放线路均不可用，请检查网络后重试'
  sourceStatus.value = ''
}
function handleFatal(art: Artplayer, failureText: string, report?: SourceFailureReport) {
  if (player !== art) return
  if (!props.peerUrl && Date.now() >= expires) {
    void load()
    return
  }
  failCurrent(art, failureText, report)
}
async function requestSession(resourceID: string) {
  if (props.review) return playbackSession(resourceID, { review: true }, lifetime.signal)
  if (props.roomId) return playbackSession(resourceID, { room_id: props.roomId }, lifetime.signal)
  if (props.personalRoom) {
    try {
      return await playbackSession(resourceID, {}, lifetime.signal)
    } catch (cause) {
      if (!(cause instanceof MediaError) || ![403,404,409].includes(cause.status)) throw cause
      return playbackSession(resourceID, { personal: true, room_id: props.personalRoom }, lifetime.signal)
    }
  }
  return playbackSession(resourceID, {}, lifetime.signal)
}
function attachHls(video: HTMLVideoElement, url: string, art: Artplayer) {
  if (player !== art) return
  if (!Hls.isSupported()) {
    if (!video.canPlayType('application/vnd.apple.mpegurl')) {
      failCurrent(art, '当前浏览器不支持 HLS 视频播放')
      return
    }
    video.src = url
    return
  }
  destroyHls()
  const instance = new Hls()
  hls = instance
  instance.on(Hls.Events.ERROR, (_event, data) => {
    if (player !== art || !data.fatal) return
    const codec = data.details.toLowerCase().includes('codec')
    handleFatal(
      art,
      codec ? '浏览器无法解码这段视频，请尝试支持 H.264 的浏览器' : '视频流加载失败，请检查网络后重试',
      hlsFailureReport(data.type, data.details),
    )
  })
  instance.loadSource(url)
  instance.attachMedia(video)
}

function mountCandidate(candidate: PlaybackCandidate) {
  if (!host.value) throw new Error('播放器容器尚未就绪')
  sourceHost.value = props.peerUrl ? 'P2P' : candidateHost(candidate)
  const options: PlayerOption = { container: host.value, url: candidate.url, type: candidate.delivery, lang: 'zh-cn', fullscreen: !embedded.value, playbackRate: false, hotkey: !props.sync, mutex: !props.sync && !props.personalRoom,
    volume: preferences.settings.volume_percent/100,
    moreVideoAttr: { preload: 'metadata', playsInline: true }, }
  if (candidate.delivery === 'hls') {
    options.type = 'm3u8'
    options.customType = { m3u8: (video, mediaURL, art) => attachHls(video, mediaURL, art) }
  }
  const art = new Artplayer(options)
  player = art
  failedPlayer = undefined
  if (!props.sync) {
    art.controls.add({ name: 'rate', position: 'right', index: 65 })
    rateSlot.value = art.template.$controlsRight.querySelector<HTMLElement>('.art-control-rate') ?? undefined
    art.playbackRate = rate.value
  }
  if (embedded.value) {
    art.video.style.objectFit = 'contain'
    art.video.style.objectPosition = 'center'
  }
  element.value = art.video
  const updateRatio = () => {
    if (art.video.videoHeight) ratio.value = art.video.videoWidth / art.video.videoHeight
  }
  art.on('video:loadedmetadata',updateRatio)
  art.on('video:resize',updateRatio)
  art.on('video:play', () => {
    if (player === art) resumePlaying = true
  })
  art.on('video:pause', () => {
    if (player === art && !switchingSource.value && !art.video.error) resumePlaying = false
  })
  if (props.sync) {
    art.template.$bottom.style.display = 'none'
    art.template.$state.style.display = 'none'
  }
  art.on('video:loadedmetadata', () => {
    if (player !== art || props.sync) return
    art.currentTime = Math.min(position, art.duration)
    if (resumePlaying) void art.play().catch(() => {
      if (player === art && !art.video.error) error.value = '请点击播放器继续播放'
    })
  })
  art.on('video:error', () => {
    if (player !== art) return
    const code = art.video.error?.code
    if (code === 1) return
    if (code === 2) {
      handleFatal(art, '视频加载失败，请检查网络后重试', { error_code: 'MEDIA_NETWORK', stage: 'playback' })
      return
    }
    if (code === 3 || code === 4) {
      handleFatal(art, '浏览器无法解码这段视频，请尝试支持 H.264 的浏览器')
      return
    }
    handleFatal(art, '视频加载失败，请检查网络后重试', { error_code: 'MEDIA_NETWORK', stage: 'playback' })
  })
}

async function load() {
  if (busy.value || !host.value) return
  busy.value = true
  error.value = ''
  sourceStatus.value = ''
  switchingSource.value = false
  clearTimeout(renewal)
  captureBeforeReplace()
  expires = 0
  candidates = []
  candidateIndex = 0
  failedPlayer = undefined
  try {
    let first: PlaybackCandidate | undefined
    if (props.peerUrl) {
      first = { sourceId: '', provider: '', delivery: 'mp4', variantLabel: '', url: props.peerUrl, priority: 0 }
    } else {
      const session = await requestSession(props.video.playback_resource_id)
      lifetime.signal.throwIfAborted()
      expires = session.expires_at_ms
      candidates = sessionCandidates(session)
      first = candidates[0]
    }
    if (!first) throw new Error('无法读取播放线路')
    mountCandidate(first)
    if (!props.peerUrl) renewal = window.setTimeout(() => { void load() }, Math.max(1000, expires - Date.now() - 10000))
  } catch (cause) {
    if (!props.peerUrl) sourceHost.value = ''
    if (!lifetime.signal.aborted) {
      error.value = props.personalRoom && cause instanceof MediaError && [403,404,409].includes(cause.status)
        ? '当前无法播放此版本，仍可查看和编辑笔记。'
        : message(cause)
    }
  } finally {
    busy.value = false
  }
}
function readPosition() {
  const video = player?.video
  return video && video.readyState >= 1 && Number.isFinite(video.currentTime) ? video.currentTime * 1000 : undefined
}
function locateLocal(ms:number) {
  if (props.sync || !player || readPosition() === undefined) throw new Error('请等待视频就绪后定位')
  player.currentTime = Math.min(ms/1000,player.duration)
}
async function snapshotFrame() {
  const video = element.value
  if (!video) throw new Error('请等待视频就绪')
  const frame = await captureFrame(video,lifetime.signal)
  lifetime.signal.throwIfAborted()
  if (video !== element.value) throw new Error('片源已切换，请重新截取')
  return frame
}
defineExpose({readPosition,locateLocal,snapshotFrame,closeChat,closeQuick})
onMounted(load)
onMounted(() => {
  document.addEventListener('fullscreenchange',fullscreenChanged)
  window.addEventListener('pointerup',releasePointer,true)
  window.addEventListener('pointercancel',releasePointer,true)
  window.addEventListener('keydown',keyActivity,true)
})
onUnmounted(() => {
  emit('chatHost', undefined)
  window.clearTimeout(timeout)
  document.removeEventListener('fullscreenchange',fullscreenChanged)
  window.removeEventListener('pointerup',releasePointer,true)
  window.removeEventListener('pointercancel',releasePointer,true)
  window.removeEventListener('keydown',keyActivity,true)
})
onUnmounted(() => { lifetime.abort(); clearTimeout(renewal); destroyPlayer() })
</script>
<template>
  <section ref="viewer" class="viewer" :class="{ embedded, solo, clean, theater, immersive, idle, screening:!!screening, 'screen-docked':!!screening && !!screenDocked, 'video-docked':videoDocked, 'camera-main':!!cameraMain, 'has-cameras':!!hasCameras, 'chat-open':chatVisible, playing:sync?.room.playback?.playing }"
    :style="{'--media-ratio':ratio,'--controls-height':controlsHeight+'px','--call-dock-height':callHeight+'px','--stage-bottom-clearance':stageBottomClearance+'px'}" aria-label="视频播放"
    @pointermove="mouseActivity" @pointerdown.capture="e=>{if(immersive && !idle){holding=true;activity()}}" @focusin="activity" @keydown="gatePlayerHotkeys">
    <header v-if="!embedded"><h2>{{ video.title }}</h2><AppButton variant="plain" @click="$emit('close')">关闭播放器</AppButton></header>
    <div v-if="embedded" class="ambient-wash"><AmbientBackdrop :media="element"/></div>
    <p v-if="studyFeedback" role="status">{{ studyFeedback }}</p>
    <p v-if="preferences.status.startsWith('仅本次')" role="status">{{ preferences.status }} <AppButton variant="plain" @click="preferences.retry">重试保存</AppButton></p>
    <div class="player-picture">
      <slot name="stage" :full="full"/>
      <div ref="stage" class="media-stage">
      <div ref="host" class="screen" :inert="!!sync"></div>
      <slot name="annotations" :media="element" :host="host" :actions-host="annotationActionHost" />
      </div>
      <div v-if="embedded" class="stage-title">
        <AppButton v-if="full" variant="bare" :aria-label="solo ? '退出全屏' : '返回房间'" :title="solo ? '退出全屏' : '返回房间'" @click="returnToRoom">‹</AppButton>
        <strong>{{ video.title }}</strong>
        <small v-if="solo && sourceHost" class="stage-source" :title="'当前播放线路：' + sourceHost">{{ sourceHost }}</small>
      </div>
      <Transition name="quick-note"><div v-show="quickOpen" v-if="roomId && noteActor && captureNote" class="quick-glass" :data-hold-controls="quickOpen ? '' : undefined" @keydown.esc.stop.prevent="closeQuick">
        <NoteEditor quick :active="quickOpen" :actor="noteActor" :context="'quick/'+roomId" :capture="captureNote" @saved="$emit('notesChanged')" />
        <AppButton variant="bare" aria-label="关闭随手记" @click="closeQuick">×</AppButton>
      </div></Transition>
      <nav v-if="roomId && full" v-show="!quickOpen" class="video-action-dock" aria-label="视频快捷操作">
        <AppButton v-if="noteActor && captureNote" ref="quickTrigger" variant="bare" class="dock-action" :title="quickOpen ? '关闭随手记' : '随手记 N'" :aria-label="quickOpen ? '关闭随手记' : '打开随手记'" :aria-keyshortcuts="full ? 'N' : undefined" :aria-pressed="quickOpen" @click="toggleQuick">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.2 3.2h9.2l2.4 2.5v11.1H4.2zM13.1 3.5v3h2.4M7 9h6M7 12.2h4.4"/></svg>
        </AppButton>
        <AppButton ref="chatTrigger" variant="bare" class="dock-action" :aria-controls="full ? 'room-fullscreen-chat' : undefined" :title="full && chatVisible ? '关闭讨论' : '讨论'" :aria-label="full && chatVisible ? '关闭讨论' : '打开讨论'" :aria-pressed="full && chatVisible" @click="toggleChat">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.2 4h13.6v9.2H9.2l-4.1 3.1v-3.1H3.2z"/><path d="M6.5 7.4h7M6.5 10.2h4.8"/></svg>
        </AppButton>
        <div ref="annotationActionHost" class="annotation-action-slot"></div>
        <AppButton variant="bare" class="dock-action" aria-label="隐藏控件" title="隐藏控件" @click="clean=true">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.3 3.2 17.7 17M8.4 4.2h2.9c4.2 0 6.5 4.8 6.5 4.8a12 12 0 0 1-2.2 2.9M5.1 5.6a12 12 0 0 0-2.5 3.4s2.4 4.7 6.7 4.7c1.3 0 2.4-.4 3.4-1"/></svg>
        </AppButton>
      </nav>
      <button v-if="idle" type="button" class="wake-surface" aria-label="显示播放控件" @click="activity"/>
      <AppButton v-if="clean" class="restore-controls" variant="plain" @click="clean=false;activity()">显示控件</AppButton>
      <div v-if="solo" class="solo-actions" role="group" aria-label="播放器操作">
        <RoomFullscreenButton v-model:theater="theater" :host="host" />
      </div>
    </div>
    <Teleport v-if="!sync && rateSlot" :to="rateSlot">
      <span class="local-rate" @pointerdown.stop @click.stop>
        <AppSelect compact dense side="top" align="end" :menu-host="viewer" label="播放倍速" title="播放倍速" :value="String(rate)" :options="PLAYBACK_RATE_OPTIONS" @select="selectRate" />
      </span>
    </Teleport>
    <div v-if="sync?.room.playback" ref="controls" class="bottom-controls">
    <PlaybackControls :menu-host="viewer" :media="element" :picture="stage" :marks="marks" :playback="sync.room.playback" :live="sync.live" :clock="sync.clock"
      :capabilities="sync.room.self.capabilities" :role="sync.room.self.role" :archived="sync.room.status === 'ended'" :seq="sync.room.last_seq" :source-host="sourceHost" :control="sync.control">
      <slot name="picker" :menu-host="viewer" />
      <template #call><slot v-if="!full" name="call" :full="full"/></template>
      <template #fullscreen>
        <RoomFullscreenButton v-model:theater="theater" :host="host" />
      </template>
    </PlaybackControls>
    </div>
    <div v-if="full && hasCall" ref="callSlot" class="call-slot"><slot name="call" :full="true" :menu-host="viewer"/></div>
    <RoomFullscreenButton v-if="roomId && !sync" v-model:theater="theater" :host="host" />
    <Transition name="chat-panel">
      <aside v-if="full && chatVisible" id="room-fullscreen-chat" class="fullscreen-chat" data-hold-controls aria-label="全屏讨论">
        <header><strong>讨论</strong><AppButton variant="bare" aria-label="关闭讨论" @click="closeChat">×</AppButton></header>
        <div ref="chatHost" class="fullscreen-chat-body"></div>
      </aside>
    </Transition>
    <p v-if="sync?.room.playback?.duration_ms === 0" class="player-status" role="status">正在核对片源时长…</p>
    <p v-if="switchingSource" class="player-status" role="status">正在切换备用线路…</p>
    <p v-else-if="busy" class="player-status" role="status">正在获取播放授权…</p>
    <p v-if="sourceStatus && !switchingSource && !error" class="player-status" role="status">{{ sourceStatus }}</p>
    <p v-if="error" class="player-status" role="alert">{{ error }} <AppButton variant="plain" @click="load">重试播放</AppButton></p>
  </section>
</template>
<style scoped>
.viewer { margin: 24px 0; }
.viewer.embedded {margin:0;position:relative;overflow:clip;background:var(--canvas);color-scheme:dark;container:room-viewer / inline-size;}
.ambient-wash {position:absolute;inset:0;overflow:clip;pointer-events:none;}
.viewer.theater,.viewer:fullscreen { position:fixed; inset:0; height:100dvh; z-index:10; background:var(--page-bg); display:flex;flex-direction:column;overflow:clip;overscroll-behavior:contain;container:room-viewer / inline-size; }
.player-picture {position:relative;isolation:isolate;min-height:0;}
.embedded .player-picture {aspect-ratio:16/9;container-type:size;overflow:clip;color-scheme:dark;--drawer-space:min(356px,70cqw);--screen-dock:clamp(220px,30cqw,360px);--screen-dock-height:calc(var(--screen-dock) * 0.5625);}
@media(max-width:767px) {
  .viewer.embedded.has-cameras:not(.theater):not(:fullscreen) .player-picture {aspect-ratio:4/3;}
}
.media-stage {position:relative;}
.embedded .media-stage {position:absolute;inset:0;margin-inline:auto;width:100%;container-type:size;transform:translateX(0);
  transition:width 380ms var(--panel-ease),transform 380ms var(--panel-ease);}
@media (max-width:720px) {
  .viewer.embedded:not(.immersive) .player-picture:has(.mark-list.is-open) {min-height:min(480px,70dvh);}
}
.viewer:not(.clean) .player-picture:has(.mark-list.is-open) .media-stage {width:calc(100% - var(--drawer-space));transform:translateX(calc(-.5 * var(--drawer-space)));}
.stage-title {position:absolute;z-index:3;top:8px;left:10px;display:flex;align-items:center;gap:7px;max-width:calc(100% - 155px);color:var(--text);font-size:13px;text-shadow:0 1px 4px #080a0f;pointer-events:none;}
.stage-title strong {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.stage-title .stage-source {flex:none;max-width:46%;overflow:hidden;padding:2px 7px;border-radius:999px;background:rgba(4,12,20,.5);color:rgba(244,247,251,.84);font-size:11px;font-weight:500;line-height:1.45;text-overflow:ellipsis;text-shadow:none;white-space:nowrap;}
.stage-title button {pointer-events:auto;font-size:24px;line-height:1;padding-inline:7px;}
.solo-actions {position:absolute;z-index:5;right:max(10px,env(safe-area-inset-right));bottom:max(10px,env(safe-area-inset-bottom));display:flex;align-items:center;padding:0;border:0;background:transparent;box-shadow:none;backdrop-filter:none;color-scheme:dark;color:#f4f7fb;}
.solo-actions :deep(.fullscreen-button) {display:grid;place-items:center;width:34px;min-height:34px;padding:0;border-radius:0;color:inherit;filter:drop-shadow(0 1px 3px rgba(0,0,0,.72));}
.screen :deep(.art-control-rate) {min-width:0;opacity:1;cursor:default;}
.viewer.solo .screen :deep(.art-control-rate) {margin-right:38px;}
.local-rate {display:inline-flex;align-items:center;}
.local-rate :deep(.select-control.trigger) {gap:8px;min-width:60px;min-height:30px;padding-inline:10px;border-color:transparent;border-radius:999px;background:rgba(8,21,33,.56);color:#f4f7fb;font-size:12px;font-weight:600;text-shadow:none;box-shadow:0 5px 14px rgba(0,0,0,.26),inset 0 1px 0 rgba(255,255,255,.18);backdrop-filter:blur(16px) saturate(125%);}
.local-rate :deep(.select-control.trigger:is(:hover,:focus-visible,[data-state=open])) {border-color:rgba(214,230,249,.34);background:rgba(30,52,75,.82);color:#fff;}
.local-rate :deep(.chevron) {border-color:rgba(244,247,251,.72);}
@media(max-width:360px){
  .screen :deep(.art-video-player) {--art-control-height:40px;--art-control-icon-size:32px;}
  .screen :deep(.art-control-time) {padding-inline:4px;font-size:12px;}
}
.viewer:is(:fullscreen,.theater) .stage-title {top:10px;left:12px;}
.viewer.solo > .player-status {margin:0;padding:8px 14px;background:var(--canvas);color:#f2f7fd;font-size:12px;line-height:1.6;}
.viewer.solo > .player-status + .player-status {padding-top:0;}
.viewer.playing .stage-title,.viewer.playing :deep(.workspace-head){opacity:.45;}
.viewer.playing .stage-title:is(:hover,:focus-within),.viewer.playing :deep(.workspace-head:is(:hover,:focus-within)){opacity:1;}
.viewer :is(.stage-title),.viewer :deep(.workspace-head){transition:opacity 360ms var(--panel-ease),visibility 360ms;}
.viewer:is(.idle,.clean) .stage-title {opacity:0;visibility:hidden;}
@media(prefers-reduced-motion:reduce){.embedded .media-stage,.viewer .stage-title {transition:none;}}
.viewer:is(:fullscreen,.theater) .player-picture {flex:1 1 0;aspect-ratio:auto;}
.viewer:is(:fullscreen,.theater) .screen {aspect-ratio:auto;border-radius:0;}
.viewer:is(:fullscreen,.theater) > :not(.player-picture) {flex:none;}
.viewer:is(:fullscreen,.theater) {color-scheme:dark;color:var(--text);background:var(--player-panel-bottom,#182230);}
.viewer:is(:fullscreen,.theater) .player-picture {container-type:size;overflow:hidden;--screen-dock:clamp(220px,30cqw,360px);--screen-dock-height:calc(var(--screen-dock) * 0.5625);}
.viewer.embedded .screen {
  aspect-ratio:auto;border-radius:0;position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);border:0;
  width:min(100%,calc(100cqh * var(--media-ratio)));height:min(100%,calc(100cqw / var(--media-ratio)));
}
.viewer {
  --canvas:#111923;--glass:rgba(8,21,33,.48);--glass-active:rgba(17,35,53,.68);--glass-edge:rgba(198,224,246,.16);
  --glass-filter:blur(28px) saturate(138%);--glass-shadow:0 18px 44px -16px rgba(0,0,0,.42),inset 0 1px 0 0 rgba(255,255,255,.16);
  --player-panel-top:rgba(55,75,100,.58);--player-panel-bottom:rgba(14,24,38,.46);--player-muted:rgba(8,16,25,.36);--player-border:rgba(214,230,249,.19);
  --player-controls-bg:linear-gradient(180deg,rgba(12,26,41,.88),rgba(4,14,23,.95));--player-scrim:rgba(5,12,18,.28);
  --panel-ease:cubic-bezier(.16,1,.3,1);--chat-space:min(360px,calc(100vw - 28px));
  --side-panel-space:min(380px,calc(100vw - 36px));
}
.embedded .bottom-controls {
  color-scheme:dark;background:transparent;border:0;box-shadow:none;backdrop-filter:none;
  --surface:rgba(3,12,20,.62);--input-bg:rgba(3,12,20,.62);--selection:rgba(20,38,56,.62);--divider:rgba(198,224,246,.16);--glass:rgba(3,12,20,.62);
}
.embedded .bottom-controls :deep(.transport) {border:0;background:transparent;}
.embedded .bottom-controls :deep(.tools),
.embedded .bottom-controls :deep(.reading),
.embedded .bottom-controls :deep(.options) {gap:6px;}
.embedded .bottom-controls :deep(.icon),
.embedded .bottom-controls :deep(.fullscreen-button),
.embedded .bottom-controls :deep(.diagnosis button),
.embedded .bottom-controls :deep(.options > button),
.embedded .bottom-controls :deep(.trigger) {
  position:relative;isolation:isolate;border-color:transparent;border-radius:999px;
  background:var(--media-control-bg);box-shadow:var(--media-control-shadow);
  backdrop-filter:blur(16px) saturate(125%);transition:box-shadow 160ms,color 160ms;
}
.embedded .bottom-controls :deep(.volume-control) {
  position:relative;isolation:isolate;border-color:transparent;
  background:var(--media-control-bg);box-shadow:var(--media-control-shadow);
  backdrop-filter:blur(16px) saturate(125%);
  transition:width 260ms var(--ease),box-shadow 160ms,color 160ms;
}
.embedded .bottom-controls :deep(.time) {
  display:inline-flex;align-items:center;min-height:34px;padding:0 12px;border-radius:999px;
  background:var(--media-control-bg);box-shadow:var(--media-control-shadow);color:rgba(244,247,251,.8);
  backdrop-filter:blur(16px) saturate(125%);
}
.embedded .bottom-controls :deep(.time b) {color:#fff;}
.embedded .bottom-controls :deep(.icon:is(:hover,:focus-visible)),
.embedded .bottom-controls :deep(.fullscreen-button:is(:hover,:focus-visible)),
.embedded .bottom-controls :deep(.diagnosis button:is(:hover,:focus-visible)),
.embedded .bottom-controls :deep(.options > button:is(:hover,:focus-visible)),
.embedded .bottom-controls :deep(.trigger:is(:hover,:focus-visible,[data-state=open])) {
  background:var(--media-control-hover-bg);box-shadow:var(--media-control-hover-shadow);
}
.embedded .bottom-controls :deep(.volume-control:is(:hover,:focus-within,.open)) {
  background:var(--media-control-hover-bg);box-shadow:var(--media-control-hover-shadow);
}
@media(hover:hover) and (prefers-reduced-motion:no-preference){
  .embedded .bottom-controls :deep(.icon::before),
  .embedded .bottom-controls :deep(.fullscreen-button::before),
  .embedded .bottom-controls :deep(.diagnosis button::before),
  .embedded .bottom-controls :deep(.options > button::before),
  .embedded .bottom-controls :deep(.trigger::before),
  .embedded .bottom-controls :deep(.volume-control::before),
  .dock-action::before,
  .annotation-action-slot :deep(.annotation-dock-trigger::before) {
    content:'';position:absolute;inset:0;z-index:-1;border-radius:inherit;pointer-events:none;opacity:0;
    background:linear-gradient(110deg,transparent 32%,rgba(255,255,255,.34) 50%,transparent 68%) no-repeat;
    background-size:250% 100%;background-position:150% 0;
  }
  .embedded .bottom-controls :deep(.icon:enabled:hover::before),
  .embedded .bottom-controls :deep(.fullscreen-button:enabled:hover::before),
  .embedded .bottom-controls :deep(.diagnosis button:enabled:hover::before),
  .embedded .bottom-controls :deep(.options > button:enabled:hover::before),
  .embedded .bottom-controls :deep(.trigger:enabled:hover::before),
  .embedded .bottom-controls :deep(.volume-control:hover::before),
  .dock-action:enabled:hover::before,
  .annotation-action-slot :deep(.annotation-dock-trigger:enabled:hover::before) {
    opacity:1;animation:media-sheen 620ms var(--ease);
  }
  @keyframes media-sheen {from{background-position:150% 0;}to{background-position:-50% 0;}}
}
.embedded .player-picture::after {content:'';position:absolute;inset:auto 0 0;height:min(22%,120px);pointer-events:none;background:linear-gradient(to top,var(--player-scrim) 0%,rgba(8,12,18,.16) 55%,transparent 100%);}
.embedded .media-stage {z-index:0;}


.immersive {--drawer-bottom:var(--controls-height);}
.immersive .bottom-controls {
  position:absolute;z-index:3;inset:auto 0 0;padding:6px max(12px,env(safe-area-inset-right)) max(3px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));
  transform-origin:bottom center;background:transparent;border:0;box-shadow:none;backdrop-filter:none;
}

.immersive :deep(.annotation-tools) {bottom:calc(var(--controls-height) + 4px);}

.immersive.idle :deep(.annotation-tools),.immersive.idle :deep(.workspace-head) {opacity:0;visibility:hidden;pointer-events:none;}
.immersive .bottom-controls :deep(.transport) {padding-bottom:0;}
.embedded :deep(.diagnosis dl),.embedded :deep(.permission-note) {
  background:rgba(3,12,20,.82);backdrop-filter:blur(18px);border:1px solid var(--glass-edge);box-shadow:var(--glass-shadow);
}


.immersive :deep(.permission-note) {top:46px;}
.immersive :deep(.annotation-notice) {bottom:calc(var(--controls-height) + 84px);}
.immersive .bottom-controls {transition:opacity 220ms ease-out,transform 320ms var(--panel-ease),visibility 220ms;}
.immersive :deep(.diagnosis),.immersive :deep(.permission-note) {transition:opacity 220ms ease-out,visibility 220ms;}
.immersive.idle {cursor:none;}
.immersive.idle .bottom-controls {opacity:0;transform:translateY(calc(100% + 12px));visibility:hidden;pointer-events:none;}
.immersive.idle :deep(.diagnosis),.immersive.idle :deep(.permission-note) {opacity:0;visibility:hidden;pointer-events:none;}
.viewer.clean .bottom-controls {visibility:hidden;pointer-events:none;position:absolute;bottom:0;}
.wake-surface {position:absolute;inset:0;z-index:6;width:100%;height:100%;background:transparent;border:0;cursor:none;}
@media(hover:hover){
  .viewer.embedded:not(.immersive) .bottom-controls {
    position:absolute;z-index:4;inset:auto 0 0;padding:8px 12px;
    transform-origin:bottom center;transition:opacity 220ms ease-out,transform 320ms var(--panel-ease),visibility 220ms;
  }
  .viewer.embedded:not(.immersive).idle .bottom-controls {
    opacity:0;transform:translateY(calc(100% + 12px));visibility:hidden;pointer-events:none;
  }
  .viewer.embedded:not(.immersive):not(.idle) :deep(.annotation-tools) {
    bottom:calc(var(--controls-height) + 8px);
  }
}
@media(max-width:620px){
  .immersive .bottom-controls {padding-inline:6px;}
  .embedded .bottom-controls :deep(.reading) {gap:2px;}
}
@media(prefers-reduced-motion:reduce){
  .immersive .bottom-controls,.immersive :deep(.diagnosis),.immersive :deep(.permission-note),
  .viewer.embedded:not(.immersive) .bottom-controls {transition:none;}
  .immersive.idle .bottom-controls,.viewer.embedded:not(.immersive).idle .bottom-controls {transform:none;}
  .embedded .bottom-controls :deep(.volume-control),
  .embedded .bottom-controls :deep(.volume-slider),
  .embedded .bottom-controls :deep(.volume-control.open .volume-slider) {transition:none;}
}
.viewer :deep(.review-menu) {
  z-index:30;color-scheme:dark;--text:#f1f6fd;--link:#8ecbff;color:var(--text);background:linear-gradient(145deg,rgba(46,55,68,.88),rgba(17,23,34,.90));
  backdrop-filter:blur(24px) saturate(150%);border:1px solid rgb(255 255 255 / .14);border-radius:12px;box-shadow:var(--glass-shadow);
  transform-origin:var(--reka-popper-transform-origin,center bottom);
}
.viewer :deep(.review-menu[data-side=top]) {--menu-offset:5px;}
.viewer :deep(.review-menu[data-state=open]) {animation:menu-in 210ms var(--panel-ease);}
.viewer :deep(.review-menu[data-state=closed]) {animation:menu-out 145ms ease-in both;pointer-events:none;}
.viewer :deep(.app-select-menu.review-menu) {min-width:112px;padding:5px;}
.viewer :deep(.review-menu [role=option]) {border-radius:7px;transition:background-color 140ms,color 140ms;}
.viewer :deep(.review-menu [data-highlighted]) {background:rgb(255 255 255 / .10);}
.viewer :deep(.review-menu [aria-selected=true]) {background:rgb(90 176 255 / .16);color:var(--link);}
@keyframes menu-in {from {opacity:0;transform:translateY(var(--menu-offset,-5px)) scale(.96);}to {opacity:1;transform:none;}}
@keyframes menu-out {to {opacity:0;transform:translateY(var(--menu-offset,-5px)) scale(.97);}}
@media(prefers-reduced-motion:reduce){.viewer :deep(.review-menu[data-state]) {animation:none;}}
.restore-controls {position:absolute;z-index:6;right:8px;top:8px;}
.video-action-dock {position:absolute;z-index:5;right:10px;bottom:12px;display:flex;align-items:center;gap:6px;padding:3px;border:0;border-radius:0;background:transparent;box-shadow:none;backdrop-filter:none;color-scheme:dark;color:#f4f7fb;transition:opacity 180ms var(--panel-ease),transform 220ms var(--panel-ease),visibility 180ms;}
.immersive .video-action-dock {bottom:calc(var(--controls-height) + 10px);}
.dock-action {position:relative;isolation:isolate;display:grid;place-items:center;width:34px;min-height:34px;padding:0;border-radius:50%;color:inherit;background:var(--media-control-bg);box-shadow:var(--media-control-shadow);backdrop-filter:blur(16px) saturate(125%);transition:color 150ms,transform 150ms,box-shadow 160ms;}
.dock-action svg,.annotation-action-slot :deep(svg) {width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;}
.dock-action:is(:hover,:focus-visible),[aria-pressed=true].dock-action {background:var(--media-control-hover-bg);color:#fff;box-shadow:var(--media-control-hover-shadow);}
.dock-action:active {transform:scale(.94);}
.annotation-action-slot {display:contents;}
.annotation-action-slot :deep(.annotation-dock-trigger) {position:relative;isolation:isolate;display:grid;place-items:center;width:34px;min-height:34px;padding:0;border:0;border-radius:50%;background:var(--media-control-bg);color:inherit;box-shadow:var(--media-control-shadow);backdrop-filter:blur(16px) saturate(125%);}
.annotation-action-slot :deep(.annotation-dock-trigger:is(:hover,:focus-visible)),.annotation-action-slot :deep(.annotation-dock-trigger[aria-expanded=true]) {background:var(--media-control-hover-bg);color:#fff;box-shadow:var(--media-control-hover-shadow);}
.viewer.idle .video-action-dock {opacity:0;visibility:hidden;transform:translateY(5px);pointer-events:none;}
.viewer.clean .video-action-dock {display:none;}
.fullscreen-chat {position:absolute;z-index:5;inset:0 0 0 auto;display:grid;grid-template-rows:auto minmax(0,1fr);width:var(--chat-space);min-height:0;overflow:hidden;border:0;border-left:1px solid var(--player-border);border-radius:0;background:radial-gradient(120% 44% at 18% 0%,rgba(172,204,239,.15),transparent 58%),linear-gradient(160deg,var(--player-panel-top),var(--player-panel-bottom));box-shadow:-18px 0 44px rgba(0,0,0,.24),inset 1px 0 0 rgba(255,255,255,.08);backdrop-filter:blur(34px) saturate(142%);color-scheme:dark;transform-origin:right center;will-change:transform,opacity;
  --page-bg:transparent;--surface:rgba(44,59,79,.64);--input-bg:var(--player-muted);--divider:var(--player-border);
}
.fullscreen-chat>header {display:flex;align-items:center;justify-content:space-between;min-height:44px;padding:5px 7px 5px 15px;border-bottom:1px solid color-mix(in srgb,var(--divider) 75%,transparent);}
.fullscreen-chat>header strong {font-size:13px;letter-spacing:.02em;}
.fullscreen-chat>header button {display:grid;place-items:center;width:32px;min-height:32px;padding:0;border-radius:8px;color:var(--text-muted);font-size:20px;line-height:1;}
.fullscreen-chat>header button:hover {background:rgb(255 255 255 / .08);color:var(--text);}
.fullscreen-chat-body {min-height:0;overflow:hidden;padding:10px 11px 9px;}
.fullscreen-chat-body :deep(.discussion) {height:100%;margin:0;}
.fullscreen-chat-body :deep(.composer-card) {background:transparent;}
.chat-panel-enter-active {transition:transform 380ms var(--panel-ease),opacity 240ms ease-out;}
.chat-panel-leave-active {transition:none;}
.chat-panel-enter-from,.chat-panel-leave-to {opacity:0;transform:translateX(calc(100% + 24px));}
@media(min-width:721px){
  .viewer.immersive.chat-open .player-picture {width:calc(100% - var(--chat-space));}
  .viewer.immersive.chat-open .bottom-controls {right:var(--chat-space);}
  .viewer.immersive:has(> .mark-list.is-open) .player-picture {width:calc(100% - var(--side-panel-space));}
  .viewer.immersive:has(> .mark-list.is-open) .bottom-controls {right:var(--side-panel-space);}
  .viewer.embedded:not(.immersive):is(:not(.screening),.screen-docked):not(.camera-main):has(> .mark-list.is-open) .media-stage {
    width:calc(100% - var(--side-panel-space));
    transform:translateX(calc(-.5 * var(--side-panel-space)));
  }
  .viewer.embedded:not(.immersive):is(:not(.screening),.screen-docked):not(.camera-main):has(> .mark-list.is-open) .video-action-dock {
    right:calc(var(--side-panel-space) + 10px);
    bottom:74px;
  }
  .viewer.embedded:not(.immersive):is(:not(.screening),.screen-docked):not(.camera-main):has(> .mark-list.is-open) .bottom-controls {
    width:calc(100% - var(--side-panel-space));
  }
  .viewer.embedded:not(.immersive):is(:not(.screening),.screen-docked):not(.camera-main):has(> .mark-list.is-open) .stage-title {
    max-width:calc(100% - var(--side-panel-space) - 155px);
  }
  .viewer.embedded:not(.immersive):is(:not(.screening),.screen-docked):not(.camera-main):has(> .mark-list.is-open) .quick-glass {
    left:calc((100% - var(--side-panel-space)) / 2);
    width:min(520px,calc(100% - var(--side-panel-space) - 24px));
  }
  .viewer.embedded:not(.immersive):is(:not(.screening),.screen-docked):not(.camera-main):has(> .mark-list.is-open) :deep(.annotation-tools) {
    left:calc((100% - var(--side-panel-space)) / 2);
    max-width:calc(100% - var(--side-panel-space) - 16px);
  }
  .viewer.embedded:not(.immersive):is(:not(.screening),.screen-docked):not(.camera-main):has(> .mark-list.is-open) :deep(.workspace-head) {
    right:calc(var(--side-panel-space) + 8px);
  }
}
@media(max-width:620px){
  .viewer.immersive .fullscreen-chat {
    inset:0;
    width:auto;
    border:0;
    transform:none;
    translate:none;
    transform-origin:center;
    transition:none;
    will-change:auto;
  }
  .viewer > .mark-list {inset:0;width:auto;border-left:0;}
  .fullscreen-chat-body {padding:8px;}
  .fullscreen-chat-body :deep(.discussion-toolbar) {padding-block:5px;}
  .video-action-dock {right:7px;bottom:96px;}
  .immersive .video-action-dock {bottom:calc(var(--controls-height) + 100px);}
  .dock-action,.annotation-action-slot :deep(.annotation-dock-trigger) {width:40px;min-height:40px;}
}
@media(prefers-reduced-motion:reduce){.chat-panel-enter-active,.chat-panel-leave-active,.video-action-dock,.dock-action {transition:none;}}
.viewer.clean :deep(.transport),.viewer.clean :deep(.diagnosis),.viewer.clean :deep(.annotation-chrome),.viewer.clean :deep(.mark-list.is-open) {opacity:0;visibility:hidden;pointer-events:none;}
.viewer.clean :deep(.annotation-surface),.viewer.clean :deep(.annotation-label) {pointer-events:none;}

header { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
h2 { overflow-wrap: anywhere; }
.screen { isolation: isolate; aspect-ratio: 16/9; width: 100%; background: #111722; border-radius: 15px; overflow: hidden; }
button { flex:none; }
.quick-glass {position:absolute;z-index:7;bottom:calc(var(--drawer-bottom,0px) + 12px);left:50%;transform:translateX(-50%);width:min(520px,calc(100% - 24px));display:flex;align-items:center;gap:6px;padding:8px 12px;border-radius:14px;background:var(--note-glass);border:1px solid var(--note-edge);box-shadow:var(--glass-shadow);backdrop-filter:blur(26px) saturate(170%);color:var(--text);}
.quick-glass > section {flex:1;min-width:0;margin:0;padding:0;}
.quick-note-enter-active,.quick-note-leave-active {transition:opacity .26s var(--panel-ease),translate .32s var(--panel-ease);}
.quick-note-enter-from,.quick-note-leave-to {opacity:0;translate:0 12px;}
@media(prefers-reduced-motion:reduce){.quick-note-enter-active,.quick-note-leave-active {transition:none;}}

.viewer.embedded.video-docked:not(.clean) .player-picture .media-stage,
.viewer.video-docked:is(:fullscreen,.theater) .player-picture .media-stage {
  position:absolute;
  inset:48px auto auto 10px;
  margin:0;
  width:clamp(112px,38cqw,210px);
  height:auto;
  aspect-ratio:16/9;
  transform:none;
  z-index:2;
  overflow:hidden;
  border:1px solid rgba(214,230,249,.24);
  border-radius:12px;
  background:#07101a;
  box-shadow:0 16px 36px -18px rgba(0,0,0,.82),inset 0 1px 0 rgba(255,255,255,.1);
}
@container (min-width:720px) {
  .viewer.embedded.video-docked:not(.clean) .player-picture .media-stage,
  .viewer.video-docked:is(:fullscreen,.theater) .player-picture .media-stage {
    inset:46px 10px auto auto;
    width:var(--screen-dock,280px);
  }
  .viewer.screening .player-picture :deep(.workspace-head) { top:6px; }
}
.viewer.embedded.video-docked.screen-docked:not(.clean) .player-picture .media-stage,
.viewer.video-docked.screen-docked:is(:fullscreen,.theater) .player-picture .media-stage {
  inset:48px 10px auto auto;
}
@container (min-width:720px) {
  .viewer.embedded.video-docked.screen-docked:not(.clean) .player-picture .media-stage,
  .viewer.video-docked.screen-docked:is(:fullscreen,.theater) .player-picture .media-stage {
    inset:46px auto auto 10px;
  }
}
@container (max-width:719.98px) {
  .viewer.screening .player-picture :deep(.workspace-head) { top:46px; }
}
.viewer.embedded.video-docked:not(.immersive) .stage-title { display:none; }
.viewer.camera-main .stage-title { display:none; }
.viewer.immersive.video-docked:not(.camera-main) .stage-title { max-width:none; }
.viewer.immersive.video-docked:not(.camera-main) .stage-title strong { display:none; }

.viewer.immersive .call-slot {
  position:absolute;
  z-index:4;
  right:max(12px,env(safe-area-inset-right));
  bottom:calc(var(--controls-height) + 10px);
  width:min(360px,calc(100% - 24px));
  max-height:calc(100% - var(--controls-height) - 24px);
  overflow:auto;
  overscroll-behavior:contain;
  color-scheme:dark;
  --surface:rgba(3,12,20,.82);
  --input-bg:rgba(3,12,20,.7);
  --selection:rgba(20,38,56,.78);
  --divider:rgba(198,224,246,.16);
  --glass:rgba(3,12,20,.72);
  transition:opacity 220ms ease-out,transform 320ms var(--panel-ease),visibility 220ms;
}
.viewer.immersive .call-slot :deep(.call-bar) {
  margin:0;
  padding:8px;
  border-color:rgba(198,224,246,.16);
  border-radius:14px;
  background:var(--media-control-panel-bg);
  box-shadow:0 18px 44px -16px rgba(0,0,0,.42),inset 0 1px 0 rgba(255,255,255,.22);
  backdrop-filter:blur(24px) saturate(138%);
}
.viewer.immersive.idle .call-slot { opacity:0; visibility:hidden; transform:translateY(8px); pointer-events:none; }
.viewer.clean .call-slot { opacity:0; visibility:hidden; pointer-events:none; }
.viewer.immersive:has(.call-slot) .video-action-dock {
  bottom:calc(var(--controls-height) + var(--call-dock-height,0px) + 18px);
}
@media(min-width:721px){
  .viewer.immersive.chat-open .call-slot {
    right:calc(var(--chat-space) + 12px);
    width:min(360px,calc(100% - var(--chat-space) - 24px));
  }
  .viewer.immersive:has(> .mark-list.is-open) .call-slot {
    right:calc(var(--side-panel-space) + 12px);
    width:min(360px,calc(100% - var(--side-panel-space) - 24px));
  }
}
@media(max-width:620px){
  .viewer.immersive.chat-open .call-slot,
  .viewer.immersive:has(> .mark-list.is-open) .call-slot {
    opacity:0;
    visibility:hidden;
    pointer-events:none;
  }
}
@media(prefers-reduced-motion:reduce) {
  .viewer.immersive .call-slot { transition:none; }
  .viewer.immersive.idle .call-slot { transform:none; }
}
</style>
