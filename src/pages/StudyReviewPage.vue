<script setup lang="ts">
import { ref,watch } from 'vue'
import { useRoute,useRouter } from 'vue-router'
import RoomPlayer from '../features/media/RoomPlayer.vue'
import { message } from '../features/media/api'
import { isItem,spaceRequest,type Item } from '../features/personal/api'
const route=useRoute()
const router=useRouter()
const item=ref<Item>()
const error=ref('')
const retry=ref(0)
watch([()=>route.params.id,retry],async (_,__,cleanup)=>{
  const ctrl=new AbortController()
  cleanup(()=>ctrl.abort())
  error.value='';item.value=undefined
  try {
    const data=await spaceRequest('/me/history/'+encodeURIComponent(String(route.params.id)),'GET',undefined,ctrl.signal)
    if(!isItem(data)) throw new Error('学习记录格式无效')
    item.value=data
  } catch(e){ if(!ctrl.signal.aborted) error.value=message(e) }
},{immediate:true})
</script>
<template>
  <main class="personal narrow review-space"><RouterLink :to="{name:'study-history',query:route.query}">返回学习记录</RouterLink>
    <h1>继续复习</h1>
    <RoomPlayer v-if="item?.playback_resource_id && !item.peer" :key="item.id" :video="{title:item.title,playback_resource_id:item.playback_resource_id}" :personal-room="item.room_id" study-source="review" :initial-ms="item.position_ms" @close="router.push({name:'study-history',query:route.query})"/>
    <p v-else-if="error" role="alert">{{ error }} <button @click="retry++">重试</button></p>
    <p v-else-if="item">当前无法在此播放该版本。</p><p v-else role="status">正在读取…</p>
  </main>
</template>
