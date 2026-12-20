<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute,useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import NoteEditor from '../features/notes/NoteEditor.vue'
import RoomPlayer from '../features/media/RoomPlayer.vue'
import { message } from '../features/media/api'
import { useAccountStore } from '../features/auth/account'
import { note, timecode, type Note } from '../features/notes/api'
const route=useRoute(), router=useRouter(), account=useAccountStore()
const item=ref<Note>()
const failure=ref('')
const retry=ref(0)
watch([() => route.params.id,retry],async (_,__,cleanup) => {
  const ctrl=new AbortController()
  cleanup(() => ctrl.abort())
  failure.value=''; item.value=undefined
  try { const data=await note(String(route.params.id),ctrl.signal); if (!ctrl.signal.aborted) item.value=data }
  catch(e) { if (!ctrl.signal.aborted) failure.value=message(e) }
},{immediate:true})
function saved(id:string,title:string) {
  if(id!==item.value?.id) void router.replace('/me/notes/'+id+'/review')
  else if(item.value) item.value.title=title
}
</script>
<template><main class="review"><RouterLink to="/me/notes">‹ 我的笔记</RouterLink>
  <h1>{{ item?.title || '笔记复习' }}</h1><p v-if="failure" role="alert">{{ failure }} <AppButton @click="retry++">重试</AppButton></p>
  <p v-else-if="!item" role="status">正在读取笔记…</p>
  <template v-if="item"><p v-if="item.anchor">{{ item.room_name }} · {{ item.media_title }} · {{ timecode(item.anchor.position_ms) }}</p>
    <RoomPlayer v-if="item.anchor" :key="item.id" :video="{title:item.media_title,playback_resource_id:item.anchor.playback_resource_id}" :personal-room="item.anchor.room_id" :initial-ms="item.anchor.position_ms" @close="router.push('/me/notes')"/>
    <NoteEditor v-if="account.user" :key="item.id+account.user.id" :actor="account.user.id" :context="'note/'+item.id" :initial="item" @saved="saved" @deleted="router.replace('/me/notes')"/>
  </template></main></template>
<style scoped>.review { max-width:1000px; margin:auto; padding:20px clamp(12px,3vw,40px); overflow-wrap:anywhere; }</style>
