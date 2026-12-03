<script setup lang="ts">
import { ref, watch } from 'vue'
import AppButton from '../components/ui/AppButton.vue'
import CreateRoomDialog from '../features/rooms/CreateRoomDialog.vue'
import { myRooms, type Summary } from '../features/rooms/api'
import { message } from '../features/media/api'
import { useAccountStore } from '../features/auth/account'
const account = useAccountStore()
const scope = ref('created')
const items = ref<Summary[]>([])
const cursor = ref('')
const next = ref('')
const owned = ref<number>()
const limit = ref(3)
const error = ref('')
const busy = ref(false)
const retry = ref(0)
function select(value: string) { scope.value = value; cursor.value = '' }
watch([scope,cursor,retry],async (_,__,cleanup) => {
  const ctrl = new AbortController()
  cleanup(() => ctrl.abort())
  if (!cursor.value) items.value = []
  busy.value = true; error.value = ''
  try {
    const page = await myRooms(scope.value,cursor.value,ctrl.signal)
    if (!ctrl.signal.aborted) { items.value = [...items.value,...page.items]; owned.value = page.owned; limit.value = page.limit; next.value = page.next }
  } catch(e) { if (!ctrl.signal.aborted) error.value = message(e) }
  finally { if (!ctrl.signal.aborted) busy.value = false }
},{immediate:true})
</script>
<template>
  <main class="room-page">
    <header class="rooms-head"><div><h1>我的房间</h1><p v-if="owned !== undefined">进行中房主名额 {{ owned }} / {{ limit }}</p></div><CreateRoomDialog/></header>
    <section><nav class="room-groups" aria-label="房间分组"><AppButton v-for="tab in [{id:'created',name:'我创建的'},{id:'joined',name:'我加入的'}]" :key="tab.id" variant="plain" :aria-pressed="scope === tab.id" @click="select(tab.id)">{{ tab.name }}</AppButton></nav>
    <ul class="room-history"><li v-for="r in items" :key="r.id"><RouterLink :to="'/rooms/' + r.id">
      <span class="room-entry"><strong>{{ r.name }}</strong><small>{{ account.user?.id === r.owner_id ? '房主' : '成员' }} · {{ r.member_count }} 人<span v-if="r.ended_at_ms"> · {{ new Date(r.ended_at_ms).toLocaleString() }} 结束</span></small></span>
      <span class="room-state" :class="{ active:r.status === 'active' }">{{ r.status === 'active' ? '进行中' : '已结束' }}</span>
    </RouterLink></li></ul>
    <p v-if="busy" role="status">正在读取房间…</p><p v-else-if="error" role="alert">{{ error }} <AppButton @click="retry++">重试</AppButton></p>
    <p v-else-if="!items.length">{{ scope === 'created' ? '还没有创建房间，可选片开始共学。' : '还没有加入房间，可从邀请链接加入。' }}</p>
    <AppButton v-else-if="next" variant="plain" @click="cursor = next">加载更多</AppButton></section>
  </main>
</template>
<style scoped>
.rooms-head,.room-history a { display:flex; align-items:center; justify-content:space-between; gap:16px; }
.rooms-head { padding-bottom:16px; border-bottom:1px solid var(--divider); }
.rooms-head h1 { margin:0; }
.rooms-head p,.room-entry small,.room-state { color:var(--text-muted); font-size:13px; }
.rooms-head p { margin:2px 0 0; }
.room-groups { display:flex; gap:20px; border-bottom:1px solid var(--divider); }
.room-groups button { padding:8px 0; border-bottom:2px solid transparent; font-size:14px; color:var(--text-muted); }
.room-groups [aria-pressed=true] { border-color:var(--link); color:var(--text); font-weight:650; }
.room-history { margin:0; padding:0; list-style:none; }
.room-history a { padding:14px 0; color:var(--text); text-decoration:none; border-bottom:1px solid var(--divider); }
.room-history a:hover strong { color:var(--link); }
.room-entry { min-width:0; }.room-entry small { display:block; }
.room-state { flex:none; }.room-state.active { color:var(--ink); }
</style>
