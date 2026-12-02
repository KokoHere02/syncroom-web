<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { mediaPost, message } from '../media/api'
import { invites,roomWriter,type Invite } from './api'
const props = defineProps<{id:string; seq:number; access:string; share?:{asset_id:string;revision:number}; paused:boolean;setPaused:(paused:boolean)=>Promise<void>}>()
const hours = ref(24)
const max = ref<number | string>('')
const current = ref<Invite>()
const loaded = ref(false)
const replacing = ref('')
const busy = ref(false)
const error = ref('')
const notice = ref('')
const manual = ref('')
const refresh = ref(0)
const readError = ref('')
const statusLabel = computed(() => {
  if (props.paused) return '已暂停'
  if (!loaded.value) return readError.value ? '读取失败' : '加载中'
  if (!current.value) return '未生成'
  return current.value.token ? '可加入' : '已失效'
})
const expiryFormat = new Intl.DateTimeFormat('zh-CN', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
})
const accessDescription = computed(() => {
  if (props.access === 'public') return '公开片源，受邀者登录后即可加入。'
  if (props.access === 'room') return '本房间已获片源观看权。'
  if (props.access === 'individual') return props.share
    ? '仅已获授权的账号可观看。授权本房间后，受邀成员都能观看。'
    : '仅已获授权的账号可观看。请联系片源所有者授权。'
  return '当前片源不可用，请联系片源所有者。'
})
let expiryTimer: ReturnType<typeof setTimeout> | undefined
const ctrl = new AbortController()
onUnmounted(() => { ctrl.abort(); clearTimeout(expiryTimer) })
const post = roomWriter()
watch([() => props.seq,refresh],async (_,__,cleanup) => {
  const read = new AbortController()
  cleanup(() => read.abort())
  try {
    const data = await invites(props.id,read.signal)
    if (!read.signal.aborted) {
      readError.value = ''
      updateInvite(data[0])
      loaded.value = true
      clearTimeout(expiryTimer)
      const expiry = Math.min(...data.filter(i => i.token).map(i => i.expires_at_ms))
      if (Number.isFinite(expiry)) expiryTimer = setTimeout(() => refresh.value++,Math.max(1000,Math.min(2147483647,expiry-Date.now()+100)))
    }
  }
  catch(e) { if (!read.signal.aborted) readError.value = message(e) }
},{immediate:true})
function updateInvite(value?: Invite) {
  if (value?.token !== current.value?.token) manual.value = ''
  current.value = value
}
watch(() => props.paused, () => { manual.value = ''; notice.value = '' })
async function change(replaceId = '') {
  if (busy.value) return
  if (!Number.isInteger(hours.value) || hours.value < 1 || hours.value > 720 ||
    (max.value !== '' && (!Number.isInteger(Number(max.value)) || Number(max.value)<1 || Number(max.value)>2147483647))) {
    error.value = '有效期须为 1–720 个整小时，使用次数请填写正整数或留空。'
    return
  }
  busy.value = true; error.value = ''; manual.value = ''; notice.value = ''
  try {
    const path = '/rooms/' + props.id + '/invites'
    const ack = await post(replaceId ? path + '/' + replaceId + '/replace' : path,
      {valid_hours:hours.value,max_uses:max.value === '' ? null : Number(max.value)},ctrl.signal)
    replacing.value = ''
    const [invite] = await invites(props.id,ctrl.signal)
    updateInvite(invite)
    refresh.value++
    if (!invite?.token || invite.invite_id !== ack.invite_id) throw new Error('链接状态已变化，请核对当前邀请')
    if (!props.paused) await copy(invite.token)
  } catch(e) { error.value = message(e); replacing.value = ''; refresh.value++ }
  finally { busy.value = false }
}
async function togglePause() {
  if (busy.value) return
  busy.value = true; error.value = ''
  try { await props.setPaused(!props.paused) }
  catch(e) { error.value = message(e) }
  finally { busy.value = false }
}
async function copy(token: string) {
  const link = new URL('/invites/' + token, location.origin).href
  manual.value = ''
  try { await navigator.clipboard.writeText(link); notice.value = '邀请链接已复制' }
  catch { manual.value = link; notice.value = '请选中并复制下方链接' }
}
async function authorize() {
  if (!props.share || busy.value) return
  busy.value = true; error.value = ''
  try {
    await grantAccess()
    notice.value = '本房间已获观看权，已发出的有效邀请也可使用。'
  } catch(e) { error.value = message(e) }
  finally { busy.value = false }
}
async function grantAccess() {
  const target = props.share
  if (target) await mediaPost(target.asset_id + '/actions/grant_room',{revision:target.revision,target:props.id},ctrl.signal)
}
</script>
<template>
  <section class="invite-panel" aria-labelledby="invite-title">
    <div class="link-card">
      <div class="link-heading">
        <h2 id="invite-title">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 14 4-4m-6 3-1 1a3.5 3.5 0 0 0 5 5l3-3a3.5 3.5 0 0 0 0-5m1 0 1-1a3.5 3.5 0 0 0-5-5l-3 3a3.5 3.5 0 0 0 0 5"/></svg>
          邀请链接
        </h2>
        <span class="link-status" :class="{ active: current?.token && !paused }">{{ statusLabel }}</span>
      </div>

      <p v-if="paused" class="link-hint">新成员暂时无法加入，已在房内的成员可以继续观看。</p>
      <p v-else-if="loaded && !current" class="link-hint">首次复制会生成链接，有效期内可以重复分享。</p>
      <p v-else-if="current && !current.token" class="link-hint">{{ current.status }}</p>

      <dl v-if="current" class="link-facts">
        <div><dt>到期时间</dt><dd><time :datetime="new Date(current.expires_at_ms).toISOString()">{{ expiryFormat.format(current.expires_at_ms) }}</time></dd></div>
        <div><dt>使用次数</dt><dd>{{ current.used_count }} <span>/ {{ current.max_uses || '不限' }}</span></dd></div>
      </dl>

      <form v-if="loaded && !paused" @submit.prevent="current?.token ? copy(current.token) : change()">
        <details v-if="!current?.token" class="link-settings">
          <summary>链接设置 <span>{{ hours }} 小时 · {{ max ? max + ' 次' : '不限次数' }}</span></summary>
          <div class="room-form">
            <label>有效小时数<input v-model.number="hours" type="number" min="1" max="720" required /></label>
            <label>最多使用次数<input v-model="max" type="number" min="1" max="2147483647" placeholder="不限" /></label>
          </div>
        </details>
        <AppButton type="submit" class="copy-link" :busy="busy">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>
          {{ current && !current.token ? '生成新链接' : '复制邀请链接' }}
        </AppButton>
      </form>
      <AppButton v-if="paused" class="copy-link" :disabled="busy" @click="togglePause">恢复加入</AppButton>
      <div v-if="loaded && !paused" class="link-actions">
        <AppButton v-if="current?.token" variant="plain" :disabled="busy" @click="replacing=current.invite_id; max=current.max_uses || ''">更换链接</AppButton>
        <AppButton variant="plain" :disabled="busy" @click="togglePause">暂停加入</AppButton>
      </div>
      <div v-if="manual" class="room-form"><label>邀请链接<input readonly :value="manual" @focus="($event.target as HTMLInputElement).select()" /></label></div>
    </div>

    <p v-if="readError || (error && !replacing)" role="alert" class="feedback">
      {{ readError || error }}
      <AppButton variant="plain" class="retry" @click="error = ''; refresh++">刷新邀请</AppButton>
    </p>
    <p role="status" class="feedback notice">{{ notice }}</p>

    <div class="access">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 8 3v5c0 5-4 8-8 10-4-2-8-5-8-10V6z"/><path d="m8.5 11.5 2.5 2.5 4.5-5"/></svg>
      <div>
        <h3>片源观看权限</h3>
        <p>{{ accessDescription }}</p>
        <AppButton v-if="access === 'individual' && share" variant="plain" class="grant" :disabled="busy" @click="authorize">授权本房间观看</AppButton>
      </div>
    </div>
    <ConfirmDialog :open="!!replacing" title="更换链接" description="旧链接将立即失效。已经加入的成员可继续共学。" :busy="busy" @update:open="open => { if (!open) replacing='' }" @confirm="change(replacing)">
      <div class="room-form"><label>有效小时数<input v-model.number="hours" type="number" min="1" max="720" required/></label><label>最多使用次数<input v-model="max" type="number" min="1" max="2147483647" placeholder="不限"/></label><p v-if="error" role="alert">{{ error }}</p></div>
    </ConfirmDialog>
  </section>
</template>
<style scoped>
.invite-panel {
  container-type: inline-size;
  font-size: 14px;
}
.link-card {
  padding: clamp(14px, 5cqi, 22px);
  border: 1px solid var(--divider);
  border-radius: 16px;
  background: var(--surface);
}
.link-heading, .link-heading h2, .copy-link {
  display: flex;
  align-items: center;
  gap: 8px;
}
.link-heading { justify-content: space-between; flex-wrap: wrap; }
.link-heading h2 { margin: 0; font-size: 18px; line-height: 1.4; }
.invite-panel svg {
  width: 18px;
  height: 18px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.link-heading svg { color: var(--link); width: 22px; height: 22px; }
.link-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px;
  border-radius: 20px;
  background: var(--page-bg);
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
}
.link-status::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.link-status.active { background: var(--published-bg); color: var(--ink); }
.link-hint, .access p { margin: 12px 0; color: var(--text-muted); line-height: 1.65; }
.link-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 24px;
  margin: 16px 0;
  padding-block: 12px;
  border-block: 1px solid var(--divider);
}
.link-facts dt, .link-settings span { color: var(--text-muted); font-size: 12px; }
.link-facts dd { margin: 3px 0 0; font-weight: 600; font-variant-numeric: tabular-nums; }
.link-facts dd span { font-weight: 400; color: var(--text-muted); }
.link-settings { margin-bottom: 12px; border-block: 1px solid var(--divider); }
.link-settings summary { padding-block: 10px; cursor: pointer; }
.link-settings span { display: inline-block; margin-inline-start: 5px; }
.link-settings .room-form { padding-bottom: 14px; }
.link-settings label { margin-top: 4px; }
.copy-link { width: 100%; justify-content: center; }
.link-actions { display: flex; justify-content: center; flex-wrap: wrap; margin-top: 6px; }
.link-actions button, .grant, .retry { color: var(--link); font-size: 13px; font-weight: 600; }
.link-actions button { padding: 9px 12px; }
.link-actions button + button { position: relative; }
.link-actions button + button::before {
  content: ''; position: absolute; inset-inline-start: 0; top: 33%; height: 34%; border-left: 1px solid var(--divider);
}
.invite-panel button:disabled { opacity: .6; }
.feedback { margin: 10px 0 0; }
.notice { color: var(--ink); }
.notice:empty { margin: 0; }
.retry { text-decoration: underline; }
.access { display: flex; align-items: flex-start; gap: 10px; padding: 20px 4px 0; }
.access svg { margin-top: 3px; color: var(--text-muted); }
.access h3 { margin: 0; font-size: 15px; }
.access p { margin: 4px 0 0; font-size: 13px; }
.grant { margin-top: 10px; border: 1px solid var(--divider); padding: 6px 11px; border-radius: 8px; background: var(--surface); }
@media (pointer: coarse) {
  .link-actions button, .grant, .link-settings summary { min-height: 44px; }
}
</style>
