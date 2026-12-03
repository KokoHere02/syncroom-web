<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import type { Ack, Member, Snapshot } from './api'
import { message } from '../media/api'

const props = defineProps<{ room: Snapshot; live: boolean; send: (type: string, payload?: object) => Promise<Ack> }>()
const router = useRouter()
const mode = ref<'choose' | 'end' | 'leave' | 'transfer' | ''>('')
const target = ref<Member>()
const exitAfterEnd = ref(false)
const busy = ref(false)
const feedback = ref('')
const owner = computed(() => props.room.self.role === 'owner')
const candidates = computed(() => props.room.members.filter(m => m.user_id !== props.room.owner_id))
const validTarget = computed(() => candidates.value.some(m => m.user_id === target.value?.user_id && m.membership_version === target.value.membership_version))
const titles = {choose:'离开房间', end:'结束并归档', leave:'离开房间', transfer:'转让并离开'}
const description = computed(() => {
  if (mode.value === 'end') return '「' + props.room.name + '」将结束共学，成员只能查看房间记录，邀请链接随即失效。'
  if (mode.value === 'leave') return '你在所有设备上都会离开本房间。再次加入需要有效邀请。'
  if (mode.value === 'transfer') return '选择接任房主的成员。转让成功后，你将离开房间，其他成员可继续共学。'
  return '转让房主可让其他成员继续共学，也可以结束本次共学。'
})
function open(leave: boolean) {
  exitAfterEnd.value = leave
  feedback.value = ''
  target.value = undefined
  if (!leave || (owner.value && !candidates.value.length)) mode.value = 'end'
  else mode.value = owner.value ? 'choose' : 'leave'
}
watch(() => [props.room.owner_id, props.room.status], () => { if (!busy.value) mode.value = '' })
async function confirm() {
  if (!props.live || busy.value) return
  if (mode.value === 'choose') { mode.value = 'end'; return }
  busy.value = true
  try {
    if (mode.value === 'transfer' && target.value) {
      await props.send('room.owner.transfer', {target_user_id:target.value.user_id, target_membership_version:target.value.membership_version, leave_after_transfer:true})
    } else if (mode.value === 'leave') await props.send('member.leave')
    else if (mode.value === 'end') await props.send('room.end')
    else return
    mode.value = ''
    if (exitAfterEnd.value) await router.replace('/me/rooms')
  } catch (e) { feedback.value = message(e) }
  finally { busy.value = false }
}
</script>
<template>
  <AppButton v-if="owner" class="tool end" variant="plain" :disabled="!live" @click="open(false)"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 4h18v5H3zM5 9v11h14V9M10 13h4"/></svg>结束并归档</AppButton>
  <AppButton class="tool" variant="plain" :disabled="!live" @click="open(true)">离开房间</AppButton>
  <ConfirmDialog :open="!!mode" :title="mode ? titles[mode] : ''" :description="description" :busy="busy" :danger="mode === 'end'"
    :confirm-label="mode === 'choose' ? '选择结束并归档' : undefined" :disabled="!live || (mode === 'transfer' && !validTarget)"
    @update:open="v => { if (!v) mode = '' }" @confirm="confirm">
    <template v-if="mode === 'choose'">
      <AppButton variant="plain" :disabled="!live || !candidates.length" @click="mode = 'transfer'">选择转让并离开</AppButton>
      <p v-if="!candidates.length">房间里还没有可接任的成员。</p>
    </template>
    <fieldset v-if="mode === 'transfer'"><legend>接任房主</legend>
      <label v-for="m in candidates" :key="m.user_id"><input type="radio" name="successor" :checked="target?.user_id === m.user_id && target.membership_version === m.membership_version" @change="target = m"> {{ m.nickname }} · {{ m.presence === 'online' ? '在线' : '离线或暂时断线' }}</label>
    </fieldset>
    <p v-if="feedback" role="alert">{{ feedback }}</p>
  </ConfirmDialog>
</template>
<style scoped>
fieldset { border:1px solid var(--divider); border-radius:8px; }
label { display:block; padding:8px 0; overflow-wrap:anywhere; }
.tool.end { color:var(--error); border-color:color-mix(in srgb,var(--error) 40%,transparent); }
.tool svg { width:15px; height:15px; stroke:currentColor; fill:none; stroke-width:1.6; }
[role=alert] { color:var(--error); }
.tool { display:inline-flex; align-items:center; gap:6px; font-size:13px; border:1px solid var(--divider); padding:8px 12px; border-radius:8px; background:transparent; }
@media(pointer:coarse) { .tool { min-height:44px; } }
</style>
