<script setup lang="ts">
import { useRoomCallStatus } from './useRoomCallStatus'
import type { Snapshot } from './api'
import type { useRoomScreen } from './useRoomScreen'
import type { useRoomVideo } from './useRoomVideo'
import type { useRoomVoice } from './useRoomVoice'

const props = defineProps<{
  voice:ReturnType<typeof useRoomVoice>
  video:ReturnType<typeof useRoomVideo>
  screen:ReturnType<typeof useRoomScreen>
  room:Snapshot
  live:boolean
}>()
const { joined, blockReason, statusText, notices, screenUnsupported, closing } = useRoomCallStatus(props)
</script>

<template>
  <div class="call-status">
    <span class="call-state" role="status"><i :class="{ live:joined }" aria-hidden="true"/>{{ statusText }}</span>
    <small v-if="blockReason" class="block-reason" role="status">{{ blockReason }}</small>
    <small v-if="screenUnsupported" class="block-reason">当前浏览器不支持屏幕共享。</small>
    <p v-for="item in notices" :key="item" class="notice" role="status">{{ item }}</p>
    <small v-if="closing" class="block-reason" role="status">正在关闭上一轮媒体连接</small>
  </div>
</template>

<style scoped>
.call-status { display:flex; flex-wrap:wrap; align-items:center; gap:2px 8px; min-width:0; color:var(--text-muted); font-size:11.5px; line-height:1.55; }
.call-state { display:inline-flex; align-items:center; gap:6px; color:var(--text-muted); font-size:12px; white-space:nowrap; }
.call-state i { flex:none; width:6px; height:6px; border-radius:50%; background:var(--text-muted); }
.call-state i.live { background:var(--allow-text); box-shadow:0 0 0 3px color-mix(in srgb,var(--allow-text) 14%,transparent); }
.block-reason,.notice { flex-basis:100%; margin:0; font-size:11.5px; line-height:1.55; overflow-wrap:anywhere; }
.notice { color:var(--link); }
</style>
