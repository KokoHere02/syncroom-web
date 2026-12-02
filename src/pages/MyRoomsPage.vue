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
    <h1>我的房间</h1>
    <div class="row"><span v-if="owned !== undefined">进行中房主名额 {{ owned }}/{{ limit }}</span><CreateRoomDialog/></div>
    <section><div class="row" role="group" aria-label="房间分组"><AppButton v-for="tab in [{id:'created',name:'我创建的'},{id:'joined',name:'我加入的'}]" :key="tab.id" :variant="scope === tab.id ? 'primary' : 'plain'" :aria-pressed="scope === tab.id" @click="select(tab.id)">{{ tab.name }}</AppButton></div>
    <ul class="list"><li v-for="r in items" :key="r.id"><RouterLink :to="'/rooms/' + r.id">{{ r.name }}</RouterLink><span>{{ r.status === 'active' ? '进行中' : '已结束' }} · {{ account.user?.id === r.owner_id ? '房主' : '成员' }} · {{ r.member_count }} 人</span><small v-if="r.ended_at_ms">{{ new Date(r.ended_at_ms).toLocaleString() }} 结束</small></li></ul>
    <p v-if="busy" role="status">正在读取房间…</p><p v-else-if="error" role="alert">{{ error }} <AppButton @click="retry++">重试</AppButton></p>
    <p v-else-if="!items.length">{{ scope === 'created' ? '还没有创建房间，可选片开始共学。' : '还没有加入房间，可从邀请链接加入。' }}</p>
    <AppButton v-else-if="next" variant="plain" @click="cursor = next">加载更多</AppButton></section>
  </main>
</template>
