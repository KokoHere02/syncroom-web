import { computed, onUnmounted, ref, watch, type Ref } from 'vue'
import type { LocalAudioTrack, RemoteTrack, Room } from 'livekit-client'
import { record, message } from '../media/api'
import { request, RoomError, type Snapshot } from './api'

type DeviceOption = { value:string; label:string }
function deviceError(cause:unknown) {
  if (cause instanceof Error) {
    if (cause.name === 'NotAllowedError') return '麦克风权限被拒绝，可在浏览器的网站设置中允许使用。'
    if (['NotFoundError','OverconstrainedError'].includes(cause.name)) return '找不到所选麦克风，请重新选择。'
    if (cause.name === 'NotReadableError') return '麦克风被占用，请检查其他应用或选择其他设备。'
  }
  return '无法启用所选设备，请检查系统设置后重试。'
}

export function useRoomVoice(id:string, snapshot:Ref<Snapshot | undefined>, actor:()=>string | undefined) {
  const phase = ref<'idle'|'joining'|'joined'|'reconnecting'>('idle')
  const notice = ref('')
  const microphoneOn = ref(false)
  const capturing = ref(false)
  const switching = ref(false)
  const blockedAudio = ref(false)
  const rtcAllowed = ref(false)
  const supportsOutput = ref(false)
  const input = ref('default')
  const output = ref('default')
  const inputs = ref<DeviceOption[]>([])
  const outputs = ref<DeviceOption[]>([])
  const takeover = ref('')
  const member = computed(() => snapshot.value?.voice?.members[actor() ?? ''])
  const canSpeak = computed(() => phase.value==='joined' && !!member.value?.allowed
    && !!snapshot.value?.voice?.permission_synced && rtcAllowed.value)
  let rtc:Room | undefined
  let mic:LocalAudioTrack | undefined
  let sdk:typeof import('livekit-client') | undefined
  let generation = 0
  let capture = 0
  let operation = ''
  let session = ''
  let epoch = 0
  let disposed = false
  let actualInput = ''
  let retry:ReturnType<typeof setTimeout> | undefined
  const audio = new Map<string,{track:RemoteTrack; element:HTMLMediaElement}>()
  const path = '/rooms/'+id+'/voice/'

  function detach(sid:string) {
    const entry = audio.get(sid)
    if (entry) { entry.track.detach(entry.element); entry.element.remove(); audio.delete(sid) }
  }
  function stopMic() {
    ++capture
    const track = mic
    mic = undefined
    actualInput = ''
    microphoneOn.value = false
    capturing.value = false
    if (track) {
      track.stop()
      void rtc?.localParticipant.unpublishTrack(track).catch(() => undefined)
    }
  }
  function release() {
    ++generation
    clearTimeout(retry)
    navigator.mediaDevices?.removeEventListener('devicechange', devicesChanged)
    stopMic()
    const old = rtc
    rtc = undefined
    if (old) {old.removeAllListeners(); void old.disconnect().catch(() => undefined)}
    for (const sid of audio.keys()) detach(sid)
    rtcAllowed.value = false
    blockedAudio.value = false
  }
  async function endSession(sid:string) {
    if (!sid) return
    try { await request(path+'leave',new AbortController().signal,{voice_session_id:sid}) }
    catch { if (!disposed && phase.value==='idle') notice.value='本机已退出语音，服务端正在核对连接。' }
  }
  function leave() {
    const old = session
    operation = ''; session = ''; epoch = 0; takeover.value = ''
    release(); phase.value = 'idle'
    void endSession(old)
  }
  async function listDevices(checkLoss = false) {
    const current = rtc
    if (!sdk || !current) return
    try {
      const toOptions = (items:MediaDeviceInfo[],name:string) => [
        {value:'default',label:'系统默认'+name},
        ...items.filter(d=>d.deviceId && d.deviceId!=='default').map((d,i)=>({value:d.deviceId,label:d.label || name+' '+(i+1)})),
      ]
      const ins = await sdk.Room.getLocalDevices('audioinput',false)
      if (rtc!==current) return
      inputs.value = toOptions(ins,'麦克风')
      if (checkLoss && actualInput && !ins.some(d=>d.deviceId===actualInput)) {
        stopMic(); input.value='default'; notice.value='麦克风已断开，请选择设备后重新开麦。'
      }
      if (supportsOutput.value) {
        const outs = await sdk.Room.getLocalDevices('audiooutput',false)
        if (rtc===current) outputs.value = toOptions(outs,'扬声器')
      }
    } catch { /* Listening remains available when the browser hides device information. */ }
  }
  function devicesChanged() { void listDevices(true) }
  async function selectDevice(kind:'audioinput'|'audiooutput',value:string) {
    const current = rtc
    if (!current || capturing.value || switching.value) return
    if (kind==='audioinput' && !mic) {input.value=value;return}
    const track = mic
    switching.value=true
    try {
      if (!await current.switchActiveDevice(kind,value,true)) throw new Error()
      if (rtc!==current || kind==='audioinput' && track!==mic) return
      if (kind==='audioinput') {
        actualInput=mic?.mediaStreamTrack.getSettings().deviceId ?? ''
        if (value!=='default' && actualInput!==value) throw new Error()
        input.value=value
      } else output.value=value
    } catch(cause) { if (rtc===current) {if (kind==='audioinput') stopMic(); notice.value=deviceError(cause)} }
    finally {switching.value=false}
  }
  async function toggleMic() {
    if (mic || capturing.value) {stopMic();return}
    if (!canSpeak.value || !sdk || !rtc) return
    const current=rtc, ticket=++capture
    capturing.value=true; notice.value=''
    let track:LocalAudioTrack | undefined
    try {
      const constraints:MediaTrackConstraints={echoCancellation:true,noiseSuppression:true}
      if (input.value!=='default') constraints.deviceId={exact:input.value}
      const stream=await navigator.mediaDevices.getUserMedia({audio:constraints})
      const raw=stream.getAudioTracks()[0]
      if (!raw) throw new DOMException('没有音频输入','NotFoundError')
      // App-owned capture prevents the SDK from opening another microphone on device loss.
      track=new sdk.LocalAudioTrack(raw,constraints,true)
      if (ticket!==capture || rtc!==current || !canSpeak.value) {track.stop();return}
      mic=track
      actualInput=track.mediaStreamTrack.getSettings().deviceId ?? ''
      track.once(sdk.TrackEvent.Ended,()=>{if (mic===track) {stopMic();notice.value='麦克风已断开，请重新选择。'}})
      await current.localParticipant.publishTrack(track,{source:sdk.Track.Source.Microphone})
      if (ticket!==capture || rtc!==current || !canSpeak.value) {
        track.stop();await current.localParticipant.unpublishTrack(track);return
      }
      microphoneOn.value=true
      void listDevices()
    } catch(cause) {
      track?.stop()
      if (ticket===capture) {stopMic();notice.value=deviceError(cause)}
    } finally {if (ticket===capture) capturing.value=false}
  }
  async function listen() {
    const current=rtc
    try {await current?.startAudio();if(current===rtc && current) blockedAudio.value=!current.canPlaybackAudio}
    catch {if(current===rtc) notice.value='请再次点击收听，并检查系统播放设备。'}
  }
  async function connect(replace = '', resume = false) {
    release()
    const ticket=generation, op=operation
    phase.value=resume?'reconnecting':'joining'
    try {
      sdk=await import('livekit-client')
      if (ticket!==generation) return
      const data=await request(path+'join',new AbortController().signal,{command_id:op,replace_session:replace})
      if (!record(data) || typeof data.voice_session_id!=='string' || typeof data.voice_epoch!=='number') throw new Error('语音凭证格式有误')
      if (ticket!==generation) {if(operation!==op) void endSession(data.voice_session_id);return}
      session=data.voice_session_id;epoch=data.voice_epoch
      if (data.pending===true) {
        phase.value='reconnecting'
        retry=setTimeout(()=>{if(operation===op) void connect('',true)},1500)
        return
      }
      if (typeof data.url!=='string' || typeof data.token!=='string') throw new Error('语音凭证格式有误')
      const current=new sdk.Room()
      rtc=current
      output.value='default'
      const events=sdk.RoomEvent
      const updatePermission=() => {
        rtcAllowed.value=!!current.localParticipant.permissions?.canPublish
        if (!rtcAllowed.value) stopMic()
      }
      current.on(events.ParticipantPermissionsChanged,updatePermission)
      current.on(events.TrackSubscribed,(track,publication)=>{
        if (track.kind!=='audio' || rtc!==current || audio.has(publication.trackSid)) return
        const element=track.attach()
        element.hidden=true;document.body.append(element)
        audio.set(publication.trackSid,{track,element})
        void element.play().catch(()=>{if(rtc===current) blockedAudio.value=true})
      })
      current.on(events.TrackUnsubscribed,(_,p)=>detach(p.trackSid))
      current.on(events.AudioPlaybackStatusChanged,()=>{blockedAudio.value=!current.canPlaybackAudio})
      current.on(events.Reconnecting,()=>{stopMic();phase.value='reconnecting'})
      current.on(events.Reconnected,()=>{phase.value='joined';updatePermission()})
      current.on(events.Disconnected,()=>{
        if (rtc!==current) return
        release();phase.value='reconnecting'
        retry=setTimeout(()=>{if(operation===op) void connect('',true)},800)
      })
      current.on(events.LocalTrackUnpublished,p=>{if (mic && p.track===mic) stopMic()})
      await current.connect(data.url,data.token)
      if (ticket!==generation) {await current.disconnect();return}
      phase.value='joined';updatePermission();blockedAudio.value=!current.canPlaybackAudio
      supportsOutput.value=sdk.supportsAudioOutputSelection()
      navigator.mediaDevices?.addEventListener('devicechange', devicesChanged)
      void listDevices()
    } catch(cause) {
      if (ticket!==generation) return
      release();phase.value='idle';notice.value=cause instanceof RoomError ? message(cause) : '语音连接失败，请检查网络和媒体服务后重试。'
      if (cause instanceof RoomError && cause.code==='VOICE_IN_USE') takeover.value=snapshot.value?.voice?.self_session ?? ''
      if (cause instanceof RoomError && cause.code==='VOICE_CHANGED') {session='';operation='';epoch=0}
      if (session && resume && !(cause instanceof RoomError && cause.status<500)) {
        phase.value='reconnecting';retry=setTimeout(()=>{if(operation===op) void connect('',true)},3000)
      } else if(session) leave()
    }
  }
  function join(replace='') {
    if (phase.value!=='idle') return
    if (!window.isSecureContext || !navigator.mediaDevices) {notice.value='请通过 HTTPS 或本机地址使用房间语音。';return}
    if (!operation || replace) operation=crypto.randomUUID()
    notice.value='';takeover.value=''
    void connect(replace)
  }
  watch(canSpeak,allowed=>{if(!allowed) stopMic()},{flush:'sync'})
  watch(()=>snapshot.value,room=>{
    if (!room?.voice || room.status!=='active') {if(operation) leave();return}
    if (!session || !operation || room.voice.epoch<epoch) return
    if (room.voice.self_session && room.voice.self_session!==session) {
      leave();notice.value='语音已切换到另一终端。';return
    }
    if (room.voice.epoch>epoch && room.voice.self_session===session) {
      epoch=room.voice.epoch;notice.value='房间语音权限已更新，正在重新加入。';void connect('',true)
    }
  })
  onUnmounted(()=>{disposed=true;leave()})
  return {phase,notice,canSpeak,microphoneOn,capturing,switching,blockedAudio,supportsOutput,input,output,inputs,outputs,member,takeover,join,leave,listen,toggleMic,selectDevice}
}
