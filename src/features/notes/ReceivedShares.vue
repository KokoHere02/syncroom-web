<script setup lang="ts">
import { defineAsyncComponent,onMounted,onUnmounted,ref,watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { message } from '../media/api'
import { shares,readShare,type Share } from './sharing'
import { timecode } from './api'
const Player=defineAsyncComponent(()=>import('../media/RoomPlayer.vue'))
const props=defineProps<{roomId?:string;revision?:number}>()
const expanded=ref(false)
const list=ref<Share[]>([])
const next=ref('')
const selected=ref<Share>()
const playing=ref(false)
const error=ref('')
const loading = ref(false)
let listing: AbortController | undefined
let reading: AbortController | undefined
let timer: number | undefined

async function detail(id: string) {
  reading?.abort()
  const op = new AbortController()
  reading = op
  try {
    const result = await readShare(id,op.signal)
    if (!op.signal.aborted) selected.value = result
  } catch (e) {
    if (!op.signal.aborted) {
      selected.value = undefined
      playing.value = false
      list.value = list.value.filter(item => item.id !== id)
      error.value = message(e)
    }
  } finally {
    if (reading === op) reading = undefined
  }
}
function open(id: string) {
  selected.value = undefined
  playing.value = false
  error.value = ''
  void detail(id)
}
async function refresh(cursor = '') {
  if (!expanded.value) return
  listing?.abort()
  const op = new AbortController()
  listing = op
  loading.value = true
  error.value = ''
  if (!cursor && selected.value) void detail(selected.value.id)
  try {
    const page = await shares('',props.roomId ?? '',cursor,op.signal)
    if (!op.signal.aborted) {
      list.value = cursor ? [...list.value,...page.items] : page.items
      next.value = page.next
    }
  } catch (e) {
    if (!op.signal.aborted) {
      list.value = []
      next.value = ''
      error.value = message(e)
    }
  } finally {
    if (listing === op) loading.value = false
  }
}
function visible() {
  if (document.visibilityState === 'visible' && expanded.value) void refresh()
}
watch([expanded,() => props.roomId,() => props.revision],() => {
  if (expanded.value) { void refresh(); return }
  listing?.abort()
  reading?.abort()
  selected.value = undefined
  list.value = []
  playing.value = false
})
onMounted(() => {
  window.addEventListener('focus',visible)
  document.addEventListener('visibilitychange',visible)
  timer = window.setInterval(() => {
    if (selected.value && !reading && document.visibilityState === 'visible') void detail(selected.value.id)
  },5000)
})
onUnmounted(() => {
  listing?.abort()
  reading?.abort()
  clearInterval(timer)
  window.removeEventListener('focus',visible)
  document.removeEventListener('visibilitychange',visible)
})
</script>
<template><section>
  <AppButton variant="plain" :aria-expanded="expanded" @click="expanded=!expanded">{{ roomId?'房间分享':'收到的分享' }}</AppButton>
  <template v-if="expanded"><AppButton variant="bare" @click="refresh()">刷新</AppButton>
    <ul><li v-for="s in list" :key="s.id"><AppButton variant="bare" @click="open(s.id)">{{ s.title }} · {{ s.author }}</AppButton></li></ul>
    <small v-if="loading">正在读取分享…</small><small v-else-if="!list.length && !error">暂无分享</small><AppButton v-if="next" :disabled="loading" variant="bare" @click="refresh(next)">加载更多</AppButton>
    <article v-if="selected"><h3>{{ selected.title }}</h3><p>{{ selected.body }}</p>
      <AppButton v-if="selected.media_version_id && selected.position_ms>=0" variant="bare" @click="playing=true">{{ selected.media_title }} · {{ timecode(selected.position_ms) }} · 个人复习</AppButton>
      <Player v-if="playing && selected.media_version_id" :key="selected.id" :video="{title:selected.media_title??'',version_id:selected.media_version_id}" :personal-room="selected.source_room" :initial-ms="selected.position_ms" @close="playing=false"/>
    </article><p v-if="error" role="status">{{ error }}</p>
  </template>
</section></template>
<style scoped>section{margin-block:10px}article p{white-space:pre-wrap;overflow-wrap:anywhere}ul{padding-inline-start:1em}button{overflow-wrap:anywhere}</style>
