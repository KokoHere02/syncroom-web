<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue'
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

type RuleField = 'roomCapacity' | 'ownerRooms' | 'inviteHours' | 'fileBytes' | 'storageBytes'

interface ValidationIssue {
  field: RuleField
  message: string
}

const MAX_FILE_BYTES = 10000 * (8 * 1024 * 1024)
const MAX_STORAGE_BYTES = Number.MAX_SAFE_INTEGER

function initialDraft(): RuleDraft {
  return {
    revision: 0,
    roomCapacity: 0,
    ownerRooms: 3,
    inviteHours: 720,
    fileBytes: 2 * 1024 * 1024 * 1024,
    storageBytes: 10 * 1024 * 1024 * 1024,
  }
}

const current = ref<RuleDraft>(initialDraft())
const draft = ref<RuleDraft>(initialDraft())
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
const returnFocusTarget = shallowRef<HTMLElement | null>(null)
const noticeElement = ref<HTMLElement | null>(null)
let activeController: AbortController | undefined
let shouldFocusNotice = false

function payloadFor(value: RuleDraft) {
  return {
    revision: value.revision,
    room_capacity: value.roomCapacity,
    owner_rooms: value.ownerRooms,
    invite_hours: value.inviteHours,
    file_bytes: value.fileBytes,
    storage_bytes: value.storageBytes,
  }
}

const currentObject = computed(() => payloadFor(current.value))
const payloadObject = computed(() => payloadFor(draft.value))
const currentPayload = computed(() => JSON.stringify(currentObject.value))
const payload = computed(() => JSON.stringify(payloadObject.value))
const isDirty = computed(() => payload.value !== currentPayload.value)
const isEditDisabled = computed(() => loading.value || busy.value)
const validation = computed<ValidationIssue | undefined>(() => {
  const value = draft.value
  if (!Number.isSafeInteger(value.roomCapacity) || value.roomCapacity < 0 || value.roomCapacity > 100000) {
    return { field: 'roomCapacity', message: '房间人数上限需为 0 至 100000 的整数' }
  }
  if (!Number.isSafeInteger(value.ownerRooms) || value.ownerRooms < 1 || value.ownerRooms > 100000) {
    return { field: 'ownerRooms', message: '房主房间上限需为 1 至 100000 的整数' }
  }
  if (!Number.isSafeInteger(value.inviteHours) || value.inviteHours < 1 || value.inviteHours > 720) {
    return { field: 'inviteHours', message: '邀请有效期需为 1 至 720 小时' }
  }
  if (!Number.isSafeInteger(value.fileBytes) || value.fileBytes < 1 || value.fileBytes > MAX_FILE_BYTES) {
    return { field: 'fileBytes', message: '单文件上限需为 1 至 83886080000 字节的整数' }
  }
  if (!Number.isSafeInteger(value.storageBytes) || value.storageBytes < 0 || value.storageBytes > MAX_STORAGE_BYTES) {
    return { field: 'storageBytes', message: '个人存储上限需为 0 至 9007199254740991 字节的整数' }
  }
  return undefined
})
const isPreviewCurrent = computed(() => !!approved.value && approved.value === payload.value)

function countText(value: number, unit: string) {
  return Number.isSafeInteger(value) && value >= 0 ? value.toLocaleString('zh-CN') + ' ' + unit : '—'
}

function capacityText(value: number) {
  if (value === 0) return '未设置'
  return countText(value, '人')
}

function ownerRoomsText(value: number) {
  return value >= 1 ? countText(value, '个') : '—'
}

function inviteHoursText(value: number) {
  if (!Number.isSafeInteger(value) || value < 1) return '—'
  const duration = value.toLocaleString('zh-CN') + ' 小时'
  return value % 24 === 0 ? `${duration}（${value / 24} 天）` : duration
}

function byteQuotaText(value: number, zeroText: string) {
  if (value === 0) return zeroText
  return Number.isSafeInteger(value) && value > 0 ? bytes(value) : '—'
}

const currentSummary = computed(() => ({
  roomCapacity: capacityText(current.value.roomCapacity),
  ownerRooms: ownerRoomsText(current.value.ownerRooms),
  inviteHours: inviteHoursText(current.value.inviteHours),
  fileBytes: byteQuotaText(current.value.fileBytes, '未设置'),
  storageBytes: byteQuotaText(current.value.storageBytes, '未设置'),
}))

const draftSummary = computed(() => ({
  roomCapacity: capacityText(draft.value.roomCapacity),
  ownerRooms: ownerRoomsText(draft.value.ownerRooms),
  inviteHours: inviteHoursText(draft.value.inviteHours),
  fileBytes: byteQuotaText(draft.value.fileBytes, '未设置'),
  storageBytes: byteQuotaText(draft.value.storageBytes, '未设置'),
}))

const changedFields = computed<Record<RuleField, boolean>>(() => ({
  roomCapacity: draft.value.roomCapacity !== current.value.roomCapacity,
  ownerRooms: draft.value.ownerRooms !== current.value.ownerRooms,
  inviteHours: draft.value.inviteHours !== current.value.inviteHours,
  fileBytes: draft.value.fileBytes !== current.value.fileBytes,
  storageBytes: draft.value.storageBytes !== current.value.storageBytes,
}))

function describedBy(field: RuleField, id: string) {
  const help = `rule-${id}-help`
  return validation.value?.field === field ? `${help} rule-${id}-error` : `${help} rule-${id}-current`
}

function applyLoaded(data: Record<string, unknown>) {
  const next: RuleDraft = {
    revision: num(data, 'revision'),
    roomCapacity: num(data, 'room_capacity'),
    ownerRooms: num(data, 'owner_rooms'),
    inviteHours: num(data, 'invite_hours'),
    fileBytes: num(data, 'file_bytes'),
    storageBytes: num(data, 'storage_bytes'),
  }
  current.value = { ...next }
  draft.value = { ...next }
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
  shouldFocusNotice = false
  returnFocusTarget.value = document.activeElement instanceof HTMLElement ? document.activeElement : null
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
    shouldFocusNotice = true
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
  if (busy.value || loading.value) return
  draft.value = { ...current.value }
  notice.value = ''
}

watch(isEditDisabled, (disabled) => {
  if (disabled || !shouldFocusNotice) return
  shouldFocusNotice = false
  void nextTick(() => noticeElement.value?.focus())
})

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
  <main class="ax-page rules-page" :aria-busy="loading">
    <header class="ax-head">
      <div class="ax-head-copy">
        <h1>规则与配额</h1>
        <p>集中管理房间容量、邀请期限与存储配额；修改经影响预览确认后生效。</p>
      </div>
      <div class="ax-toolbar">
        <AppButton variant="plain" :busy="loading" @click="retry++">
          <svg class="rules-refresh-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 6v5h-5M4 18v-5h5" />
            <path d="M18.5 9A7.5 7.5 0 0 0 5.7 6.2L4 11m16 2-1.7 4.8A7.5 7.5 0 0 1 5.5 15" />
          </svg>
          刷新
        </AppButton>
      </div>
    </header>

    <p v-if="notice" ref="noticeElement" class="ax-notice" tabindex="-1" role="status">{{ notice }}</p>
    <div v-if="loading && !loaded" class="ax-state ax-state--center" role="status">正在读取规则…</div>
    <div v-else-if="error && !loaded" class="ax-state ax-state--error" role="alert">
      <span>{{ error }}</span>
      <AppButton variant="plain" @click="retry++">重试</AppButton>
    </div>
    <section v-else-if="loaded" class="ax-panel rules-panel" aria-labelledby="rules-panel-title">
      <header class="rules-panel-head">
        <div class="rules-panel-title">
          <span class="rules-title-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M4 6h6m4 0h6M12 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z" />
              <path d="M4 12h10m4 0h2M16 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z" />
              <path d="M4 18h3m4 0h9M9 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z" />
            </svg>
          </span>
          <div>
            <h2 id="rules-panel-title">平台规则</h2>
            <p>填写编辑草稿，再预览受影响范围；确认前不会改动当前生效规则。</p>
          </div>
        </div>
        <span class="ax-pill ax-pill--blue rules-revision">当前修订 {{ current.revision }}</span>
      </header>

      <form class="rules-form" :aria-busy="busy" @submit.prevent="preview">
        <fieldset class="rule-group" :disabled="isEditDisabled">
          <legend class="sr-only">房间与协作</legend>
          <div class="rule-group-head" aria-hidden="true">
            <h3>房间与协作</h3>
            <p>控制单房间人数、房主可持有的进行中房间数，以及邀请链接的最长有效期。</p>
          </div>
          <div class="rule-list">
            <div
              class="rule-row"
              :class="{ 'is-changed': changedFields.roomCapacity, 'is-invalid': validation?.field === 'roomCapacity' }"
            >
              <div class="rule-copy">
                <div class="rule-label-line">
                  <label for="rule-room-capacity">房间人数上限</label>
                  <span v-if="changedFields.roomCapacity" class="rule-changed">草稿已修改</span>
                </div>
                <p id="rule-room-capacity-help">0 表示不设人数上限；填写后按整数人数校验。</p>
              </div>
              <div class="rule-control">
                <div class="rule-input">
                  <input
                    id="rule-room-capacity"
                    v-model.number="draft.roomCapacity"
                    type="number"
                    inputmode="numeric"
                    step="1"
                    min="0"
                    max="100000"
                    autocomplete="off"
                    :aria-invalid="validation?.field === 'roomCapacity'"
                    :aria-describedby="describedBy('roomCapacity', 'room-capacity')"
                  >
                  <em aria-hidden="true">人</em>
                </div>
                <p v-if="validation?.field === 'roomCapacity'" id="rule-room-capacity-error" class="rule-field-error" role="alert">
                  {{ validation.message }}
                </p>
                <p v-else id="rule-room-capacity-current" class="rule-current">
                  <span>当前生效 <strong>{{ currentSummary.roomCapacity }}</strong></span>
                  <span v-if="changedFields.roomCapacity" class="rule-draft">
                    草稿 <strong>{{ draftSummary.roomCapacity }}</strong>
                  </span>
                </p>
              </div>
            </div>

            <div
              class="rule-row"
              :class="{ 'is-changed': changedFields.ownerRooms, 'is-invalid': validation?.field === 'ownerRooms' }"
            >
              <div class="rule-copy">
                <div class="rule-label-line">
                  <label for="rule-owner-rooms">每位房主进行中房间上限</label>
                  <span v-if="changedFields.ownerRooms" class="rule-changed">草稿已修改</span>
                </div>
                <p id="rule-owner-rooms-help">限制同一房主可同时进行的房间数量，至少为 1。</p>
              </div>
              <div class="rule-control">
                <div class="rule-input">
                  <input
                    id="rule-owner-rooms"
                    v-model.number="draft.ownerRooms"
                    type="number"
                    inputmode="numeric"
                    step="1"
                    min="1"
                    max="100000"
                    autocomplete="off"
                    :aria-invalid="validation?.field === 'ownerRooms'"
                    :aria-describedby="describedBy('ownerRooms', 'owner-rooms')"
                  >
                  <em aria-hidden="true">个</em>
                </div>
                <p v-if="validation?.field === 'ownerRooms'" id="rule-owner-rooms-error" class="rule-field-error" role="alert">
                  {{ validation.message }}
                </p>
                <p v-else id="rule-owner-rooms-current" class="rule-current">
                  <span>当前生效 <strong>{{ currentSummary.ownerRooms }}</strong></span>
                  <span v-if="changedFields.ownerRooms" class="rule-draft">
                    草稿 <strong>{{ draftSummary.ownerRooms }}</strong>
                  </span>
                </p>
              </div>
            </div>

            <div
              class="rule-row"
              :class="{ 'is-changed': changedFields.inviteHours, 'is-invalid': validation?.field === 'inviteHours' }"
            >
              <div class="rule-copy">
                <div class="rule-label-line">
                  <label for="rule-invite-hours">邀请最长有效期</label>
                  <span v-if="changedFields.inviteHours" class="rule-changed">草稿已修改</span>
                </div>
                <p id="rule-invite-hours-help">新签发邀请链接的最长有效时间，最多 720 小时（30 天）。</p>
              </div>
              <div class="rule-control">
                <div class="rule-input">
                  <input
                    id="rule-invite-hours"
                    v-model.number="draft.inviteHours"
                    type="number"
                    inputmode="numeric"
                    step="1"
                    min="1"
                    max="720"
                    autocomplete="off"
                    :aria-invalid="validation?.field === 'inviteHours'"
                    :aria-describedby="describedBy('inviteHours', 'invite-hours')"
                  >
                  <em aria-hidden="true">小时</em>
                </div>
                <p v-if="validation?.field === 'inviteHours'" id="rule-invite-hours-error" class="rule-field-error" role="alert">
                  {{ validation.message }}
                </p>
                <p v-else id="rule-invite-hours-current" class="rule-current">
                  <span>当前生效 <strong>{{ currentSummary.inviteHours }}</strong></span>
                  <span v-if="changedFields.inviteHours" class="rule-draft">
                    草稿 <strong>{{ draftSummary.inviteHours }}</strong>
                  </span>
                </p>
              </div>
            </div>
          </div>
        </fieldset>

        <fieldset class="rule-group" :disabled="isEditDisabled">
          <legend class="sr-only">媒体与存储</legend>
          <div class="rule-group-head" aria-hidden="true">
            <h3>媒体与存储</h3>
            <p>输入精确字节数，表单同步换算出常用容量单位；下调后不影响已预留的上传额度。</p>
          </div>
          <div class="rule-list">
            <div
              class="rule-row"
              :class="{ 'is-changed': changedFields.fileBytes, 'is-invalid': validation?.field === 'fileBytes' }"
            >
              <div class="rule-copy">
                <div class="rule-label-line">
                  <label for="rule-file-bytes">单文件上限</label>
                  <span v-if="changedFields.fileBytes" class="rule-changed">草稿已修改</span>
                </div>
                <p id="rule-file-bytes-help">单个视频文件允许占用的最大体积，按整数字节提交。</p>
              </div>
              <div class="rule-control">
                <div class="rule-input">
                  <input
                    id="rule-file-bytes"
                    v-model.number="draft.fileBytes"
                    type="number"
                    inputmode="numeric"
                    step="1"
                    min="1"
                    :max="MAX_FILE_BYTES"
                    autocomplete="off"
                    :aria-invalid="validation?.field === 'fileBytes'"
                    :aria-describedby="describedBy('fileBytes', 'file-bytes')"
                  >
                  <em aria-hidden="true">字节</em>
                </div>
                <p v-if="validation?.field === 'fileBytes'" id="rule-file-bytes-error" class="rule-field-error" role="alert">
                  {{ validation.message }}
                </p>
                <p v-else id="rule-file-bytes-current" class="rule-current">
                  <span>当前生效 <strong>{{ currentSummary.fileBytes }}</strong></span>
                  <span v-if="changedFields.fileBytes" class="rule-draft">
                    草稿 <strong>{{ draftSummary.fileBytes }}</strong>
                  </span>
                </p>
              </div>
            </div>

            <div
              class="rule-row"
              :class="{ 'is-changed': changedFields.storageBytes, 'is-invalid': validation?.field === 'storageBytes' }"
            >
              <div class="rule-copy">
                <div class="rule-label-line">
                  <label for="rule-storage-bytes">个人存储上限</label>
                  <span v-if="changedFields.storageBytes" class="rule-changed">草稿已修改</span>
                </div>
                <p id="rule-storage-bytes-help">每位用户可用于专属视频的存储空间；0 表示未设置个人上限。</p>
              </div>
              <div class="rule-control">
                <div class="rule-input">
                  <input
                    id="rule-storage-bytes"
                    v-model.number="draft.storageBytes"
                    type="number"
                    inputmode="numeric"
                    step="1"
                    min="0"
                    :max="MAX_STORAGE_BYTES"
                    autocomplete="off"
                    :aria-invalid="validation?.field === 'storageBytes'"
                    :aria-describedby="describedBy('storageBytes', 'storage-bytes')"
                  >
                  <em aria-hidden="true">字节</em>
                </div>
                <p v-if="validation?.field === 'storageBytes'" id="rule-storage-bytes-error" class="rule-field-error" role="alert">
                  {{ validation.message }}
                </p>
                <p v-else id="rule-storage-bytes-current" class="rule-current">
                  <span>当前生效 <strong>{{ currentSummary.storageBytes }}</strong></span>
                  <span v-if="changedFields.storageBytes" class="rule-draft">
                    草稿 <strong>{{ draftSummary.storageBytes }}</strong>
                  </span>
                </p>
              </div>
            </div>
          </div>
        </fieldset>

        <p v-if="error" class="rules-error" role="alert">{{ error }}</p>
        <footer class="rules-actions">
          <p class="rules-action-note">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 11v5m0-8h.01" />
            </svg>
            确认生效前，会先展示超出新限额的房间、房主、账号与视频数量。
          </p>
          <div class="rules-action-buttons">
            <AppButton variant="plain" :disabled="isEditDisabled || !isDirty" @click="restoreCurrent">恢复当前值</AppButton>
            <AppButton type="submit" :busy="busy" :disabled="loading || !!validation">预览影响</AppButton>
          </div>
        </footer>
      </form>
    </section>

    <ConfirmDialog
      v-model:open="publishOpen"
      title="应用新规则"
      description="确认后，新设置将立即生效；已有成员、邀请和上传预留沿用原额度。"
      :busy="busy"
      :disabled="!isPreviewCurrent || !!validation"
      :return-focus="returnFocusTarget"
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
.rules-page {
  max-width: 1040px;
}

.rules-refresh-icon {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.rules-panel {
  padding: 0;
  overflow: hidden;
}

.rules-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
  padding: 18px 22px 16px;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 76%, transparent);
  background: color-mix(in srgb, var(--surface-2) 38%, var(--surface));
}

.rules-panel-title {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
}

.rules-panel-title > div {
  min-width: 0;
}

.rules-title-icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 38px;
  height: 38px;
  border: 1px solid color-mix(in srgb, var(--link) 14%, var(--divider));
  border-radius: 11px;
  background: var(--selection);
  color: var(--link);
}

.rules-title-icon svg {
  width: 19px;
  height: 19px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.rules-panel-head h2 {
  margin: 0;
  color: var(--text);
  font-size: 16px;
  font-weight: 690;
  line-height: 1.35;
  letter-spacing: -.015em;
}

.rules-panel-head p {
  margin: 2px 0 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.rules-revision {
  flex: none;
  min-height: 28px;
  padding-inline: 10px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.rules-form {
  display: grid;
  gap: 22px;
  padding: 20px 22px 22px;
}

.rule-group {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.rule-group + .rule-group {
  padding-top: 21px;
  border-top: 1px solid color-mix(in srgb, var(--divider) 72%, transparent);
}

.rule-group:disabled {
  opacity: .72;
}

.rule-group-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 3px 9px;
  margin-bottom: 7px;
}

.rule-group-head h3 {
  margin: 0;
  color: var(--text);
  font-size: 13px;
  font-weight: 680;
  line-height: 1.45;
}

.rule-group-head p {
  margin: 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.rule-list {
  border-top: 1px solid color-mix(in srgb, var(--divider) 64%, transparent);
}

.rule-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 240px;
  align-items: center;
  gap: 10px 28px;
  min-width: 0;
  padding: 12px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 64%, transparent);
}

.rule-row:last-child {
  padding-bottom: 3px;
  border-bottom: 0;
}

.rule-copy {
  min-width: 0;
}

.rule-label-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 8px;
  min-width: 0;
}

.rule-label-line label {
  color: var(--text);
  font-size: 13px;
  font-weight: 660;
  line-height: 1.45;
}

.rule-copy > p {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.rule-changed {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--selection);
  color: var(--link);
  font-size: 10px;
  font-weight: 650;
  line-height: 1.5;
  white-space: nowrap;
}

.rule-control {
  width: 240px;
  max-width: 100%;
  min-width: 0;
  justify-self: end;
}

.rule-input {
  display: flex;
  align-items: stretch;
  min-height: 42px;
  border: 1px solid var(--divider);
  border-radius: 13px;
  background: var(--input-bg);
  overflow: hidden;
  transition: border-color 160ms ease, background-color 160ms ease;
}

.rule-row.is-changed .rule-input {
  border-color: color-mix(in srgb, var(--link) 36%, var(--divider));
}

.rule-input:focus-within {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 20%, transparent);
  outline-offset: 1px;
}

.rule-row.is-invalid .rule-input {
  border-color: var(--error);
  background: color-mix(in srgb, var(--error) 3%, var(--input-bg));
}

.rule-row.is-invalid .rule-input:focus-within {
  outline-color: color-mix(in srgb, var(--error) 20%, transparent);
}

.rule-input input {
  width: 100%;
  min-width: 0;
  flex: 1;
  min-height: 40px;
  padding: 7px 11px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13.5px;
  font-weight: 560;
  font-variant-numeric: tabular-nums;
}

.rule-input em {
  display: grid;
  flex: none;
  place-items: center;
  min-width: 52px;
  padding: 0 10px;
  border-left: 1px solid color-mix(in srgb, var(--divider) 82%, transparent);
  background: color-mix(in srgb, var(--surface-2) 68%, var(--surface));
  color: var(--text-muted);
  font-size: 11px;
  font-style: normal;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
}

.rule-current,
.rule-field-error {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 5px;
  min-height: 17px;
  margin: 4px 2px 0;
  font-size: 11px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}

.rule-current {
  color: var(--text-muted);
}

.rule-current strong {
  color: var(--text);
  font-weight: 620;
}

.rule-draft {
  color: var(--link);
}

.rule-draft::before {
  content: '·';
  margin-right: 5px;
  color: var(--text-muted);
}

.rule-field-error {
  color: var(--error);
  font-weight: 560;
}

.rules-error {
  margin: 0;
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--error) 28%, var(--divider));
  border-radius: 11px;
  background: color-mix(in srgb, var(--error) 5%, var(--surface));
  color: var(--error);
  font-size: 12px;
  line-height: 1.55;
}

.rules-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 18px;
  padding-top: 16px;
  border-top: 1px solid color-mix(in srgb, var(--divider) 76%, transparent);
}

.rules-action-note {
  display: flex;
  align-items: flex-start;
  flex: 1 1 300px;
  gap: 7px;
  min-width: 0;
  margin: 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.rules-action-note svg {
  flex: none;
  width: 15px;
  height: 15px;
  margin-top: 2px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.rules-action-buttons {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  flex: none;
}

.impact-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 0;
}

.impact-grid div {
  min-width: 0;
  padding: 11px 12px;
  border: 1px solid var(--divider);
  border-radius: 12px;
  background: color-mix(in srgb, var(--surface-2) 64%, transparent);
}

.impact-grid dt {
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.5;
}

.impact-grid dd {
  margin: 5px 0 0;
  color: var(--text);
  font-size: 22px;
  font-weight: 710;
  line-height: 1.1;
  letter-spacing: -.02em;
  font-variant-numeric: tabular-nums;
}

.impact-grid + .rules-error {
  margin-top: 10px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (max-width: 700px) {
  .rules-panel-head {
    align-items: flex-start;
    padding: 16px 16px 14px;
  }

  .rules-form {
    gap: 21px;
    padding: 17px 16px 18px;
  }

  .rule-group + .rule-group {
    padding-top: 19px;
  }

  .rule-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 9px;
    padding: 13px 0;
  }

  .rule-control {
    width: 100%;
    justify-self: stretch;
  }

  .rules-action-note {
    flex-basis: 100%;
  }

  .rules-action-buttons {
    width: 100%;
    justify-content: flex-start;
  }
}

@media (max-width: 620px) {
  .impact-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px) {
  .rule-input input {
    font-size: 16px;
  }
}

@media (pointer: coarse) {
  .rule-input {
    min-height: 44px;
  }

  .rule-input input {
    min-height: 42px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .rule-input {
    transition: none;
  }
}
</style>
