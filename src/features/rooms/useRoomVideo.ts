import { computed, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import { RemoteVideoTrack, type LocalVideoTrack, type VideoCaptureOptions } from 'livekit-client'
import type { Snapshot } from './api'
import type { useRoomCall } from './useRoomCall'

export type CameraState = 'off' | 'requesting' | 'starting' | 'live' | 'stopping' | 'error'
export interface RoomCamera {
  user_id:string
  nickname:string
  track:LocalVideoTrack | RemoteVideoTrack
  muted:boolean
  microphoneOn:boolean
  speaking:boolean
  local:boolean
}
type DeviceOption = { value:string; label:string }

function cameraError(cause:unknown) {
  if (cause instanceof Error) {
    if (cause.name === 'NotAllowedError') return '摄像头权限被拒绝，可在浏览器的网站设置中允许使用。'
    if (['NotFoundError','OverconstrainedError'].includes(cause.name)) return '找不到所选摄像头，请重新选择。'
    if (cause.name === 'NotReadableError') return '摄像头被其他应用占用，请关闭占用后重试。'
  }
  return '无法启用摄像头，请检查设备和系统权限后重试。'
}

function deviceOptions(items:MediaDeviceInfo[]) {
  const seen = new Set<string>()
  const result:DeviceOption[] = [{ value:'default', label:'系统默认 · 摄像头' }]
  for (const item of items) {
    if (!item.deviceId || item.deviceId === 'default' || seen.has(item.deviceId)) continue
    seen.add(item.deviceId)
    const index = result.length
    result.push({
      value:item.deviceId,
      label:(index === 0 ? '系统默认 · ' : '') + (item.label || '摄像头 '+(index+1)),
    })
  }
  return result
}

function cameraConstraints(deviceId = ''):MediaTrackConstraints {
  const constraints:MediaTrackConstraints = {
    width:{ideal:640},
    height:{ideal:360},
    frameRate:{ideal:24,max:24},
  }
  if (deviceId && deviceId !== 'default') constraints.deviceId = {exact:deviceId}
  return constraints
}

function cameraCapture(deviceId:string):VideoCaptureOptions {
  return {
    ...(deviceId && deviceId !== 'default' ? {deviceId:{exact:deviceId}} : {}),
    resolution:{width:640,height:360,frameRate:24},
    frameRate:24,
  }
}

export function useRoomVideo(
  snapshot:Ref<Snapshot | undefined>,
  actor:()=>string | undefined,
  call:ReturnType<typeof useRoomCall>,
) {
  const state = ref<CameraState>('off')
  const notice = ref('')
  const input = ref('')
  const inputs = ref<DeviceOption[]>([])
  let camera:LocalVideoTrack | undefined
  let sdk:typeof import('livekit-client') | undefined
  let capture = 0
  let switchTicket = 0
  const switching = ref(false)
  let unsubscribePublished: (() => boolean) | undefined
  let unsubscribeLocal: (() => boolean) | undefined
  const cameraOn = computed(() => state.value === 'live')
  const cameraAllowed = computed(() => {
    const room = snapshot.value
    if (!room?.voice) return false
    if (room.voice.can_publish_video !== undefined) return room.voice.can_publish_video
    return room.self.role === 'owner' || !!room.self.grants.publish_video
  })
  const permissionReady = computed(() => call.allowsSource('camera'))
  const supported = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia
  const inputLabel = computed(() => inputs.value.find(device => device.value === input.value)?.label || '系统默认摄像头')
  const blockReason = computed(() => {
    if (!supported) return '当前浏览器或地址不支持摄像头。'
    if (!snapshot.value?.voice?.enabled) return '房间媒体尚未启用。'
    if (!cameraAllowed.value) return '需要房主授予摄像头权限。'
    return ''
  })

  function stopCamera(message = '') {
    ++capture
    const track = camera
    camera = undefined
    state.value = 'off'
    if (track) {
      const unpublished = call.getRoom()?.localParticipant.unpublishTrack(track).catch(() => undefined)
      track.stop()
      void unpublished
    }
    if (message) notice.value = message
  }

  async function listDevices(checkLoss = false) {
    if (!sdk) {
      try { sdk = await import('livekit-client') }
      catch { return }
    }
    try {
      const rawDevices = await sdk.Room.getLocalDevices('videoinput',false)
      const devices = deviceOptions(rawDevices)
      if (!rawDevices.length) {
        inputs.value = []
        input.value = 'default'
        if (checkLoss && camera) stopCamera('摄像头已断开，请重新连接设备后开启。')
        return
      }
      const current = camera?.mediaStreamTrack.getSettings().deviceId ?? ''
      if (checkLoss && camera && current && !devices.some(device => device.value === current)) {
        stopCamera('摄像头已断开，请重新选择设备后开启。')
        input.value = 'default'
      }
      inputs.value = devices
      if (!input.value || !devices.some(device => device.value === input.value)) {
        input.value = current && devices.some(device => device.value === current)
          ? current
          : devices[0]?.value ?? 'default'
      }
    } catch {
      // Labels may remain hidden until the browser grants camera permission.
    }
  }

  function devicesChanged() {
    void listDevices(true)
  }

  async function selectDevice(value:string) {
    if (switching.value) return
    const track = camera
    const previous = input.value
    input.value = value
    if (!track) return
    const ticket = ++switchTicket
    switching.value = true
    try {
      await track.restartTrack(cameraCapture(value))
      if (ticket !== switchTicket || camera !== track) return
      input.value = value === 'default' ? 'default' : (camera.mediaStreamTrack.getSettings().deviceId || value)
    } catch (cause) {
      if (ticket !== switchTicket) return
      if (camera === track) stopCamera(cameraError(cause))
      input.value = inputs.value.some(device => device.value === previous) ? previous : (inputs.value[0]?.value ?? 'default')
    } finally {
      if (ticket === switchTicket) switching.value = false
    }
  }

  async function startCamera() {
    if (camera || state.value === 'requesting' || state.value === 'starting' || state.value === 'live') return
    if (!cameraAllowed.value) {
      notice.value = blockReason.value
      return
    }
    const ticket = ++capture
    state.value = 'requesting'
    notice.value = ''
    let raw:MediaStreamTrack | undefined
    let track:LocalVideoTrack | undefined
    try {
      const constraints = cameraConstraints(input.value)
      const stream = await navigator.mediaDevices.getUserMedia({video:constraints,audio:false})
      raw = stream.getVideoTracks()[0]
      if (!raw) throw new DOMException('没有摄像头输入','NotFoundError')
      if (ticket !== capture) {
        raw.stop()
        return
      }
      if (!cameraAllowed.value) {
        raw.stop()
        stopCamera(blockReason.value || '摄像头权限已收回。')
        return
      }
      sdk ??= await import('livekit-client')
      track = new sdk.LocalVideoTrack(raw,constraints,true)
      raw = undefined
      if (ticket !== capture) {
        track.stop()
        return
      }
      camera = track
      state.value = 'starting'
      track.once(sdk.TrackEvent.Ended,() => {
        if (camera === track) stopCamera('摄像头已断开，请重新开启。')
      })
      const room = await call.ensureJoined()
      await call.waitForSource('camera')
      if (ticket !== capture || camera !== track) return
      await room.localParticipant.publishTrack(track,{
        source:sdk.Track.Source.Camera,
        name:'camera',
        simulcast:true,
      })
      if (ticket !== capture || camera !== track) {
        if (camera !== track) track.stop()
        return
      }
      state.value = 'live'
      input.value = track.mediaStreamTrack.getSettings().deviceId || input.value
      void listDevices()
    } catch (cause) {
      raw?.stop()
      if (track && camera !== track) track.stop()
      if (ticket === capture) {
        stopCamera()
        state.value = 'error'
        notice.value = cameraError(cause)
      }
    }
  }

  function toggleCamera() {
    if (switching.value) return
    if (camera || state.value === 'requesting' || state.value === 'starting' || state.value === 'live') {
      stopCamera()
      return
    }
    void startCamera()
  }

  function endSharePermission() {
    if (!camera && state.value === 'off') return
    stopCamera('房主已收回摄像头权限。')
  }

  const cameras = computed<RoomCamera[]>(() => {
    const room = snapshot.value
    if (!room) return []
    const result:RoomCamera[] = []
    const selfID = actor()
    for (const member of room.members) {
      const voice = room.voice?.members[member.user_id]
      const local = member.user_id === selfID
      const sessionID = local ? call.session.value : voice?.session_id ?? ''
      let track:LocalVideoTrack | RemoteVideoTrack | undefined
      let muted = false
      let identity = sessionID
      if (local && camera && state.value === 'live') {
        track = camera
      } else if (sessionID || voice?.camera_track_sid) {
        const matching = call.remoteTracks.value.filter(item => item.source === 'camera'
          && item.participantIdentity === sessionID)
        const exact = voice?.camera_track_sid
          ? call.remoteTracks.value.find(item => item.source === 'camera' && item.sid === voice.camera_track_sid)
          : undefined
        let remote = exact && !exact.muted ? exact : undefined
        if (!remote) {
          for (let index = matching.length - 1; index >= 0; index--) {
            if (!matching[index].muted) {
              remote = matching[index]
              break
            }
          }
        }
        remote ??= exact ?? matching[matching.length - 1]
        track = remote?.track instanceof RemoteVideoTrack ? remote.track : undefined
        muted = remote?.muted ?? false
        identity = remote?.participantIdentity || identity
      }
      if (!track) continue
      result.push({
        user_id:member.user_id,
        nickname:member.nickname,
        track,
        muted,
        microphoneOn:!!voice?.microphone_on,
        speaking:!!identity && call.activeSpeakerIdentities.value.includes(identity),
        local,
      })
    }
    return result
  })

  watch(() => call.allowsSource('camera'), allowed => {
    if (!allowed && camera && call.phase.value === 'joined') endSharePermission()
  })
  watch(() => snapshot.value?.voice?.can_publish_video, (allowed, before) => {
    if (before === true && allowed === false) endSharePermission()
  })
  watch(() => call.phase.value, (value, before) => {
    if (value === 'idle' || value === 'reconnecting' && before === 'joined') stopCamera()
    if (value === 'joined') {
      if (camera && !cameraAllowed.value) stopCamera('摄像头权限已收回。')
      else void listDevices()
    }
  }, {flush:'sync'})
  watch(() => call.interruptions.value, () => {
    if (camera) stopCamera('媒体连接中断，摄像头已停止；恢复后请重新开启。')
  }, {flush:'sync'})

  onMounted(() => {
    navigator.mediaDevices?.addEventListener('devicechange',devicesChanged)
    unsubscribePublished = call.onLocalPublished(track => {
      if (track === camera) state.value = 'live'
    })
    unsubscribeLocal = call.onLocalUnpublished(track => {
      if (track === camera) stopCamera('摄像头轨道已停止。')
    })
  })
  onUnmounted(() => {
    navigator.mediaDevices?.removeEventListener('devicechange',devicesChanged)
    unsubscribePublished?.()
    unsubscribeLocal?.()
    stopCamera()
  })

  return {
    state, notice, cameraOn, cameraAllowed, permissionReady, blockReason, input, inputs,
    inputLabel, cameras, supported, toggleCamera, stopCamera, selectDevice, switching,
  }
}
