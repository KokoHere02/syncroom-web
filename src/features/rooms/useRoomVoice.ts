import { computed, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import type { LocalAudioTrack, RemoteTrack } from 'livekit-client'
import { message } from '../media/api'
import { RoomError, type Snapshot } from './api'
import type { useRoomCall } from './useRoomCall'

type DeviceOption = { value:string; label:string }

function deviceError(cause:unknown) {
  if (cause instanceof Error) {
    if (cause.name === 'NotAllowedError') return '麦克风权限被拒绝，可在浏览器的网站设置中允许使用。'
    if (['NotFoundError','OverconstrainedError'].includes(cause.name)) return '找不到所选麦克风，请重新选择。'
    if (cause.name === 'NotReadableError') return '麦克风被占用，请检查其他应用或选择其他设备。'
  }
  return '无法启用所选设备，请检查系统设置后重试。'
}

function options(items:MediaDeviceInfo[], fallback:string) {
  const seen = new Set<string>()
  const result:DeviceOption[] = [{ value:'default', label:'系统默认 · '+fallback }]
  for (const item of items) {
    if (item.deviceId === 'default') continue
    if (!item.deviceId || seen.has(item.deviceId)) continue
    seen.add(item.deviceId)
    const index = result.length
    result.push({
      value:item.deviceId,
      label:(index === 0 ? '系统默认 · ' : '') + (item.label || fallback+' '+(index+1)),
    })
  }
  return result
}

export function useRoomVoice(
  _id:string,
  snapshot:Ref<Snapshot | undefined>,
  actor:()=>string | undefined,
  call:ReturnType<typeof useRoomCall>,
) {
  const {phase, notice, takeover, preparing, blockedAudio, supportsOutput} = call
  const microphoneOn = ref(false)
  const capturing = ref(false)
  const switching = ref(false)
  const permissionDelayed = ref(false)
  const input = ref('default')
  const output = ref('default')
  const inputs = ref<DeviceOption[]>([])
  const outputs = ref<DeviceOption[]>([])
  const member = computed(() => snapshot.value?.voice?.members[actor() ?? ''])
  const canSpeak = computed(() => phase.value === 'joined' && !!member.value?.allowed
    && !!snapshot.value?.voice?.permission_synced && call.allowsSource('microphone'))

  let sdk:typeof import('livekit-client') | undefined
  let mic:LocalAudioTrack | undefined
  let actualInput = ''
  let capture = 0
  let permissionTimer:ReturnType<typeof setTimeout> | undefined
  let previousAllowed = false
  let disposed = false
  let unsubscribeLocal: (() => boolean) | undefined
  const audio = new Map<string,{track:RemoteTrack; element:HTMLMediaElement}>()

  function clearPermissionDelay() {
    clearTimeout(permissionTimer)
    permissionDelayed.value = false
  }

  function detach(sid:string) {
    const entry = audio.get(sid)
    if (!entry) return
    entry.track.detach(entry.element)
    entry.element.remove()
    audio.delete(sid)
  }

  function stopMic() {
    ++capture
    const track = mic
    mic = undefined
    actualInput = ''
    microphoneOn.value = false
    capturing.value = false
    if (!track) return
    const unpublished = call.getRoom()?.localParticipant.unpublishTrack(track).catch(() => undefined)
    track.stop()
    void unpublished
  }

  function syncRemoteAudio(entries:ReturnType<typeof useRoomCall>['remoteTracks']['value']) {
    const wanted = new Map(entries.filter(item => item.source === 'microphone').map(item => [item.sid,item]))
    for (const sid of [...audio.keys()]) {
      if (!wanted.has(sid)) detach(sid)
    }
    for (const [sid, item] of wanted) {
      if (audio.has(sid)) continue
      const element = item.track.attach()
      element.hidden = true
      document.body.append(element)
      audio.set(sid,{track:item.track,element})
      void element.play().catch(() => call.markAudioBlocked())
    }
  }

  async function listDevices(checkLoss = false) {
    if (!sdk) {
      try { sdk = await import('livekit-client') }
      catch { return }
    }
    try {
      const ins = await sdk.Room.getLocalDevices('audioinput',false)
      inputs.value = options(ins,'麦克风')
      if (checkLoss && actualInput && !ins.some(device => device.deviceId === actualInput)) {
        stopMic()
        input.value = inputs.value[0]?.value ?? ''
        notice.value = '麦克风已断开，请选择设备后重新开麦。'
      } else if (!mic && !inputs.value.some(device => device.value === input.value)) {
        input.value = inputs.value[0]?.value ?? ''
      }
      if (supportsOutput.value) {
        const outs = await sdk.Room.getLocalDevices('audiooutput',false)
        outputs.value = options(outs,'扬声器')
        if (!outputs.value.some(device => device.value === output.value)) {
          output.value = outputs.value[0]?.value ?? ''
          call.setAudioOutputDevice(output.value)
        }
      }
    } catch {
      // Device labels may stay unavailable until the browser grants a capture permission.
    }
  }

  function devicesChanged() {
    void listDevices(true)
  }

  async function selectDevice(kind:'audioinput'|'audiooutput', value:string) {
    const room = call.getRoom()
    if (!room || capturing.value || switching.value) return
    if (kind === 'audioinput' && !mic) {
      input.value = value
      return
    }
    const track = mic
    switching.value = true
    try {
      if (!await room.switchActiveDevice(kind,value,true)) throw new Error()
      if (kind === 'audioinput' && track !== mic) return
      if (kind === 'audioinput') {
        actualInput = mic?.mediaStreamTrack.getSettings().deviceId ?? ''
        if (value !== 'default' && actualInput !== value) throw new Error()
        input.value = value
      } else {
        output.value = value
        call.setAudioOutputDevice(value)
      }
    } catch (cause) {
      if (kind === 'audioinput') stopMic()
      notice.value = deviceError(cause)
    } finally {
      switching.value = false
    }
  }

  async function toggleMic() {
    if (mic || capturing.value) {
      stopMic()
      return
    }
    if (!canSpeak.value || !phase.value) return
    const ticket = ++capture
    capturing.value = true
    notice.value = ''
    let raw:MediaStreamTrack | undefined
    let track:LocalAudioTrack | undefined
    try {
      const constraints:MediaTrackConstraints = {echoCancellation:true,noiseSuppression:true}
      if (input.value && input.value !== 'default') constraints.deviceId = {exact:input.value}
      const stream = await navigator.mediaDevices.getUserMedia({audio:constraints})
      raw = stream.getAudioTracks()[0]
      if (!raw) throw new DOMException('没有音频输入','NotFoundError')
      if (ticket !== capture || !canSpeak.value) {
        raw.stop()
        return
      }
      sdk ??= await import('livekit-client')
      track = new sdk.LocalAudioTrack(raw,constraints,true)
      raw = undefined
      const room = call.getRoom()
      if (!room || ticket !== capture || !canSpeak.value) {
        track.stop()
        return
      }
      mic = track
      actualInput = track.mediaStreamTrack.getSettings().deviceId ?? ''
      track.once(sdk.TrackEvent.Ended,() => {
        if (mic === track) {
          stopMic()
          notice.value = '麦克风已断开，请重新选择。'
        }
      })
      await room.localParticipant.publishTrack(track,{source:sdk.Track.Source.Microphone})
      if (ticket !== capture || !canSpeak.value) {
        if (mic === track) stopMic()
        else track.stop()
        return
      }
      microphoneOn.value = true
      input.value = actualInput || input.value
      void listDevices()
    } catch (cause) {
      raw?.stop()
      track?.stop()
      if (ticket === capture) {
        stopMic()
        notice.value = cause instanceof RoomError ? message(cause) : deviceError(cause)
      }
    } finally {
      if (ticket === capture) capturing.value = false
    }
  }

  function recheck() {
    pendingPermission()
    call.reconnect()
  }

  function pendingPermission() {
    permissionDelayed.value = false
  }

  function join(replace = '') {
    call.join(replace)
  }

  function leave() {
    call.leave()
  }

  watch(call.remoteTracks, entries => syncRemoteAudio(entries), {immediate:true})
  watch(canSpeak, allowed => {if (!allowed) stopMic()}, {flush:'sync'})
  watch(() => phase.value, value => {
    if (value !== 'joined') stopMic()
    if (value === 'joined') void listDevices()
  }, {flush:'sync'})
  watch([phase,canSpeak,() => member.value?.allowed],() => {
    clearTimeout(permissionTimer)
    if (!(phase.value === 'joined' && member.value?.allowed && !canSpeak.value)) {
      permissionDelayed.value = false
      return
    }
    if (permissionDelayed.value) return
    permissionTimer = setTimeout(() => {
      if (phase.value === 'joined' && member.value?.allowed && !canSpeak.value) permissionDelayed.value = true
    },8000)
  },{flush:'post'})
  watch(() => member.value?.allowed,allowed => {
    const next = !!allowed
    if (previousAllowed && !next && phase.value !== 'idle' && phase.value !== 'joining') {
      notice.value = '发言权已收回，可继续旁听。'
    }
    previousAllowed = next
  },{flush:'sync'})

  onMounted(() => {
    navigator.mediaDevices?.addEventListener('devicechange',devicesChanged)
    unsubscribeLocal = call.onLocalUnpublished(track => {
      if (track === mic) stopMic()
    })
  })
  onUnmounted(() => {
    disposed = true
    navigator.mediaDevices?.removeEventListener('devicechange',devicesChanged)
    unsubscribeLocal?.()
    clearPermissionDelay()
    stopMic()
    for (const sid of [...audio.keys()]) detach(sid)
  })

  return {
    phase, notice, takeover, canSpeak, microphoneOn, capturing, switching, blockedAudio,
    supportsOutput, preparing, permissionDelayed, input, output, inputs, outputs, member,
    join, leave, listen:call.listen, toggleMic, selectDevice, recheck, disposed,
  }
}
