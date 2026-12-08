<script setup lang="ts">
import { computed, ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { capabilities, roomCapabilities, type Ack, type Member, type Snapshot } from './api'
import { message } from '../media/api'

const props = defineProps<{room:Snapshot; member:Member; actor:string; live:boolean; send:(type:string,payload:object)=>Promise<Ack>}>()
const self = computed(() => props.actor === props.member.user_id)
const owner = computed(() => props.room.self.role === 'owner')
const requests = computed(() => props.room.capability_requests?.filter(r=>r.user_id===props.member.user_id) ?? [])
const available = computed(() => capabilities.filter(c=>!props.room.self.grants[c.key] && !requests.value.some(r=>r.state==='pending' && r.capability===c.key)).map(c=>({value:c.key,label:c.label})))
const chosen = ref('')
const choice = computed(()=>available.value.find(c=>c.value===chosen.value)?.value ?? available.value[0]?.value ?? '')
const busy = ref(false)
const confirming = ref(false)
const notice = ref('')
function label(key:string){return roomCapabilities.find(c=>c.key===key)?.label ?? key}
async function act(type:string,payload:object){
  if(busy.value || !props.live)return
  busy.value=true
  notice.value=''
  try { await props.send(type,payload); confirming.value=false }
  catch(e){notice.value=message(e)}
  finally{busy.value=false}
}
function mute(){
  return act(props.member.muted?'member.chat.unmute':'member.chat.mute',{target_user_id:props.member.user_id,target_membership_version:props.member.membership_version,expected_revision:props.member.mute_revision??0})
}
</script>
<template>
  <div v-if="member.user_id!==room.owner_id && (owner || self)" class="actions">
    <template v-if="self && available.length"><AppSelect label="申请哪项操作权" :value="choice" :options="available" @select="chosen=$event"/>
      <AppButton variant="plain" :disabled="!live || busy" @click="act('capability.request.create',{capability:choice})">申请操作权</AppButton></template>
    <div v-for="r in requests" :key="r.id" class="request">
      <span>{{ label(r.capability) }} · {{ r.state==='pending'?'待房主处理':'已拒绝' }}</span>
      <template v-if="r.state==='pending'">
        <AppButton v-if="self" variant="bare" :disabled="!live || busy" @click="act('capability.request.cancel',{request_id:r.id})">撤回申请</AppButton>
        <template v-if="owner"><AppButton variant="plain" :disabled="!live || busy" @click="act('capability.request.decide',{request_id:r.id,decision:'approve'})">同意</AppButton>
          <AppButton variant="bare" :disabled="!live || busy" @click="act('capability.request.decide',{request_id:r.id,decision:'reject'})">拒绝</AppButton></template>
      </template>
    </div>
    <AppButton v-if="owner" variant="bare" :disabled="!live || busy" @click="member.muted?mute():confirming=true">{{ member.muted?'解除禁言':'禁止文字发言' }}</AppButton>
    <ConfirmDialog :open="confirming" title="禁止文字发言" :description="member.nickname+' 将无法发送消息、提问和引用回复，仍可观看和记录私人笔记。'" :busy="busy" :disabled="!live" @update:open="confirming=$event" @confirm="mute"><p v-if="notice" role="alert">{{ notice }}</p></ConfirmDialog>
    <small v-if="notice && !confirming" role="status">{{ notice }}</small>
  </div>
</template>
<style scoped>.actions,.request{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.request{width:100%}.actions{margin-block:6px;font-size:13px}</style>
