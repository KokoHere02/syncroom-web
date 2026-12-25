<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import type { RoomCamera } from './useRoomVideo'

const props = withDefaults(defineProps<{camera:RoomCamera; expanded?:boolean; canToggle?:boolean}>(), {
  expanded:false, canToggle:false,
})
const emit = defineEmits<{ toggle:[] }>()
const video = ref<HTMLVideoElement>()
const blocked = ref(false)
let attachedTrack:RoomCamera['track'] | undefined
let attachedElement:HTMLVideoElement | undefined
const cameraStatus = computed(() => props.camera.muted ? '摄像头已静音' : blocked.value ? '画面待播放' : '画面已开启')
const cameraName = computed(() => props.camera.nickname + (props.camera.local ? '（我）' : ''))
const accessibleLabel = computed(() => cameraName.value+'的摄像头，'+cameraStatus.value+'，麦克风'
  +(props.camera.microphoneOn ? '已开启' : '关闭')
  +(props.camera.speaking && !props.camera.muted ? '，正在发言' : ''))
const toggleLabel = computed(() => (props.expanded ? '缩小 ' : '放大 ') + cameraName.value + ' 的摄像头')

function attach() {
  const element = video.value
  const track = props.camera.track
  if (attachedTrack && attachedElement && (attachedTrack !== track || attachedElement !== element)) {
    attachedTrack.detach(attachedElement)
    attachedTrack = undefined
    attachedElement = undefined
  }
  if (!element) return
  if (attachedTrack !== track || attachedElement !== element) {
    track.attach(element)
    attachedTrack = track
    attachedElement = element
  }
  blocked.value = false
  void element.play().then(() => { blocked.value = false }).catch(() => { blocked.value = true })
}

onMounted(attach)
watch([() => props.camera.track,video],attach,{flush:'post'})
onUnmounted(() => {
  if (attachedTrack && attachedElement) attachedTrack.detach(attachedElement)
  attachedTrack = undefined
  attachedElement = undefined
})
</script>

<template>
  <article class="camera-tile" :class="{ speaking:camera.speaking && !camera.muted, local:camera.local, expanded }"
    :aria-label="accessibleLabel">
    <video ref="video" autoplay playsinline muted :class="{ mirrored:camera.local, hidden:camera.muted || blocked }"/>
    <button v-if="blocked && !camera.muted" type="button" class="camera-placeholder camera-play" @click="attach">
      <span>{{ Array.from(camera.nickname)[0] }}</span>
      <small>点击播放画面</small>
    </button>
    <div v-else-if="camera.muted" class="camera-placeholder" aria-hidden="true">
      <span>{{ Array.from(camera.nickname)[0] }}</span>
      <small>摄像头已静音</small>
    </div>
    <footer>
      <span>{{ cameraName }}</span>
      <span class="camera-status">
        <svg class="microphone" :class="{ on:camera.microphoneOn }" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="6" y="1.8" width="4" height="7.2" rx="2"/><path d="M3.8 7.5a4.2 4.2 0 0 0 8.4 0M8 11.7v2.5m-2.4 0h4.8"/>
        </svg>
        <i v-if="camera.speaking" aria-hidden="true"/>
      </span>
    </footer>
    <AppButton v-if="canToggle" variant="bare" class="camera-toggle" :title="toggleLabel" :aria-label="toggleLabel"
      :data-camera-toggle="camera.user_id" @click.stop="emit('toggle')"><span>{{ expanded ? '缩小' : '放大' }}</span></AppButton>
  </article>
</template>

<style scoped>
.camera-tile { position:relative; flex:0 0 clamp(150px,16vw,210px); aspect-ratio:16/9; overflow:hidden; border:1px solid var(--player-border,rgba(214,230,249,.19)); border-radius:13px; background:linear-gradient(145deg,#1b2b3d,#0a121b); box-shadow:0 10px 25px -18px #000,inset 0 1px 0 rgba(255,255,255,.1); color:#f4f7fb; }
.camera-tile.speaking { border-color:#72cbb3; box-shadow:0 0 0 2px color-mix(in srgb,#72cbb3 35%,transparent),0 12px 28px -18px #000; }
.camera-tile.expanded { position:absolute; inset:0; flex:none; width:100%; height:100%; aspect-ratio:auto; border:0; border-radius:0; background:#07101a; box-shadow:none; }
.camera-tile.expanded.speaking { border-color:transparent; box-shadow:none; }
video { display:block; width:100%; height:100%; object-fit:cover; }
.camera-tile.expanded video { object-fit:contain; }
video.mirrored { transform:scaleX(-1); }
video.hidden { visibility:hidden; }
.camera-placeholder { position:absolute; inset:0; display:grid; place-content:center; justify-items:center; gap:4px; background:radial-gradient(circle at 50% 25%,rgba(120,170,218,.22),transparent 55%),linear-gradient(145deg,#213349,#101a26); }
.camera-play { width:100%; border:0; color:inherit; font:inherit; cursor:pointer; }
.camera-play:focus-visible { outline:2px solid #b9dcff; outline-offset:-3px; }
.camera-placeholder span { display:grid; place-items:center; width:42px; height:42px; border-radius:50%; background:rgba(255,255,255,.14); font-size:18px; font-weight:700; }
.camera-placeholder small { color:rgba(238,247,255,.7); font-size:10px; }
footer { position:absolute; inset:auto 0 0; display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:28px; padding:12px 9px 5px; background:linear-gradient(transparent,rgba(4,11,18,.82)); font-size:11px; }
.camera-tile.expanded footer { min-height:40px; padding:20px 13px 9px; font-size:12px; }
footer > span:first-child { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.camera-status { display:inline-flex; flex:none; align-items:center; gap:6px; }
.microphone { width:13px; height:13px; fill:none; stroke:rgba(238,247,255,.62); stroke-width:1.35; stroke-linecap:round; stroke-linejoin:round; }
.microphone.on { stroke:#8ae4d2; }
.camera-status i { flex:none; width:7px; height:7px; border-radius:50%; background:#8ae4d2; box-shadow:0 0 0 3px rgba(138,228,210,.16); }
.camera-toggle { position:absolute; z-index:3; top:2px; right:2px; display:grid; place-items:center; width:38px; min-height:38px; padding:0; border-radius:10px; color:#f4f7fb; }
.camera-toggle > span { padding:3px 7px; border-radius:7px; background:rgba(3,12,20,.72); box-shadow:inset 0 1px 0 rgba(255,255,255,.18); font-size:11px; font-weight:600; line-height:1.25; white-space:nowrap; transition:background-color 150ms; }
.camera-toggle:is(:hover,:focus-visible) > span { background:rgba(8,26,42,.92); }
.camera-tile.expanded .camera-toggle { top:8px; right:auto; left:50%; transform:translateX(-50%); }
@media(pointer:coarse) { .camera-toggle { top:0; right:0; width:44px; min-height:44px; } .camera-tile.expanded .camera-toggle { top:4px; right:auto; left:50%; } }
@media(max-width:767px) { .camera-tile { flex-basis:132px; border-radius:11px; } }
@media(prefers-reduced-motion:no-preference) { .camera-tile { transition:border-color 160ms,box-shadow 180ms; } }
@media(prefers-reduced-motion:reduce) { .camera-toggle > span { transition:none; } }
</style>
