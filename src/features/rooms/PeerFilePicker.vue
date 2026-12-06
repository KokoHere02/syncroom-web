<script setup lang="ts">
import { onUnmounted, ref, useId } from 'vue'
import { inspectPeerFile, type PeerSelection } from './peerFile'
import { message } from '../media/api'

defineProps<{ disabled?: boolean }>()
const picked = defineModel<PeerSelection>()
const help = useId()
const progress = ref<number>()
const error = ref('')
let inspection: AbortController | undefined
onUnmounted(() => inspection?.abort())
async function selectFile(event: Event) {
  inspection?.abort()
  picked.value = undefined
  progress.value = undefined
  error.value = ''
  const file = event.target instanceof HTMLInputElement ? event.target.files?.[0] : undefined
  if (!file) return
  const job = new AbortController()
  inspection = job
  progress.value = 0
  try {
    const metadata = await inspectPeerFile(file, job.signal, p => { if (!job.signal.aborted) progress.value = p })
    job.signal.throwIfAborted()
    picked.value = { file, metadata }
  } catch (err) { if (!job.signal.aborted) error.value = message(err) }
  finally { if (inspection === job) progress.value = undefined }
}
</script>
<template>
  <div class="peer-file">
    <label>本地 MP4 文件<input type="file" accept="video/mp4,.mp4" :disabled="disabled" :aria-describedby="help" @change="selectFile" /></label>
    <p :id="help">视频从你的设备直接发送给好友。观众越多，占用的上传带宽和流量越多，可能出现卡顿。请保持房间页面打开。</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="progress !== undefined" role="status">正在核对本地文件 {{ progress }}%</p>
    <p v-else-if="picked">每位好友完整观看约需上传 {{ (picked.metadata.size_bytes / 1e6).toFixed(1) }} MB，平均上行约 {{ (picked.metadata.size_bytes * 0.008 / picked.metadata.duration_ms).toFixed(1) }} Mbps。</p>
  </div>
</template>
<style scoped>
.peer-file { min-width:0; }
.peer-file input { max-width:100%; }
.peer-file p { color:var(--text-muted); font-size:13px; margin:6px 0; }
</style>
