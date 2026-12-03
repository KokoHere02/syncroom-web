<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import AppButton from '../../components/ui/AppButton.vue'
import { message } from '../media/api'
import { usePlaybackSync, type SyncProps } from './usePlaybackSync'

const speeds = [0.5,0.75,1,1.25,1.5,2].map(r => ({value:String(r),label:r+'×'}))
const props = defineProps<SyncProps & {
  capabilities: Record<string, boolean>; role: string; seq: number; sourceHost: string; archived:boolean
  control: (kind: string, payload?: object) => Promise<void>
}>()
const { state, actual, target, localRate, blocked, failure, action, atEnd, unlock } = usePlaybackSync(props)
const draft = ref<number>()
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
  return Math.floor(seconds/60) + '分' + String(seconds%60).padStart(2,'0') + '秒'
}
async function submit(kind:string,payload?:object) {
  error.value = ''
  try { await props.control('playback.' + kind,payload) }
  catch(cause) { error.value = message(cause) }
}
function toggle() { if (allowed('play_pause')) void submit(running.value ? 'pause' : 'play') }
function seek(event:Event) {
  const input = event.currentTarget
  if (input instanceof HTMLInputElement && allowed('seek')) void submit('seek',{position_ms:Number(input.value)})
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
  const position = Math.round(Math.max(0,Math.min(props.playback.duration_ms,(draft.value ?? target.value)+step)))
  void submit('seek',{position_ms:position})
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
watch(() => props.live,() => {draft.value=undefined})
onUnmounted(() => bar.value?.closest('.viewer')?.classList.remove('theater'))
</script>
<template>
  <div ref="bar" tabindex="0" class="transport" aria-label="房间播放控制" @keydown="shortcut">
    <div class="picture-actions">
      <AppButton variant="plain" class="picture-hit" aria-label="切换房间播放状态" :disabled="!allowed('play_pause')" @click="toggle"/>
      <AppButton v-if="blocked || failure" class="unlock" @click="unlock">{{ failure ? '重试本机播放' : '点击开始观看' }}</AppButton>
    </div>
    <div class="diagnosis">
      <AppButton variant="plain" :aria-expanded="diagnostic" aria-label="同步诊断" @click="diagnostic=!diagnostic">{{ status }} ⓘ</AppButton>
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
    <input class="scrubber" aria-label="房间进度" type="range" min="0" :max="playback.duration_ms" step="1" :value="draft ?? Math.round(target)" :disabled="!allowed('seek')" :title="reason('seek')"
      @input="draft=Number(($event.target as HTMLInputElement).value)" @change="seek" @pointercancel="draft=undefined" @keydown.left.prevent="stepSeek(-5000)" @keydown.right.prevent="stepSeek(5000)" />
    <div class="tools">
      <AppButton variant="plain" :disabled="!allowed('play_pause')" :title="reason('play_pause')" @click="toggle">{{ running?'暂停':'播放' }}</AppButton>
      <span>{{ time(draft ?? target) }} / {{ time(playback.duration_ms) }}</span>
      <span>倍速 <AppSelect label="房间倍速" :value="String(playback.rate)" :disabled="!allowed('rate')" :title="reason('rate')" :options="speeds" @select="v=>submit('rate',{rate:Number(v)})"/></span>
      <label>音量 <input v-model.number="volume" aria-label="个人音量" type="range" min="0" max="1" step="0.05" /></label>
      <AppButton variant="plain" @click="fullscreen">{{ theater?'退出全屏':'全屏' }}</AppButton>
    </div>
    <small v-if="role!=='owner' && (!capabilities.seek || !capabilities.play_pause || !capabilities.rate)">灰色的共同控件需房主授权。</small>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>
<style scoped>
.transport { color:var(--text); background:var(--surface); padding:5px 12px 8px; border-radius:0 0 14px 14px; }
.picture-actions { position:absolute; inset:0 0 auto; width:100%; aspect-ratio:16/9; display:grid; place-items:center; pointer-events:none; }
.picture-hit { position:absolute; inset:0; width:100%; pointer-events:auto; }
.picture-hit:disabled { pointer-events:none; }
:fullscreen .picture-actions,.theater .picture-actions { max-height:calc(100dvh - 95px); }
.unlock { z-index:1; pointer-events:auto; }
.diagnosis { position:absolute; z-index:2; top:8px; right:8px; text-align:end; }
.diagnosis button,.diagnosis dl { background:var(--surface); border:1px solid var(--divider); border-radius:8px; padding:4px 9px; font-size:12px; }
.diagnosis dl { display:grid; grid-template-columns:auto 1fr; gap:2px 8px; margin:4px 0; text-align:start; }
dt { color:var(--text-muted); } dd { margin:0; text-align:end; overflow-wrap:anywhere; }
.scrubber { width:100%; margin:0; accent-color:var(--link); }
.tools { display:flex; align-items:center; flex-wrap:wrap; gap:4px 12px; font-size:13px; font-variant-numeric:tabular-nums; }
.tools button { font-weight:650; color:var(--link); }.tools button:disabled { color:var(--text-muted); opacity:.7; }
.tools select { font:inherit; background:var(--input-bg); color:inherit; border:1px solid var(--divider); border-radius:6px; }
.tools input { width:54px; vertical-align:middle; }.tools span,.transport small { color:var(--text-muted); }
@media(pointer:coarse){ .tools button,.tools select,.diagnosis button { min-height:44px; } .scrubber { height:26px; } }
</style>
