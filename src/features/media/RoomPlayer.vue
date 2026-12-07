<script setup lang="ts">
import Artplayer from 'artplayer'
import { usePreferences } from '../personal/preferences'
import { useStudyPlayback } from '../personal/useStudyPlayback'
import { computed, onMounted, onUnmounted, ref, shallowRef, watch, watchEffect } from 'vue'
import NoteEditor from '../notes/NoteEditor.vue'
import type { Anchor } from '../notes/api'
import { captureFrame } from '../notes/frame'
import AmbientBackdrop from './AmbientBackdrop.vue'
import RoomFullscreenButton from '../rooms/RoomFullscreenButton.vue'
import PlaybackControls from '../rooms/PlaybackControls.vue'
import type { Mark } from '../rooms/useRoomAnnotations'
import type { Snapshot } from '../rooms/api'
import AppButton from '../../components/ui/AppButton.vue'
import { mediaPost, MediaError, message, record, signedUrl, type Video } from './api'

// Renewal and retry are owned here so the player cannot reconnect with an expired URL.
Artplayer.RECONNECT_TIME_MAX = 0

const props = defineProps<{ studySource?: 'review'; peerUrl?: string; video: Pick<Video,'title'|'version_id'>; review?: boolean; roomId?: string; personalRoom?: string; noteActor?:string; captureNote?: () => {anchor:Anchor;title:string} | undefined; initialMs?: number; marks?: ReadonlyMap<string,Mark>
  sync?: { room: Snapshot; live: boolean; clock: {offset:number;rtt:number}; control:(kind:string,payload?:object)=>Promise<number | undefined> } }>()
defineEmits<{ close: []; notesChanged: [] }>()
const stage = ref<HTMLDivElement>()
const host = ref<HTMLDivElement>()
const clean = ref(false)
const theater = ref(false)
const viewer = ref<HTMLElement>()
const controls = ref<HTMLElement>()
const nativeFull = ref(false)
const full = computed(() => theater.value || nativeFull.value)
const immersive = computed(() => full.value && !!props.sync)
const idle = ref(false)
const holding = ref(false)
const ratio = ref(16 / 9)
const controlsHeight = ref(0)
let timeout: number | undefined
function activity() {
  idle.value = false
  window.clearTimeout(timeout)
  if (!immersive.value || clean.value) return
  timeout = window.setTimeout(() => {
    const interaction = viewer.value?.querySelector('[data-hold-controls], [role="dialog"], [aria-haspopup][aria-expanded="true"], .diagnosis [aria-expanded="true"], :focus-visible')
    if (holding.value || interaction) activity()
    else idle.value = true
  }, 3000)
}
function fullscreenChanged() { nativeFull.value = !!viewer.value && document.fullscreenElement === viewer.value }
async function returnToRoom() {
  if (nativeFull.value) await document.exitFullscreen()
  theater.value = false
}
function releasePointer() { if (holding.value) { holding.value = false; activity() } }
const quickOpen = ref(false)
const quickTrigger = ref<InstanceType<typeof AppButton>>()
function closeQuick() {
  quickOpen.value = false
  quickTrigger.value?.$el.focus()
}
watch(full, visible => { if (!visible) quickOpen.value = false })
function keyActivity(e:KeyboardEvent) {
  if (immersive.value) activity()
  if (!full.value || !props.noteActor || e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return
  if (e.key.toLowerCase() !== 'n' || e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable=true],[role=dialog],[role=listbox]') || viewer.value?.querySelector('[role=dialog]')) return
  e.preventDefault()
  quickOpen.value = true
  clean.value = false
}
watch([immersive,clean], activity)
watchEffect(cleanup => {
  if (!controls.value || !immersive.value) return
  const observer = new ResizeObserver(entries => { controlsHeight.value = entries[0].target.getBoundingClientRect().height })
  observer.observe(controls.value)
  cleanup(() => observer.disconnect())
})
const error = ref('')
const element = shallowRef<HTMLVideoElement>()
const preferences = usePreferences()
const studyFeedback = useStudyPlayback(element,() => props.review ? undefined : ({
  version_id: props.video.version_id, room_id: props.roomId || props.personalRoom || '',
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
const busy = ref(false)
const lifetime = new AbortController()
let player: Artplayer | undefined
let renewal: number | undefined
let expires = 0
let position = (props.initialMs ?? 0) / 1000
let resumePlaying = false

async function load() {
  if (busy.value || !host.value) return
  busy.value = true
  error.value = ''
  clearTimeout(renewal)
  if (player) {
    position = player.currentTime
    resumePlaying = player.playing
    element.value = undefined
    player.destroy()
    player = undefined
  }
  try {
    let url = props.peerUrl
    if (!url) {
      const context = props.roomId ? '?room_id=' + encodeURIComponent(props.roomId) : props.review ? '?review=1' : ''
      const path = props.video.version_id + '/playback-url'
      let data: unknown
      try { data = await mediaPost(path + context, {}, lifetime.signal) }
      catch (cause) {
        if (!props.personalRoom || !(cause instanceof MediaError) || ![403,404,409].includes(cause.status)) throw cause
        data = await mediaPost(path + '?personal=1&room_id=' + encodeURIComponent(props.personalRoom), {}, lifetime.signal)
      }
      url = signedUrl(data)
      if (!record(data) || typeof data.expires_at_ms !== 'number') throw new Error('无法读取播放授权')
      lifetime.signal.throwIfAborted()
      expires = data.expires_at_ms
    }
    sourceHost.value = props.peerUrl ? 'P2P' : new URL(url,location.href).hostname
    const art = new Artplayer({ container: host.value, url, type: 'mp4', lang: 'zh-cn', fullscreen: !props.roomId, playbackRate: !props.sync, hotkey: !props.sync, mutex: !props.sync && !props.personalRoom,
      volume: preferences.settings.volume_percent/100,
      moreVideoAttr: { preload: 'metadata', playsInline: true }, })
    player = art
    if (props.roomId) {
      art.video.style.objectFit = 'contain'
      art.video.style.objectPosition = 'center'
    }
    element.value = art.video
    const updateRatio = () => {
      if (art.video.videoHeight) ratio.value = art.video.videoWidth / art.video.videoHeight
    }
    art.on('video:loadedmetadata',updateRatio)
    art.on('video:resize',updateRatio)
    if (props.sync) {
      art.template.$bottom.style.display = 'none'
      art.template.$state.style.display = 'none'
    }
    art.on('video:loadedmetadata', () => {
      if (player !== art || props.sync) return
      art.currentTime = Math.min(position, art.duration)
      if (resumePlaying) void art.play().catch(() => { error.value = '请点击播放器继续播放' })
    })
    art.on('video:error', () => {
      if (player !== art) return
      if (!props.peerUrl && Date.now() >= expires) { void load(); return }
      const code = art.video.error?.code
      error.value = code === 3 || code === 4 ? '浏览器无法解码这段视频，请尝试支持 H.264 的浏览器' : '视频加载失败，请检查网络后重试'
    })
    if (!props.peerUrl) renewal = window.setTimeout(() => { void load() }, Math.max(1000, expires - Date.now() - 10000))
  } catch (cause) {
    if (!lifetime.signal.aborted) error.value = props.personalRoom && cause instanceof MediaError && [403,404,409].includes(cause.status) ? '当前无法播放此版本，仍可查看和编辑笔记。' : message(cause)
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
defineExpose({readPosition,locateLocal,snapshotFrame})
onMounted(load)
onMounted(() => {
  document.addEventListener('fullscreenchange',fullscreenChanged)
  window.addEventListener('pointerup',releasePointer,true)
  window.addEventListener('pointercancel',releasePointer,true)
  window.addEventListener('keydown',keyActivity,true)
})
onUnmounted(() => {
  window.clearTimeout(timeout)
  document.removeEventListener('fullscreenchange',fullscreenChanged)
  window.removeEventListener('pointerup',releasePointer,true)
  window.removeEventListener('pointercancel',releasePointer,true)
  window.removeEventListener('keydown',keyActivity,true)
})
onUnmounted(() => { lifetime.abort(); clearTimeout(renewal); player?.destroy(); player = undefined })
</script>
<template>
  <section ref="viewer" class="viewer" :class="{ embedded: roomId, clean, theater, immersive, idle, playing:sync?.room.playback?.playing }"
    :style="{'--media-ratio':ratio,'--controls-height':controlsHeight+'px'}" aria-label="视频播放"
    @pointermove="e=>{if(e.pointerType==='mouse') activity()}" @pointerdown.capture="e=>{if(immersive && !idle){holding=true;activity()}}" @focusin="activity">
    <header v-if="!roomId"><h2>{{ video.title }}</h2><AppButton variant="plain" @click="$emit('close')">关闭播放器</AppButton></header>
    <div v-if="roomId" class="ambient-wash"><AmbientBackdrop :media="element"/></div>
    <p v-if="studyFeedback" role="status">{{ studyFeedback }}</p>
    <p v-if="preferences.status.startsWith('仅本次')" role="status">{{ preferences.status }} <AppButton variant="plain" @click="preferences.retry">重试保存</AppButton></p>
    <div class="player-picture">
      <div ref="stage" class="media-stage">
      <div ref="host" class="screen" :inert="!!sync"></div>
      <slot name="annotations" :media="element" :host="host" />
      </div>
      <div v-if="roomId" class="stage-title">
        <AppButton v-if="full" variant="bare" aria-label="返回房间" title="返回房间" @click="returnToRoom">‹</AppButton>
        <strong>{{ video.title }}</strong>
      </div>
      <Transition name="quick-note"><div v-show="full && quickOpen" v-if="roomId && noteActor && captureNote" class="quick-glass" :data-hold-controls="quickOpen ? '' : undefined" @keydown.esc.stop.prevent="closeQuick">
        <NoteEditor quick :active="full && quickOpen" :actor="noteActor" :context="'quick/'+roomId" :capture="captureNote" @saved="$emit('notesChanged')" />
        <AppButton variant="bare" aria-label="关闭随手记" @click="closeQuick">×</AppButton>
      </div></Transition>
      <button v-if="idle" type="button" class="wake-surface" aria-label="显示播放控件" @click="activity"/>
      <AppButton v-if="clean" class="restore-controls" variant="plain" @click="clean=false">显示控件</AppButton>
    </div>
    <div v-if="sync?.room.playback" ref="controls" class="bottom-controls">
    <PlaybackControls :menu-host="viewer" :media="element" :picture="stage" :marks="marks" @hide-controls="clean=true" :playback="sync.room.playback" :live="sync.live" :clock="sync.clock"
      :capabilities="sync.room.self.capabilities" :role="sync.room.self.role" :archived="sync.room.status === 'ended'" :seq="sync.room.last_seq" :source-host="sourceHost" :control="sync.control">
      <slot name="picker" :menu-host="viewer" />
      <template #fullscreen><AppButton v-if="full && noteActor" ref="quickTrigger" variant="bare" aria-keyshortcuts="N" :aria-expanded="quickOpen" @click="quickOpen ? closeQuick() : quickOpen=true">随手记 N</AppButton><RoomFullscreenButton v-model:theater="theater" :host="host" /></template>
    </PlaybackControls>
    </div>
    <AppButton v-if="roomId && !sync && full && noteActor" ref="quickTrigger" variant="plain" @click="quickOpen ? closeQuick() : quickOpen=true">随手记 N</AppButton>
    <RoomFullscreenButton v-if="roomId && !sync" v-model:theater="theater" :host="host" />
    <p v-if="sync?.room.playback?.duration_ms === 0" role="status">正在核对片源时长…</p>
    <p v-if="busy" role="status">正在获取播放授权…</p>
    <p v-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="load">重试播放</AppButton></p>
  </section>
</template>
<style scoped>
.viewer { margin: 24px 0; }
.viewer.embedded {margin:0;position:relative;background:var(--canvas);color-scheme:dark;}
.ambient-wash {position:absolute;inset:0;overflow:clip;pointer-events:none;}
.viewer.theater,.viewer:fullscreen { position:fixed; inset:0; height:100dvh; z-index:10; background:var(--page-bg); display:flex;flex-direction:column;overflow:hidden;overscroll-behavior:contain; }
.player-picture {position:relative;isolation:isolate;min-height:0;}
.embedded .player-picture {aspect-ratio:16/9;container-type:size;overflow:clip;color-scheme:dark;--drawer-space:min(356px,70cqw);}
.media-stage {position:relative;}
.embedded .media-stage {position:absolute;inset:0;margin-inline:auto;width:100%;container-type:size;transform:translateX(0);
  transition:width 380ms var(--panel-ease),transform 380ms var(--panel-ease);}
@media (max-width:720px) {
  .viewer.embedded:not(.immersive) .player-picture:has(.mark-list.is-open) {min-height:min(480px,70dvh);}
}
.viewer:not(.clean) .player-picture:has(.mark-list.is-open) .media-stage {width:calc(100% - var(--drawer-space));transform:translateX(calc(-.5 * var(--drawer-space)));}
.stage-title {position:absolute;z-index:3;top:8px;left:10px;display:flex;align-items:center;gap:7px;max-width:calc(100% - 155px);color:var(--text);font-size:13px;text-shadow:0 1px 4px #080a0f;pointer-events:none;}
.stage-title strong {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.stage-title button {pointer-events:auto;font-size:24px;line-height:1;padding-inline:7px;}
.viewer.playing .stage-title,.viewer.playing :deep(.workspace-head){opacity:.45;}
.viewer.playing .stage-title:is(:hover,:focus-within),.viewer.playing :deep(.workspace-head:is(:hover,:focus-within)){opacity:1;}
.viewer :is(.stage-title),.viewer :deep(.workspace-head){transition:opacity 360ms var(--panel-ease),visibility 360ms;}
.viewer:is(.idle,.clean) .stage-title {opacity:0;visibility:hidden;}
@media(prefers-reduced-motion:reduce){.embedded .media-stage,.viewer .stage-title {transition:none;}}
.viewer:is(:fullscreen,.theater) .player-picture {flex:1 1 0;aspect-ratio:auto;}
.viewer:is(:fullscreen,.theater) .screen {aspect-ratio:auto;border-radius:0;}
.viewer:is(:fullscreen,.theater) > :not(.player-picture) {flex:none;}
.viewer:is(:fullscreen,.theater) {color-scheme:dark;color:var(--text);background:var(--input-bg);}
.viewer:is(:fullscreen,.theater) .player-picture {container-type:size;overflow:hidden;}
.viewer.embedded .screen {
  aspect-ratio:auto;border-radius:0;position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);border:0;
  width:min(100%,calc(100cqh * var(--media-ratio)));height:min(100%,calc(100cqw / var(--media-ratio)));
}
.viewer {
  --canvas:#080a0f;--glass:rgba(13,16,23,.38);--glass-active:rgba(18,22,32,.58);--glass-edge:rgba(255,255,255,.09);
  --glass-filter:blur(24px) saturate(160%);--glass-shadow:0 16px 40px -10px rgba(0,0,0,.6),inset 0 1px 0 0 rgba(255,255,255,.14);
  --panel-ease:cubic-bezier(.16,1,.3,1);
}
.embedded .bottom-controls {color-scheme:dark;background:var(--glass);backdrop-filter:var(--glass-filter);border:1px solid var(--glass-edge);box-shadow:var(--glass-shadow);}
.embedded .bottom-controls:is(:hover,:focus-within){background:var(--glass-active);}
.embedded .player-picture::after {content:'';position:absolute;inset:auto 0 0;height:min(22%,120px);pointer-events:none;background:linear-gradient(to top,rgba(6,8,12,.72) 0%,rgba(6,8,12,.25) 55%,transparent 100%);}
.embedded .media-stage {z-index:0;}


.immersive {--drawer-bottom:var(--controls-height);}
.immersive .bottom-controls {
  position:absolute;z-index:3;inset:auto 0 0;padding:6px max(12px,env(safe-area-inset-right)) max(3px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));
  transform-origin:bottom center;
}

.immersive :deep(.annotation-tools) {bottom:calc(var(--controls-height) + 4px);}

.immersive.idle :deep(.annotation-tools),.immersive.idle :deep(.workspace-head) {opacity:0;visibility:hidden;pointer-events:none;}
.immersive :deep(.transport) {border:0;padding-bottom:0;}
.embedded :deep(.diagnosis button),.embedded :deep(.diagnosis dl),.embedded :deep(.permission-note) {
  background:var(--glass);backdrop-filter:var(--glass-filter);border:1px solid var(--glass-edge);box-shadow:var(--glass-shadow);
}


.immersive :deep(.permission-note) {top:46px;}
.immersive :deep(.annotation-notice) {bottom:calc(var(--controls-height) + 84px);}
.immersive .bottom-controls,.immersive :deep(.diagnosis),.immersive :deep(.permission-note) {transition:opacity 360ms var(--panel-ease),scale 360ms var(--panel-ease),visibility 360ms;}
.immersive.idle {cursor:none;}
.immersive.idle .bottom-controls,.immersive.idle :deep(.diagnosis),.immersive.idle :deep(.permission-note) {opacity:0;scale:.98;visibility:hidden;pointer-events:none;}
.viewer.clean .bottom-controls {visibility:hidden;pointer-events:none;position:absolute;bottom:0;}
.wake-surface {position:absolute;inset:0;z-index:6;width:100%;height:100%;background:transparent;border:0;cursor:none;}
@media(max-width:620px){
  .immersive .bottom-controls {padding-inline:6px;}
}
@media(prefers-reduced-motion:reduce){
  .immersive .bottom-controls,.immersive :deep(.diagnosis),.immersive :deep(.permission-note) {transition:none;}
  .immersive.idle .bottom-controls {scale:1;}
}
.viewer :deep(.review-menu) {
  z-index:30;color-scheme:dark;color:var(--text);background:linear-gradient(145deg,rgba(46,55,68,.88),rgba(17,23,34,.90));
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
</style>
