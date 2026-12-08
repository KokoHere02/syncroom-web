<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import { message } from '../media/api'
import type { Ack, Snapshot } from './api'
import type { useRoomVoice } from './useRoomVoice'
const props=defineProps<{voice:ReturnType<typeof useRoomVoice>; room:Snapshot; actor:string; live:boolean; send:(type:string,payload:object)=>Promise<Ack>}>()
const {phase,notice,takeover,canSpeak,microphoneOn,capturing,switching,blockedAudio,supportsOutput,input,output,inputs,outputs,member}=props.voice
const pending=computed(()=>props.room.capability_requests?.find(r=>r.user_id===props.actor && r.capability==='publish_audio' && r.state==='pending'))
const busy=ref(false)
const narrow=ref(false)
let mediaQuery:MediaQueryList | undefined
function updateLayout(event:MediaQueryListEvent | MediaQueryList) { narrow.value=event.matches }
onMounted(()=> {
  mediaQuery=window.matchMedia('(max-width: 600px)')
  updateLayout(mediaQuery)
  mediaQuery.addEventListener('change',updateLayout)
})
onUnmounted(()=>mediaQuery?.removeEventListener('change',updateLayout))
async function hand() {
  busy.value=true
  try {
    if(pending.value) await props.send('capability.request.cancel',{request_id:pending.value.id})
    else await props.send('capability.request.create',{capability:'publish_audio'})
  } catch(cause){notice.value=message(cause)}
  finally{busy.value=false}
}
</script>
<template>
  <section class="voice" aria-label="房间语音">
    <template v-if="phase==='idle'">
      <AppButton variant="plain" :disabled="!live || !room.voice?.enabled || !room.voice?.can_join" @click="voice.join(takeover)">{{ takeover ? '切换到本机' : '加入语音' }}</AppButton>
    </template>
    <template v-else>
      <span role="status">{{ phase==='joining' ? '正在加入语音' : phase==='reconnecting' ? '语音重连中' : microphoneOn ? '麦克风已开' : '已加入 · 麦克风关闭' }}</span>
      <AppButton v-if="blockedAudio" variant="allow" @click="voice.listen()">点此收听</AppButton>
      <AppButton v-if="canSpeak || microphoneOn" variant="plain" @click="voice.toggleMic()">{{ capturing ? '取消开麦' : microphoneOn ? '静音' : '开启麦克风' }}</AppButton>
      <AppButton v-else-if="phase==='joined' && actor!==room.owner_id && !member?.allowed" variant="plain" :disabled="!live || !member?.connected || busy" @click="hand">{{ pending ? '撤回发言申请' : '申请发言' }}</AppButton>
      <span v-else-if="phase==='joined' && member?.allowed">正在同步发言权</span>
      <label v-if="inputs.length && !narrow" class="inline-device">麦克风<AppSelect :value="input" :options="inputs" label="输入设备" :disabled="capturing || switching" @select="voice.selectDevice('audioinput',$event)"/></label>
      <details><summary>语音设置</summary><div class="devices">
        <label v-if="supportsOutput && outputs.length">扬声器<AppSelect :value="output" :options="outputs" label="输出设备" :disabled="switching" @select="voice.selectDevice('audiooutput',$event)"/></label>
        <span v-else>使用系统扬声器</span>
        <label v-if="inputs.length && narrow">麦克风<AppSelect :value="input" :options="inputs" label="输入设备" :disabled="capturing || switching" @select="voice.selectDevice('audioinput',$event)"/></label>
        <AppButton variant="bare" @click="voice.leave()">退出语音</AppButton>
      </div></details>
    </template>
    <small v-if="room.voice?.closing" role="status">正在关闭上一轮语音连接</small>
    <small v-if="notice" role="status">{{ notice }}</small>
  </section>
</template>
<style scoped>
.voice,.devices,.devices label,.inline-device {display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.voice {margin-block:8px 14px;font-size:14px;color:var(--text-muted)}
.voice details {position:relative}
.voice summary {cursor:pointer;padding:8px;color:var(--text)}
.inline-device {gap:6px}
.devices {position:absolute;z-index:12;top:100%;left:0;min-width:190px;max-width:min(290px,85vw);padding:12px;background:var(--surface);border:1px solid var(--divider);border-radius:10px;box-shadow:0 6px 20px #0002}
.devices label {width:100%;justify-content:space-between}
@media(max-width:600px){.voice details {position:static}.voice{position:relative}.devices{left:auto;right:0}}
</style>
