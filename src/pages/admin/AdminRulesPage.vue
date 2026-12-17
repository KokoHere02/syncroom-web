<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { message } from '../../features/media/api'
import { bytes, num, object, spaceRequest } from '../../features/operations/api'
import '../../styles/admin-aux.css'

interface RuleDraft {
  revision: number
  roomCapacity: number
  ownerRooms: number
  inviteHours: number
  fileBytes: number
  storageBytes: number
}

interface Impact {
  roomsOverCapacity: number
  ownersOverRooms: number
  ownersOverStorage: number
  filesOverLimit: number
}

const MAX_FILE_BYTES = 10000 * (8 * 1024 * 1024)

const draft = ref<RuleDraft>({
  revision: 0,
  roomCapacity: 0,
  ownerRooms: 3,
  inviteHours: 720,
  fileBytes: 2 * 1024 * 1024 * 1024,
  storageBytes: 10 * 1024 * 1024 * 1024,
})
const loaded = ref(false)
const loading = ref(true)
const error = ref('')
const notice = ref('')
const retry = ref(0)
const busy = ref(false)
const approved = ref('')
const publishOpen = ref(false)
const impact = ref<Impact>()
const dialogError = ref('')
let activeController: AbortController | undefined

const payloadObject = computed(() => ({
  revision: draft.value.revision,
  room_capacity: draft.value.roomCapacity,
  owner_rooms: draft.value.ownerRooms,
  invite_hours: draft.value.inviteHours,
  file_bytes: draft.value.fileBytes,
  storage_bytes: draft.value.storageBytes,
}))
const payload = computed(() => JSON.stringify(payloadObject.value))
const validation = computed(() => {
  const value = draft.value
  if (!Number.isSafeInteger(value.roomCapacity) || value.roomCapacity < 0 || value.roomCapacity > 100000) return '房间人数上限需为 0 至 100000 的整数'
  if (!Number.isSafeInteger(value.ownerRooms) || value.ownerRooms < 1 || value.ownerRooms > 100000) return '房主房间上限需为 1 至 100000 的整数'
  if (!Number.isSafeInteger(value.inviteHours) || value.inviteHours < 1 || value.inviteHours > 720) return '邀请有效期需为 1 至 720 小时'
  if (!Number.isSafeInteger(value.fileBytes) || value.fileBytes < 1 || value.fileBytes > MAX_FILE_BYTES) return '单文件上限超出允许范围'
  if (!Number.isSafeInteger(value.storageBytes) || value.storageBytes < 0) return '个人存储上限需为非负整数'
  return ''
})
const isPreviewCurrent = computed(() => !!approved.value && approved.value === payload.value)

function applyLoaded(data: Record<string, unknown>) {
  draft.value = {
    revision: num(data, 'revision'),
    roomCapacity: num(data, 'room_capacity'),
    ownerRooms: num(data, 'owner_rooms'),
    inviteHours: num(data, 'invite_hours'),
    fileBytes: num(data, 'file_bytes'),
    storageBytes: num(data, 'storage_bytes'),
  }
  approved.value = ''
  loaded.value = true
}

async function load(signal: AbortSignal) {
  loading.value = true
  error.value = ''
  try {
    const data = object(await spaceRequest('/admin/rules', 'GET', undefined, signal))
    if (!signal.aborted) applyLoaded(data)
  } catch (cause) {
    if (!signal.aborted) error.value = message(cause)
  } finally {
    if (!signal.aborted) loading.value = false
  }
}

async function preview() {
  if (busy.value || validation.value) return
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  busy.value = true
  error.value = ''
  notice.value = ''
  dialogError.value = ''
  const snapshot = payload.value
  try {
    const data = object(await spaceRequest('/admin/rules/preview', 'POST', payloadObject.value, controller.signal))
    if (controller.signal.aborted || snapshot !== payload.value) return
    impact.value = {
      roomsOverCapacity: num(data, 'rooms_over_capacity'),
      ownersOverRooms: num(data, 'owners_over_rooms'),
      ownersOverStorage: num(data, 'owners_over_storage'),
      filesOverLimit: num(data, 'files_over_limit'),
    }
    approved.value = snapshot
    publishOpen.value = true
  } catch (cause) {
    if (!controller.signal.aborted) error.value = message(cause)
  } finally {
    if (activeController === controller) {
      busy.value = false
      activeController = undefined
    }
  }
}

async function save() {
  if (busy.value || !isPreviewCurrent.value || validation.value) return
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  busy.value = true
  dialogError.value = ''
  try {
    await spaceRequest('/admin/rules', 'PATCH', payloadObject.value, controller.signal)
    if (controller.signal.aborted) return
    publishOpen.value = false
    notice.value = '新规则已生效'
    approved.value = ''
    retry.value++
  } catch (cause) {
    if (!controller.signal.aborted) dialogError.value = message(cause)
  } finally {
    if (activeController === controller) {
      busy.value = false
      activeController = undefined
    }
  }
}

function restoreCurrent() {
  retry.value++
}

watch(payload, (next) => {
  if (approved.value && approved.value !== next) {
    approved.value = ''
    dialogError.value = '配置已修改，请重新预览后再生效。'
  }
})

watch(retry, async (_, __, cleanup) => {
  const controller = new AbortController()
  cleanup(() => controller.abort())
  await load(controller.signal)
}, { immediate: true })

onUnmounted(() => activeController?.abort())
</script>

<template>
  <main class="ax-page">
    <header class="ax-head">
      <div class="ax-head-copy">
        <h1>规则与配额</h1>
      </div>
      <div class="ax-toolbar">
        <AppButton variant="plain" :busy="loading" @click="retry++">刷新</AppButton>
      </div>
    </header>

    <p v-if="notice" class="ax-notice" role="status">{{ notice }}</p>
    <div v-if="loading && !loaded" class="ax-state ax-state--center" role="status">正在读取规则…</div>
    <div v-else-if="error && !loaded" class="ax-state ax-state--error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="retry++">重试</AppButton>
    </div>
    <section v-else-if="loaded" class="ax-panel">
      <div class="ax-panel-head">
        <h2>平台规则</h2>
        <span class="rules-revision">修订 {{ draft.revision }}</span>
      </div>
      <form class="rules-form" @submit.prevent="preview">
        <label class="rule-field">
          <span>房间人数上限</span>
          <div class="rule-input">
            <input v-model.number="draft.roomCapacity" type="number" step="1" min="0" max="100000" :disabled="busy">
            <em>人</em>
          </div>
          <small>0 表示未设置</small>
        </label>
        <label class="rule-field">
          <span>每位房主进行中房间上限</span>
          <div class="rule-input">
            <input v-model.number="draft.ownerRooms" type="number" step="1" min="1" max="100000" :disabled="busy">
            <em>个</em>
          </div>
        </label>
        <label class="rule-field">
          <span>邀请最长有效期</span>
          <div class="rule-input">
            <input v-model.number="draft.inviteHours" type="number" step="1" min="1" max="720" :disabled="busy">
            <em>小时</em>
          </div>
        </label>
        <label class="rule-field">
          <span>单文件上限</span>
          <div class="rule-input">
            <input v-model.number="draft.fileBytes" type="number" step="1" min="1" :max="MAX_FILE_BYTES" :disabled="busy">
            <em>字节</em>
          </div>
          <small>{{ draft.fileBytes > 0 ? '约 ' + bytes(draft.fileBytes) : '需大于 0' }}</small>
        </label>
        <label class="rule-field">
          <span>个人存储上限</span>
          <div class="rule-input">
            <input v-model.number="draft.storageBytes" type="number" step="1" min="0" :disabled="busy">
            <em>字节</em>
          </div>
          <small>{{ draft.storageBytes > 0 ? '约 ' + bytes(draft.storageBytes) : '0 表示未设置' }}</small>
        </label>
        <p v-if="validation" class="rules-error" role="alert">{{ validation }}</p>
        <p v-if="error" class="rules-error" role="alert">{{ error }}</p>
        <div class="rules-actions">
          <AppButton type="submit" :busy="busy" :disabled="!!validation">预览影响</AppButton>
          <AppButton variant="plain" :disabled="busy" @click="restoreCurrent">恢复当前值</AppButton>
        </div>
      </form>
    </section>

    <ConfirmDialog
      v-model:open="publishOpen"
      title="应用新规则"
      description="确认后，新设置将立即生效；已有成员、邀请和上传预留沿用原额度。"
      :busy="busy"
      :disabled="!isPreviewCurrent || !!validation"
      confirm-label="确认生效"
      @confirm="save"
    >
      <dl v-if="impact" class="impact-grid">
        <div>
          <dt>超出人数配置的房间</dt>
          <dd>{{ impact.roomsOverCapacity }}</dd>
        </div>
        <div>
          <dt>超出房间数的房主</dt>
          <dd>{{ impact.ownersOverRooms }}</dd>
        </div>
        <div>
          <dt>存储超额账号</dt>
          <dd>{{ impact.ownersOverStorage }}</dd>
        </div>
        <div>
          <dt>超出单文件限制的视频</dt>
          <dd>{{ impact.filesOverLimit }}</dd>
        </div>
      </dl>
      <p v-if="dialogError" class="rules-error" role="alert">{{ dialogError }}</p>
    </ConfirmDialog>
  </main>
</template>

<style scoped>
.rules-revision {
  color: var(--text-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.rules-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 18px;
}

.rule-field {
  display: grid;
  gap: 5px;
  min-width: 0;
  color: var(--text);
  font-size: 12px;
  font-weight: 650;
}

.rule-field small {
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 400;
}

.rule-input {
  display: flex;
  align-items: center;
  border: 1px solid var(--divider);
  border-radius: 13px;
  background: var(--input-bg);
  overflow: hidden;
}

.rule-input:focus-within {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 20%, transparent);
  outline-offset: 1px;
}

.rule-input input {
  min-width: 0;
  flex: 1;
  min-height: 39px;
  padding: 7px 11px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.rule-input em {
  flex: none;
  padding: 0 11px;
  color: var(--text-muted);
  font-size: 11px;
  font-style: normal;
  font-weight: 500;
}

.rules-error {
  grid-column: 1 / -1;
  margin: 0;
  color: var(--error);
  font-size: 12px;
}

.rules-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  grid-column: 1 / -1;
  padding-top: 13px;
  border-top: 1px solid var(--divider);
}

.impact-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
  margin: 0;
}

.impact-grid div {
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: var(--input-bg);
}

.impact-grid dt {
  color: var(--text-muted);
  font-size: 10.5px;
}

.impact-grid dd {
  margin: 4px 0 0;
  color: var(--text);
  font-size: 20px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 620px) {
  .rules-form,
  .impact-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .rules-error {
    grid-column: auto;
  }

  .rules-actions {
    grid-column: auto;
  }

  .rule-input input {
    font-size: 16px;
  }
}
</style>
