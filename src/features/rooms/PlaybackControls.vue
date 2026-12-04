<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { PopoverRoot, PopoverTrigger, PopoverContent } from 'reka-ui'
import AppSelect from '../../components/ui/AppSelect.vue'
import AppButton from '../../components/ui/AppButton.vue'
import { message } from '../media/api'
import { usePlaybackSync, type SyncProps } from './usePlaybackSync'

const speeds = [0.5,0.75,1,1.25,1.5,2].map(r => ({value:String(r),label:r+'×'}))
const props = defineProps<SyncProps & {
  capabilities: Record<string, boolean>; role: string; seq: number; sourceHost: string; archived:boolean
  control: (kind: string, payload?: object) => Promise<number | undefined>
}>()
const { state, actual, target, localRate, blocked, failure, action, atEnd, unlock } = usePlaybackSync(props)
const draft = ref<number>()
const pendingSeek = ref<{position:number; seq?:number}>()
const position = computed(() => draft.value ?? pendingSeek.value?.position ?? Math.round(target.value))
const progress = computed(() => (props.playback.duration_ms ? 100 * position.value / props.playback.duration_ms : 0) + '%')
const diagnostic = ref(false)
const error = ref('')
const bar = ref<HTMLElement>()
const volume = ref(1)
const theater = ref(false)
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
function fullscreen() {
  const viewer = bar.value?.closest<HTMLElement>('.viewer')
  if (!viewer) return
  if (document.fullscreenElement) { void document.exitFullscreen(); return }
  if (theater.value || !document.fullscreenEnabled) {
    theater.value = !theater.value
    viewer.classList.toggle('theater',theater.value)
  } else void viewer.requestFullscreen().catch(() => { theater.value=true; viewer.classList.add('theater') })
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
watch([volume,()=>props.media],() => { if (props.media) props.media.volume=volume.value },{immediate:true})
watch(() => allowed('seek'), canSeek => { if (!canSeek) {draft.value=undefined; pendingSeek.value=undefined} })
const nativeFullscreen = ref(false)
function trackFullscreen() { nativeFullscreen.value = document.fullscreenElement === bar.value?.closest('.viewer') }
onMounted(() => document.addEventListener('fullscreenchange',trackFullscreen))
onUnmounted(() => document.removeEventListener('fullscreenchange',trackFullscreen))
onUnmounted(() => bar.value?.closest('.viewer')?.classList.remove('theater'))
</script>
<template>
  <div ref="bar" tabindex="0" class="transport" aria-label="房间播放控制" @keydown="shortcut">
    <div class="picture-actions">
      <button type="button" class="picture-hit" aria-label="切换房间播放状态" :disabled="!allowed('play_pause')" @click="toggle"/>
      <AppButton v-if="blocked || failure" class="unlock" @click="unlock">{{ failure ? '重试本机播放' : '点击开始观看' }}</AppButton>
    </div>
    <div class="diagnosis">
      <AppButton variant="bare" :aria-expanded="diagnostic" aria-label="同步诊断" @click="diagnostic=!diagnostic">{{ status }} ⓘ</AppButton>
      <dl v-if="diagnostic">
        <dt>角色 / 连接</dt><dd>{{ role==='owner'?'房主':'成员' }} · {{ live?'已连接':'未连接' }}</dd>
        <dt>来源域名</dt><dd>{{ sourceHost || '等待片源' }}</dd>
        <dt>片源轮次 / 播放版本 / 房间序号</dt><dd>{{ playback.media_epoch }} / {{ playback.playback_version }} / {{ seq }}</dd>
        <dt>往返延迟</dt><dd>{{ clock.rtt>=0 ? Math.round(clock.rtt)+' ms' : '采样中' }}</dd>
        <dt>目标 / 本机进度</dt><dd>{{ (target/1000).toFixed(2) }} / {{ (actual/1000).toFixed(2) }} s</dd>
        <dt>本机减目标</dt><dd>{{ Math.round(actual-target) }} ms</dd>
        <dt>共同 / 本机倍速</dt><dd>{{ playback.rate }} / {{ localRate.toFixed(2) }}×</dd>
        <dt>最近纠偏</dt><dd>{{ action }}</dd>
      </dl>
    </div>
    <input class="scrubber" aria-label="房间进度" type="range" min="0" :max="playback.duration_ms" step="1" :value="position" :style="{'--played': progress}" :aria-valuetext="time(position)" :disabled="!allowed('seek')" :title="reason('seek')"
      @input="draft=Number(($event.target as HTMLInputElement).value)" @change="seek" @pointercancel="draft=undefined" @keydown.left.prevent="stepSeek(-5000)" @keydown.right.prevent="stepSeek(5000)" />
    <div class="tools">
      <div class="reading">
        <AppButton variant="bare" class="icon" :aria-label="running?'暂停':'播放'" :disabled="!allowed('play_pause')" :title="reason('play_pause') || (running?'暂停':'播放')" @click="toggle">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="running?'M6 4h4v16H6zm8 0h4v16h-4z':'M6 3.5 21 12 6 20.5z'" fill="currentColor"/></svg>
        </AppButton>
        <span class="time"><b>{{ time(position) }}</b> / {{ time(playback.duration_ms) }}</span>
      </div>
      <div class="options">
        <PopoverRoot><PopoverTrigger class="bare-control icon" aria-label="音量" title="音量">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3z" fill="currentColor"/><path :d="volume?'M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14':'m16 9 6 6m0-6-6 6'" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
        </PopoverTrigger><PopoverContent class="room-volume-menu" side="top" :side-offset="5" aria-label="本机音量">
          <label class="volume-field">音量 <input v-model.number="volume" aria-label="个人音量" type="range" min="0" max="1" step="0.05" /></label>
        </PopoverContent></PopoverRoot>
        <slot/>
        <AppSelect label="房间倍速" :value="String(playback.rate)" :disabled="!allowed('rate')" :title="reason('rate') || '播放倍速'" :options="speeds" @select="v=>submit('rate',{rate:Number(v)})"/>
        <AppButton variant="bare" class="icon" :aria-label="theater || nativeFullscreen?'退出全屏':'全屏'" :title="theater || nativeFullscreen?'退出全屏':'全屏'" @click="fullscreen">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="theater || nativeFullscreen?'M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5':'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
        </AppButton>
      </div>
    </div>
    <small v-if="role!=='owner' && (!capabilities.seek || !capabilities.play_pause || !capabilities.rate)">灰色的共同控件需房主授权。</small>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>
<style scoped>
.transport { color:var(--text); padding:6px 0 10px; border-bottom:1px solid var(--divider); }
.picture-actions { position:absolute; inset:0 0 auto; width:100%; aspect-ratio:16/9; display:grid; place-items:center; pointer-events:none; }
.picture-hit { position:absolute; inset:0; width:100%; pointer-events:auto; }
.picture-hit:disabled { pointer-events:none; }
:fullscreen .picture-actions,.theater .picture-actions { max-height:calc(100dvh - 95px); }
.unlock { z-index:1; pointer-events:auto; }
.diagnosis { position:absolute; z-index:2; top:8px; right:8px; text-align:end; }
.diagnosis button { background:var(--surface); border-radius:8px; min-height:30px; padding:4px 9px; font-size:12px; }
.diagnosis dl { background:var(--surface); border:1px solid var(--divider); border-radius:8px; padding:4px 9px; font-size:12px; }
.diagnosis dl { display:grid; grid-template-columns:auto 1fr; gap:2px 8px; margin:4px 0; text-align:start; }
dt { color:var(--text-muted); } dd { margin:0; text-align:end; overflow-wrap:anywhere; }
.scrubber { appearance:none; display:block; width:calc(100% - 10px); height:20px; margin:0 5px 3px; background:transparent; cursor:pointer; }
.scrubber::-webkit-slider-runnable-track { height:4px; border-radius:4px; background:linear-gradient(to right,var(--button-top),var(--button-base) var(--played),var(--divider) var(--played)); }
.scrubber::-moz-range-track { height:4px; border-radius:4px; background:var(--divider); }
.scrubber::-moz-range-progress { height:4px; border-radius:4px; background:var(--button-base); }
.scrubber::-webkit-slider-thumb { appearance:none; width:12px; height:12px; margin-top:-4px; border-radius:50%; background:var(--button-base); box-shadow:0 1px 3px #0004; }
.scrubber::-moz-range-thumb { width:12px; height:12px; border:0; border-radius:50%; background:var(--button-base); }
.scrubber:disabled { opacity:.65; cursor:default; }
.tools,.reading,.options { display:flex; align-items:center; }
.tools { flex-wrap:wrap; gap:4px; }.reading { gap:8px; }.options { margin-left:auto; gap:4px; }
.icon { display:grid; place-items:center; width:34px; min-height:34px; padding:0; }
.icon svg { width:17px; height:17px; }
.time { color:var(--text-muted); font:13px/1.4 Consolas,monospace; white-space:nowrap; }.time b { font-weight:500; color:var(--text); }
:global(.room-volume-menu) { z-index:20; padding:8px 12px; border:1px solid var(--divider); border-radius:10px; background:var(--surface); color:var(--text); box-shadow:0 8px 24px #0003; font-size:13px; }
.volume-field { display:flex; align-items:center; gap:8px; }.volume-field input { width:96px; }
.transport small { color:var(--text-muted); }
@media(max-width:620px){ .reading {gap:2px;} .time {font-size:11px;} .options {gap:2px;} }
@media(pointer:coarse){ .icon,.diagnosis button {min-height:44px;} .scrubber {height:26px;} }
</style>
