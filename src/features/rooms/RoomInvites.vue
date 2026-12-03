<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { mediaPost, message } from '../media/api'
import { useInviteRules } from './useInviteRules'
import { invites,roomWriter,type Invite,type InviteRules } from './api'
const props = defineProps<{id:string; rules:InviteRules; seq:number; live:boolean; access:string; share?:{asset_id:string;revision:number}; paused:boolean;setPaused:(paused:boolean)=>Promise<void>}>()
const emit = defineEmits<{ reveal: [] }>()
const { draft, invalid, valid, edit, retry, flush, saveError, saving } = useInviteRules(props)
const fallbackInput = ref<HTMLInputElement>()
const copied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | undefined
const current = ref<Invite>()
const loaded = ref(false)
const action = ref<'generate' | 'replace' | 'pause' | 'authorize' | ''>('')
const busy = computed(() => action.value !== '')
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
onUnmounted(() => { ctrl.abort(); clearTimeout(expiryTimer); clearTimeout(copyTimer) })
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
  if (value?.token !== current.value?.token) {
    manual.value = ''
    copied.value = false
  }
  current.value = value
}
watch(() => props.paused, () => { manual.value = ''; notice.value = ''; copied.value = false })
const canCopy = computed(() => props.live && !props.paused && loaded.value && !busy.value && !readError.value)
const canGenerate = computed(() => canCopy.value && valid.value)
async function copyCurrent() {
  if (!canCopy.value) return
  if (current.value?.token) await copy(current.value.token)
  else if (valid.value) await generate(true)
  else emit('reveal')
}
defineExpose({ copyCurrent, canCopy, copied })
async function generate(copyAfter = false) {
  if (!canGenerate.value) return
  const replaceId = copyAfter ? undefined : current.value?.invite_id
  action.value = replaceId ? 'replace' : 'generate'
  error.value = ''
  manual.value = ''
  notice.value = ''
  try {
    await flush()
    const path = '/rooms/' + props.id + '/invites'
    const ack = await post(replaceId ? path + '/' + replaceId + '/replace' : path, {}, ctrl.signal)
    const [invite] = await invites(props.id, ctrl.signal)
    updateInvite(invite)
    refresh.value++
    if (!invite?.token || invite.invite_id !== ack.invite_id) throw new Error('链接状态已变化，请核对当前邀请')
    if (copyAfter) await copy(invite.token)
    else notice.value = replaceId ? '链接已更换，旧链接已失效。' : '邀请链接已生成。'
  } catch(e) {
    if (!saveError.value) error.value = message(e)
    emit('reveal')
    refresh.value++
  } finally { action.value = '' }
}
async function togglePause() {
  if (busy.value) return
  action.value = 'pause'; error.value = ''
  try { await props.setPaused(!props.paused) }
  catch(e) { error.value = message(e) }
  finally { action.value = '' }
}
async function copy(token: string) {
  const link = new URL('/invites/' + token, location.origin).href
  manual.value = ''
  try {
    await navigator.clipboard.writeText(link)
    if (ctrl.signal.aborted || props.paused || current.value?.token !== token) return
    copied.value = true
    notice.value = '邀请链接已复制'
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => { copied.value = false; if (notice.value === '邀请链接已复制') notice.value = '' }, 2500)
  } catch {
    if (ctrl.signal.aborted || props.paused || current.value?.token !== token) return
    manual.value = link
    notice.value = '请手动复制邀请链接'
    emit('reveal')
    await nextTick()
    fallbackInput.value?.focus()
    fallbackInput.value?.select()
  }
}
async function authorize() {
  if (!props.share || busy.value) return
  action.value = 'authorize'; error.value = ''
  try {
    await grantAccess()
    notice.value = '本房间已获观看权，已发出的有效邀请也可使用。'
  } catch(e) { error.value = message(e) }
  finally { action.value = '' }
}
async function grantAccess() {
  const target = props.share
  if (target) await mediaPost(target.asset_id + '/actions/grant_room',{revision:target.revision,target:props.id},ctrl.signal)
}
</script>
<template>
  <section class="invite-panel" aria-labelledby="invite-title">
    <div class="link-info">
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

      <div class="invite-controls">
        <AppButton class="copy-link" :disabled="!canCopy || (!current?.token && !valid)" @click="copyCurrent">
          {{ copied ? '已复制' : '复制链接' }}
        </AppButton>
        <AppButton variant="plain" class="replace-link" :busy="action === 'replace' || action === 'generate'" :disabled="!canGenerate" @click="generate()">{{ action === 'replace' ? '更换中…' : action === 'generate' ? '生成中…' : loaded && !current ? '生成链接' : '更换链接' }}</AppButton>
        <AppButton variant="plain" class="pause-link" :busy="action === 'pause'" :class="{ resume: paused }" :disabled="busy || !live" @click="togglePause">{{ action === 'pause' ? '更新中…' : paused ? '恢复加入' : '暂停加入' }}</AppButton>
      </div>
      <div v-if="manual" class="room-form"><label>邀请链接<input ref="fallbackInput" readonly :value="manual" @focus="fallbackInput?.select()" /></label></div>
    </div>

    <p v-if="readError || error" role="alert" class="feedback">
      {{ readError || error }}
      <AppButton variant="plain" class="retry" @click="error = ''; refresh++">刷新邀请</AppButton>
    </p>
    <p role="status" class="feedback notice">{{ notice }}</p>

    <fieldset class="rules" :disabled="busy || !live">
      <legend>新链接规则</legend>
      <div class="rule-fields">
        <label>有效期（小时）<input type="number" min="1" max="720" step="1" required :value="draft.valid_hours"
          :aria-invalid="invalid.valid_hours" :aria-describedby="invalid.valid_hours ? 'hours-error' : undefined" @input="edit('valid_hours', $event)" /></label>
        <label>最多使用次数<input type="number" min="0" max="2147483647" step="1" placeholder="不限" :value="draft.max_uses"
          :aria-invalid="invalid.max_uses" :aria-describedby="invalid.max_uses ? 'uses-error' : undefined" @input="edit('max_uses', $event)" /></label>
      </div>
      <small v-if="invalid.valid_hours" id="hours-error" role="alert">有效期请输入 1–720 个整小时。</small>
      <small v-if="invalid.max_uses" id="uses-error" role="alert">次数请输入 0–2147483647 的整数，留空表示不限。</small>
      <small v-if="saveError" role="alert">{{ saveError }} <AppButton variant="plain" class="retry" @click="retry">重试</AppButton></small>
      <small v-else role="status">{{ saving ? '正在保存…' : '自动保存，下次生成时生效。' }}</small>
    </fieldset>

    <div class="access">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 8 3v5c0 5-4 8-8 10-4-2-8-5-8-10V6z"/><path d="m8.5 11.5 2.5 2.5 4.5-5"/></svg>
      <div>
        <h3>片源观看权限</h3>
        <p>{{ accessDescription }}</p>
        <AppButton v-if="access === 'individual' && share" variant="plain" class="grant" :busy="action === 'authorize'" :disabled="busy || !live" @click="authorize">授权本房间观看</AppButton>
      </div>
    </div>

  </section>
</template>
<style scoped>
.invite-panel { container-type:inline-size; font-size:13px; color:var(--text); }
.link-heading, .link-heading h2, .invite-controls, .link-facts, .link-facts div, .access {
  display:flex; align-items:center; gap:6px;
}
.link-heading { justify-content:space-between; }
.link-heading h2 { margin:0; font-size:16px; }
.invite-panel svg { width:16px; height:16px; flex:none; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
.link-heading svg { color:var(--link); }
.link-status { color:var(--text-muted); font-size:12px; }
.link-status::before { content:''; display:inline-block; width:6px; height:6px; margin-right:5px; border-radius:50%; background:currentColor; vertical-align:middle; }
.link-status.active { color:var(--ink); }
.link-hint,.access p { margin:4px 0; color:var(--text-muted); }
.link-facts { flex-wrap:wrap; gap:2px 16px; margin:4px 0; font-size:12px; }
.link-facts dt { color:var(--text-muted); }
.link-facts dd { margin:0; font-variant-numeric:tabular-nums; }
.invite-controls { flex-wrap:wrap; margin-top:7px; gap:6px; }
.invite-controls button,.grant { min-height:32px; padding:4px 10px; border-radius:8px; font-size:13px; font-weight:600; }
.replace-link { color:var(--link); background:color-mix(in srgb,var(--link) 16%,var(--page-bg)); }
.pause-link { color:var(--review-label); background:var(--review-bg); }
.resume,.grant { color:var(--ink); background:var(--published-bg); }
.invite-panel button:disabled { opacity:.55; }
.rules { position:relative; margin:10px 0 0; padding:8px 0 0; min-width:0; border:0; border-top:1px solid var(--divider); }
.rules legend { float:left; width:100%; padding:0; margin:0 0 5px; font-size:13px; font-weight:650; }
.rule-fields { clear:both; display:flex; align-items:center; flex-wrap:wrap; gap:6px 12px; }
.rule-fields label { display:inline-flex; align-items:center; gap:6px; font-size:12px; }
.rule-fields input { width:6ch; box-sizing:content-box; min-height:26px; padding:0 6px; border:1px solid var(--divider); border-radius:13px; background:var(--input-bg); color:var(--text); font-variant-numeric:tabular-nums; }
.rule-fields label:last-child input { width:8ch; }
.rules small { display:block; color:var(--text-muted); margin-top:4px; font-size:12px; }
.rules [role=alert],.feedback[role=alert] { color:var(--error); }
.feedback { margin:5px 0 0; }
.notice { color:var(--ink); }
.notice:empty { margin:0; }
.retry { color:var(--link); text-decoration:underline; }
.access { align-items:baseline; gap:6px; padding-top:8px; margin-top:8px; border-top:1px solid var(--divider); }
.access svg { align-self:flex-start; margin-top:3px; color:var(--text-muted); }
.access h3 { display:inline; margin:0 6px 0 0; font-size:13px; }
.access p { display:inline; font-size:12px; }
.grant { display:block; margin-top:4px; }
@container (max-width:300px) {
  .rule-fields { align-items:flex-start; }
  .rule-fields label { flex-direction:column; align-items:flex-start; gap:2px; }
}
@media(pointer:coarse) {
  .invite-controls button,.rule-fields input,.grant,.retry { min-height:44px; }
}
</style>
