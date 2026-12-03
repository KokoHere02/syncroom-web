<script setup lang="ts">
import { ref, watch, onUnmounted } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { capabilities, permissionHistory, type Change } from './api'
import { message, record } from '../media/api'
const props = defineProps<{ id: string; seq: number }>()
const rows = ref<Change[]>([])
const next = ref(0)
const busy = ref(false)
const error = ref('')
let current: AbortController | undefined
const names: Record<string,string> = {
  'member.capability.grant':'授予', 'member.capability.revoke':'撤销', 'member.capability.expired':'授权到期',
  'room.owner.transfer':'转让房主', 'member.remove':'移出成员', 'member.ban':'移出并禁入', 'member.unban':'解除禁入', 'member.leave':'主动离开',
}
function detail(c: Change) {
  const label = capabilities.find(k => k.key === c.capability)?.label ?? ''
  if (c.action === 'room.owner.transfer' && record(c.after) && c.after.left === true) return '转让并离开'
  if (c.action === 'member.capability.grant' && record(c.after) && typeof c.after.expires_at_ms === 'number')
    return '授予' + label + '，至 ' + new Date(c.after.expires_at_ms).toLocaleString()
  return (names[c.action] ?? c.action) + (label ? ' · ' + label : '')
}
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
  <section><h2>变更记录</h2>
    <p v-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="load(false)">重试</AppButton></p>
    <p v-else-if="!rows.length">{{ busy ? '正在读取…' : '暂无成员或权限变更' }}</p>
    <ol v-if="rows.length" class="list"><li v-for="c in rows" :key="c.seq"><div><strong>{{ detail(c) }}</strong>
      <p>操作者 {{ c.actor_name }} · 成员 {{ c.target_name }}</p><time>{{ new Date(c.effective_at_ms).toLocaleString() }}</time></div></li></ol>
    <AppButton v-if="next" variant="plain" :busy="busy" @click="load(true)">更早记录</AppButton>
  </section>
</template>
<style scoped>p { margin:4px 0; }time { color:var(--text-muted); font-size:13px; }</style>
