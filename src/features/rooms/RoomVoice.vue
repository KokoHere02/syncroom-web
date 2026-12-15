<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppPopover from '../../components/ui/AppPopover.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import { message } from '../media/api'
import type { Ack, Snapshot } from './api'
import type { useRoomVoice } from './useRoomVoice'

const props = defineProps<{voice:ReturnType<typeof useRoomVoice>; room:Snapshot; actor:string; live:boolean; send:(type:string,payload:object)=>Promise<Ack>}>()
const {
  phase, notice, takeover, canSpeak, microphoneOn, capturing, switching, blockedAudio,
  supportsOutput, preparing, permissionDelayed, input, output, inputs, outputs, member,
} = props.voice
const busy = ref(false)
const narrow = ref(false)
const settingsOpen = ref(false)
let mediaQuery:MediaQueryList | undefined
const voiceRequests = computed(() => props.room.capability_requests?.filter(request =>
  request.user_id === props.actor && request.capability === 'publish_audio') ?? [])
const pending = computed(() => voiceRequests.value.find(request => request.state === 'pending'))
const rejected = computed(() => !pending.value && voiceRequests.value.some(request => request.state === 'rejected'))
const inputLabel = computed(() => inputs.value.find(device => device.value === input.value)?.label || '系统默认麦克风')
const outputLabel = computed(() => outputs.value.find(device => device.value === output.value)?.label || '系统扬声器')
const audioSupported = window.isSecureContext && !!navigator.mediaDevices
const blockReason = computed(() => {
  if (!audioSupported) return '请通过 HTTPS 或本机地址使用语音。'
  if (!props.live) return '等待房间重新连接。'
  if (!props.room.voice?.enabled) return '房间语音尚未启用。'
  if (props.room.voice.closing) return '上一轮语音连接正在关闭，请稍候。'
  if (!props.room.voice.can_join) return '当前房间暂不可加入语音。'
  return ''
})
const statusText = computed(() => {
  if (preparing.value) return '正在准备语音'
  if (phase.value === 'joining') return '正在准备语音'
  if (phase.value === 'reconnecting') return '语音重连中'
  if (microphoneOn.value) return '麦克风已开'
  if (member.value?.allowed && !canSpeak.value) return permissionDelayed.value ? '发言权限尚未生效' : '正在应用发言权限'
  if (member.value?.allowed) return '已获发言权 · 麦克风关闭'
  if (pending.value) return '已加入 · 等待房主处理申请'
  if (rejected.value) return '已加入 · 本次申请未通过'
  return '已加入 · 语音旁听中'
})
const requestHint = computed(() => {
  if (props.actor === props.room.owner_id) return ''
  if (pending.value) return '发言申请待房主处理，获准后仍需你主动开麦。'
  if (member.value?.allowed && !canSpeak.value) return permissionDelayed.value ? '媒体权限确认较慢，可重新核对。' : '房主已同意，正在应用发言权限。'
  if (member.value?.allowed) return '发言权已就绪，麦克风由你决定是否开启。'
  if (rejected.value) return '本次发言申请未通过；需要时可再次申请。'
  if (phase.value === 'joined') return '当前旁听；需要发言时提交申请。'
  return ''
})
function updateLayout(event:MediaQueryListEvent | MediaQueryList) { narrow.value = event.matches }
onMounted(() => {
  mediaQuery = window.matchMedia('(max-width: 600px)')
  updateLayout(mediaQuery)
  mediaQuery.addEventListener('change',updateLayout)
})
onUnmounted(() => mediaQuery?.removeEventListener('change',updateLayout))
async function hand() {
  busy.value = true
  try {
    if (pending.value) {
      await props.send('capability.request.cancel',{request_id:pending.value.id})
      notice.value = '已撤回发言申请。'
    } else {
      await props.send('capability.request.create',{capability:'publish_audio'})
      notice.value = '发言申请已提交，等待房主处理。'
    }
  } catch(cause) { notice.value = message(cause) }
  finally { busy.value = false }
}
function recheckPermission() {
  settingsOpen.value = false
  props.voice.recheck()
}
function leaveVoice() {
  settingsOpen.value = false
  props.voice.leave()
}
</script>

<template>
  <section class="voice" aria-label="房间语音">
    <template v-if="phase==='idle'">
      <div class="voice-actions">
        <AppButton variant="plain" :disabled="!!blockReason" @click="voice.join(takeover)">{{ takeover ? '切换到本机' : '加入语音' }}</AppButton>
        <span v-if="takeover" class="takeover-hint">另一台设备正在语音中，切换后会保持关麦。</span>
        <small v-if="blockReason" class="block-reason" role="status">{{ blockReason }}</small>
      </div>
    </template>
    <template v-else>
      <span class="status" role="status"><i :class="{ live: phase==='joined' }" aria-hidden="true"></i>{{ statusText }}</span>
      <div class="voice-actions">
        <AppButton v-if="blockedAudio" variant="allow" @click="voice.listen()">点此收听</AppButton>
        <AppButton v-if="canSpeak || microphoneOn" variant="plain" @click="voice.toggleMic()">{{ capturing ? '取消开麦' : microphoneOn ? '关闭麦克风' : '开启麦克风' }}</AppButton>
        <template v-else-if="phase==='joined' && member?.allowed">
          <span class="sync-state">{{ permissionDelayed ? '媒体权限确认较慢' : '正在同步发言权' }}</span>
          <AppButton v-if="permissionDelayed" variant="bare" :disabled="switching" @click="recheckPermission">重新核对</AppButton>
        </template>
        <AppButton v-else-if="phase==='joined' && actor!==room.owner_id && !member?.allowed" variant="plain"
          :disabled="!live || !member?.connected || busy" @click="hand">{{ pending ? '撤回发言申请' : '申请发言' }}</AppButton>
        <AppPopover v-model:open="settingsOpen" label="语音设置" side="bottom" :align="narrow ? 'end' : 'start'">
          <template #trigger>
            <AppButton variant="bare" class="settings-trigger" aria-haspopup="dialog">
              语音设置<i class="settings-chevron" aria-hidden="true"></i>
            </AppButton>
          </template>
          <div class="settings" role="group" aria-label="语音设备">
            <label v-if="inputs.length && narrow">麦克风
              <AppSelect :value="input" :options="inputs" label="输入设备" :disabled="phase!=='joined' || capturing || switching" @select="voice.selectDevice('audioinput',$event)"/>
            </label>
            <p v-else-if="narrow" class="device-note">麦克风 · {{ inputLabel }}</p>
            <label v-if="supportsOutput && outputs.length">扬声器
              <AppSelect :value="output" :options="outputs" label="输出设备" :disabled="phase!=='joined' || switching" @select="voice.selectDevice('audiooutput',$event)"/>
            </label>
            <p v-else class="device-note">使用系统扬声器</p>
            <p v-if="!narrow" class="device-note">麦克风 · {{ inputLabel }}</p>
            <p v-if="supportsOutput && outputs.length && !narrow" class="device-note">扬声器 · {{ outputLabel }}</p>
            <AppButton variant="bare" class="leave-button" @click="leaveVoice">退出语音</AppButton>
          </div>
        </AppPopover>
      </div>
      <label v-if="inputs.length && !narrow && phase==='joined'" class="inline-device">麦克风
        <AppSelect :value="input" :options="inputs" label="输入设备" :disabled="capturing || switching" @select="voice.selectDevice('audioinput',$event)"/>
      </label>
      <small v-if="requestHint" class="request-hint">{{ requestHint }}</small>
    </template>
    <small v-if="room.voice?.closing" class="connection-note" role="status">正在关闭上一轮语音连接</small>
    <small v-if="notice" class="notice" role="status">{{ notice }}</small>
  </section>
</template>

<style scoped>
.voice { display:flex; align-items:center; flex-wrap:wrap; gap:8px 12px; margin-block:8px 14px; font-size:14px; color:var(--text-muted); }
.voice-actions,.inline-device { display:flex; align-items:center; flex-wrap:wrap; gap:8px; min-width:0; }
.status { display:inline-flex; align-items:center; gap:7px; color:var(--text); }
.status i { width:7px; height:7px; border-radius:50%; background:var(--text-muted); }
.status i.live { background:var(--allow-text); box-shadow:0 0 0 3px color-mix(in srgb,var(--allow-text) 12%,transparent); }
.takeover-hint,.request-hint,.block-reason,.connection-note { font-size:12px; line-height:1.55; }
.takeover-hint,.block-reason { flex-basis:100%; }
.block-reason { color:var(--text-muted); }
.request-hint { flex-basis:100%; color:var(--text-muted); }
.connection-note { flex-basis:100%; }
.notice { flex-basis:100%; color:var(--link); }
.sync-state { font-size:12px; color:var(--text-muted); }
.settings-trigger { display:inline-flex; align-items:center; gap:6px; min-height:34px; padding:4px 8px; color:var(--text-muted); }
.settings-chevron { width:7px; height:7px; border:solid currentColor; border-width:0 1.5px 1.5px 0; transform:translateY(-2px) rotate(45deg); transition:transform 180ms var(--ease); }
.settings-trigger[data-state=open] .settings-chevron { transform:translateY(2px) rotate(225deg); }
.settings { display:grid; gap:12px; min-width:210px; }
.settings label { display:grid; gap:6px; color:var(--text-muted); font-size:12px; }
.settings :deep(.select-control) { width:100%; }
.device-note { margin:0; color:var(--text-muted); font-size:12px; line-height:1.5; overflow-wrap:anywhere; }
.leave-button { justify-self:start; color:var(--danger-text); }
.inline-device { gap:6px; font-size:12px; }
@media(hover:hover) { .settings-trigger:hover { color:var(--text); } }
@media(pointer:coarse) { .settings-trigger,.leave-button { min-height:44px; } }
@media(max-width:600px) {
  .voice { gap:8px; }
  .voice-actions { width:100%; }
  .request-hint,.notice { font-size:11px; }
}
</style>
