<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { roomCapabilities, permissionHistory, type Change } from './api'
import { message, record } from '../media/api'
const props = defineProps<{ id: string; seq: number }>()
const rows = ref<Change[]>([])
const next = ref(0)
const busy = ref(false)
const error = ref('')
let current: AbortController | undefined
const dateFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
const timeFormat = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })

function describe(change: Change) {
  const permission = roomCapabilities.find(item => item.key === change.capability)?.label ?? change.capability ?? '房间权限'
  switch (change.action) {
    case 'member.capability.grant':
      return { badge: '授予', title: permission, tone: 'positive', verb: '为', ending: '开启了此权限' }
    case 'member.capability.revoke':
      return { badge: '撤销', title: permission, tone: 'negative', verb: '移除了', ending: '的此权限' }
    case 'member.capability.expired':
      return { badge: '到期', title: permission, tone: 'warning', verb: '', ending: '的此权限已到期' }
    case 'room.owner.transfer':
      return { badge: '转让', title: '房主身份', tone: 'neutral', verb: '将房主身份转让给了',
        ending: record(change.after) && change.after.left === true ? '，随后离开了房间' : '' }
    case 'member.chat.mute':
      return {badge:'禁言',title:'文字发言',tone:'negative',verb:'限制了',ending:'在本房间发言'}
    case 'member.chat.unmute':
      return {badge:'解禁',title:'文字发言',tone:'positive',verb:'恢复了',ending:'的文字发言资格'}
    case 'member.remove':
      return { badge: '移出', title: '房间成员', tone: 'negative', verb: '将', ending: '移出了房间' }
    case 'member.ban':
      return { badge: '禁入', title: '房间成员', tone: 'negative', verb: '将', ending: '移出房间并禁止其再次加入' }
    case 'member.unban':
      return { badge: '解禁', title: '房间成员', tone: 'positive', verb: '解除了', ending: '的禁入限制' }
    case 'member.leave':
      return { badge: '离开', title: '房间成员', tone: 'neutral', verb: '', ending: '主动离开了房间' }
    default:
      return { badge: '变更', title: change.action, tone: 'neutral', verb: '操作涉及成员', ending: '' }
  }
}

const entries = computed(() => rows.value.map(change => {
  const expiry = change.action === 'member.capability.grant' && record(change.after) && change.after.expires_at_ms
  const hasActor = change.action !== 'member.leave' && change.action !== 'member.capability.expired'
  return {
    ...describe(change),
    seq: change.seq,
    actor: hasActor ? change.actor_name : '',
    target: change.target_name || '房间成员',
    date: dateFormat.format(change.effective_at_ms),
    time: timeFormat.format(change.effective_at_ms),
    datetime: new Date(change.effective_at_ms).toISOString(),
    expires: typeof expiry === 'number' && expiry > 0 ? dateFormat.format(expiry) + ' ' + timeFormat.format(expiry) : '',
  }
}))
async function load(append: boolean) {
  current?.abort()
  const run = new AbortController()
  current = run
  busy.value = true
  error.value = ''
  try {
    const page = await permissionHistory(props.id, append ? next.value : 0, run.signal)
    if (!run.signal.aborted) { rows.value = append ? [...rows.value,...page.items] : page.items; next.value = page.next }
  } catch (e) { if (!run.signal.aborted) error.value = message(e) }
  finally { if (!run.signal.aborted) busy.value = false }
}
watch(() => [props.id,props.seq], () => load(false), {immediate:true})
onUnmounted(() => current?.abort())
</script>
<template>
  <section class="history"><h2 id="permission-history-title">变更记录</h2>
    <div class="history-scroll" role="region" aria-labelledby="permission-history-title" tabindex="0">
      <p v-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="load(false)">重试</AppButton></p>
      <p v-else-if="!rows.length">{{ busy ? '正在读取…' : '暂无成员或权限变更' }}</p>
      <ol v-if="entries.length" class="timeline" aria-label="变更记录">
        <li v-for="entry in entries" :key="entry.seq" :data-tone="entry.tone">
          <div class="entry-heading">
            <span class="badge">{{ entry.badge }}</span>
            <strong>{{ entry.title }}</strong>
            <time :datetime="entry.datetime">{{ entry.time }}</time>
          </div>
          <p class="description"><bdi v-if="entry.actor" class="person">{{ entry.actor }}</bdi>{{ entry.verb }}<bdi class="person">{{ entry.target }}</bdi>{{ entry.ending }}</p>
          <p v-if="entry.expires" class="entry-date">授权截止 {{ entry.expires }}</p>
          <time class="entry-date" :datetime="entry.datetime">{{ entry.date }}</time>
        </li>
      </ol>
      <AppButton v-if="next" variant="plain" :busy="busy" @click="load(true)">更早记录</AppButton>
    </div>
  </section>
</template>
<style scoped>
.history { display:grid; grid-template-rows:auto minmax(0,1fr); block-size:100%; }
.history h2 { margin:0 0 14px; font-size:17px; }
.history-scroll {
  overflow-y:auto;
  overscroll-behavior-y:contain;
  scrollbar-gutter:stable;
  scrollbar-width:thin;
  padding-inline-end:6px;
}
.history-scroll:focus-visible { outline:2px solid var(--link); outline-offset:2px; }
.timeline { margin:0 0 12px; padding:0; list-style:none; }
.timeline li {
  --event-ink:var(--link);
  --event-fill:var(--selection);
  position:relative;
  padding-inline-start:30px;
}
.timeline [data-tone="positive"] { --event-ink:var(--ink); --event-fill:var(--published-bg); }
.timeline [data-tone="negative"] { --event-ink:var(--error); --event-fill:var(--offline-bg); }
.timeline [data-tone="warning"] { --event-ink:var(--review-label); --event-fill:var(--review-bg); }
.timeline li:not(:last-child) { padding-bottom:18px; }
.timeline li::before {
  content:'';
  position:absolute;
  inset:7px auto auto 7px;
  width:10px;
  height:10px;
  border:2px solid var(--event-ink);
  border-radius:50%;
  background:var(--event-fill);
}
.timeline li:not(:last-child)::after {
  content:'';
  position:absolute;
  inset:21px auto -3px 11px;
  width:1px;
  background:var(--divider);
}
.entry-heading { display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:baseline; gap:7px; line-height:24px; }
.entry-heading strong { font-size:15px; overflow-wrap:anywhere; }
.badge { border-radius:20px; padding:0 8px; font-size:13px; line-height:22px; color:var(--event-ink); background:var(--event-fill); }
.description { margin:5px 0 3px; font-size:14px; line-height:1.8; overflow-wrap:anywhere; }
.person {
  display:inline-block;
  max-width:calc(100% - 4px);
  vertical-align:baseline;
  margin-inline:2px;
  padding:0 5px;
  line-height:1.5;
  border-radius:5px;
  color:var(--link);
  background:var(--selection);
  font-weight:600;
}
.description > .person:first-child { margin-inline-start:0; }
.entry-heading time, .entry-date { margin:0; color:var(--text-muted); font-size:13px; font-variant-numeric:tabular-nums; }
</style>
