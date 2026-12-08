<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { capabilities, roomCapabilities, type Ack, type Member } from './api'
import { message } from '../media/api'

const props = defineProps<{ member: Member; seq: number; voiceEnabled?:boolean; voiceClosing?:boolean; banned?: boolean; live: boolean; send: (kind: string, data: object) => Promise<Ack> }>()
type Mode = 'transfer' | 'remove' | 'unban' | ''
const mode = ref<Mode>('')
const titles = {transfer:'转让房主', remove:'移出成员', unban:'解除禁入'}
const emit = defineEmits<{ changed: [message: string] }>()
const busy = ref(false)
const feedback = ref('')
const ban = ref(false)
const confirmedSeq = ref(0)
const pendingVoiceRevoke = ref(0)
watch(() => [pendingVoiceRevoke.value,props.seq,props.voiceClosing] as const, ([seq,current,closing]) => {
  if (seq && current >= seq && !closing) {
    pendingVoiceRevoke.value = 0
    emit('changed','已收回'+props.member.nickname+'的发言权')
  }
})
const disabled = computed(() => !props.live || busy.value || props.seq < confirmedSeq.value)
const target = computed(() => ({
  target_user_id: props.member.user_id,
  target_membership_version: props.member.membership_version,
}))
const description = computed(() => {
  const name = props.member.nickname
  switch (mode.value) {
    case 'transfer': return name + ' 将接任房主，你将以普通成员身份留在房间。'
    case 'remove': return name + ' 将从所有设备离开本房间，同时失去房间操作权。'
    case 'unban': return name + ' 可以重新使用有效邀请加入房间。'
    default: return name + ' 的房间操作权'
  }
})
watch(() => props.member.membership_version, () => { mode.value = '' })
function open(action: 'transfer' | 'remove' | 'unban') {
  feedback.value = ''
  ban.value = false
  mode.value = action
}
async function toggle(capability: typeof roomCapabilities[number]) {
  if (disabled.value) return
  const grant = props.member.grants?.[capability.key]
  busy.value = true
  feedback.value = ''
  try {
    const action = grant ? 'revoke' : 'grant'
    const ack = await props.send('member.capability.' + action, {
      ...target.value, capability: capability.key, expected_grant_seq: grant?.grant_seq ?? 0,
    })
    confirmedSeq.value = ack.seq
    if (capability.key==='publish_audio' && grant) {
      pendingVoiceRevoke.value=ack.seq
      emit('changed','正在收回'+props.member.nickname+'的发言权')
    } else {
      emit('changed',(grant ? '已撤销' : '已授予') + props.member.nickname + '的' + capability.label + '权限')
    }
  } catch (e) { feedback.value = message(e) }
  finally { busy.value = false }
}
async function submit() {
  const action = mode.value
  if (!action || disabled.value) return
  busy.value = true
  try {
    if (action === 'transfer') await props.send('room.owner.transfer', {...target.value, leave_after_transfer:false})
    else if (action === 'remove') await props.send('member.remove', {...target.value, ban_rejoin:ban.value})
    else await props.send('member.unban', target.value)
    const result = {
      remove:props.member.nickname + (ban.value ? '已被移出并禁入' : '已被移出房间'),
      transfer:props.member.nickname + '已接任房主',
      unban:'已解除' + props.member.nickname + '的禁入限制',
    }
    emit('changed', result[action])
    mode.value = ''
  } catch (e) { feedback.value = message(e) }
  finally { busy.value = false }
}
</script>
<template>
  <AppButton v-if="banned" variant="allow" :disabled="disabled" @click="open('unban')">解除禁入</AppButton>
  <div v-else class="member-controls">
    <div class="capabilities" :aria-label="member.nickname + '的房间操作权'" role="group">
      <AppButton v-for="c in (voiceEnabled ? roomCapabilities : capabilities)" :key="c.key" :variant="member.grants?.[c.key] ? 'allow' : 'plain'" class="capability"
        :disabled="disabled" :aria-pressed="!!member.grants?.[c.key]"
        :aria-label="(member.grants?.[c.key] ? '撤销' : '授予') + c.label"
        @click="toggle(c)">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path :d="member.grants?.[c.key] ? 'm3 8 3 3 7-7' : 'M3 8h10M8 3v10'"/></svg>
        {{ c.label }}
      </AppButton>
    </div>
    <p v-if="feedback && !mode" role="alert">{{ feedback }}</p>
    <div class="admin-actions" role="group" :aria-label="member.nickname + '的成员管理'">
      <AppButton variant="bare" :disabled="disabled" @click="open('transfer')">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6h13m-4-4 4 4-4 4M17 14H4m4-4-4 4 4 4"/></svg>转让房主
      </AppButton>
      <AppButton variant="bare" class="remove-member" :disabled="disabled" @click="open('remove')">
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="7" cy="6" r="3"/><path d="M2 16v-1a5 5 0 0 1 10 0v1m1-7h5"/></svg>移出成员
      </AppButton>
    </div>
  </div>
  <ConfirmDialog :open="mode === 'transfer' || mode === 'remove' || mode === 'unban'" :title="mode ? titles[mode] : ''" :description="description"
    :busy="busy" :variant="mode === 'remove' ? 'danger' : mode === 'unban' ? 'allow' : 'primary'" :disabled="!live" @confirm="submit()" @update:open="v => { if (!v) mode = '' }">
    <label v-if="mode === 'remove'"><input v-model="ban" type="checkbox"> 同时禁止再次加入</label>
    <p v-if="feedback" role="alert">{{ feedback }}</p>
  </ConfirmDialog>
</template>
<style scoped>
.member-controls { container-type:inline-size; display:grid; gap:12px; width:100%; }
.capabilities,.admin-actions { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
@container (min-width:400px) {
  .capabilities { grid-template-columns:repeat(4,minmax(0,1fr)); }
}
.member-controls button { display:inline-flex; align-items:center; justify-content:center; gap:6px; min-width:0; min-height:34px; padding:4px 6px; white-space:nowrap; font-size:13px; }
.member-controls svg { flex:none; width:14px; height:14px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
.admin-actions { position:relative; border-top:1px solid var(--divider); padding-top:8px; }
.admin-actions::before { content:''; position:absolute; inset-inline-start:50%; top:calc(50% + 4px); height:14px; transform:translateY(-50%); border-inline-start:1px solid var(--divider); }
.admin-actions button { color:var(--text-muted); border-radius:8px; }
.admin-actions .remove-member { color:var(--danger-text); }
@media(hover:hover) {
  .admin-actions button:enabled:hover { color:var(--text); background:var(--selection); }
  .admin-actions .remove-member:enabled:hover { color:var(--danger-text); background:var(--danger-bottom); }
}
.member-controls [role=alert] { margin:0; color:var(--error); }
@media(pointer:coarse) { .member-controls button { min-height:44px; } }
</style>
