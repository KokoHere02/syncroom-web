import { computed } from 'vue'
import type { Snapshot } from './api'
import type { useRoomScreen } from './useRoomScreen'
import type { useRoomVideo } from './useRoomVideo'
import type { useRoomVoice } from './useRoomVoice'

export interface RoomCallStatusInput {
  voice:ReturnType<typeof useRoomVoice>
  video:ReturnType<typeof useRoomVideo>
  screen:ReturnType<typeof useRoomScreen>
  room:Snapshot
  live:boolean
}

export function useRoomCallStatus(props:RoomCallStatusInput) {
  const { phase, preparing, microphoneOn, notice:voiceNotice } = props.voice
  const {
    state:videoState, notice:videoNotice, cameraOn, switching:videoSwitching,
  } = props.video
  const {
    state:screenState, notice:screenNotice, supported:screenSupported,
    lease:screenLease, share, remoteInterrupted, stopRemoteBusy:screenStopRemoteBusy,
  } = props.screen
  const secure = window.isSecureContext && !!navigator.mediaDevices
  const joined = computed(() => phase.value === 'joined')
  const blockReason = computed(() => {
    if (!secure) return '请通过 HTTPS 或本机地址使用通话媒体。'
    if (!props.live) return '等待房间重新连接。'
    if (!props.room.voice?.enabled) return '房间媒体尚未启用。'
    if (props.room.voice.closing) return '上一轮媒体连接正在关闭，请稍候。'
    if (!props.room.voice.can_join) return '当前房间暂不可加入通话。'
    return ''
  })
  const statusText = computed(() => {
    if (screenState.value === 'requesting') return '正在选择屏幕'
    if (videoState.value === 'requesting') return '正在打开摄像头'
    if (preparing.value) return '正在准备通话'
    if (phase.value === 'joining') return '正在加入通话'
    if (phase.value === 'reconnecting') return '通话重连中'
    if (phase.value === 'idle') return '尚未加入通话'
    if (screenState.value === 'starting') return props.screen.permissionReady.value ? '正在发布共享' : '共享权限同步中'
    if (screenState.value === 'live') return '屏幕共享中'
    if (screenState.value === 'stopping') return '正在停止共享'
    if (videoSwitching.value) return '正在切换摄像头'
    if (screenStopRemoteBusy.value) return '正在结束共享'
    if (screenLease.value && screenLease.value.state === 'suspended' || remoteInterrupted.value) return '共享连接中断'
    if (screenLease.value && !share.value) return '正在确认共享状态'
    if (videoState.value === 'starting') return props.video.permissionReady.value ? '正在发布摄像头' : '摄像头权限同步中'
    if (cameraOn.value) return microphoneOn.value ? '摄像头与麦克风已开' : '摄像头已开'
    if (microphoneOn.value) return '麦克风已开'
    return '已加入 · 旁听中'
  })
  const notices = computed(() => [...new Set([screenNotice.value,videoNotice.value,voiceNotice.value].filter(Boolean))])
  const screenUnsupported = computed(() => !screenSupported && !!props.room.voice?.enabled)
  const closing = computed(() => !!props.room.voice?.closing)

  return { joined, blockReason, statusText, notices, screenUnsupported, closing }
}
