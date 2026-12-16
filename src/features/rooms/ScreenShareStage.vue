<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { LocalVideoTrack, RemoteVideoTrack } from 'livekit-client'
import AppButton from '../../components/ui/AppButton.vue'
import type { useRoomScreen } from './useRoomScreen'

const props = withDefaults(defineProps<{
  screen:ReturnType<typeof useRoomScreen>
  owner:boolean
  fill?:boolean
  allowFullscreen?:boolean
  playerFullscreen?:boolean
}>(), { fill:false, allowFullscreen:true, playerFullscreen:false })
const stage = ref<HTMLElement>()
const video = ref<HTMLVideoElement>()
const blocked = ref(false)
const fullscreen = ref(false)
const canFullscreen = document.fullscreenEnabled
let attachedTrack:LocalVideoTrack | RemoteVideoTrack | undefined
let attachedElement:HTMLVideoElement | undefined
const muted = computed(() => props.screen.muted.value)
const interrupted = computed(() => props.screen.reconnecting.value
  || props.screen.remoteInterrupted.value
  || props.screen.share.value?.state === 'suspended')
const unavailable = computed(() => muted.value || interrupted.value)
const status = computed(() => {
  if (props.screen.reconnecting.value) return '共享连接中断，正在等待恢复'
  if (!props.screen.joined.value) return '加入通话后查看共享画面'
  if (props.screen.remoteInterrupted.value || props.screen.share.value?.state === 'suspended') return '共享连接中断，正在等待恢复'
  if (muted.value) return '共享画面暂时不可用'
  if (blocked.value) return '点击画面继续播放'
  if (props.screen.share.value?.state === 'starting') return '正在建立共享画面'
  if (props.screen.share.value?.state === 'stopping') return '正在结束共享'
  return ''
})

function attach() {
  const element = video.value
  const track = props.screen.track.value
  if (attachedTrack && attachedElement && (attachedTrack !== track || attachedElement !== element)) {
    attachedTrack.detach(attachedElement)
    attachedTrack = undefined
    attachedElement = undefined
  }
  if (!element || !track) return
  if (attachedTrack !== track || attachedElement !== element) {
    track.attach(element)
    attachedTrack = track
    attachedElement = element
  }
  blocked.value = false
  void element.play().then(() => { blocked.value = false }).catch(() => { blocked.value = true })
}

async function play() {
  try {
    await video.value?.play()
    blocked.value = false
  } catch {
    blocked.value = true
  }
}

function fullscreenChanged() {
  fullscreen.value = !!stage.value && document.fullscreenElement === stage.value
}

async function toggleFullscreen() {
  try {
    if (fullscreen.value) await document.exitFullscreen()
    else await stage.value?.requestFullscreen()
  } catch {
    fullscreenChanged()
  }
}

onMounted(() => {
  attach()
  document.addEventListener('fullscreenchange',fullscreenChanged)
})
watch([() => props.screen.track.value,video],attach,{flush:'post'})
onUnmounted(() => {
  document.removeEventListener('fullscreenchange',fullscreenChanged)
  if (attachedTrack && attachedElement) attachedTrack.detach(attachedElement)
  attachedTrack = undefined
  attachedElement = undefined
})
</script>

<template>
  <section ref="stage" class="screen-stage" :class="{ fill, 'player-fullscreen':playerFullscreen }" aria-label="屏幕共享画面" aria-live="polite">
    <video v-if="screen.track.value" ref="video" autoplay playsinline muted :class="{ hidden:muted || screen.reconnecting.value }"/>
    <button v-if="blocked && screen.track.value && !unavailable" type="button" class="play-surface" @click="play">
      <span>点击播放共享画面</span>
    </button>
    <div v-if="!screen.track.value || unavailable" class="screen-wait" :class="{ 'screen-muted':!!screen.track.value }">
      <span class="screen-pulse" aria-hidden="true"/>
      <strong>{{ status || '正在获取共享画面' }}</strong>
      <small v-if="interrupted">{{ screen.sharerName.value }} 的共享连接暂时中断，等待媒体恢复</small>
      <small v-else-if="muted">{{ screen.sharerName.value }} 的共享轨道暂时静音</small>
      <small v-else-if="!screen.joined.value">{{ screen.sharerName.value }} 正在共享 · 请先加入通话</small>
      <small v-else>{{ screen.sharerName.value }} 正在共享</small>
    </div>
    <header>
      <span><i aria-hidden="true"/>屏幕共享 · {{ screen.sharerName.value }}</span>
      <div class="stage-actions">
        <AppButton v-if="allowFullscreen && canFullscreen" variant="bare" @click="toggleFullscreen">{{ fullscreen ? '退出全屏' : '全屏' }}</AppButton>
        <AppButton v-if="owner && !screen.isSelf.value" variant="bare" :disabled="screen.stopRemoteBusy.value" @click="screen.stopRemote()">{{ screen.stopRemoteBusy.value ? '正在结束…' : '结束共享' }}</AppButton>
      </div>
    </header>
    <p v-if="interrupted" role="status">{{ status }}</p>
  </section>
</template>

<style scoped>
.screen-stage { position:relative; min-width:0; aspect-ratio:16/9; overflow:hidden; border:1px solid rgba(205,229,250,.2); border-radius:15px; background:#07101a; color:#f3f8fd; box-shadow:0 20px 44px -30px #000,inset 0 1px 0 rgba(255,255,255,.08); }
.screen-stage.fill { position:absolute; inset:0; width:auto; height:auto; margin:0; aspect-ratio:auto; border:0; border-radius:0; box-shadow:none; pointer-events:auto; }
video { display:block; width:100%; height:100%; object-fit:contain; background:#07101a; }
video.hidden { visibility:hidden; }
header { position:absolute; z-index:3; inset:0 0 auto; display:flex; align-items:center; justify-content:space-between; gap:10px; min-height:42px; padding:7px 10px; background:linear-gradient(rgba(4,11,18,.78),transparent); font-size:12px; }
header span { display:flex; align-items:center; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
header i { display:inline-block; flex:none; width:7px; height:7px; margin-right:7px; border-radius:50%; background:#8ae4d2; box-shadow:0 0 0 3px rgba(138,228,210,.14); }
header :deep(button) { flex:none; color:#fff; background:rgba(3,12,20,.62); }
.screen-stage.fill.player-fullscreen > header { padding-left:48px; }
.stage-actions { display:flex; flex:none; align-items:center; gap:5px; }
.screen-wait { position:absolute; z-index:1; inset:0; display:grid; place-content:center; justify-items:center; gap:8px; background:radial-gradient(circle at 50% 36%,rgba(81,132,181,.26),transparent 46%),linear-gradient(145deg,#142536,#07101a); }
.screen-muted { background:radial-gradient(circle at 50% 36%,rgba(81,132,181,.2),transparent 46%),rgba(7,16,26,.92); }
.screen-wait strong { font-size:14px; font-weight:600; }
.screen-wait small { color:rgba(231,242,252,.68); font-size:11px; }
.screen-pulse { width:12px; height:12px; border:2px solid rgba(150,197,255,.75); border-top-color:transparent; border-radius:50%; animation:spin 900ms linear infinite; }
.play-surface { position:absolute; inset:0; z-index:2; display:grid; place-items:center; color:#fff; background:rgba(3,10,17,.38); }
.play-surface span { padding:9px 14px; border-radius:999px; background:rgba(3,10,17,.78); box-shadow:0 8px 24px #0006; font-size:12px; }
.screen-stage > p { position:absolute; z-index:2; inset:auto 10px 10px; margin:0; padding:6px 9px; border-radius:8px; background:rgba(3,11,18,.8); color:#dbe8f4; font-size:11px; }
@keyframes spin { to { transform:rotate(1turn); } }
.screen-stage:fullscreen { width:100%;height:100dvh;aspect-ratio:auto;border:0;border-radius:0; }
.screen-stage:fullscreen video { height:100%; }
@media(pointer:coarse) { header :deep(button) { min-height:44px; } }
@media(prefers-reduced-motion:reduce) { .screen-pulse { animation:none; border-color:#96c5ff; } }
@media(max-width:767px) { .screen-stage { border-radius:12px; } }
</style>
