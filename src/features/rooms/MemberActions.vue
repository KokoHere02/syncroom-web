<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { capabilities, type Ack, type Member } from './api'
import { message } from '../media/api'

const props = defineProps<{ member: Member; seq: number; banned?: boolean; live: boolean; send: (kind: string, data: object) => Promise<Ack> }>()
type Mode = 'transfer' | 'remove' | 'unban' | ''
const mode = ref<Mode>('')
const titles = {transfer:'转让房主', remove:'移出成员', unban:'解除禁入'}
const emit = defineEmits<{ changed: [message: string] }>()
const busy = ref(false)
const feedback = ref('')
const ban = ref(false)
const confirmedSeq = ref(0)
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
async function toggle(capability: typeof capabilities[number]) {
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
    emit('changed', (grant ? '已撤销' : '已授予') + props.member.nickname + '的' + capability.label + '权限')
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
  <AppButton v-if="banned" class="member-action" variant="plain" :disabled="disabled" @click="open('unban')">解除禁入</AppButton>
  <div v-else class="member-controls">
    <div class="capabilities" :aria-label="member.nickname + '的房间操作权'" role="group">
      <AppButton v-for="c in capabilities" :key="c.key" variant="plain" class="capability" :class="{ granted:member.grants?.[c.key] }"
        :disabled="disabled" :aria-pressed="!!member.grants?.[c.key]"
        :aria-label="(member.grants?.[c.key] ? '撤销' : '授予') + c.label"
        @click="toggle(c)"><span aria-hidden="true">{{ member.grants?.[c.key] ? '✓' : '+' }}</span> {{ c.label }}</AppButton>
    </div>
    <p v-if="feedback && !mode" role="alert">{{ feedback }}</p>
    <div class="admin-actions">
      <AppButton variant="plain" :disabled="disabled" @click="open('transfer')">转让房主</AppButton>
      <AppButton variant="plain" :disabled="disabled" @click="open('remove')">移出成员</AppButton>
    </div>
  </div>
  <ConfirmDialog :open="mode === 'transfer' || mode === 'remove' || mode === 'unban'" :title="mode ? titles[mode] : ''" :description="description"
    :busy="busy" :danger="mode === 'remove'" :disabled="!live" @confirm="submit()" @update:open="v => { if (!v) mode = '' }">
    <label v-if="mode === 'remove'"><input v-model="ban" type="checkbox"> 同时禁止再次加入</label>
    <p v-if="feedback" role="alert">{{ feedback }}</p>
  </ConfirmDialog>
</template>
<style scoped>
.member-controls { width:100%; }
.capabilities,.admin-actions { display:flex; align-items:center; flex-wrap:wrap; gap:6px; }
.capability { padding:4px 10px; border:1px solid var(--divider); border-radius:20px; font-size:12px; font-weight:600; background:var(--page-bg); }
.capability.granted { background:var(--link); border-color:transparent; color:var(--page-bg); }
.admin-actions { justify-content:flex-end; gap:14px; padding-top:6px; }
.admin-actions button,.member-action { padding:4px 0; color:var(--link); font-size:13px; }
.admin-actions button:last-child { color:var(--text-muted); }
[role=alert] { color:var(--error); }
@media(pointer:coarse) { .capability,.admin-actions button,.member-action { min-height:44px; } }
</style>
