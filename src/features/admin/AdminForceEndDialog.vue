<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import {
  AdminApiError,
  adminErrorMessage,
  createCommandId,
  forceEndRoom,
  isRequestAborted,
} from './api'

const props = defineProps<{
  open: boolean
  roomId: string
  roomName: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  ended: [payload: { roomId: string; message: string; alreadyEnded: boolean }]
}>()

const reason = ref('')
const busy = ref(false)
const error = ref('')
let attemptFingerprint = ''
let attemptCommandId = ''
let activeController: AbortController | undefined

const trimmedReason = computed(() => reason.value.trim())
const reasonLength = computed(() => Array.from(reason.value).length)
const canSubmit = computed(() => trimmedReason.value.length > 0 && reasonLength.value <= 500 && !busy.value)

const description = computed(() => {
  const name = props.roomName ? `「${props.roomName}」` : '该房间'
  return `${name}将立即结束，所有成员转入只读回顾。请核对房间与结束原因；操作提交后会写入审计记录。`
})

function resetForm() {
  reason.value = ''
  busy.value = false
  error.value = ''
  attemptFingerprint = ''
  attemptCommandId = ''
  activeController?.abort()
  activeController = undefined
}

watch(() => props.open, open => {
  if (open) resetForm()
  else if (!busy.value) activeController?.abort()
})

function handleOpen(open: boolean) {
  if (busy.value) return
  emit('update:open', open)
}

async function submit() {
  if (!canSubmit.value || !props.roomId) return
  const targetReason = trimmedReason.value
  const fingerprint = props.roomId + '\u0000' + targetReason
  if (fingerprint !== attemptFingerprint) {
    attemptFingerprint = fingerprint
    attemptCommandId = createCommandId()
  }
  const commandId = attemptCommandId
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  busy.value = true
  error.value = ''
  try {
    const result = await forceEndRoom(props.roomId, targetReason, commandId, controller.signal)
    if (controller.signal.aborted) return
    const suffix = result.endedAtMs ? `，已于 ${new Date(result.endedAtMs).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })} 结束` : ''
    emit('update:open', false)
    emit('ended', {
      roomId: props.roomId,
      message: `已强制结束${props.roomName ? '「' + props.roomName + '」' : '房间'}${suffix}`,
      alreadyEnded: false,
    })
  } catch (cause) {
    if (controller.signal.aborted || isRequestAborted(cause)) return
    if (cause instanceof AdminApiError && ['ROOM_CLOSED', 'ROOM_ALREADY_ENDED', 'ROOM_NOT_ACTIVE', 'ROOM_ENDED'].includes(cause.code)) {
      emit('update:open', false)
      emit('ended', {
        roomId: props.roomId,
        message: cause.message || '房间已结束，已刷新当前状态',
        alreadyEnded: true,
      })
      return
    }
    error.value = adminErrorMessage(cause)
  } finally {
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
    title="强制结束房间"
    :description="description"
    :busy="busy"
    :disabled="!canSubmit"
    confirm-label="确认强制结束"
    variant="danger"
    @update:open="handleOpen"
    @confirm="submit"
  >
    <div class="admin-form-stack">
      <label class="admin-field">
        <span>结束原因 <em aria-hidden="true">*</em></span>
        <textarea
          v-model="reason"
          class="admin-textarea"
          rows="4"
          maxlength="500"
          :disabled="busy"
          placeholder="请说明强制结束的具体依据，便于后续审计核查"
          aria-describedby="admin-force-end-help"
        />
      </label>
      <div class="admin-form-meta">
        <span id="admin-force-end-help">1 至 500 字；失败后可保留原因直接重试。</span>
        <span :class="{ 'is-over': reasonLength > 500 }">{{ reasonLength }} / 500</span>
      </div>
      <p class="admin-dialog-note">成员将无法继续播放、发言或编辑，只能查看只读回顾。</p>
      <p v-if="error" class="admin-inline-error" role="alert">{{ error }}</p>
    </div>
  </ConfirmDialog>
</template>
