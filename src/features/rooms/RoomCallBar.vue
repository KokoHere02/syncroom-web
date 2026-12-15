<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppPopover from '../../components/ui/AppPopover.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import { message } from '../media/api'
import type { Ack, Snapshot } from './api'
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
}>()
const {
  phase, notice:voiceNotice, takeover, canSpeak, microphoneOn, capturing, switching,
  blockedAudio, supportsOutput, preparing, permissionDelayed, input, output, inputs, outputs,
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
const secure = window.isSecureContext && !!navigator.mediaDevices
const blockReason = computed(() => {
  if (!secure) return '请通过 HTTPS 或本机地址使用通话媒体。'
  if (!props.live) return '等待房间重新连接。'
  if (!props.room.voice?.enabled) return '房间媒体尚未启用。'
  if (props.room.voice.closing) return '上一轮媒体连接正在关闭，请稍候。'
  if (!props.room.voice.can_join) return '当前房间暂不可加入通话。'
  return ''
})
const joined = computed(() => phase.value === 'joined')
const statusText = computed(() => {
  if (screenState.value === 'requesting') return '正在选择屏幕'
  if (videoState.value === 'requesting') return '正在打开摄像头'
  if (preparing.value) return '正在准备通话'
  if (phase.value === 'joining') return '正在加入通话'
  if (phase.value === 'reconnecting') return '通话重连中'
  if (phase.value === 'idle') return '尚未加入通话'
  if (screenState.value === 'starting') return props.screen.permissionReady.value ? '正在发布共享' : '共享权限同步中'
  if (screenState.value === 'live') return '屏幕共享中'
  if (screenState.value === 'stopping') return '正在停止共享'
  if (videoSwitching.value) return '正在切换摄像头'
  if (screenStopRemoteBusy.value) return '正在结束共享'
  if (screenLease.value && screenLease.value.state === 'suspended' || props.screen.remoteInterrupted.value) return '共享连接中断'
  if (screenLease.value && !share.value) return '正在确认共享状态'
  if (videoState.value === 'starting') return props.video.permissionReady.value ? '正在发布摄像头' : '摄像头权限同步中'
  if (cameraOn.value) return microphoneOn.value ? '摄像头与麦克风已开' : '摄像头已开'
  if (microphoneOn.value) return '麦克风已开'
  return '已加入 · 旁听中'
})
const shareByOther = computed(() => !!share.value && !screenIsSelf.value)
const notices = computed(() => [...new Set([screenNotice.value,videoNotice.value,voiceNotice.value].filter(Boolean))])
const cameraPending = computed(() => pending.value.has('publish_video'))
const screenPending = computed(() => pending.value.has('publish_screen'))
const audioPending = computed(() => pending.value.has('publish_audio'))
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
  <section class="call-bar" :class="{ live:joined }" aria-label="房间通话与媒体">
    <div class="call-main">
      <span class="call-state" role="status"><i :class="{ live:joined }" aria-hidden="true"/>{{ statusText }}</span>
      <AppButton v-if="phase==='idle'" variant="plain" class="join" :disabled="!!blockReason" @click="voice.join(takeover)">{{ !room.voice?.enabled ? '语音未启用' : takeover ? '切换到本机' : '加入通话' }}</AppButton>
      <AppButton v-if="blockedAudio" variant="allow" @click="voice.listen()">点此收听</AppButton>
      <AppButton v-if="joined" variant="plain" class="media-button" :disabled="micDisabled" :aria-pressed="microphoneOn" :aria-label="micLabel" @click="micAction">
        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="2.5" width="6" height="10" rx="3"/><path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v3m-3 0h6"/></svg>{{ micLabel }}
      </AppButton>
      <AppButton variant="plain" class="media-button" :disabled="cameraDisabled" :aria-pressed="cameraOn" :aria-label="cameraLabel" @click="cameraAction">
        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="5" width="11" height="10" rx="2"/><path d="m13 8 5-2v8l-5-2"/></svg>{{ cameraLabel }}
      </AppButton>
      <AppButton variant="plain" class="media-button" :disabled="screenDisabled" :aria-pressed="screenState==='live'" :aria-label="screenLabel" @click="screenAction">
        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="3" width="16" height="11" rx="2"/><path d="M7 17h6m-3-3v3m-4-9 3 3 4-4"/></svg>{{ screenLabel }}
      </AppButton>
      <AppPopover v-if="phase!=='idle'" v-model:open="settingsOpen" label="通话与设备设置" side="bottom" :align="narrow ? 'end' : 'start'">
        <template #trigger>
          <AppButton variant="bare" class="settings-trigger" aria-haspopup="dialog">
            设备设置<i class="settings-chevron" aria-hidden="true"/>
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
      <AppButton v-if="phase!=='idle' && !narrow" variant="bare" class="leave-quick" @click="leaveCall">退出通话</AppButton>
    </div>
    <small v-if="blockReason" class="block-reason" role="status">{{ blockReason }}</small>
    <small v-if="!screenSupported && room.voice?.enabled" class="block-reason">当前浏览器不支持屏幕共享。</small>
    <p v-for="item in notices" :key="item" class="notice" role="status">{{ item }}</p>
    <small v-if="room.voice?.closing" class="block-reason">正在关闭上一轮媒体连接</small>
  </section>
</template>

<style scoped>
.call-bar { display:flex; flex-wrap:wrap; align-items:center; gap:7px 10px; margin-block:8px 14px; padding:8px; border:1px solid var(--divider); border-radius:14px; background:color-mix(in srgb,var(--surface) 78%,transparent); box-shadow:inset 0 1px 0 var(--button-highlight); }
.call-main { display:flex; align-items:center; flex-wrap:wrap; gap:7px; min-width:0; width:100%; }
.call-state { display:inline-flex; align-items:center; gap:7px; margin-inline-end:2px; color:var(--text); font-size:13px; white-space:nowrap; }
.call-state i { width:7px; height:7px; border-radius:50%; background:var(--text-muted); }
.call-state i.live { background:var(--allow-text); box-shadow:0 0 0 3px color-mix(in srgb,var(--allow-text) 12%,transparent); }
.media-button { display:inline-flex; align-items:center; gap:6px; min-height:34px; color:var(--text-muted); }
.media-button[aria-pressed=true] { color:var(--allow-text); background:var(--allow-bottom); border-color:var(--allow-edge); }
.media-button svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; }
.join { min-height:36px; }
.settings-trigger { display:inline-flex; align-items:center; gap:6px; min-height:34px; padding:4px 8px; color:var(--text-muted); }
.settings-chevron { width:7px; height:7px; border:solid currentColor; border-width:0 1.5px 1.5px 0; transform:translateY(-2px) rotate(45deg); transition:transform 180ms var(--ease); }
.settings-trigger[data-state=open] .settings-chevron { transform:translateY(2px) rotate(225deg); }
.settings { display:grid; gap:12px; min-width:min(248px,calc(100vw - 50px)); }
.settings label { display:grid; gap:6px; color:var(--text-muted); font-size:12px; }
.settings :deep(.select-control) { width:100%; }
.device-note { margin:0; color:var(--text-muted); font-size:12px; line-height:1.5; overflow-wrap:anywhere; }
.leave-button { justify-self:start; color:var(--danger-text); }
.leave-quick { min-height:34px; padding:4px 9px; color:var(--danger-text); }
.block-reason { flex-basis:100%; color:var(--text-muted); font-size:12px; line-height:1.5; }
.notice { flex-basis:100%; margin:0; color:var(--link); font-size:12px; line-height:1.5; }
@media(hover:hover) { .settings-trigger:hover { color:var(--text); } }
@media(pointer:coarse) { .media-button,.settings-trigger,.leave-button,.leave-quick { min-height:44px; } }
@media(max-width:760px) {
  .call-bar { align-items:flex-start; }
  .call-main { gap:6px; }
  .call-state { flex-basis:100%; }
  .media-button { flex:1 1 calc(33.33% - 6px); justify-content:center; padding-inline:6px; font-size:12px; }
}
@media(max-width:430px) {
  .media-button { flex-basis:calc(50% - 6px); }
  .settings-trigger { flex:1; justify-content:center; }
}
</style>
