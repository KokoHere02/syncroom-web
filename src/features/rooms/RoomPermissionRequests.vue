<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { message } from '../media/api'
import { capabilities, roomCapabilities, type Ack, type Snapshot } from './api'

const props = defineProps<{
  room: Snapshot
  actor: string
  live: boolean
  send: (type: string, payload: object) => Promise<Ack>
}>()

type Request = NonNullable<Snapshot['capability_requests']>[number]

const owner = computed(() => props.room.self.role === 'owner')
const active = computed(() => props.room.status === 'active')
const requests = computed(() => props.room.capability_requests ?? [])
const pending = computed(() => requests.value.filter(request => request.state === 'pending'
  && (owner.value || request.user_id === props.actor)))
const pendingCapabilities = computed(() => new Set(pending.value.map(request => request.capability)))
const rejected = computed(() => owner.value ? [] : requests.value.filter(request =>
  request.state === 'rejected' && request.user_id === props.actor
  && !props.room.self.grants[request.capability]
  && !pendingCapabilities.value.has(request.capability)))
const availableOperations = computed(() => capabilities.filter(capability =>
  !props.room.self.grants[capability.key] && !pendingCapabilities.value.has(capability.key)))
const result = ref<{text:string; tone:'success'|'error'}>()
const visible = computed(() => active.value && (!!result.value || (owner.value
  ? pending.value.length > 0
  : pending.value.length > 0 || rejected.value.length > 0 || availableOperations.value.length > 0)))

const expanded = ref(false)
const pickerOpen = ref(false)
const applying = ref('')
const busy = ref('')
let resultTimer: number | undefined

const visibleRequests = computed(() => expanded.value ? pending.value : pending.value.slice(0, 3))
const hiddenCount = computed(() => Math.max(0, pending.value.length - 3))

const icons: Record<string, string> = {
  play_pause: 'M5.2 3.5 12.8 8l-7.6 4.5zM14 4v8',
  seek: 'M3.5 8h8.2M8.8 4.8 12 8l-3.2 3.2M13.5 4.5v7',
  rate: 'M4.2 11.5a5 5 0 1 1 8.2-3.8M12.4 6v2.8H9.6',
  annotate: 'm4 12.3.7-3.1 6.5-6.5 2.1 2.1-6.5 6.5zM10.2 3.7l2.1 2.1',
  publish_audio: 'M8 3.2a1.8 1.8 0 0 1 1.8 1.8v3a1.8 1.8 0 0 1-3.6 0V5A1.8 1.8 0 0 1 8 3.2ZM4.2 7.7a3.8 3.8 0 0 0 7.6 0M8 11.5v2.3',
  publish_video: 'M2.8 5.2h6.7v5.6H2.8zM9.5 7l3.7-1.8v5.6L9.5 9',
  publish_screen: 'M2.8 3.8h10.4v7.1H2.8zM5.7 13.2h4.6M8 10.9v2.3',
}

function capabilityLabel(key: string) {
  return roomCapabilities.find(capability => capability.key === key)?.label ?? key
}

function applicant(request: Request) {
  return props.room.members.find(member => member.user_id === request.user_id)
}

function applicantName(request: Request) {
  return applicant(request)?.nickname ?? '成员'
}

function initial(request: Request) {
  return Array.from(applicantName(request))[0] ?? '成'
}

function busyKey(id: string, action: 'approve' | 'reject' | 'cancel') {
  return id + ':' + action
}

function isBusy(id: string, action?: 'approve' | 'reject' | 'cancel') {
  if (action) return busy.value === busyKey(id, action)
  return busy.value.startsWith(id + ':')
}

function showResult(text: string, tone: 'success' | 'error' = 'success') {
  result.value = {text, tone}
  window.clearTimeout(resultTimer)
  resultTimer = window.setTimeout(() => { result.value = undefined }, tone === 'error' ? 6000 : 4200)
}

async function decide(request: Request, decision: 'approve' | 'reject') {
  if (!props.live || busy.value || applying.value) return
  const key = busyKey(request.id, decision)
  busy.value = key
  try {
    await props.send('capability.request.decide', { request_id: request.id, decision })
    showResult((decision === 'approve' ? '已同意' : '已拒绝') + applicantName(request)
      + '的「' + capabilityLabel(request.capability) + '」申请')
  } catch (cause) {
    showResult(message(cause), 'error')
  } finally {
    if (busy.value === key) busy.value = ''
  }
}

async function cancel(request: Request) {
  if (!props.live || busy.value || applying.value) return
  const key = busyKey(request.id, 'cancel')
  busy.value = key
  try {
    await props.send('capability.request.cancel', { request_id: request.id })
    showResult('已撤回「' + capabilityLabel(request.capability) + '」申请')
  } catch (cause) {
    showResult(message(cause), 'error')
  } finally {
    if (busy.value === key) busy.value = ''
  }
}

async function requestCapability(key: string) {
  if (!props.live || applying.value || busy.value) return
  applying.value = key
  try {
    await props.send('capability.request.create', { capability: key })
    pickerOpen.value = false
    showResult('已提交「' + capabilityLabel(key) + '」申请，等待房主处理')
  } catch (cause) {
    showResult(message(cause), 'error')
  } finally {
    applying.value = ''
  }
}

watch(() => availableOperations.value.length, count => {
  if (!count) pickerOpen.value = false
})
watch(visible, shown => {
  if (!shown) {
    pickerOpen.value = false
    expanded.value = false
  }
})
onUnmounted(() => window.clearTimeout(resultTimer))
</script>

<template>
  <section v-if="visible" class="permission-queue" :class="{ owner }" aria-label="权限申请">
    <header class="queue-head">
      <span class="queue-mark" aria-hidden="true">
        <svg viewBox="0 0 20 20"><path d="M10 2.8 16 5v4.6c0 3.5-2.2 6-6 7.6-3.8-1.6-6-4.1-6-7.6V5z"/><path d="m7.3 9.7 2 2 3.6-3.7"/></svg>
      </span>
      <div class="queue-title">
        <strong>{{ owner ? '待处理申请' : '权限申请' }}</strong>
        <small v-if="owner && pending.length">{{ pending.length }} 项等待你处理</small>
        <small v-else-if="!owner && pending.length">{{ pending.length }} 项等待房主处理</small>
        <small v-else-if="!owner">按需申请更多房间操作权</small>
        <small v-else>房主审批后会实时同步给成员</small>
      </div>
      <span v-if="pending.length" class="queue-count" aria-label="待处理数量">{{ pending.length }}</span>
      <AppButton v-if="!owner && availableOperations.length" variant="plain" class="queue-trigger"
        :aria-expanded="pickerOpen" @click="pickerOpen = !pickerOpen">
        {{ pickerOpen ? '收起' : '申请权限' }}
      </AppButton>
    </header>

    <p v-if="result" class="queue-result" :class="{ error: result.tone === 'error' }"
      :role="result.tone === 'error' ? 'alert' : 'status'">{{ result.text }}</p>

    <div v-if="pending.length || rejected.length || (!owner && pickerOpen && availableOperations.length)" class="queue-body">
      <Transition name="permission-expand">
        <div v-if="!owner && pickerOpen && availableOperations.length" class="request-picker">
          <p>选择一项房间操作权提交给房主。语音、摄像头与屏幕共享可在顶部通话栏申请。</p>
          <div class="request-options">
            <AppButton v-for="capability in availableOperations" :key="capability.key" variant="plain"
              class="request-option" :busy="applying === capability.key" :disabled="!live || !!applying || !!busy"
              @click="requestCapability(capability.key)">
              <span class="option-icon" aria-hidden="true">
                <svg viewBox="0 0 16 16"><path :d="icons[capability.key]"/></svg>
              </span>
              <span>申请 {{ capability.label }}</span>
              <svg class="plus" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.2v9.6M3.2 8h9.6"/></svg>
            </AppButton>
          </div>
        </div>
      </Transition>

      <ul v-if="pending.length" class="request-list" aria-label="待处理申请">
        <li v-for="request in visibleRequests" :key="request.id" class="request-item" :class="{ self: !owner }">
          <template v-if="owner">
            <span class="request-avatar" aria-hidden="true">{{ initial(request) }}</span>
            <div class="request-copy">
              <p>
                <strong>{{ applicantName(request) }}</strong>
                <span class="request-cap">申请 {{ capabilityLabel(request.capability) }}</span>
              </p>
              <small>等待授权 · 处理结果会实时同步</small>
            </div>
            <div class="request-actions" role="group" :aria-label="'处理' + applicantName(request) + '的申请'">
              <AppButton variant="primary" class="approve" :busy="isBusy(request.id, 'approve')"
                :disabled="!live || !!busy || !!applying" @click="decide(request, 'approve')">同意</AppButton>
              <AppButton variant="plain" :busy="isBusy(request.id, 'reject')"
                :disabled="!live || !!busy || !!applying" @click="decide(request, 'reject')">拒绝</AppButton>
            </div>
          </template>
          <template v-else>
            <span class="self-mark" aria-hidden="true">
              <svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="M8 5.2v3.2l2 1.2"/></svg>
            </span>
            <div class="request-copy">
              <p>
                <strong>{{ capabilityLabel(request.capability) }}</strong>
                <span class="request-state">等待房主处理</span>
              </p>
              <small>申请已送达，无需重复提交</small>
            </div>
            <AppButton variant="bare" :busy="isBusy(request.id, 'cancel')" :disabled="!live || !!busy || !!applying"
              @click="cancel(request)">撤回申请</AppButton>
          </template>
        </li>
      </ul>

      <AppButton v-if="hiddenCount" variant="bare" class="expand-requests" :aria-expanded="expanded" @click="expanded = !expanded">
        {{ expanded ? '收起申请' : '展开其余 ' + hiddenCount + ' 项' }}
      </AppButton>

      <div v-if="rejected.length" class="rejected-list">
        <p v-for="request in rejected" :key="request.id">
          <span>「{{ capabilityLabel(request.capability) }}」申请未通过，可按需重新申请</span>
          <AppButton variant="bare" :busy="applying === request.capability" :disabled="!live || !!applying || !!busy"
            @click="requestCapability(request.capability)">重新申请</AppButton>
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.permission-queue {
  display: flex;
  flex-direction: column;
  gap: 9px;
  min-width: 0;
  max-height: min(252px, 40dvh);
  padding: 11px 12px;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--caution-edge) 50%, var(--divider));
  border-radius: 14px;
  --surface: light-dark(#fff, #1c2635);
  --input-bg: light-dark(#fff, #0e131d);
  --divider: light-dark(#cbd4e0, rgba(170, 187, 210, .19));
  background:
    linear-gradient(135deg, color-mix(in srgb, var(--surface) 88%, var(--caution-top)), color-mix(in srgb, var(--surface) 94%, transparent));
  box-shadow: inset 0 1px 0 var(--button-highlight), 0 10px 26px -24px var(--button-shadow);
}
.queue-body {
  display: grid;
  flex: 1 1 auto;
  gap: 9px;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.permission-queue.owner {
  border-color: color-mix(in srgb, var(--link) 24%, var(--divider));
  background:
    linear-gradient(135deg, color-mix(in srgb, var(--surface) 88%, var(--selection)), color-mix(in srgb, var(--surface) 94%, transparent));
}
.queue-head {
  display: grid;
  flex: none;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.queue-mark {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  color: var(--caution-text);
  background: var(--caution-top);
}
.permission-queue.owner .queue-mark { color: var(--link); background: var(--selection); }
.queue-mark svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.queue-title { display: grid; gap: 1px; min-width: 0; }
.queue-title strong { color: var(--text); font-size: 13px; font-weight: 650; line-height: 1.4; }
.queue-title small { color: var(--text-muted); font-size: 11px; line-height: 1.45; }
.queue-count {
  min-width: 22px;
  padding: 1px 7px;
  border-radius: 999px;
  color: var(--caution-text);
  background: var(--caution-bottom);
  font-size: 12px;
  font-weight: 650;
  line-height: 1.5;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.queue-trigger { min-height: 30px; padding: 2px 10px; border-radius: 8px; font-size: 12px; }
.request-list { display: grid; gap: 7px; min-width: 0; margin: 0; padding: 0; list-style: none; }
.request-item {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding: 8px 9px;
  border: 1px solid color-mix(in srgb, var(--divider) 82%, transparent);
  border-radius: 11px;
  background: color-mix(in srgb, var(--surface) 86%, transparent);
}
.request-item.self { grid-template-columns: 28px minmax(0, 1fr) auto; }
.request-avatar {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  color: var(--text-accent);
  background: var(--published-bg);
  font-size: 12px;
  font-weight: 700;
}
.self-mark {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  color: var(--caution-text);
  background: var(--caution-top);
}
.self-mark svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.45; stroke-linecap: round; stroke-linejoin: round; }
.request-copy { display: grid; gap: 2px; min-width: 0; }
.request-copy p { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 7px; min-width: 0; margin: 0; }
.request-copy strong { min-width: 0; color: var(--text); font-size: 13px; line-height: 1.45; overflow-wrap: anywhere; }
.request-copy small { color: var(--text-muted); font-size: 10.5px; line-height: 1.45; }
.request-cap, .request-state {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  line-height: 1.55;
  white-space: nowrap;
}
.request-cap { color: var(--note-anchor-text); background: var(--note-anchor-bg); }
.request-state { color: var(--caution-text); background: var(--caution-top); }
.request-actions { display: flex; align-items: center; gap: 6px; }
.request-actions :deep(.app-button) { min-height: 32px; padding: 3px 11px; border-radius: 8px; font-size: 12px; }
.request-item.self > :deep(.bare-control) { min-height: 30px; padding: 2px 6px; font-size: 11px; color: var(--text-muted); white-space: nowrap; }
.request-item.self > :deep(.bare-control:hover:enabled) { color: var(--danger-text); }
.request-picker { display: grid; gap: 8px; padding-top: 9px; border-top: 1px solid var(--divider); }
.request-picker p { margin: 0; color: var(--text-muted); font-size: 11px; line-height: 1.65; }
.request-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
.request-option {
  justify-content: flex-start;
  gap: 7px;
  min-width: 0;
  min-height: 38px;
  padding: 5px 9px;
  border-radius: 10px;
  font-size: 12px;
}
.request-option > span:nth-child(2) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.option-icon { display: grid; flex: none; place-items: center; width: 24px; height: 24px; border-radius: 7px; color: var(--link); background: var(--selection); }
.option-icon svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.45; stroke-linecap: round; stroke-linejoin: round; }
.request-option .plus { flex: none; width: 13px; height: 13px; margin-inline-start: auto; fill: none; stroke: var(--text-muted); stroke-width: 1.6; stroke-linecap: round; }
.expand-requests { justify-self: start; min-height: 28px; padding: 2px 4px; color: var(--link); font-size: 11px; }
.rejected-list { display: grid; gap: 4px; padding-top: 8px; border-top: 1px solid var(--divider); }
.rejected-list p { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0; color: var(--text-muted); font-size: 11px; line-height: 1.5; }
.rejected-list p span { min-width: 0; overflow-wrap: anywhere; }
.rejected-list :deep(.bare-control) { flex: none; min-height: 26px; padding: 2px 5px; color: var(--link); font-size: 11px; }
.queue-result {
  flex: none;
  margin: 0;
  padding: 7px 9px;
  border: 1px solid color-mix(in srgb, var(--allow-edge) 42%, transparent);
  border-radius: 9px;
  color: var(--allow-text);
  background: color-mix(in srgb, var(--allow-top) 78%, transparent);
  font-size: 11px;
  line-height: 1.55;
}
.queue-result.error {
  border-color: color-mix(in srgb, var(--error) 28%, transparent);
  color: var(--error);
  background: color-mix(in srgb, var(--danger-bottom, var(--surface)) 78%, transparent);
}
.permission-expand-enter-active, .permission-expand-leave-active { transition: opacity 150ms ease, transform 180ms var(--ease); }
.permission-expand-enter-from, .permission-expand-leave-to { opacity: 0; transform: translateY(-4px); }
@media (pointer: coarse) {
  .queue-trigger,
  .request-actions :deep(.app-button),
  .request-item.self > :deep(.bare-control),
  .request-option,
  .expand-requests,
  .rejected-list :deep(.bare-control) { min-height: 44px; }
}
@media (max-width: 360px) {
  .permission-queue { padding: 10px; }
  .queue-head { grid-template-columns: auto minmax(0, 1fr) auto; }
  .queue-head .queue-trigger { grid-column: 2 / -1; justify-self: start; }
  .request-item { grid-template-columns: 28px minmax(0, 1fr); }
  .request-item.self { grid-template-columns: 28px minmax(0, 1fr); }
  .request-actions, .request-item.self > :deep(.bare-control) { grid-column: 1 / -1; }
  .request-actions :deep(.app-button) { flex: 1; }
  .request-item.self > :deep(.bare-control) { justify-self: start; }
  .request-options { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .permission-expand-enter-active, .permission-expand-leave-active { transition: none; }
}
</style>
