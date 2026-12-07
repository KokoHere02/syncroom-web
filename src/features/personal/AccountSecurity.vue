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
interface Preview { videos:number; rooms:number; notes:number; preview_version:string; backup_retention_days?:number }
function isDevice(v:unknown): v is Device {
  return record(v) && typeof v.id === 'string' && typeof v.device_name === 'string'
    && Number.isSafeInteger(v.last_seen_at_ms) && typeof v.is_current === 'boolean'
}
function isPreview(v:unknown): v is Preview {
  return record(v) && ['videos','rooms','notes'].every(k => Number.isSafeInteger(v[k])) && typeof v.preview_version === 'string'
    && (v.backup_retention_days === undefined || typeof v.backup_retention_days === 'number' && Number.isSafeInteger(v.backup_retention_days) && v.backup_retention_days >= 0)
}
const account = useAccountStore()
const router = useRouter()
const ctrl = new AbortController()
const devices = ref<Device[]>([])
const selected = ref<Device>()
const preview = ref<Preview>()
const action = ref<''|'device'|'all'|'delete'>('')
const busy = ref(false)
const loading = ref(false)
const error = ref('')
const notice = ref('')
const password = ref('')
watch(action, () => { password.value = ''; error.value = '' })
async function load() {
  loading.value = true; error.value = ''
  try {
    const v = await spaceRequest('/me/sessions','GET',undefined,ctrl.signal)
    if (!Array.isArray(v) || !v.every(isDevice)) throw new Error('设备列表格式无效')
    devices.value = v
  } catch (e) { if (!ctrl.signal.aborted) error.value = message(e) }
  finally { loading.value = false }
}
async function showPreview() {
  busy.value = true
  try {
    const v = await spaceRequest('/me/deletion-preview','GET',undefined,ctrl.signal)
    if (!isPreview(v)) throw new Error('无法读取注销影响范围')
    preview.value = v; action.value = 'delete'
  } catch (e) { error.value = message(e) }
  finally { busy.value = false }
}
async function confirm() {
  if (busy.value || !action.value || !account.user) return
  const id = account.user.id
  busy.value = true; error.value = ''
  try {
    const deleting = action.value === 'delete'
    if (deleting) {
      await spaceRequest('/me/deletion','POST',{current_password:password.value,preview_version:preview.value?.preview_version},ctrl.signal)
    } else {
      const path = action.value === 'all' ? '/me/sessions' : '/me/sessions/' + selected.value?.id
      await spaceRequest(path,'DELETE',undefined,ctrl.signal)
    }
    if (deleting || action.value === 'all' || selected.value?.is_current) {
      account.user = null
      await clearDrafts(id).catch(() => undefined)
      await router.replace({ name:'login',query:{ signed_out:deleting ? 'deleted' : 'devices' } })
    } else {
      action.value = ''; notice.value = '已退出所选设备'; await load()
    }
  } catch (e) {
    if (e instanceof SpaceError && e.status === 409 && action.value === 'delete') await showPreview()
    error.value = message(e)
  } finally { busy.value = false; password.value = '' }
}
onMounted(load)
onUnmounted(() => ctrl.abort())
</script>
<template>
  <section>
    <h2>已登录设备</h2>
    <p v-if="loading" role="status">正在读取设备…</p>
    <ul class="personal-list">
      <li v-for="d in devices" :key="d.id">
        <div><strong>{{ d.device_name }}</strong><span v-if="d.is_current"> · 当前设备</span>
          <small>最近活动于 {{ new Date(d.last_seen_at_ms).toLocaleString() }}</small></div>
        <AppButton variant="plain" @click="selected=d; action='device'">退出设备</AppButton>
      </li>
    </ul>
    <AppButton variant="plain" :disabled="loading || !devices.length" @click="action='all'">退出全部设备</AppButton>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error && !action" role="alert">{{ error }} <AppButton variant="plain" @click="load">重试</AppButton></p>
    <section class="danger-section"><h2>注销账号</h2>
      <p>先查看会受影响的视频、房间和私人笔记，再决定是否注销。</p>
      <AppButton variant="plain" :busy="busy && !action" @click="showPreview">查看注销影响</AppButton>
    </section>
    <ConfirmDialog :open="!!action" :busy="busy" :variant="action==='delete' ? 'danger' : 'primary'" :disabled="action==='delete' && !password"
      :title="action==='delete' ? '注销账号' : action==='all' ? '退出全部设备' : '退出所选设备'"
      :confirm-label="action==='delete' ? '确认注销账号' : '确认退出'"
      :description="action==='delete' ? '确认后，账号立即停用，清理无法撤销。' : action==='all' ? '所有设备（含当前设备）都需要重新登录。' : (selected?.device_name || '') + ' 将断开房间连接并需要重新登录。'"
      @update:open="v=>{if(!v) action=''}" @confirm="confirm">
      <div v-if="action==='delete' && preview" class="personal-form">
        <p>{{ preview.videos }} 个自有视频将撤下，{{ preview.rooms }} 个主持中的房间将归档，{{ preview.notes }} 篇私人笔记将删除。</p>
        <p>收藏、学习记录与偏好将清除。共享讨论正文和批注保留，作者显示为「已注销用户」。已签发的播放地址在到期前可能仍可使用。</p>
        <p>专属视频文件与封面将分批清理。{{ preview.backup_retention_days === undefined ? '备份副本随平台备份轮换清除，具体期限可向管理员查询。' : '备份副本保留期限为 ' + preview.backup_retention_days + ' 天。' }}</p>
        <label>当前密码<input v-model="password" type="password" autocomplete="current-password" :disabled="busy"></label>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
    </ConfirmDialog>
  </section>
</template>
