<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { useAccountStore } from '../auth/account'
import { message, record } from '../media/api'
import { clearDrafts } from '../notes/drafts'
import { SpaceError, spaceRequest } from './api'

interface Device { id: string; device_name: string; last_seen_at_ms: number; is_current: boolean }
interface Preview { videos: number; rooms: number; notes: number; preview_version: string; backup_retention_days?: number }

function isDevice(v: unknown): v is Device {
  return record(v) && typeof v.id === 'string' && typeof v.device_name === 'string'
    && Number.isSafeInteger(v.last_seen_at_ms) && typeof v.is_current === 'boolean'
}

function isPreview(v: unknown): v is Preview {
  return record(v) && ['videos', 'rooms', 'notes'].every(k => Number.isSafeInteger(v[k])) && typeof v.preview_version === 'string'
    && (v.backup_retention_days === undefined || typeof v.backup_retention_days === 'number' && Number.isSafeInteger(v.backup_retention_days) && v.backup_retention_days >= 0)
}

function isMobileDevice(name: string) {
  return /iphone|ipad|android|mobile|ios/i.test(name)
}

const account = useAccountStore()
const router = useRouter()
const ctrl = new AbortController()
const devices = ref<Device[]>([])
const selected = ref<Device>()
const preview = ref<Preview>()
const action = ref<'' | 'device' | 'all' | 'delete'>('')
const busy = ref(false)
const loading = ref(false)
const error = ref('')
const notice = ref('')
const password = ref('')
watch(action, () => { password.value = ''; error.value = '' })

async function load() {
  loading.value = true
  error.value = ''
  try {
    const v = await spaceRequest('/me/sessions', 'GET', undefined, ctrl.signal)
    if (!Array.isArray(v) || !v.every(isDevice)) throw new Error('设备列表格式无效')
    devices.value = v
  } catch (e) { if (!ctrl.signal.aborted) error.value = message(e) } finally { loading.value = false }
}

async function showPreview() {
  busy.value = true
  try {
    const v = await spaceRequest('/me/deletion-preview', 'GET', undefined, ctrl.signal)
    if (!isPreview(v)) throw new Error('无法读取注销影响范围')
    preview.value = v
    action.value = 'delete'
  } catch (e) { error.value = message(e) } finally { busy.value = false }
}

async function confirm() {
  if (busy.value || !action.value || !account.user) return
  const id = account.user.id
  busy.value = true
  error.value = ''
  try {
    const deleting = action.value === 'delete'
    if (deleting) {
      await spaceRequest('/me/deletion', 'POST', { current_password: password.value, preview_version: preview.value?.preview_version }, ctrl.signal)
    } else {
      const path = action.value === 'all' ? '/me/sessions' : '/me/sessions/' + selected.value?.id
      await spaceRequest(path, 'DELETE', undefined, ctrl.signal)
    }
    if (deleting || action.value === 'all' || selected.value?.is_current) {
      account.user = null
      await clearDrafts(id).catch(() => undefined)
      await router.replace({ name: 'login', query: { signed_out: deleting ? 'deleted' : 'devices' } })
    } else {
      action.value = ''
      notice.value = '已退出所选设备'
      await load()
    }
  } catch (e) {
    if (e instanceof SpaceError && e.status === 409 && action.value === 'delete') await showPreview()
    error.value = message(e)
  } finally {
    busy.value = false
    password.value = ''
  }
}

onMounted(load)
onUnmounted(() => ctrl.abort())
</script>

<template>
  <section class="account-security" aria-label="账号安全">
    <article class="security-card workspace-stagger-item" :style="{ '--stagger-index': 0 }">
      <header class="security-head">
        <div class="head-copy">
          <h2>已登录设备</h2>
          <p>管理当前正在使用你账号的浏览器会话</p>
        </div>
        <AppButton
          variant="plain"
          class="head-button"
          :disabled="loading || !devices.length || busy"
          @click="action = 'all'"
        >退出全部设备</AppButton>
      </header>

      <div v-if="loading && !devices.length" class="security-state" role="status">正在读取设备…</div>
      <div v-else-if="error && !action" class="security-state security-state--error" role="alert">
        <span>{{ error }}</span>
        <AppButton variant="plain" @click="load">重试</AppButton>
      </div>
      <p v-else-if="!devices.length" class="security-state">暂无已登录设备记录</p>
      <ul v-else class="device-list">
        <li v-for="d in devices" :key="d.id" class="device-row">
          <span class="device-icon" :class="{ 'is-current': d.is_current }" aria-hidden="true">
            <svg v-if="isMobileDevice(d.device_name)" viewBox="0 0 24 24">
              <rect x="7" y="2.5" width="10" height="19" rx="2.2"/>
              <path d="M10.5 18.5h3"/>
            </svg>
            <svg v-else viewBox="0 0 24 24">
              <rect x="3" y="4.5" width="18" height="12" rx="2"/>
              <path d="M8.5 20h7M12 16.5V20"/>
            </svg>
          </span>
          <div class="device-copy">
            <div class="device-title">
              <strong>{{ d.device_name }}</strong>
              <span v-if="d.is_current" class="current-pill"><i aria-hidden="true"></i>当前设备</span>
            </div>
            <small>最近活动于 {{ new Date(d.last_seen_at_ms).toLocaleString() }}</small>
          </div>
          <div class="device-actions">
            <AppButton
              variant="plain"
              :disabled="busy"
              @click="selected = d; action = 'device'"
            >退出设备</AppButton>
          </div>
        </li>
      </ul>
    </article>

    <p
      v-if="notice"
      class="security-toast workspace-stagger-item"
      :style="{ '--stagger-index': 1 }"
      role="status"
    >{{ notice }}</p>

    <section
      class="danger-card workspace-stagger-item"
      :style="{ '--stagger-index': 2 }"
      aria-labelledby="account-danger-title"
    >
      <div class="danger-copy">
        <h2 id="account-danger-title">注销账号</h2>
        <p>先查看会受影响的视频、房间和私人笔记，再决定是否注销。</p>
      </div>
      <AppButton
        variant="danger"
        class="danger-action"
        :busy="busy && !action"
        @click="showPreview"
      >查看注销影响</AppButton>
    </section>

    <ConfirmDialog
      :open="!!action"
      :busy="busy"
      :variant="action === 'delete' ? 'danger' : 'primary'"
      :disabled="action === 'delete' && !password"
      :title="action === 'delete' ? '注销账号' : action === 'all' ? '退出全部设备' : '退出所选设备'"
      :confirm-label="action === 'delete' ? '确认注销账号' : '确认退出'"
      :description="action === 'delete'
        ? '确认后，账号立即停用，清理无法撤销。'
        : action === 'all'
          ? '所有设备（含当前设备）都需要重新登录。'
          : (selected?.device_name || '') + ' 将断开房间连接并需要重新登录。'"
      @update:open="v => { if (!v) action = '' }"
      @confirm="confirm"
    >
      <div v-if="action === 'delete' && preview" class="delete-preview">
        <p>{{ preview.videos }} 个自有视频将撤下，{{ preview.rooms }} 个主持中的房间将归档，{{ preview.notes }} 篇私人笔记将删除。</p>
        <p>收藏、观看记录与偏好将清除。共享讨论正文和批注保留，作者显示为「已注销用户」。已签发的播放地址在到期前可能仍可使用。</p>
        <p>专属视频文件与封面将分批清理。{{ preview.backup_retention_days === undefined ? '备份副本随平台备份轮换清除，具体期限可向管理员查询。' : '备份副本保留期限为 ' + preview.backup_retention_days + ' 天。' }}</p>
        <label class="password-field">
          当前密码
          <input
            v-model="password"
            type="password"
            autocomplete="current-password"
            :disabled="busy"
          >
        </label>
      </div>
      <p v-if="error" class="dialog-error" role="alert">{{ error }}</p>
    </ConfirmDialog>
  </section>
</template>

<style scoped>
.account-security {
  display: grid;
  gap: 13px;
  min-width: 0;
}

.security-card {
  min-width: 0;
  padding: 18px 20px 8px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 16px;
  background: var(--ws-card, var(--surface));
  box-shadow: var(--ws-shadow, none);
}

.security-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding-bottom: 14px;
}

.head-copy { min-width: 0; }

.head-copy h2 {
  margin: 0;
  color: var(--text);
  font-size: 14px;
  font-weight: 680;
  line-height: 1.45;
}

.head-copy p {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.head-button { flex: none; white-space: nowrap; }

.security-state {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 64px;
  margin: 0;
  padding: 12px 0 14px;
  border-top: 1px solid color-mix(in srgb, var(--divider) 66%, transparent);
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.55;
}

.security-state--error {
  border-top-color: color-mix(in srgb, var(--error) 24%, var(--divider));
  color: var(--error);
}

.security-state :deep(.app-button) {
  min-height: 30px;
  padding: 3px 10px;
  font-size: 11.5px;
}

.device-list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-top: 1px solid color-mix(in srgb, var(--divider) 66%, transparent);
}

.device-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 13px;
  padding: 14px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 54%, transparent);
}

.device-row:last-child { border-bottom: 0; }

.device-icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 11px;
  color: var(--text-muted);
  background: color-mix(in srgb, var(--selection) 72%, transparent);
}

.device-icon.is-current {
  color: var(--ink);
  background: color-mix(in srgb, var(--published-bg) 88%, transparent);
}

.device-icon svg {
  width: 19px;
  height: 19px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.55;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.device-copy { min-width: 0; }

.device-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-width: 0;
}

.device-title strong {
  color: var(--text);
  font-size: 13.5px;
  font-weight: 650;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.current-pill {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--published-bg) 88%, transparent);
  color: var(--ink);
  font-size: 10px;
  font-weight: 650;
  line-height: 1.5;
  white-space: nowrap;
}

.current-pill i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
}

.device-copy small {
  display: block;
  margin-top: 3px;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}

.device-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
}

.device-actions :deep(.app-button) {
  font-size: 11.5px;
  white-space: nowrap;
}

.security-toast {
  margin: 0;
  padding: 9px 14px;
  border: 1px solid color-mix(in srgb, var(--ink) 24%, var(--ws-border, var(--divider)));
  border-radius: 999px;
  background: color-mix(in srgb, var(--published-bg) 72%, transparent);
  color: var(--ink);
  font-size: 12px;
  line-height: 1.5;
}

.danger-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-width: 0;
  padding: 16px 20px;
  border: 1px solid color-mix(in srgb, var(--error) 22%, var(--ws-border, var(--divider)));
  border-radius: 16px;
  background: color-mix(in srgb, var(--error) 3.5%, var(--ws-card, var(--surface)));
}

.danger-copy { min-width: 0; }

.danger-copy h2 {
  margin: 0;
  color: var(--error);
  font-size: 14px;
  font-weight: 680;
  line-height: 1.45;
}

.danger-copy p {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.danger-action {
  flex: none;
  white-space: nowrap;
}

.delete-preview {
  display: grid;
  gap: 9px;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.65;
}

.delete-preview p { margin: 0; }

.password-field {
  display: grid;
  gap: 6px;
  margin-top: 3px;
  color: var(--text);
  font-size: 12.5px;
  font-weight: 600;
}

.password-field input {
  width: 100%;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--divider);
  border-radius: 12px;
  background: var(--input-bg);
  color: var(--text);
  font: inherit;
  font-size: 13px;
}

.password-field input:focus {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 22%, transparent);
  outline-offset: 1px;
}

.dialog-error {
  margin: 8px 0 0;
  color: var(--error);
  font-size: 12px;
  line-height: 1.55;
}

@media (max-width: 560px) {
  .security-card { padding: 15px 15px 5px; }
  .security-head { flex-wrap: wrap; gap: 10px; }
  .device-row {
    grid-template-columns: auto minmax(0, 1fr);
    row-gap: 9px;
  }
  .device-actions {
    grid-column: 1 / -1;
    justify-content: flex-start;
    padding-left: 51px;
  }
  .danger-card {
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    padding: 15px;
  }
}

@media (max-width: 360px) {
  .head-button { width: 100%; }
  .device-actions { padding-left: 0; }
  .danger-action { width: 100%; }
}

@media (pointer: coarse) {
  .device-actions :deep(.app-button) { min-height: 40px; }
}
</style>
