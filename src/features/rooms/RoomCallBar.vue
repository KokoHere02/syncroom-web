<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppPopover from '../../components/ui/AppPopover.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import { message } from '../media/api'
import RoomCallStatus from './RoomCallStatus.vue'
import type { Ack, Snapshot } from './api'
import { useRoomCallStatus } from './useRoomCallStatus'
import type { useRoomScreen } from './useRoomScreen'
import type { useRoomVideo } from './useRoomVideo'
import type { useRoomVoice } from './useRoomVoice'

const props = defineProps<{
  voice:ReturnType<typeof useRoomVoice>
  video:ReturnType<typeof useRoomVideo>
  screen:ReturnType<typeof useRoomScreen>
  room:Snapshot
  actor:string
  live:boolean
  send:(type:string,payload:object)=>Promise<Ack>
  menuHost?:HTMLElement
  showStatus?:boolean
}>()
const {
  phase, notice:voiceNotice, takeover, canSpeak, microphoneOn, capturing, switching,
  blockedAudio, supportsOutput, permissionDelayed, input, output, inputs, outputs,
} = props.voice
const {
  state:videoState, notice:videoNotice, cameraOn, cameraAllowed, switching:videoSwitching,
  input:cameraInput, inputs:cameraInputs, inputLabel:cameraInputLabel,
} = props.video
const {
  state:screenState, notice:screenNotice, supported:screenSupported, screenAllowed,
  lease:screenLease, share, isSelf:screenIsSelf, sharerName, canStart:canStartScreen,
  start:startScreen, stop:stopScreen, stopRemote:stopRemoteScreen, stopFailed:screenStopFailed,
  stopRemoteBusy:screenStopRemoteBusy, canStopLease:screenCanStopLease,
} = props.screen
const settingsOpen = ref(false)
const narrow = ref(false)
const requestBusy = ref('')
let mediaQuery:MediaQueryList | undefined
const owner = computed(() => props.room.self.role === 'owner')
const { joined, blockReason } = useRoomCallStatus(props)

const pending = computed(() => {
  const items = props.room.capability_requests?.filter(request =>
    request.user_id === props.actor && request.state === 'pending') ?? []
  return new Map(items.map(request => [request.capability,request]))
})
const rejected = computed(() => new Set(
  (props.room.capability_requests ?? [])
    .filter(request => request.user_id === props.actor && request.state === 'rejected')
    .map(request => request.capability),
))
const shareByOther = computed(() => !!share.value && !screenIsSelf.value)
const cameraPending = computed(() => pending.value.has('publish_video'))
const screenPending = computed(() => pending.value.has('publish_screen'))
const audioPending = computed(() => pending.value.has('publish_audio'))
const joinLabel = computed(() => !props.room.voice?.enabled ? '语音未启用' : takeover.value ? '切换到本机' : '加入通话')
const screenActive = computed(() => screenState.value === 'live' || !!share.value)
const micLoading = computed(() => capturing.value || switching.value)
const cameraLoading = computed(() => videoState.value === 'requesting' || videoState.value === 'starting'
  || videoState.value === 'stopping' || videoSwitching.value)
const screenLoading = computed(() => screenState.value === 'requesting' || screenState.value === 'starting'
  || screenState.value === 'stopping' || screenStopRemoteBusy.value)
const cameraSyncing = computed(() => cameraAllowed.value && joined.value && !props.video.permissionReady.value
  && (videoState.value === 'off' || videoState.value === 'error'))
const cameraLabel = computed(() => {
  if (!props.room.voice?.enabled) return '摄像头未启用'
  if (!props.video.supported) return '摄像头不可用'
  if (cameraPending.value) return joined.value ? '撤回摄像头申请' : '待房主授权'
  if (!cameraAllowed.value) return joined.value ? '申请摄像头' : '加入后申请摄像头'
  if (cameraSyncing.value) return '摄像头权限同步中'
  if (videoSwitching.value) return '正在切换摄像头'
  if (videoState.value === 'requesting') return '正在打开摄像头'
  if (videoState.value === 'starting') return '取消启动摄像头'
  if (videoState.value === 'live') return '关闭摄像头'
  if (videoState.value === 'stopping') return '正在关闭摄像头'
  if (videoState.value === 'error') return '重试摄像头'
  return '开启摄像头'
})
const screenLabel = computed(() => {
  if (!props.room.voice?.enabled) return '共享未启用'
  if (screenStopRemoteBusy.value) return '正在结束共享'
  if (screenStopFailed.value) return '重试停止共享'
  if (shareByOther.value && !screenPending.value) return owner.value ? '结束共享' : sharerName.value+'正在共享'
  if (share.value && screenIsSelf.value) return '停止共享'
  if (!screenSupported) return '共享不可用'
  if (screenLease.value && !share.value) {
    if (screenLease.value.state === 'stopping') return '正在结束共享'
    if (screenCanStopLease.value) return '停止共享'
    return screenLease.value.sharer_id === props.actor ? '正在确认共享状态' : sharerName.value+'正在共享'
  }
  if (screenState.value === 'requesting') return '正在选择屏幕'
  if (screenState.value === 'starting') return '取消启动共享'
  if (screenState.value === 'live') return '停止共享'
  if (screenState.value === 'stopping') return '正在停止共享'
  if (screenPending.value) return joined.value ? '撤回共享申请' : '待房主授权'
  if (!screenAllowed.value) return joined.value ? '申请共享' : '加入后申请共享'
  if (screenState.value === 'error') return '重试共享'
  return '共享屏幕'
})
const cameraDisabled = computed(() => requestBusy.value !== '' || !props.live || !props.room.voice?.enabled
  || props.room.voice?.closing || !props.room.voice?.can_join
  || videoState.value === 'requesting' || videoState.value === 'stopping'
  || videoSwitching.value
  || !props.video.supported || (!joined.value && !cameraAllowed.value)
  || cameraSyncing.value)
const screenDisabled = computed(() => requestBusy.value !== '' || !props.live || !props.room.voice?.enabled
  || props.room.voice?.closing || !props.room.voice?.can_join
  || !screenSupported || screenStopRemoteBusy.value
  || shareByOther.value && !screenPending.value && !owner.value || screenState.value === 'requesting'
  || screenState.value === 'stopping' || (screenLease.value && !share.value && !screenStopFailed.value && !screenCanStopLease.value)
  || (!joined.value && !screenAllowed.value && !screenStopFailed.value && !screenCanStopLease.value))
const micLabel = computed(() => {
  if (capturing.value) return '取消开麦'
  if (microphoneOn.value) return '关闭麦克风'
  if (canSpeak.value) return '开启麦克风'
  if (audioPending.value) return '撤回发言申请'
  if (!props.room.self.grants.publish_audio && props.room.self.role !== 'owner') return '申请发言'
  return permissionDelayed.value ? '重新核对发言权' : '正在同步麦克风'
})
const micDisabled = computed(() => !joined.value || switching.value
  || requestBusy.value !== '')

function updateNarrow(event:MediaQueryListEvent | MediaQueryList) {
  narrow.value = event.matches
}

async function mediaRequest(capability:'publish_audio'|'publish_video'|'publish_screen', target:'voice'|'video'|'screen') {
  if (requestBusy.value) return
  const current = pending.value.get(capability)
  if (!joined.value) {
    voiceNotice.value = '请先加入通话，再向房主申请媒体权限。'
    return
  }
  if (target === 'voice') voiceNotice.value = current ? '正在撤回发言申请。' : '发言申请已提交，等待房主处理。'
  if (target === 'video') videoNotice.value = current ? '正在撤回摄像头申请。' : '摄像头申请已提交。'
  if (target === 'screen') screenNotice.value = current ? '正在撤回共享申请。' : '屏幕共享申请已提交。'
  requestBusy.value = capability
  try {
    await props.send(current ? 'capability.request.cancel' : 'capability.request.create', current
      ? {request_id:current.id}
      : {capability})
  } catch (cause) {
    if (target === 'voice') voiceNotice.value = message(cause)
    if (target === 'video') videoNotice.value = message(cause)
    if (target === 'screen') screenNotice.value = message(cause)
  } finally {
    if (requestBusy.value === capability) requestBusy.value = ''
  }
}

function micAction() {
  if (canSpeak.value || microphoneOn.value || capturing.value) {
    void props.voice.toggleMic()
    return
  }
  if (audioPending.value) {
    void mediaRequest('publish_audio','voice')
    return
  }
  if (props.room.self.grants.publish_audio || props.room.self.role === 'owner') {
    props.voice.recheck()
    return
  }
  void mediaRequest('publish_audio','voice')
}

function cameraAction() {
  if (!props.video.supported) {
    videoNotice.value = props.video.blockReason.value
    return
  }
  if (cameraPending.value) {
    void mediaRequest('publish_video','video')
    return
  }
  if (!cameraAllowed.value) {
    if (rejected.value.has('publish_video')) videoNotice.value = '摄像头申请未通过；需要时可再次申请。'
    void mediaRequest('publish_video','video')
    return
  }
  props.video.toggleCamera()
}

function screenAction() {
  if (screenStopRemoteBusy.value) return
  if (!screenSupported) {
    screenNotice.value = props.screen.blockReason.value
    return
  }
  if (screenStopFailed.value) {
    void stopScreen()
    return
  }
  if (screenPending.value) {
    void mediaRequest('publish_screen','screen')
    return
  }
  if (screenLease.value && !share.value) {
    if (screenCanStopLease.value) {
      void stopScreen()
      return
    }
    screenNotice.value = props.screen.blockReason.value
    return
  }
  if (share.value) {
    if (!screenIsSelf.value) {
      if (owner.value) void stopRemoteScreen()
      return
    }
    void stopScreen()
    return
  }
  if (screenState.value === 'live') {
    void stopScreen()
    return
  }
  if (screenState.value === 'starting') {
    void stopScreen()
    return
  }
  if (!screenAllowed.value) {
    if (rejected.value.has('publish_screen')) screenNotice.value = '共享申请未通过；需要时可再次申请。'
    void mediaRequest('publish_screen','screen')
    return
  }
  if (canStartScreen.value) void startScreen()
}

function leaveCall() {
  settingsOpen.value = false
  props.voice.leave()
}

onMounted(() => {
  mediaQuery = window.matchMedia('(max-width: 600px)')
  updateNarrow(mediaQuery)
  mediaQuery.addEventListener('change',updateNarrow)
})
onUnmounted(() => mediaQuery?.removeEventListener('change',updateNarrow))
</script>

<template>
  <section class="call-bar" :class="{ live:joined, floating:showStatus }" aria-label="房间通话与媒体">
    <div v-if="showStatus" class="call-status-a11y"><RoomCallStatus :voice="voice" :video="video" :screen="screen" :room="room" :live="live"/></div>
    <div class="call-main">
      <AppButton v-if="phase==='idle'" variant="plain" class="call-button join" :disabled="!!blockReason" :aria-label="joinLabel" :title="blockReason || joinLabel" @click="voice.join(takeover)">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M18.3 14.1v2.5a1.67 1.67 0 0 1-1.82 1.67 16.49 16.49 0 0 1-7.19-2.56 16.49 16.49 0 0 1-5-5A16.49 16.49 0 0 1 1.73 3.48 1.67 1.67 0 0 1 3.4 1.67h2.5a1.67 1.67 0 0 1 1.67 1.43 10.7 10.7 0 0 0 .58 2.34 1.67 1.67 0 0 1-.38 1.76L6.73 8.27a13.33 13.33 0 0 0 5 5l1.06-1.06a1.67 1.67 0 0 1 1.76-.38 10.7 10.7 0 0 0 2.34.58 1.67 1.67 0 0 1 1.43 1.68Z"/></svg>
        <span>{{ joinLabel }}</span>
      </AppButton>
      <AppButton v-if="blockedAudio" variant="allow" class="call-button listen" aria-label="点此收听" title="点此收听" @click="voice.listen()">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.2 7.6h2.9L9.4 4.8v10.4L6.1 12.4H3.2zM12.3 7.4a3.7 3.7 0 0 1 0 5.2M14.8 5a7 7 0 0 1 0 10"/></svg>
        <span>点此收听</span>
      </AppButton>
      <AppButton v-if="joined" variant="plain" class="call-button media-button" :class="{ pending:audioPending, 'is-loading':micLoading }" :disabled="micDisabled" :aria-pressed="microphoneOn" :aria-label="micLabel" :title="micLabel" @click="micAction">
        <svg v-if="microphoneOn" viewBox="0 0 20 20" aria-hidden="true"><rect x="8" y="2.5" width="4" height="8" rx="2"/><path d="M5 9.5a5 5 0 0 0 10 0M10 14.5V17m-2.5 0h5"/></svg>
        <svg v-else viewBox="0 0 20 20" aria-hidden="true"><path d="M8 8v1a2 2 0 0 1-1.1 1.8M8 4.5a2 2 0 0 1 4 0V9a2 2 0 0 1-2.6 1.9M5 9.5a5 5 0 0 0 7.4 4.4M15 9.5a5 5 0 0 1-.4 2M10 14.5V17m-2.5 0h5M3 3l14 14"/></svg>
      </AppButton>
      <AppButton variant="plain" class="call-button media-button" :class="{ pending:cameraPending, 'is-loading':cameraLoading }" :disabled="cameraDisabled" :aria-pressed="cameraOn" :aria-label="cameraLabel" :title="cameraLabel" @click="cameraAction">
        <svg v-if="cameraOn" viewBox="0 0 20 20" aria-hidden="true"><rect x="2.2" y="5.2" width="10.6" height="9.6" rx="2"/><path d="m12.8 8.6 5-2.6v8l-5-2.6"/></svg>
        <svg v-else viewBox="0 0 20 20" aria-hidden="true"><path d="M7.3 5.2h3.5a2 2 0 0 1 2 2v3.4m0 2.2a2 2 0 0 1-2 2H4.2a2 2 0 0 1-2-2V7.2a2 2 0 0 1 1.5-1.94M12.8 8.6l5-2.6v8l-5-2.6M3 3l14 14"/></svg>
      </AppButton>
      <AppButton variant="plain" class="call-button media-button" :class="{ pending:screenPending, 'is-loading':screenLoading }" :disabled="screenDisabled" :aria-pressed="screenActive" :aria-label="screenLabel" :title="screenLabel" @click="screenAction">
        <svg v-if="screenActive" viewBox="0 0 20 20" aria-hidden="true"><rect x="2.2" y="3.4" width="15.6" height="10.2" rx="2"/><path d="M7 16.6h6M10 13.6v3m0-5V8m-2 2 2-2 2 2"/></svg>
        <svg v-else viewBox="0 0 20 20" aria-hidden="true"><path d="M4.2 3.4h11.6a2 2 0 0 1 2 2v6.2a2 2 0 0 1-2 2h-3.3M10 13.6v3m-3 0h6M3 3l14 14"/></svg>
      </AppButton>
      <AppPopover v-if="phase!=='idle'" v-model:open="settingsOpen" label="通话与设备设置" side="top" align="end" :menu-host="menuHost">
        <template #trigger>
          <AppButton variant="bare" class="call-button icon-button settings-trigger" aria-haspopup="dialog" aria-label="通话与设备设置" title="设备设置">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5.5h2.7m3.6 0H17M3 10h5.2m4.6 0H17M3 14.5h.7m3.6 0H17"/><circle cx="7.5" cy="5.5" r="1.8"/><circle cx="10.5" cy="10" r="1.8"/><circle cx="5.5" cy="14.5" r="1.8"/></svg>
          </AppButton>
        </template>
        <div class="settings" role="group" aria-label="通话设备">
          <label v-if="inputs.length">麦克风
            <AppSelect :value="input" :options="inputs" label="麦克风输入设备" :disabled="capturing || switching" @select="voice.selectDevice('audioinput',$event)"/>
          </label>
          <p v-else class="device-note">麦克风 · 系统默认</p>
          <label v-if="supportsOutput && outputs.length">扬声器
            <AppSelect :value="output" :options="outputs" label="扬声器输出设备" :disabled="switching" @select="voice.selectDevice('audiooutput',$event)"/>
          </label>
          <p v-else class="device-note">使用系统扬声器</p>
          <label v-if="cameraInputs.length">摄像头
            <AppSelect :value="cameraInput" :options="cameraInputs" label="摄像头设备" :disabled="videoState==='requesting' || videoState==='starting' || videoSwitching" @select="video.selectDevice($event)"/>
          </label>
          <p v-else class="device-note">摄像头 · {{ cameraInputLabel }}</p>
          <p v-if="!room.self.grants.publish_audio && room.self.role!=='owner'" class="device-note">发言、摄像头和屏幕共享均需房主授权。</p>
          <AppButton variant="bare" class="leave-button" @click="leaveCall">退出通话</AppButton>
        </div>
      </AppPopover>
      <AppButton v-if="phase!=='idle' && !narrow" variant="bare" class="call-button icon-button leave-quick" aria-label="退出通话" title="退出通话" @click="leaveCall">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M18.3 14.1v2.5a1.67 1.67 0 0 1-1.82 1.67 16.49 16.49 0 0 1-7.19-2.56 16.49 16.49 0 0 1-5-5A16.49 16.49 0 0 1 1.73 3.48 1.67 1.67 0 0 1 3.4 1.67h2.5a1.67 1.67 0 0 1 1.67 1.43 10.7 10.7 0 0 0 .58 2.34 1.67 1.67 0 0 1-.38 1.76L6.73 8.27a13.33 13.33 0 0 0 5 5l1.06-1.06a1.67 1.67 0 0 1 1.76-.38 10.7 10.7 0 0 0 2.34.58 1.67 1.67 0 0 1 1.43 1.68Z"/><path d="M3 3l14 14"/></svg>
      </AppButton>
    </div>
  </section>
</template>

<style scoped>
.call-bar { display:flex; flex-wrap:wrap; align-items:center; gap:6px 8px; min-width:0; margin:0; color-scheme:dark; }
.call-bar.floating { flex-direction:column; align-items:flex-end; gap:0; }
.call-main { display:flex; align-items:center; gap:3px; min-width:0; }
.call-bar.floating .call-main { flex-wrap:wrap; justify-content:flex-end; gap:6px; }
.call-status-a11y { position:absolute; width:1px; height:1px; margin:-1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
.call-bar .call-button { position:relative; isolation:isolate; display:inline-flex; align-items:center; justify-content:center; flex:none; width:34px; min-height:34px; padding:0; border:1px solid transparent; border-radius:999px; color:#f4f7fb; background:var(--media-control-bg); box-shadow:var(--media-control-shadow); backdrop-filter:blur(16px) saturate(125%); font-size:12px; font-weight:600; line-height:1.35; transition:color 150ms,transform 150ms,box-shadow 160ms; }
.call-bar .call-button svg { display:block; width:18px; height:18px; flex:none; fill:none; stroke:currentColor; stroke-width:1.65; stroke-linecap:round; stroke-linejoin:round; pointer-events:none; }
.call-bar .call-button.join { width:auto; padding:0 12px 0 10px; gap:6px; }
.call-bar .call-button.listen { width:auto; padding:0 11px 0 9px; gap:6px; }
.call-bar .call-button.media-button[aria-pressed=true] { color:var(--allow-text); border-color:var(--allow-edge); background:color-mix(in srgb,var(--allow-bottom) 88%,#06121d); }
.call-bar .call-button.leave-quick { color:var(--danger-text); }
.call-bar .call-button:disabled { color:rgba(244,247,251,.56); border-color:rgba(255,255,255,.10); background:var(--media-control-disabled-bg); box-shadow:none; }
.call-bar .call-button.pending::after { content:''; position:absolute; top:4px; right:4px; width:5px; height:5px; border-radius:50%; background:var(--caution-text); box-shadow:0 0 0 1px rgba(3,12,20,.9); }
.call-bar .call-button[data-state=open] { color:#fff; background:var(--media-control-hover-bg); }
.call-bar .call-button:not([aria-pressed=true]):is(:hover,:focus-visible):enabled { background:var(--media-control-hover-bg); color:#fff; }
.call-bar .call-button:active:enabled { transform:scale(.94); }
.call-bar.floating .call-button { border:0; background:var(--media-control-bg); color:#f4f7fb; box-shadow:var(--media-control-shadow); }
.call-bar.floating .call-button.media-button[aria-pressed=true] { border:0; color:#fff; background:var(--media-control-hover-bg); box-shadow:var(--media-control-hover-shadow); }
.call-bar.floating .call-button:disabled,
.call-bar.floating .call-button.media-button[aria-pressed=true]:disabled { border-color:rgba(255,255,255,.10); color:rgba(244,247,251,.56); background:var(--media-control-disabled-bg); box-shadow:none; }
.call-bar.floating .call-button.leave-quick { color:var(--danger-text); }
.settings { display:grid; gap:12px; min-width:min(248px,calc(100vw - 50px)); }
.settings label { display:grid; gap:6px; color:var(--text-muted); font-size:12px; }
.settings :deep(.select-control) { width:100%; }
.device-note { margin:0; color:var(--text-muted); font-size:12px; line-height:1.5; overflow-wrap:anywhere; }
.leave-button { justify-self:start; color:var(--danger-text); }
@media(hover:hover) {
  .call-bar .call-button:enabled:hover { box-shadow:var(--media-control-hover-shadow); }
  .call-bar .call-button.media-button[aria-pressed=true]:enabled:hover { background:color-mix(in srgb,var(--allow-bottom) 94%,#10241f); color:var(--allow-text); }
  .call-bar.floating .call-button.media-button[aria-pressed=true]:enabled:hover { background:var(--media-control-hover-bg); color:#fff; }
}
@media(pointer:coarse) {
  .call-bar .call-button { width:44px; min-height:44px; }
  .call-bar .call-button.join,.call-bar .call-button.listen { width:auto; }
  .leave-button { min-height:44px; }
}
@media(max-width:340px) {
  .call-bar .call-button.join { gap:4px; padding-inline:6px; }
  .call-bar .call-button.join svg { width:16px; height:16px; }
}
@media(prefers-reduced-motion:reduce) {
  .call-bar .call-button { transition:none; }
  .call-bar .call-button:active:enabled { transform:none; }
}
@media(prefers-reduced-motion:no-preference) {
  .call-bar .call-button.is-loading svg { animation:call-loading 900ms ease-in-out infinite alternate; }
  @keyframes call-loading { from { opacity:.45; } to { opacity:1; } }
}
@media(hover:hover) and (prefers-reduced-motion:no-preference) {
  .call-bar .call-button::before {
    content:''; position:absolute; inset:0; z-index:-1; border-radius:inherit; pointer-events:none; opacity:0;
    background:linear-gradient(110deg,transparent 32%,rgba(255,255,255,.34) 50%,transparent 68%) no-repeat;
    background-size:250% 100%; background-position:150% 0;
  }
  .call-bar .call-button:enabled:hover::before { opacity:1; animation:call-sheen 620ms var(--ease); }
  @keyframes call-sheen { from { background-position:150% 0; } to { background-position:-50% 0; } }
}
</style>
