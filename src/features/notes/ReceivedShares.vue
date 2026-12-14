<script setup lang="ts">
import { defineAsyncComponent,onMounted,onUnmounted,ref,watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { message } from '../media/api'
import { shares,readShare,type Share } from './sharing'
import { timecode } from './api'
const Player=defineAsyncComponent(()=>import('../media/RoomPlayer.vue'))
const props=defineProps<{roomId?:string;revision?:number;startExpanded?:boolean}>()
const expanded=ref(!!props.startExpanded)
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
watch(() => props.startExpanded,value => {
  if (value) expanded.value = true
})
onMounted(() => {
  window.addEventListener('focus',visible)
  document.addEventListener('visibilitychange',visible)
  if (expanded.value) void refresh()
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
<template>
  <section class="share-shelf" :class="{open:expanded}">
    <header>
      <AppButton variant="bare" class="share-toggle" :aria-expanded="expanded" @click="expanded=!expanded">
        <span class="share-icon" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M7.2 11.4 12.8 8.6M7.2 8.6l5.6 2.8"/><circle cx="5" cy="10" r="2.2"/><circle cx="15" cy="5" r="2.2"/><circle cx="15" cy="15" r="2.2"/></svg></span>
        <span class="share-title"><strong>{{ roomId?'房间分享':'收到的分享' }}</strong><small>{{ roomId?'成员主动分享给你的笔记':'其他成员分享给你的内容' }}</small></span>
        <i class="chevron" aria-hidden="true"></i>
      </AppButton>
      <AppButton v-if="expanded" variant="bare" class="refresh" :disabled="loading" aria-label="刷新分享" @click="refresh()">
        <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M14.5 6.2A6 6 0 1 0 15 10M14.5 6.2V2.8M14.5 6.2h-3.4"/></svg>
        <span>刷新</span>
      </AppButton>
    </header>
    <Transition name="shelf">
      <div v-if="expanded" class="share-body">
        <div v-if="loading" class="share-state" role="status">正在读取分享…</div>
        <ul v-else-if="list.length" aria-label="分享列表">
          <li v-for="s in list" :key="s.id">
            <AppButton variant="bare" @click="open(s.id)"><strong>{{ s.title }}</strong><small>{{ s.author }}</small></AppButton>
          </li>
        </ul>
        <div v-else-if="!error" class="share-state empty"><svg viewBox="0 0 22 22" aria-hidden="true"><path d="M5 4.5h8l4 4v9H5zM13 4.5v4h4"/></svg><span><strong>暂无房间分享</strong><small>成员分享新笔记后会出现在这里</small></span></div>
        <div v-if="next" class="more"><AppButton :disabled="loading" variant="bare" @click="refresh(next)">加载更多</AppButton></div>
        <article v-if="selected">
          <div class="article-head"><h3>{{ selected.title }}</h3><span>{{ selected.author }}</span></div>
          <p>{{ selected.body }}</p>
          <AppButton v-if="selected.media_version_id && selected.position_ms>=0" variant="plain" @click="playing=true">{{ selected.media_title }} · {{ timecode(selected.position_ms) }} · 个人复习</AppButton>
          <Player v-if="playing && selected.media_version_id" :key="selected.id" :video="{title:selected.media_title??'',version_id:selected.media_version_id}" :personal-room="selected.source_room" :initial-ms="selected.position_ms" @close="playing=false"/>
        </article>
        <p v-if="error" class="share-error" role="status">{{ error }}</p>
      </div>
    </Transition>
  </section>
</template>
<style scoped>
.share-shelf { border:1px solid var(--divider); border-radius:14px; background:color-mix(in srgb,var(--surface) 72%,transparent); overflow:hidden; }
.share-shelf header { display:flex; align-items:center; gap:6px; padding:4px 6px 4px 4px; }
.share-toggle { display:grid; grid-template-columns:30px minmax(0,1fr) 12px; flex:1; align-items:center; gap:9px; min-width:0; padding:7px 6px; text-align:start; }
.share-icon { display:grid; place-items:center; width:30px; height:30px; border-radius:9px; color:var(--link); background:var(--selection); }
.share-icon svg,.refresh svg { width:17px; height:17px; fill:none; stroke:currentColor; stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; }
.share-title { display:grid; min-width:0; }
.share-title strong { color:var(--text); font-size:13px; font-weight:650; }
.share-title small { overflow:hidden; color:var(--text-muted); font-size:11px; line-height:1.45; text-overflow:ellipsis; white-space:nowrap; }
.chevron { width:7px; height:7px; border:solid var(--text-muted); border-width:0 1.5px 1.5px 0; transform:rotate(45deg) translateY(-2px); transition:transform 180ms var(--ease); }
.open .chevron { transform:rotate(225deg) translate(-2px,0); }
.refresh { flex:none; gap:5px; min-height:32px; padding:4px 8px; color:var(--text-muted); font-size:12px; }
.share-body { display:grid; gap:10px; padding:4px 12px 12px; border-top:1px solid color-mix(in srgb,var(--divider) 70%,transparent); }
.share-body ul { display:grid; gap:6px; list-style:none; margin:8px 0 0; padding:0; }
.share-body li>button { display:grid; justify-items:start; width:100%; gap:2px; padding:9px 10px; border-radius:9px; text-align:start; }
.share-body li>button:hover { background:var(--selection); }
.share-body li strong { color:var(--text); font-size:13px; overflow-wrap:anywhere; }
.share-body li small { color:var(--text-muted); font-size:11px; }
.share-state { display:flex; align-items:center; justify-content:center; gap:10px; min-height:74px; padding:12px; color:var(--text-muted); font-size:12px; text-align:center; }
.share-state.empty { justify-content:flex-start; margin-top:8px; padding-inline:10px; border:1px dashed var(--divider); border-radius:10px; text-align:start; }
.share-state.empty svg { flex:none; width:24px; height:24px; fill:none; stroke:var(--text-muted); stroke-width:1.45; stroke-linecap:round; stroke-linejoin:round; }
.share-state.empty span { display:grid; gap:2px; }
.share-state.empty strong { color:var(--text); font-size:12px; }
.share-state.empty small { font-size:11px; }
.more { display:flex; justify-content:center; }
.share-body article { display:grid; gap:9px; margin-top:4px; padding:12px; border:1px solid var(--divider); border-radius:11px; background:var(--input-bg); }
.article-head { display:flex; align-items:baseline; justify-content:space-between; gap:12px; }
.article-head h3 { margin:0; color:var(--text); font-size:14px; }
.article-head span { flex:none; color:var(--text-muted); font-size:11px; }
.share-body article p { margin:0; white-space:pre-wrap; overflow-wrap:anywhere; color:var(--text); font-size:13px; line-height:1.65; }
.share-error { margin:4px 0 0; color:var(--error); font-size:12px; }
@media(prefers-reduced-motion:no-preference){.shelf-enter-active,.shelf-leave-active{transition:opacity 150ms ease,transform 150ms var(--ease)}.shelf-enter-from,.shelf-leave-to{opacity:0;transform:translateY(-4px)}}
@media(max-width:480px){.share-title small{display:none}.share-toggle{grid-template-columns:30px minmax(0,1fr) 12px}.refresh span{display:none}.refresh{padding-inline:8px;min-height:36px}.share-shelf header{gap:2px}}
</style>
