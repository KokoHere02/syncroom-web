<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppPopover from '../../components/ui/AppPopover.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { capabilities, roomCapabilities, type Ack, type Member, type VoiceMember, type VoiceScreenShare } from './api'
import { message } from '../media/api'

const props = defineProps<{
  member: Member
  seq: number
  voiceEnabled?: boolean
  voiceClosing?: boolean
  voiceMember?: VoiceMember
  screenShare?: VoiceScreenShare
  banned?: boolean
  live: boolean
  send: (kind: string, data: object) => Promise<Ack>
}>()

type Mode = 'transfer' | 'remove' | 'unban' | ''
type MediaCapability = 'publish_video' | 'publish_screen'

const mode = ref<Mode>('')
const titles = { transfer: '转让房主', remove: '移出成员', unban: '解除禁入' }
const emit = defineEmits<{ changed: [message: string] }>()
const panelOpen = ref(false)
const busy = ref(false)
const feedback = ref('')
const controlError = ref('')
const ban = ref(false)
const confirmedSeq = ref(0)
const pendingVoiceRevoke = ref(0)
const pendingMediaRevoke = ref<{ capability: MediaCapability; seq: number }>()
const muteConfirming = ref(false)
const muteError = ref('')

const mediaCapabilities = computed(() => roomCapabilities.filter(capability => capability.key.startsWith('publish_')))
const allCapabilities = computed(() => props.voiceEnabled ? [...capabilities, ...mediaCapabilities.value] : [...capabilities])
const grantCount = computed(() => allCapabilities.value.filter(capability => props.member.grants?.[capability.key]).length)
const initial = computed(() => Array.from(props.member.nickname)[0] ?? '成')
const pendingStatus = computed(() => {
  if (pendingVoiceRevoke.value) return '正在等待麦克风关闭并收回发言权…'
  if (pendingMediaRevoke.value) return '正在等待'
    + (pendingMediaRevoke.value.capability === 'publish_video' ? '摄像头停止' : '屏幕共享结束')
    + '并收回权限…'
  return ''
})

watch(() => [pendingVoiceRevoke.value, props.seq, props.voiceClosing] as const, ([seq, current, closing]) => {
  if (seq && current >= seq && !closing) {
    pendingVoiceRevoke.value = 0
    emit('changed', '已收回' + props.member.nickname + '的发言权')
  }
})
watch(() => [
  pendingMediaRevoke.value,
  props.seq,
  props.voiceMember?.camera_on,
  props.voiceMember?.screen_sharing,
  props.screenShare?.sharer_id,
  props.member.grants,
] as const, ([pending]) => {
  if (!pending || props.seq < pending.seq || props.member.grants?.[pending.capability]) return
  const cleared = pending.capability === 'publish_video'
    ? props.voiceMember?.camera_on !== true
    : props.voiceMember?.screen_sharing !== true && props.screenShare?.sharer_id !== props.member.user_id
  if (!cleared) return
  pendingMediaRevoke.value = undefined
  const label = pending.capability === 'publish_video' ? '摄像头' : '屏幕共享'
  emit('changed', '已收回' + props.member.nickname + '的' + label + '权限')
})

const disabled = computed(() => !props.live || busy.value || props.seq < confirmedSeq.value
  || pendingVoiceRevoke.value > 0 || !!pendingMediaRevoke.value)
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
watch(panelOpen, open => {
  if (open) {
    controlError.value = ''
    feedback.value = ''
  }
})

function open(action: 'transfer' | 'remove' | 'unban') {
  feedback.value = ''
  ban.value = false
  panelOpen.value = false
  mode.value = action
}

async function toggle(capability: typeof capabilities[number] | typeof roomCapabilities[number]) {
  if (disabled.value) return
  const grant = props.member.grants?.[capability.key]
  busy.value = true
  feedback.value = ''
  controlError.value = ''
  try {
    const action = grant ? 'revoke' : 'grant'
    const ack = await props.send('member.capability.' + action, {
      ...target.value,
      capability: capability.key,
      expected_grant_seq: grant?.grant_seq ?? 0,
    })
    confirmedSeq.value = ack.seq
    if (capability.key === 'publish_audio' && grant) {
      pendingVoiceRevoke.value = ack.seq
      emit('changed', '正在收回' + props.member.nickname + '的发言权')
    } else if ((capability.key === 'publish_video' || capability.key === 'publish_screen') && grant) {
      pendingMediaRevoke.value = { capability: capability.key, seq: ack.seq }
      emit('changed', '正在收回' + props.member.nickname + '的' + capability.label + '权限')
    } else {
      emit('changed', (grant ? '已撤销' : '已授予') + props.member.nickname + '的' + capability.label + '权限')
    }
  } catch (cause) {
    controlError.value = message(cause)
  } finally {
    busy.value = false
  }
}

function askMute() {
  muteError.value = ''
  panelOpen.value = false
  muteConfirming.value = true
}

async function mute(enable: boolean) {
  if (disabled.value) return
  busy.value = true
  controlError.value = ''
  muteError.value = ''
  try {
    await props.send(enable ? 'member.chat.mute' : 'member.chat.unmute', {
      ...target.value,
      expected_revision: props.member.mute_revision ?? 0,
    })
    muteConfirming.value = false
    emit('changed', enable
      ? '已禁止' + props.member.nickname + '发送文字'
      : '已解除' + props.member.nickname + '的禁言')
  } catch (cause) {
    if (enable) muteError.value = message(cause)
    else controlError.value = message(cause)
  } finally {
    busy.value = false
  }
}

async function submit() {
  const action = mode.value
  if (!action || disabled.value) return
  busy.value = true
  try {
    if (action === 'transfer') await props.send('room.owner.transfer', { ...target.value, leave_after_transfer: false })
    else if (action === 'remove') await props.send('member.remove', { ...target.value, ban_rejoin: ban.value })
    else await props.send('member.unban', target.value)
    const result = {
      remove: props.member.nickname + (ban.value ? '已被移出并禁入' : '已被移出房间'),
      transfer: props.member.nickname + '已接任房主',
      unban: '已解除' + props.member.nickname + '的禁入限制',
    }
    emit('changed', result[action])
    mode.value = ''
  } catch (cause) {
    feedback.value = message(cause)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AppButton v-if="banned" variant="plain" :disabled="disabled" @click="open('unban')">解除禁入</AppButton>
  <div v-else class="member-manager">
    <AppPopover v-model:open="panelOpen" :label="member.nickname + ' 的权限与管理'" side="bottom" align="end">
      <template #trigger>
        <AppButton variant="plain" class="manage-trigger" :aria-expanded="panelOpen">
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.2"/><path d="M8 2.4v1.4m0 8.4v1.4M2.4 8h1.4m8.4 0h1.4M4 4l1 1m6 6 1 1m0-8-1 1M5 11l-1 1"/></svg>
          <span>管理</span>
        </AppButton>
      </template>
      <div class="manager-panel">
        <header class="manager-head">
          <span class="manager-avatar" aria-hidden="true">{{ initial }}</span>
          <div>
            <strong>{{ member.nickname }}</strong>
            <small>{{ member.muted ? '已禁止文字发言' : '可正常参与讨论' }} · 已授权 {{ grantCount }} 项</small>
          </div>
        </header>

        <section class="permission-group" :aria-label="member.nickname + '的房间操作权'">
          <div class="group-title"><strong>房间操作权</strong><small>观看与协作</small></div>
          <div class="toggle-grid">
            <AppButton v-for="capability in capabilities" :key="capability.key" class="perm-toggle"
              :variant="member.grants?.[capability.key] ? 'allow' : 'plain'"
              :disabled="disabled" :aria-pressed="!!member.grants?.[capability.key]"
              :aria-label="(member.grants?.[capability.key] ? '撤销' : '授予') + capability.label"
              @click="toggle(capability)">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path :d="member.grants?.[capability.key] ? 'm3.2 8 2.9 2.9 6.7-6.7' : 'M3.2 8h9.6M8 3.2v9.6'"/></svg>
              <span>{{ capability.label }}</span>
            </AppButton>
          </div>
        </section>

        <section v-if="voiceEnabled" class="permission-group" :aria-label="member.nickname + '的语音与画面权限'">
          <div class="group-title"><strong>语音与画面</strong><small>撤权会同步停止媒体</small></div>
          <div class="toggle-grid">
            <AppButton v-for="capability in mediaCapabilities" :key="capability.key" class="perm-toggle"
              :variant="member.grants?.[capability.key] ? 'allow' : 'plain'"
              :disabled="disabled" :aria-pressed="!!member.grants?.[capability.key]"
              :aria-label="(member.grants?.[capability.key] ? '撤销' : '授予') + capability.label"
              @click="toggle(capability)">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path :d="member.grants?.[capability.key] ? 'm3.2 8 2.9 2.9 6.7-6.7' : 'M3.2 8h9.6M8 3.2v9.6'"/></svg>
              <span>{{ capability.label }}</span>
            </AppButton>
          </div>
        </section>

        <section class="management-group" :aria-label="member.nickname + '的成员管理'">
          <div class="group-title"><strong>互动与成员</strong></div>
          <AppButton variant="plain" class="mute-button" :disabled="disabled"
            @click="member.muted ? mute(false) : askMute()">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path v-if="member.muted" d="M3 3l10 10M6.2 3.8A2 2 0 0 1 10 5.2v2.1M4.6 6.4v.9a3.4 3.4 0 0 0 5.2 2.8M8 11.2v2.1M5.8 13.3h4.4"/>
              <path v-else d="M8 2.6a1.9 1.9 0 0 1 1.9 1.9v3.1a1.9 1.9 0 0 1-3.8 0V4.5A1.9 1.9 0 0 1 8 2.6ZM4.3 7.6a3.7 3.7 0 0 0 7.4 0M8 11.3v2.1M5.8 13.4h4.4"/>
            </svg>
            <span>{{ member.muted ? '解除禁言' : '禁止文字发言' }}</span>
          </AppButton>
          <div class="danger-row">
            <AppButton variant="bare" :disabled="disabled" @click="open('transfer')">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6h13m-4-4 4 4-4 4M17 14H4m4-4-4 4 4 4"/></svg>转让房主
            </AppButton>
            <AppButton variant="bare" class="remove-member" :disabled="disabled" @click="open('remove')">
              <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="7" cy="6" r="3"/><path d="M2 16v-1a5 5 0 0 1 10 0v1m1-7h5"/></svg>移出成员
            </AppButton>
          </div>
        </section>

        <p v-if="pendingStatus" class="manager-pending" role="status">{{ pendingStatus }}</p>
        <p v-if="controlError" class="manager-error" role="alert">{{ controlError }}</p>
      </div>
    </AppPopover>
  </div>

  <ConfirmDialog :open="mode === 'transfer' || mode === 'remove' || mode === 'unban'"
    :title="mode ? titles[mode] : ''" :description="description" :busy="busy"
    :variant="mode === 'remove' ? 'danger' : mode === 'unban' ? 'allow' : 'primary'"
    :disabled="!live" @confirm="submit()" @update:open="value => { if (!value) mode = '' }">
    <label v-if="mode === 'remove'"><input v-model="ban" type="checkbox"> 同时禁止再次加入</label>
    <p v-if="feedback" role="alert">{{ feedback }}</p>
  </ConfirmDialog>

  <ConfirmDialog :open="muteConfirming" title="禁止文字发言"
    :description="member.nickname + ' 将无法发送消息、提问和引用回复，仍可观看和记录私人笔记。'"
    :busy="busy" :disabled="!live" @update:open="value => { if (!value && !busy) { muteConfirming = false; muteError = '' } }"
    @confirm="mute(true)">
    <p v-if="muteError" role="alert">{{ muteError }}</p>
  </ConfirmDialog>
</template>

<style scoped>
.member-manager { flex: none; }
.manage-trigger {
  gap: 5px;
  min-height: 32px;
  padding: 3px 9px;
  border-radius: 9px;
  background: var(--input-bg);
  color: var(--text-muted);
  font-size: 12px;
}
.manage-trigger svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.45; stroke-linecap: round; stroke-linejoin: round; }
.manager-panel { display: grid; gap: 12px; width: 286px; max-width: calc(100vw - 60px); }
.manager-head { display: flex; align-items: center; gap: 9px; min-width: 0; padding-bottom: 10px; border-bottom: 1px solid var(--divider); }
.manager-avatar {
  display: grid;
  flex: none;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  color: var(--text-accent);
  background: var(--published-bg);
  font-size: 13px;
  font-weight: 700;
}
.manager-head > div { display: grid; gap: 1px; min-width: 0; }
.manager-head strong { overflow: hidden; color: var(--text); font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.manager-head small { color: var(--text-muted); font-size: 10.5px; line-height: 1.45; }
.permission-group, .management-group { display: grid; gap: 7px; min-width: 0; }
.group-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.group-title strong { color: var(--text-muted); font-size: 11px; font-weight: 650; letter-spacing: .02em; }
.group-title small { color: var(--text-muted); font-size: 10px; }
.toggle-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.perm-toggle {
  justify-content: flex-start;
  gap: 5px;
  min-width: 0;
  min-height: 34px;
  padding: 4px 7px;
  border-radius: 9px;
  font-size: 11.5px;
  font-weight: 600;
}
.perm-toggle svg, .mute-button svg, .danger-row svg {
  flex: none;
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.perm-toggle span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.management-group { padding-top: 10px; border-top: 1px solid var(--divider); }
.mute-button { justify-content: flex-start; gap: 7px; width: 100%; min-height: 36px; padding: 5px 9px; border-radius: 9px; font-size: 12px; }
.danger-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.danger-row button {
  justify-content: center;
  gap: 5px;
  min-width: 0;
  min-height: 32px;
  padding: 3px 7px;
  border-radius: 8px;
  color: var(--text-muted);
  font-size: 11.5px;
  white-space: nowrap;
}
.danger-row .remove-member { color: var(--danger-text); }
@media (hover: hover) {
  .danger-row button:enabled:hover { color: var(--text); background: var(--selection); }
  .danger-row .remove-member:enabled:hover { color: var(--danger-text); background: var(--danger-bottom); }
  .mute-button:enabled:hover { color: var(--caution-text); background: var(--caution-top); }
}
.manager-pending, .manager-error {
  margin: 0;
  padding: 7px 9px;
  border-radius: 9px;
  font-size: 11px;
  line-height: 1.55;
}
.manager-pending { color: var(--caution-text); background: var(--caution-top); }
.manager-error { color: var(--error); background: var(--offline-bg); }
[role="alert"] { color: var(--error); }
label { display: flex; align-items: center; gap: 8px; font-size: 13px; }
@media (pointer: coarse) {
  .manage-trigger, .perm-toggle, .mute-button, .danger-row button { min-height: 44px; }
}
</style>
