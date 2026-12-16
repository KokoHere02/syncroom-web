<script setup lang="ts">
import { usePreferences } from '../personal/preferences'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { annotationTimecode } from './annotationGeometry'
import type { Drawing, Mark } from './useRoomAnnotations'
import AppSelect from '../../components/ui/AppSelect.vue'
import AppButton from '../../components/ui/AppButton.vue'
import { message } from '../media/api'
import { usePlaybackSync, type SyncProps } from './usePlaybackSync'

const speeds = [0.5,0.75,1,1.25,1.5,2].map(r => ({value:String(r),label:r+'×'}))
const props = defineProps<SyncProps & {
  marks?: ReadonlyMap<string,Mark>
  menuHost?: HTMLElement
  picture?: HTMLElement
  capabilities: Record<string, boolean>; role: string; seq: number; sourceHost: string; archived:boolean
  control: (kind: string, payload?: object) => Promise<number | undefined>
}>()
const { state, actual, target, localRate, blocked, failure, action, atEnd, unlock } = usePlaybackSync(props)
const draft = ref<number>()
const pendingSeek = ref<{position:number; seq?:number}>()
const position = computed(() => draft.value ?? pendingSeek.value?.position ?? Math.round(target.value))
const progress = computed(() => (props.playback.duration_ms ? 100 * position.value / props.playback.duration_ms : 0) + '%')
const timelineDots = computed(() => {
  const dots = new Map<number, Drawing[]>()
  if (props.marks && props.playback.duration_ms > 0) {
    for (const {drawing} of props.marks.values()) {
      if (!drawing) continue
      const group = dots.get(drawing.at_ms) ?? []
      group.push(drawing)
      dots.set(drawing.at_ms, group)
    }
  }
  return [...dots].map(([time,drawings]) => ({time,drawings,percent:time*100/props.playback.duration_ms}))
})
const previewTime = ref<number>()
const preview = computed(() => timelineDots.value.find(dot=>dot.time===previewTime.value))
const shapeName:Record<Drawing['kind'],string> = {pen:'画笔',line:'直线',arrow:'箭头',rect:'矩形',text:'文字',pointer:'指针'}
watch(() => props.marks, () => {previewTime.value=undefined})
const diagnostic = ref(false)
const error = ref('')
const bar = ref<HTMLElement>()
const volumeControl = ref<HTMLElement>()
const volumePercent = ref(100)
const volumeOpen = ref(false)
const volumeHovered = ref(false)
const volumeFocused = ref(false)
const volumeExpanded = computed(() => !!props.media && (volumeOpen.value || volumeHovered.value || volumeFocused.value))
const volumeStyle = computed(() => ({ '--volume': volumePercent.value + '%' }))
const preferences = usePreferences()
const running = computed(() => props.playback.playing && !atEnd.value)
const status = computed(() => props.archived ? '已归档' : state.value)
const allowed = (key:string) => props.live && props.capabilities[key] && props.playback.duration_ms>0
const reason = (key:string) => !props.live ? '房间当前为只读' : !props.capabilities[key] ? '需要房主授予此权限' : undefined
const time = (ms:number) => {
  const seconds = Math.floor(Math.max(ms,0)/1000)
  const hours = Math.floor(seconds/3600)
  const minutes = String(Math.floor(seconds/60)%60).padStart(2,'0')
  return (hours ? hours + ':' : '') + minutes + ':' + String(seconds%60).padStart(2,'0')
}
async function submit(kind:string,payload?:object) {
  error.value = ''
  try { await props.control('playback.' + kind,payload) }
  catch(cause) { error.value = message(cause) }
}
function toggle() { if (allowed('play_pause')) void submit(running.value ? 'pause' : 'play') }
async function commitSeek(position:number) {
  if (!allowed('seek')) return
  pendingSeek.value = {position}
  const current = pendingSeek.value
  error.value = ''
  try {
    const seq = await props.control('playback.seek',{position_ms:position})
    if (pendingSeek.value !== current) return
    if (seq === undefined || props.seq >= seq) pendingSeek.value = undefined
    else current.seq = seq
  } catch (cause) {
    if (pendingSeek.value !== current) return
    pendingSeek.value = undefined
    error.value = message(cause)
  }
}
watch(() => props.seq, seq => {
  if (pendingSeek.value?.seq !== undefined && seq >= pendingSeek.value.seq) pendingSeek.value = undefined
})
function seek(event:Event) {
  const input = event.currentTarget
  if (input instanceof HTMLInputElement) void commitSeek(Number(input.value))
  draft.value = undefined
}
function stepSeek(step:number) {
  if (!allowed('seek')) return
  void commitSeek(Math.max(0,Math.min(props.playback.duration_ms,position.value+step)))
}
function shortcut(event:KeyboardEvent) {
  if (event.target !== bar.value) return
  if (event.code==='Space') {event.preventDefault();toggle()}
  if ((event.key==='ArrowRight' || event.key==='ArrowLeft') && allowed('seek')) {
    event.preventDefault()
    stepSeek(event.key==='ArrowRight'?5000:-5000)
  }
}
function readVolume(media: HTMLVideoElement) {
  volumePercent.value = media.muted ? 0 : Math.round(media.volume * 100)
}
function applyVolume(media: HTMLVideoElement, percent: number) {
  media.volume = percent / 100
  media.muted = percent === 0
  readVolume(media)
}
function changeVolume(event: Event) {
  const input = event.currentTarget
  if (!props.media || !(input instanceof HTMLInputElement)) return
  applyVolume(props.media, input.valueAsNumber)
  preferences.change({ volume_percent:volumePercent.value })
}
function onVolumeEnter(event: PointerEvent) {
  if (event.pointerType === 'mouse' && props.media) volumeHovered.value = true
}
function onVolumeLeave(event: PointerEvent) {
  if (event.pointerType === 'mouse') volumeHovered.value = false
}
function onVolumeFocusIn() {
  if (props.media) volumeFocused.value = true
}
function onVolumeFocusOut(event: FocusEvent) {
  const next = event.relatedTarget
  if (!(next instanceof Node) || !volumeControl.value?.contains(next)) volumeFocused.value = false
}
function collapseVolume(force = false) {
  volumeOpen.value = false
  if (!force) return
  volumeHovered.value = false
  volumeFocused.value = false
  if (volumeControl.value?.contains(document.activeElement) && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur()
  }
}
function toggleVolume() {
  if (volumeOpen.value) {
    collapseVolume(!volumeHovered.value)
    return
  }
  volumeOpen.value = true
}
function onVolumeKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !volumeExpanded.value) return
  event.preventDefault()
  event.stopPropagation()
  collapseVolume(true)
}
function onDocumentPointerDown(event: PointerEvent) {
  if (!volumeExpanded.value) return
  const target = event.target
  if (target instanceof Node && volumeControl.value?.contains(target)) return
  collapseVolume(true)
}
watch(() => props.media, (media, _, onCleanup) => {
  if (!media) return

  const syncVolume = () => readVolume(media)
  syncVolume()
  media.addEventListener('volumechange', syncVolume)
  onCleanup(() => media.removeEventListener('volumechange', syncVolume))
}, {immediate:true})
watch(() => allowed('seek'), canSeek => { if (!canSeek) {draft.value=undefined; pendingSeek.value=undefined} })
onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown))
onUnmounted(() => document.removeEventListener('pointerdown', onDocumentPointerDown))
</script>
<template>
  <div ref="bar" tabindex="0" class="transport" aria-label="房间播放控制" @keydown="shortcut">
    <Teleport v-if="picture" :to="picture">
    <div class="picture-actions">
      <button type="button" class="picture-hit" aria-label="切换房间播放状态" :disabled="!allowed('play_pause')" @click="toggle"/>
      <AppButton v-if="blocked || failure" data-hold-controls class="unlock" @click="unlock">{{ failure ? '重试本机播放' : '点击开始观看' }}</AppButton>
    </div>
    </Teleport>
    <div class="timeline" :style="{'--played':progress}">
      <div class="seek-rail" aria-hidden="true"><i/><b/></div>
    <input class="scrubber" aria-label="房间进度" type="range" min="0" :max="playback.duration_ms" step="1" :value="position" :aria-valuetext="time(position)" :disabled="!allowed('seek')" :title="reason('seek')"
      @input="draft=Number(($event.target as HTMLInputElement).value)" @change="seek" @pointercancel="draft=undefined" @keydown.left.prevent="stepSeek(-5000)" @keydown.right.prevent="stepSeek(5000)" />
      <div class="timeline-dots" @pointerleave="previewTime=undefined" @keydown.esc="previewTime=undefined">
        <template v-for="dot in timelineDots" :key="dot.time">
          <span v-for="(d,index) in dot.drawings.filter(d=>d.end_ms!==undefined)" :key="index" class="time-span" aria-hidden="true"
            :style="{left:dot.percent+'%',width:((d.end_ms!-dot.time)*100/playback.duration_ms)+'%',background:d.color}"/>
          <button type="button" class="time-dot" :style="{left:dot.percent+'%'}" :aria-label="'预览批注 '+annotationTimecode(dot.time)"
            @pointerenter="previewTime=dot.time" @focus="previewTime=dot.time" @blur="previewTime=undefined" @click="previewTime=dot.time; if(allowed('seek')) commitSeek(dot.time)">
            <i v-for="(d,index) in dot.drawings" :key="index" :style="{backgroundColor:d.color}"/>
          </button>
        </template>
        <div v-if="preview" class="time-preview" role="tooltip" data-hold-controls :style="{'--at':preview.percent+'%'}">
          <strong>{{ annotationTimecode(preview.time) }}</strong>
          <p v-for="(d,index) in preview.drawings" :key="index"><i :style="{background:d.color}"/>{{ d.text || shapeName[d.kind] }}</p>
        </div>
      </div>
    </div>
    <div class="tools">
      <div class="reading">
        <AppButton variant="bare" class="icon" :aria-label="running?'暂停':'播放'" :disabled="!allowed('play_pause')" :title="reason('play_pause') || (running?'暂停':'播放')" @click="toggle">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="running?'M6 4h4v16H6zm8 0h4v16h-4z':'M6 3.5 21 12 6 20.5z'" fill="currentColor"/></svg>
        </AppButton>
        <div ref="volumeControl" class="volume-control" :class="{ open: volumeExpanded }" role="group" aria-label="本页音量"
          @pointerenter="onVolumeEnter" @pointerleave="onVolumeLeave" @focusin="onVolumeFocusIn" @focusout="onVolumeFocusOut" @keydown="onVolumeKeydown">
          <AppButton variant="bare" class="volume-button" aria-label="音量" :title="'本页音量 '+volumePercent+'%'" :aria-expanded="volumeExpanded" :disabled="!media" @click="toggleVolume">
            <svg v-if="volumePercent" viewBox="0 0 20 20" aria-hidden="true"><path d="M3.2 7.6h2.9L9.4 4.8v10.4L6.1 12.4H3.2z"/><path d="M12.3 7.4a3.7 3.7 0 0 1 0 5.2M14.8 5a7 7 0 0 1 0 10"/></svg>
            <svg v-else viewBox="0 0 20 20" aria-hidden="true"><path d="M3.2 7.6h2.9L9.4 4.8v10.4L6.1 12.4H3.2z"/><path d="m12.6 8 4 4m0-4-4 4"/></svg>
          </AppButton>
          <div class="volume-slider">
            <input class="volume-range" :style="volumeStyle" :value="volumePercent" @input="changeVolume" aria-label="个人音量" :aria-valuetext="volumePercent+'%'" type="range" min="0" max="100" step="5" :disabled="!media" />
          </div>
        </div>
        <span class="time"><b>{{ time(position) }}</b> / {{ time(playback.duration_ms) }}</span>
    <div class="diagnosis">
      <AppButton variant="bare" :aria-expanded="diagnostic" :title="status+' · 同步诊断'" aria-label="同步诊断" @click="diagnostic=!diagnostic"><span class="sync-label">{{ status }} </span>ⓘ</AppButton>
      <dl v-if="diagnostic">
        <dt>角色 / 连接</dt><dd>{{ role==='owner'?'房主':'成员' }} · {{ live?'已连接':'未连接' }}</dd>
        <dt>片源</dt><dd>{{ sourceHost || '等待片源' }}</dd>
        <dt>片源轮次 / 播放版本 / 房间序号</dt><dd>{{ playback.media_epoch }} / {{ playback.playback_version }} / {{ seq }}</dd>
        <dt>往返延迟</dt><dd>{{ clock.rtt>=0 ? Math.round(clock.rtt)+' ms' : '采样中' }}</dd>
        <dt>目标 / 本机进度</dt><dd>{{ (target/1000).toFixed(2) }} / {{ (actual/1000).toFixed(2) }} s</dd>
        <dt>本机减目标</dt><dd>{{ Math.round(actual-target) }} ms</dd>
        <dt>共同 / 本机倍速</dt><dd>{{ playback.rate }} / {{ localRate.toFixed(2) }}×</dd>
        <dt>最近纠偏</dt><dd>{{ action }}</dd>
      </dl>
    </div>
      </div>
      <div class="options">
        <slot name="call"/>
        <slot/>
        <AppSelect compact dense :menu-host="menuHost" label="房间倍速" :value="String(playback.rate)" :disabled="!allowed('rate')" :title="reason('rate') || '播放倍速'" :options="speeds" @select="v=>submit('rate',{rate:Number(v)})"/>
        <slot name="fullscreen" />
      </div>
    </div>
    <small v-if="role!=='owner' && (!capabilities.seek || !capabilities.play_pause || !capabilities.rate)">灰色的共同控件需房主授权。</small>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>
<style scoped>
.transport { position:relative; color:var(--text); padding:2px 0 max(2px,env(safe-area-inset-bottom)); border-bottom:1px solid var(--divider); }
.picture-actions { position:absolute; inset:0; display:grid; place-items:center; pointer-events:none; }
.picture-hit { position:absolute; inset:0; width:100%; pointer-events:auto; }
.picture-hit:disabled { pointer-events:none; }

.unlock { z-index:1; pointer-events:auto; }
.diagnosis { position:relative;z-index:2;flex:none; }
.diagnosis button { background:var(--surface); border-radius:8px; min-height:30px; padding:4px 9px; font-size:12px; }
.diagnosis dl { position:absolute;bottom:100%;left:0;width:max-content;max-width:min(300px,78vw);background:var(--surface); border:1px solid var(--divider); border-radius:8px; padding:4px 9px; font-size:12px; }
.diagnosis dl { display:grid; grid-template-columns:auto 1fr; gap:2px 8px; margin:4px 0; text-align:start; }
dt { color:var(--text-muted); } dd { margin:0; text-align:end; overflow-wrap:anywhere; }
.timeline {position:relative;display:flow-root;}
.seek-rail {position:absolute;inset:0 11px 3px;margin-block:auto;height:3px;border-radius:8px;background:var(--divider);pointer-events:none;transition:height 180ms ease;}
.timeline:is(:hover,:focus-within) .seek-rail {height:6px;}
.seek-rail i {display:block;height:100%;width:var(--played);border-radius:inherit;background:linear-gradient(to right,var(--button-top),var(--button-base));}
.seek-rail b {position:absolute;left:var(--played);top:50%;width:9px;height:9px;transform:translate(-50%,-50%);border-radius:50%;background:var(--button-top);}
.timeline:not(:active) .seek-rail i {transition:width 140ms var(--ease);}
.timeline:not(:active) .seek-rail b {transition:left 140ms var(--ease);}
@media(prefers-reduced-motion:reduce){.timeline:not(:active) .seek-rail :is(i,b){transition:none;}}
.timeline-dots {position:absolute;inset:0 11px 3px;pointer-events:none;}
.time-dot {display:flex;align-items:center;justify-content:center;position:absolute;top:50%;transform:translate(-50%,-50%);pointer-events:auto;background:transparent;border:0;padding:2px;min-height:13px;}
.time-dot i,.time-preview i {display:inline-block;width:6px;height:6px;border-radius:50%;box-shadow:0 0 0 1px var(--surface);}
.time-dot i + i {margin-left:-3px;}
.time-span {position:absolute;pointer-events:none;top:calc(50% + 4px);height:2px;border-radius:2px;opacity:.85;}
.time-preview {--tip-width:min(196px,100%);position:absolute;z-index:4;bottom:100%;left:clamp(0px,calc(var(--at) - 75px),calc(100% - var(--tip-width)));width:var(--tip-width);padding:6px 9px;
  color-scheme:dark;color:var(--text);background:var(--glass-active);backdrop-filter:var(--glass-filter);box-shadow:var(--glass-shadow);border:1px solid var(--glass-edge);border-radius:9px;font-size:12px;}
.time-preview {max-height:150px;overflow:auto;pointer-events:auto;}
.time-preview p {display:flex;align-items:baseline;gap:5px;margin:2px 0;overflow-wrap:anywhere;}
.time-preview i {flex:none;}
.scrubber {position:relative;appearance:none;display:block;width:calc(100% - 10px);height:20px;margin:0 5px 3px;background:transparent;cursor:pointer;}
.scrubber::-webkit-slider-runnable-track {height:4px;background:transparent;}
.scrubber::-moz-range-track,.scrubber::-moz-range-progress {background:transparent;}
.scrubber::-webkit-slider-thumb {appearance:none;width:12px;height:12px;margin-top:-4px;background:transparent;}
.scrubber::-moz-range-thumb {width:12px;height:12px;border:0;background:transparent;}
.timeline:has(.scrubber:disabled) .seek-rail {opacity:.65;}
.scrubber:disabled { opacity:.65; cursor:default; }
.tools,.reading,.options { display:flex; align-items:center; }
.tools { flex-wrap:wrap; gap:4px; min-width:0; }.reading { gap:8px; min-width:0; flex-wrap:wrap; row-gap:2px; }.options { margin-left:auto; gap:4px; flex-wrap:wrap; justify-content:flex-end; min-width:0; }
.icon { display:grid; place-items:center; width:34px; min-height:34px; padding:0; }
.icon svg { width:17px; height:17px; }
.time { color:var(--text-muted); font:13px/1.4 Consolas,monospace; white-space:nowrap; }.time b { font-weight:500; color:var(--text); }
.volume-control { position:relative; isolation:isolate; display:inline-flex; align-items:center; flex:none; width:34px; height:34px; min-height:34px; border:1px solid transparent; border-radius:999px; color:var(--text); transition:width 260ms var(--ease),background-color 160ms,color 160ms; }
.volume-control.open { width:130px; }
.volume-button { display:grid; place-items:center; flex:none; width:34px; min-height:34px; padding:0; border-radius:50%; color:inherit; }
.volume-button svg { display:block; width:18px; height:18px; flex:none; fill:none; stroke:currentColor; stroke-width:1.65; stroke-linecap:round; stroke-linejoin:round; pointer-events:none; }
.volume-slider { display:flex; align-items:center; flex:none; width:0; height:100%; overflow:hidden; opacity:0; visibility:hidden; transition:width 260ms var(--ease),opacity 120ms ease,visibility 0s linear 260ms; }
.volume-control.open .volume-slider { width:96px; opacity:1; visibility:visible; transition:width 260ms var(--ease),opacity 180ms ease 50ms,visibility 0s; }
.volume-range { appearance:none; width:84px; height:22px; margin:0 6px; background:transparent; color:inherit; cursor:pointer; }
.volume-range:disabled { cursor:default; opacity:.55; }
.volume-range::-webkit-slider-runnable-track { height:3px; border-radius:999px; background:linear-gradient(to right,currentColor 0,currentColor var(--volume,100%),rgba(255,255,255,.28) var(--volume,100%),rgba(255,255,255,.28) 100%); }
.volume-range::-webkit-slider-thumb { appearance:none; width:12px; height:12px; margin-top:-4.5px; border:0; border-radius:50%; background:#fff; box-shadow:0 1px 4px rgba(0,0,0,.45); }
.volume-range::-moz-range-track { height:3px; border-radius:999px; background:rgba(255,255,255,.28); }
.volume-range::-moz-range-progress { height:3px; border-radius:999px; background:currentColor; }
.volume-range::-moz-range-thumb { width:12px; height:12px; border:0; border-radius:50%; background:#fff; box-shadow:0 1px 4px rgba(0,0,0,.45); }
.transport small { color:var(--text-muted); }
@media(max-width:620px){ .sync-label{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden;} .diagnosis button{padding-inline:5px;} .reading {gap:2px;} .time {font-size:11px;} .options {flex:1 1 100%; gap:2px;} }
@media(max-width:520px){
  .options > * {order:4;}
  .options::after {content:'';order:2;flex:0 0 100%;height:0;}
  .options > :slotted(.call-bar),.options > :slotted(.fullscreen-button) {order:1;}
}
@media(pointer:coarse){
  .icon,.diagnosis button {min-height:44px;}
  .volume-control {width:44px;height:44px;min-height:44px;}
  .volume-control.open {width:140px;}
  .volume-button {width:44px;min-height:44px;}
  .scrubber {height:26px;}
}
@media(max-width:360px){
  .volume-control.open {width:118px;}
  .volume-control.open .volume-slider {width:84px;}
  .volume-range {width:72px;}
}
@media(max-width:360px) and (pointer:coarse){
  .volume-control.open {width:128px;}
}
@media(prefers-reduced-motion:reduce){
  .volume-control,.volume-slider,.volume-control.open .volume-slider {transition:none;}
}
@container room-viewer (max-width:760px){
  .tools { align-items:flex-start; align-content:flex-start; min-height:74px; }
  .reading { flex-wrap:nowrap; }
  .options { flex:1 1 100%; margin-left:0; }
}
@container room-viewer (max-width:480px){
  .reading { flex-wrap:wrap; }
}
@media(hover:hover){
  @container room-viewer (max-width:345px){
    .tools { min-height:150px; }
  }
}
</style>
