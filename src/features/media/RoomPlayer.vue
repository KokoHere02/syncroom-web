<script setup lang="ts">
import Artplayer from 'artplayer'
import { onMounted, onUnmounted, ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { mediaPost, message, record, signedUrl, type Video } from './api'

// Renewal and retry are owned here so the player cannot reconnect with an expired URL.
Artplayer.RECONNECT_TIME_MAX = 0

const props = defineProps<{ video: Pick<Video,'title'|'version_id'>; review?: boolean; roomId?: string }>()
defineEmits<{ close: [] }>()
const host = ref<HTMLDivElement>()
const error = ref('')
const busy = ref(false)
const lifetime = new AbortController()
let player: Artplayer | undefined
let renewal: number | undefined
let expires = 0
let position = 0
let resumePlaying = false

async function load() {
  if (busy.value || !host.value) return
  busy.value = true
  error.value = ''
  clearTimeout(renewal)
  if (player) {
    position = player.currentTime
    resumePlaying = player.playing
    player.destroy()
    player = undefined
  }
  try {
    const context = props.roomId ? '?room_id=' + encodeURIComponent(props.roomId) : props.review ? '?review=1' : ''
    const data = await mediaPost(props.video.version_id + '/playback-url' + context, {}, lifetime.signal)
    const url = signedUrl(data)
    if (!record(data) || typeof data.expires_at_ms !== 'number') throw new Error('无法读取播放授权')
    lifetime.signal.throwIfAborted()
    expires = data.expires_at_ms
    const art = new Artplayer({ container: host.value, url, type: 'mp4', lang: 'zh-cn', fullscreen: true, playbackRate: true,
      moreVideoAttr: { preload: 'metadata', playsInline: true }, })
    player = art
    art.on('video:loadedmetadata', () => {
      if (player !== art) return
      art.currentTime = Math.min(position, art.duration)
      if (resumePlaying) void art.play().catch(() => { error.value = '请点击播放器继续播放' })
    })
    art.on('video:error', () => {
      if (player !== art) return
      if (Date.now() >= expires) { void load(); return }
      const code = art.video.error?.code
      error.value = code === 3 || code === 4 ? '浏览器无法解码这段视频，请尝试支持 H.264 的浏览器' : '视频加载失败，请检查网络后重试'
    })
    renewal = window.setTimeout(() => { void load() }, Math.max(1000, expires - Date.now() - 10000))
  } catch (cause) {
    if (!lifetime.signal.aborted) error.value = message(cause)
  } finally {
    busy.value = false
  }
}
onMounted(load)
onUnmounted(() => { lifetime.abort(); clearTimeout(renewal); player?.destroy(); player = undefined })
</script>
<template>
  <section class="viewer" :class="{ embedded: roomId }" aria-label="视频播放">
    <header v-if="!roomId"><h2>{{ video.title }}</h2><AppButton variant="plain" @click="$emit('close')">关闭播放器</AppButton></header>
    <div ref="host" class="screen"></div>
    <p v-if="busy" role="status">正在获取播放授权…</p>
    <p v-if="error" role="alert">{{ error }} <AppButton variant="plain" @click="load">重试播放</AppButton></p>
  </section>
</template>
<style scoped>
.viewer { margin: 24px 0; }
.viewer.embedded { margin: 0; }
.embedded .screen { border: 1px solid var(--divider); border-radius: 16px; }
header { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
h2 { overflow-wrap: anywhere; }
.screen { isolation: isolate; aspect-ratio: 16/9; width: 100%; background: #111722; border-radius: 15px; overflow: hidden; }
button { color: var(--link); flex: none; }
</style>
