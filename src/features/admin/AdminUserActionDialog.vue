<script lang="ts">
export type AdminUserDialogAction = 'disable' | 'restore' | 'role'
</script>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AppSelect from '../../components/ui/AppSelect.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import {
  AdminApiError,
  adminErrorMessage,
  updateUser,
  type AdminRole,
  type AdminUser,
  type AdminUserUpdate,
} from './api'
import { roleLabel, roleOptionLabel } from './format'
import { userPermissions, type AdminActor } from './permissions'

const props = defineProps<{
  open: boolean
  user: AdminUser | null
  action: AdminUserDialogAction | ''
  actor: AdminActor | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  updated: [payload: { action: AdminUserDialogAction; message: string }]
  stale: [payload: { message: string }]
  forbidden: [payload: { message: string }]
}>()

const selectedRole = ref<AdminRole>('operator')
const reason = ref('')
const password = ref('')
const busy = ref(false)
const error = ref('')
let activeController: AbortController | undefined

const roleChoices: readonly { value: AdminRole; label: string }[] = [
  { value: 'user', label: roleOptionLabel('user') },
  { value: 'operator', label: roleOptionLabel('operator') },
  { value: 'admin', label: roleOptionLabel('admin') },
]

function defaultRole(current?: AdminRole): AdminRole {
  if (current === 'user') return 'operator'
  if (current === 'operator') return 'user'
  return 'operator'
}

const availableRoles = computed(() => roleChoices.filter(choice => choice.value !== props.user?.role))
const trimmedReason = computed(() => reason.value.trim())
const reasonLength = computed(() => Array.from(reason.value).length)

const permissions = computed(() => props.user
  ? userPermissions(props.user, props.actor)
  : { isSelf: false, isAdmin: false, canDisable: false, canRestore: false, canChangeRole: false, reason: '' })

const title = computed(() => {
  if (props.action === 'disable') return '停用账号'
  if (props.action === 'restore') return '恢复账号'
  if (props.action === 'role') return '调整角色'
  return '账号处置'
})

const description = computed(() => {
  const target = props.user
  if (!target) return ''
  if (props.action === 'disable') {
    return `停用「${target.nickname || target.id}」后，该账号将立即退出所有设备，现有房间连接与语音能力失效，且无法再次登录，直到管理员恢复。`
  }
  if (props.action === 'restore') {
    return `恢复「${target.nickname || target.id}」后，账号可重新登录；旧设备会话不会恢复，原有房间关系与片源资产保持不变。`
  }
  if (props.action === 'role') {
    return `将「${target.nickname || target.id}」的角色从${roleLabel(target.role)}调整为${roleLabel(selectedRole.value)}。提交后其现有会话会被撤销，需要重新登录；最后一名有效管理员不能降权。`
  }
  return ''
})

const confirmLabel = computed(() => {
  if (props.action === 'disable') return '确认停用'
  if (props.action === 'restore') return '确认恢复'
  if (props.action === 'role') return '确认调整角色'
  return '确认'
})

const confirmVariant = computed<'danger' | 'primary' | 'caution'>(() => {
  if (props.action === 'disable') return 'danger'
  if (props.action === 'role') return 'caution'
  return 'primary'
})

const canSubmit = computed(() => {
  if (busy.value || !props.user || !props.action) return false
  if (trimmedReason.value.length === 0 || reasonLength.value > 500) return false
  if (props.action === 'disable' && !permissions.value.canDisable) return false
  if (props.action === 'restore' && !permissions.value.canRestore) return false
  if (props.action === 'role') {
    return permissions.value.canChangeRole
      && selectedRole.value !== props.user.role
      && password.value.length > 0
  }
  return true
})

function resetForm() {
  reason.value = ''
  password.value = ''
  error.value = ''
  busy.value = false
  selectedRole.value = defaultRole(props.user?.role)
  activeController?.abort()
  activeController = undefined
}

watch(
  [() => props.open, () => props.action, () => props.user?.id],
  ([open]) => {
    if (open) resetForm()
    else if (!busy.value) activeController?.abort()
  },
)

watch(() => props.user?.role, currentRole => {
  if (currentRole && selectedRole.value === currentRole) selectedRole.value = defaultRole(currentRole)
}, { immediate: true })

function changeRole(value: string) {
  const next = roleChoices.find(choice => choice.value === value)
  if (next) {
    selectedRole.value = next.value
    error.value = ''
  }
}

function handleOpen(open: boolean) {
  if (busy.value) return
  emit('update:open', open)
}

async function submit() {
  const target = props.user
  const action = props.action
  if (!target || !action || !canSubmit.value) return
  const base = { revision: target.revision, reason: trimmedReason.value }
  let input: AdminUserUpdate
  if (action === 'role') {
    if (selectedRole.value === target.role) return
    input = {
      ...base,
      action: 'role',
      role: selectedRole.value,
      current_password: password.value,
    }
  } else {
    input = { ...base, action }
  }
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  busy.value = true
  error.value = ''
  try {
    await updateUser(target.id, input, controller.signal)
    if (controller.signal.aborted) return
    const notice = action === 'disable'
      ? `已停用「${target.nickname || target.id}」`
      : action === 'restore'
        ? `已恢复「${target.nickname || target.id}」`
        : `已将「${target.nickname || target.id}」调整为${roleLabel(selectedRole.value)}`
    emit('update:open', false)
    emit('updated', { action, message: notice })
  } catch (cause) {
    if (controller.signal.aborted) return
    const message = adminErrorMessage(cause)
    error.value = message
    if (cause instanceof AdminApiError) {
      if (cause.code === 'REVISION_CONFLICT' || cause.code === 'LAST_ADMIN' || cause.code === 'ACCOUNT_DISABLED' || cause.status === 409) {
        emit('stale', { message })
      } else if (cause.status === 403) {
        emit('forbidden', { message })
      }
    }
  } finally {
    password.value = ''
    if (activeController === controller) {
      busy.value = false
      activeController = undefined
    }
  }
}

onUnmounted(() => activeController?.abort())
</script>

<template>
  <ConfirmDialog
    :open="open"
    :title="title"
    :description="description"
    :busy="busy"
    :disabled="!canSubmit"
    :confirm-label="confirmLabel"
    :variant="confirmVariant"
    :size="action === 'role' ? 'default' : 'default'"
    @update:open="handleOpen"
    @confirm="submit"
  >
    <div class="admin-form-stack">
      <template v-if="action === 'role'">
        <label class="admin-field">
          <span>新角色 <em aria-hidden="true">*</em></span>
          <AppSelect
            :value="selectedRole"
            :options="availableRoles"
            label="选择新角色"
            :disabled="busy || !permissions.canChangeRole"
            @select="changeRole"
          />
        </label>
        <label class="admin-field">
          <span>当前管理员密码 <em aria-hidden="true">*</em></span>
          <input
            v-model="password"
            class="admin-input"
            type="password"
            autocomplete="current-password"
            :disabled="busy || !permissions.canChangeRole"
            placeholder="用于复验本次角色调整"
          >
        </label>
      </template>

      <label class="admin-field">
        <span>操作原因 <em aria-hidden="true">*</em></span>
        <textarea
          v-model="reason"
          class="admin-textarea"
          rows="4"
          maxlength="500"
          :disabled="busy"
          :placeholder="action === 'role' ? '请说明角色调整依据或对应工单号' : '请填写具体处置原因，将写入操作审计'"
          aria-describedby="admin-user-action-help"
        />
      </label>
      <div class="admin-form-meta">
        <span id="admin-user-action-help">原因必填，1 至 500 字。</span>
        <span :class="{ 'is-over': reasonLength > 500 }">{{ reasonLength }} / 500</span>
      </div>

      <p v-if="action === 'disable'" class="admin-dialog-note">停用不等同注销；用户不能自行恢复，只能在管理员核验后恢复。</p>
      <p v-else-if="action === 'restore'" class="admin-dialog-note">恢复不会复用旧会话，也不会恢复已失效的设备与令牌。</p>
      <p v-else-if="action === 'role'" class="admin-dialog-note">角色权限独立于片源观看权和房间控制权；服务端会再次校验最后一名管理员约束。</p>
      <p v-if="permissions.reason && !canSubmit && !busy" class="admin-dialog-note is-warning">{{ permissions.reason }}</p>
      <p v-if="error" class="admin-inline-error" role="alert">{{ error }}</p>
    </div>
  </ConfirmDialog>
</template>
