import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Playback } from './api'

const softMs = Number(import.meta.env.VITE_SYNC_SOFT_MS) || 80
const hardMs = Number(import.meta.env.VITE_SYNC_HARD_MS) || 700
const maxRateCorrection = 0.1
// Limit the decoder delay that can be recovered with a small speed adjustment.
const maxSeekCatchUpMs = 15000

export interface SyncProps {
  media?: HTMLVideoElement
  playback: Playback
  live: boolean
  clock: { offset: number; rtt: number }
}

export function usePlaybackSync(props: SyncProps) {
  const actual = ref(0)
  const target = ref(0)
  const localRate = ref(1)
  const waiting = ref(true)
  const blocked = ref(false)
  const failure = ref('')
  const action = ref('等待媒体')
  const atEnd = ref(false)
  let force = true
  let seekVersion: number | undefined
  let attempt = 0
  let starting = false
  let tick: ReturnType<typeof setInterval>
  const state = computed(() => !props.live ? '未连接' : failure.value ? '播放失败' :
    !props.playback.duration_ms ? '核对片长' : blocked.value ? '等待点击' : waiting.value ? '正在缓冲' :
    atEnd.value ? '已播完' : Math.abs(actual.value-target.value)>hardMs ? '正在对齐' : '已同步')

  function play(video: HTMLVideoElement) {
    if (starting || blocked.value || failure.value) return
    const id = ++attempt
    starting = true
    void video.play().catch((cause: unknown) => {
      if (id !== attempt || video !== props.media || !props.live || !props.playback.playing) return
      if (cause instanceof DOMException && cause.name === 'NotAllowedError') blocked.value = true
      else if (!(cause instanceof DOMException && cause.name === 'AbortError')) failure.value = '本机播放失败，请重试'
    }).finally(() => { if (id === attempt) starting = false })
  }
  function align() {
    const video = props.media
    const p = props.playback
    const elapsed = Math.max(0, performance.now() + props.clock.offset - p.anchor_server_ms)
    target.value = Math.min(p.duration_ms,p.position_ms + (p.playing ? elapsed*p.rate : 0))
    atEnd.value = p.duration_ms>0 && target.value >= p.duration_ms
    if (!video) return
    actual.value = video.currentTime * 1000
    if (!props.live || !p.playing || atEnd.value) {
      if (!video.paused || starting) { attempt++; starting = false; video.pause() }
      blocked.value = false
    }
    if (video.readyState < 1 || !p.duration_ms || !Number.isFinite(video.duration)) return
    // Freeze the disconnected device until a fresh room snapshot arrives.
    if (!props.live && p.playing) return
    const goal = Math.min(target.value,video.duration*1000)
    const delta = goal-actual.value
    const magnitude = Math.abs(delta)
    const recoveringSeek = seekVersion === p.playback_version
    // A newer command may supersede an unfinished seek. Timer ticks must leave it alone.
    if (video.seeking && (recoveringSeek || !force || magnitude <= 30)) return
    const canCatchUp = recoveringSeek && p.playing && !atEnd.value && delta > 0
      && delta <= maxSeekCatchUpMs * maxRateCorrection * p.rate
    let rate = p.rate
    if (!canCatchUp && (magnitude > hardMs || ((force || !p.playing || atEnd.value) && magnitude > 30))) {
      seekVersion = p.playback_version
      force = false
      video.currentTime = goal/1000
      action.value = '跳转对齐'
      return
    } else if (p.playing && !atEnd.value && magnitude > softMs) {
      const percent = Math.min(maxRateCorrection * 100, Math.round(magnitude / 50))
      rate *= 1 + Math.sign(delta) * percent / 100
      action.value = delta>0 ? '微调加速' : '微调减速'
    } else {
      seekVersion = undefined
      if (localRate.value !== rate) action.value = '恢复房间倍速'
    }
    force = false
    if (video.playbackRate !== rate) video.playbackRate = rate
    localRate.value = video.playbackRate
    if (props.live && p.playing && !atEnd.value && video.paused && !video.seeking && video.readyState>=1) play(video)
  }
  function ready() {
    if (waiting.value) force = true
    waiting.value = false
    align()
  }
  function stalled() { if (!props.media?.seeking) waiting.value = true }
  function wake() { if (!document.hidden) { force = true; align() } }
  function unlock() {
    blocked.value = false
    failure.value = ''
    force = true
    align()
    // Safari requires play() during the gesture, including while our seek is pending.
    if (props.media && props.live && props.playback.playing && !atEnd.value) play(props.media)
  }
  watch(() => props.media, (video,_,cleanup) => {
    ++attempt
    seekVersion = undefined
    starting = false
    blocked.value = false
    failure.value = ''
    waiting.value = !video || video.readyState<2
    if (!video) return
    force = true
    const events = { loadedmetadata:ready, canplay:ready, playing:ready, seeked:align, waiting:stalled, stalled:stalled, ended:align }
    for (const [name,fn] of Object.entries(events)) video.addEventListener(name,fn)
    cleanup(() => { for (const [name,fn] of Object.entries(events)) video.removeEventListener(name,fn) })
    align()
  }, { immediate:true })
  watch([() => props.live, () => props.playback.playback_version, () => props.playback.duration_ms], () => { force = true; align() })
  onMounted(() => { tick = setInterval(align,200); document.addEventListener('visibilitychange',wake) })
  onUnmounted(() => { ++attempt; clearInterval(tick); document.removeEventListener('visibilitychange',wake) })
  return { state, actual, target, localRate, blocked, failure, action, atEnd, unlock }
}
