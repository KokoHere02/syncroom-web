<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import { message } from '../media/api'
import { timecode } from '../notes/api'
import { favorite, parsePage, spaceRequest, type Item } from './api'

const route = useRoute()
const router = useRouter()
const history = computed(() => route.name === 'study-history')
const query = ref('')
const from = ref('')
const to = ref('')
const items = ref<Item[]>([])
const next = ref('')
const loading = ref(false)
const removing = ref('')
const error = ref('')
let ctrl = new AbortController()
const sources: Record<string,string> = {live:'房间共看',archive:'归档回顾',note:'笔记复习',video:'视频详情',review:'个人复习'}
async function load(more = false) {
  ctrl.abort(); ctrl = new AbortController()
  const signal = ctrl.signal
  loading.value = true; error.value = ''
  if (!more) { items.value = []; next.value = '' }
  const params = new URLSearchParams()
  if (history.value) {
    if (query.value) params.set('q',query.value)
    for (const [key,value] of [['from_ms',from.value],['to_ms',to.value]]) {
      if (!value) continue
      const day = new Date(value + 'T00:00:00')
      if (key === 'to_ms') day.setDate(day.getDate()+1)
      params.set(key,String(day.getTime()))
    }
  }
  if (more) params.set('cursor',next.value)
  try {
    const page = parsePage(await spaceRequest('/me/' + (history.value ? 'history' : 'favorites') + '?' + params,'GET',undefined,signal))
    if (!signal.aborted) {
      const existing = new Set(items.value.map(i=>i.id))
      items.value.push(...page.items.filter(i=>!existing.has(i.id))); next.value = page.next
    }
  } catch (e) { if (!signal.aborted) error.value = message(e) }
  finally { if (!signal.aborted) loading.value = false }
}
function filter() {
  if (from.value && to.value && from.value>to.value) { error.value = '结束日期应在开始日期之后或同一天'; return }
  void router.replace({ query:{ q:query.value || undefined, from:from.value || undefined, to:to.value || undefined } })
}
async function remove(id:string) {
  if (removing.value) return
  removing.value = id
  try { await favorite(id,'DELETE',ctrl.signal); items.value = items.value.filter(i=>i.id!==id) }
  catch (e) { if (!ctrl.signal.aborted) error.value = message(e) }
  finally { removing.value = '' }
}
watch(() => route.fullPath, () => {
  query.value = typeof route.query.q === 'string' ? route.query.q : ''
  from.value = typeof route.query.from === 'string' ? route.query.from : ''
  to.value = typeof route.query.to === 'string' ? route.query.to : ''
  void load()
}, { immediate:true })
onUnmounted(()=>ctrl.abort())
</script>
<template>
  <form v-if="history" class="personal-filters" @submit.prevent="filter">
    <label>视频名称<input v-model.trim="query" type="search" maxlength="200"></label>
    <label>开始日期<input v-model="from" type="date"></label><label>结束日期<input v-model="to" type="date"></label>
    <AppButton type="submit" variant="plain" :disabled="loading">查找</AppButton>
  </form>
  <p v-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="load(!!next)">重试</AppButton></p>
  <p v-if="loading" role="status">正在读取…</p>
  <p v-else-if="!items.length && !error">{{ history ? '暂无符合条件的观看记录。' : '还没有收藏视频。' }} <RouterLink to="/library">去片库</RouterLink></p>
  <ul class="personal-list">
    <li v-for="item in items" :key="item.id">
      <div><strong>{{ item.title || '视频不可用' }}</strong>
        <small>{{ new Date(item.at_ms).toLocaleString() }} {{ item.source && sources[item.source] }}</small>
        <small v-if="history && item.title && !item.peer">个人复习位置 {{ timecode(item.position_ms) }}</small></div>
      <RouterLink v-if="item.peer && item.room_id" :to="'/rooms/'+item.room_id">回原房间</RouterLink>
      <RouterLink v-else-if="item.title" :to="history ? {name:'study-review',params:{id:item.id},query:route.query} : '/videos/'+item.id">{{ history ? '继续复习' : '查看视频' }}</RouterLink>
      <AppButton v-if="!history" :busy="removing===item.id" :disabled="!!removing" variant="plain" @click="remove(item.id)">取消收藏</AppButton>
    </li>
  </ul>
  <AppButton v-if="next" variant="plain" :busy="loading" @click="load(true)">加载更多</AppButton>
</template>
