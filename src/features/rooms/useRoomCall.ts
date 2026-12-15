import { computed, onUnmounted, ref, shallowRef, watch, type Ref } from 'vue'
import type { LocalTrack, RemoteTrack, RemoteTrackPublication, Room } from 'livekit-client'
import { message, record } from '../media/api'
import { request, RoomError, type Snapshot } from './api'

export type CallPhase = 'idle' | 'joining' | 'joined' | 'reconnecting'
export type CallSource = 'microphone' | 'camera' | 'screen_share'

export interface RemoteMediaTrack {
  track:RemoteTrack
  publication:RemoteTrackPublication
  participantIdentity:string
  participantName:string
  sid:string
  source:CallSource
  trackName:string
  muted:boolean
}

type Permission = { canPublish:boolean; sources:CallSource[] }
type LocalPublishedListener = (track:LocalTrack) => void
type LocalUnpublishedListener = (track:LocalTrack) => void
type ParticipantDisconnectedListener = (identity:string) => void

const emptyPermission:Permission = { canPublish:false, sources:[] }

function sourceName(source:string):CallSource | undefined {
  if (source === 'microphone' || source === 'camera' || source === 'screen_share') return source
  return undefined
}

export function useRoomCall(id:string, snapshot:Ref<Snapshot | undefined>, actor:()=>string | undefined) {
  const phase = ref<CallPhase>('idle')
  const notice = ref('')
  const takeover = ref('')
  const preparing = ref(false)
  const blockedAudio = ref(false)
  const supportsOutput = ref(false)
  const connectionQuality = ref('unknown')
  const session = ref('')
  const epoch = ref(0)
  const interruptions = ref(0)
  const remoteTracks = shallowRef<RemoteMediaTrack[]>([])
  const activeSpeakerIdentities = shallowRef<string[]>([])
  const permission = shallowRef<Permission>(emptyPermission)
  const isReconnecting = computed(() => phase.value === 'reconnecting')
  const isJoined = computed(() => phase.value === 'joined')
  const path = '/rooms/'+id+'/voice/'

  let rtc:Room | undefined
  let sdk:typeof import('livekit-client') | undefined
  let generation = 0
  let operation = ''
  let disposed = false
  let retry:ReturnType<typeof setTimeout> | undefined
  let pendingTries = 0
  let audioOutputDevice = ''
  const localPublished = new Set<LocalPublishedListener>()
  const localUnpublished = new Set<LocalUnpublishedListener>()
  const participantDisconnected = new Set<ParticipantDisconnectedListener>()

  function clearRemoteTracks() {
    remoteTracks.value = []
    activeSpeakerIdentities.value = []
  }

  function updatePermission() {
    if (!sdk || !rtc) {
      permission.value = emptyPermission
      return
    }
    const current = rtc.localParticipant.permissions
    const sources:CallSource[] = []
    for (const item of current?.canPublishSources ?? []) {
      const decoded = sdk.Track.sourceFromProto(item)
      if (decoded === sdk.Track.Source.Microphone) sources.push('microphone')
      else if (decoded === sdk.Track.Source.Camera) sources.push('camera')
      else if (decoded === sdk.Track.Source.ScreenShare) sources.push('screen_share')
    }
    permission.value = {canPublish:!!current?.canPublish, sources}
  }

  function allowsSource(source:CallSource) {
    return permission.value.canPublish
      && (permission.value.sources.length === 0 || permission.value.sources.includes(source))
  }

  function releaseConnection() {
    const old = rtc
    rtc = undefined
    permission.value = emptyPermission
    blockedAudio.value = false
    connectionQuality.value = 'unknown'
    clearRemoteTracks()
    if (old) {
      old.removeAllListeners()
      void old.disconnect().catch(() => undefined)
    }
  }

  async function endSession(sid:string, quiet = false) {
    if (!sid) return
    try {
      await request(path+'leave', new AbortController().signal, {voice_session_id:sid})
    } catch {
      if (!quiet && !disposed && phase.value === 'idle') {
        notice.value = '本机已退出语音，服务端正在核对连接。'
      }
    }
  }

  function leave() {
    ++generation
    clearTimeout(retry)
    const old = session.value
    operation = ''
    session.value = ''
    epoch.value = 0
    takeover.value = ''
    pendingTries = 0
    preparing.value = false
    releaseConnection()
    phase.value = 'idle'
    void endSession(old)
  }

  function addRemoteTrack(track:RemoteTrack, publication:RemoteTrackPublication, participantIdentity:string, participantName:string) {
    const source = sourceName(publication.source)
    if (!source) return
    remoteTracks.value = [
      ...remoteTracks.value.filter(item => item.sid !== publication.trackSid),
      {
        track,
        publication,
        participantIdentity,
        participantName,
        sid:publication.trackSid,
        source,
        trackName:publication.trackName,
        muted:publication.isMuted,
      },
    ]
  }

  function removeRemoteTrack(sid:string) {
    remoteTracks.value = remoteTracks.value.filter(item => item.sid !== sid)
  }

  function removeParticipant(identity:string) {
    remoteTracks.value = remoteTracks.value.filter(item => item.participantIdentity !== identity)
    activeSpeakerIdentities.value = activeSpeakerIdentities.value.filter(id => id !== identity)
    for (const listener of participantDisconnected) listener(identity)
  }

  function updateMuted(sid:string, muted:boolean) {
    remoteTracks.value = remoteTracks.value.map(item => item.sid === sid ? {...item, muted} : item)
  }

  async function listen() {
    const current = rtc
    try {
      await current?.startAudio()
      if (current === rtc && current) blockedAudio.value = !current.canPlaybackAudio
    } catch {
      if (current === rtc && current) notice.value = '请再次点击收听，并检查系统播放设备。'
    }
  }

  async function connect(replace = '', resume = false) {
    const ticket = ++generation
    clearTimeout(retry)
    releaseConnection()
    const op = operation
    if (!resume) pendingTries = 0
    phase.value = resume ? 'reconnecting' : 'joining'
    try {
      sdk = await import('livekit-client')
      if (ticket !== generation) return
      const data = await request(path+'join', new AbortController().signal, {command_id:op, replace_session:replace})
      if (!record(data) || typeof data.voice_session_id !== 'string' || typeof data.voice_epoch !== 'number') {
        throw new Error('语音凭证格式有误')
      }
      if (ticket !== generation) {
        if (operation !== op) void endSession(data.voice_session_id)
        return
      }
      session.value = data.voice_session_id
      epoch.value = data.voice_epoch
      if (data.pending === true) {
        preparing.value = true
        pendingTries++
        if (pendingTries >= 12) {
          const pendingSession = data.voice_session_id
          operation = ''
          session.value = ''
          epoch.value = 0
          releaseConnection()
          preparing.value = false
          phase.value = 'idle'
          notice.value = '语音服务尚未准备完成，请稍后重试。'
          void endSession(pendingSession, true)
          return
        }
        phase.value = 'reconnecting'
        retry = setTimeout(() => {if (operation === op) void connect('', true)}, 1500)
        return
      }
      pendingTries = 0
      preparing.value = false
      if (typeof data.url !== 'string' || typeof data.token !== 'string') throw new Error('语音凭证格式有误')
      const output = audioOutputDevice && sdk.supportsAudioOutputSelection()
        ? { audioOutput:{ deviceId:audioOutputDevice } }
        : undefined
      const current = new sdk.Room(output)
      rtc = current
      const events = sdk.RoomEvent
      current.on(events.ParticipantPermissionsChanged, updatePermission)
      current.on(events.TrackSubscribed, (track, publication, participant) => {
        if (rtc === current && track instanceof sdk!.RemoteTrack) {
          addRemoteTrack(track, publication, participant.identity, participant.name ?? '')
        }
      })
      current.on(events.TrackUnsubscribed, (_, publication) => {
        if (rtc === current) removeRemoteTrack(publication.trackSid)
      })
      current.on(events.TrackMuted, publication => {
        if (rtc === current) updateMuted(publication.trackSid, true)
      })
      current.on(events.TrackUnmuted, publication => {
        if (rtc === current) updateMuted(publication.trackSid, false)
      })
      current.on(events.ParticipantDisconnected, participant => {
        if (rtc === current) removeParticipant(participant.identity)
      })
      current.on(events.ActiveSpeakersChanged, speakers => {
        if (rtc === current) activeSpeakerIdentities.value = speakers.map(speaker => speaker.identity)
      })
      current.on(events.TrackSubscriptionFailed, () => {
        if (rtc === current) notice.value = '一路媒体画面加载失败，网络恢复后会自动重试。'
      })
      current.on(events.ConnectionQualityChanged, (quality, participant) => {
        if (rtc === current && participant.identity === session.value) connectionQuality.value = quality
      })
      current.on(events.AudioPlaybackStatusChanged, () => {
        if (rtc === current) blockedAudio.value = !current.canPlaybackAudio
      })
      current.on(events.LocalTrackUnpublished, publication => {
        if (rtc !== current || !publication.track) return
        for (const listener of localUnpublished) listener(publication.track)
      })
      current.on(events.LocalTrackPublished, publication => {
        if (rtc !== current || !publication.track) return
        for (const listener of localPublished) listener(publication.track)
      })
      current.on(events.Reconnecting, () => {
        if (rtc === current) {
          interruptions.value++
          phase.value = 'reconnecting'
          notice.value = '媒体连接中断，正在恢复；本地音视频采集已停止。'
        }
      })
      current.on(events.Reconnected, () => {
        if (rtc !== current) return
        phase.value = 'joined'
        updatePermission()
        blockedAudio.value = !current.canPlaybackAudio
        notice.value = ''
      })
      current.on(events.Disconnected, () => {
        if (rtc !== current) return
        interruptions.value++
        releaseConnection()
        phase.value = 'reconnecting'
        retry = setTimeout(() => {if (operation === op) void connect('', true)}, 800)
      })
      await current.connect(data.url, data.token)
      if (ticket !== generation) {
        await current.disconnect()
        return
      }
      phase.value = 'joined'
      updatePermission()
      blockedAudio.value = !current.canPlaybackAudio
      supportsOutput.value = sdk.supportsAudioOutputSelection()
    } catch (cause) {
      if (ticket !== generation) return
      releaseConnection()
      phase.value = 'idle'
      notice.value = cause instanceof RoomError ? message(cause) : '语音连接失败，请检查网络和媒体服务后重试。'
      if (cause instanceof RoomError && cause.code === 'VOICE_IN_USE') {
        takeover.value = snapshot.value?.voice?.self_session ?? ''
        notice.value = '语音正在另一台设备使用；切换后本机接手，旧设备会退出并保持关麦。'
      }
      if (cause instanceof RoomError && cause.code === 'VOICE_CHANGED') {
        session.value = ''
        operation = ''
        epoch.value = 0
      }
      if (session.value && resume && !(cause instanceof RoomError && cause.status < 500)) {
        if (pendingTries++ >= 8) {
          leave()
          notice.value = '语音重连多次失败，请检查网络后重新加入。'
          return
        }
        phase.value = 'reconnecting'
        retry = setTimeout(() => {if (operation === op) void connect('', true)}, 3000)
      } else if (session.value) {
        leave()
      }
    }
  }

  function join(replace = '') {
    if (phase.value !== 'idle') return
    if (!window.isSecureContext || !navigator.mediaDevices) {
      notice.value = '请通过 HTTPS 或本机地址使用房间媒体。'
      return
    }
    if (!operation || replace) operation = crypto.randomUUID()
    pendingTries = 0
    preparing.value = false
    notice.value = ''
    takeover.value = ''
    void connect(replace)
  }

  async function ensureJoined() {
    if (phase.value === 'joined' && rtc) return rtc
    if (phase.value === 'idle') join()
    const deadline = Date.now() + 18000
    while (Date.now() < deadline) {
      if (phase.value === 'joined' && rtc) return rtc
      if (phase.value === 'idle' && !preparing.value) throw new Error(notice.value || '媒体连接失败，请重试。')
      await new Promise(resolve => setTimeout(resolve, 80))
    }
    throw new Error('媒体连接准备较慢，请稍后重试。')
  }

  async function waitForSource(source:CallSource, timeout = 10000) {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      if (allowsSource(source)) return
      if (phase.value === 'idle') throw new Error(notice.value || '媒体连接已断开。')
      await new Promise(resolve => setTimeout(resolve, 80))
    }
    throw new Error('媒体权限尚未生效，请稍后重试。')
  }

  function reconnect() {
    if (phase.value === 'joined' || phase.value === 'reconnecting') {
      pendingTries = 0
      notice.value = '正在重新核对媒体权限。'
      void connect('', true)
      return
    }
    join()
  }

  function onLocalUnpublished(listener:LocalUnpublishedListener) {
    localUnpublished.add(listener)
    return () => localUnpublished.delete(listener)
  }

  function onLocalPublished(listener:LocalPublishedListener) {
    localPublished.add(listener)
    return () => localPublished.delete(listener)
  }

  function onParticipantDisconnected(listener:ParticipantDisconnectedListener) {
    participantDisconnected.add(listener)
    return () => participantDisconnected.delete(listener)
  }

  function getRoom() {
    return rtc
  }

  function markAudioBlocked() {
    blockedAudio.value = true
  }

  function setAudioOutputDevice(deviceID:string) {
    audioOutputDevice = deviceID && deviceID !== 'default' ? deviceID : ''
  }

  watch(() => snapshot.value, room => {
    if (!room?.voice || room.status !== 'active') {
      if (operation) leave()
      return
    }
    if (!session.value || !operation || room.voice.epoch < epoch.value) return
    if (room.voice.self_session && room.voice.self_session !== session.value) {
      leave()
      notice.value = '媒体连接已切换到另一终端。'
      return
    }
    if (room.voice.epoch > epoch.value && room.voice.self_session === session.value) {
      epoch.value = room.voice.epoch
      notice.value = '房间媒体权限已更新，正在重新加入。'
      void connect('', true)
    }
  })

  onUnmounted(() => {
    disposed = true
    clearTimeout(retry)
    leave()
    localPublished.clear()
    localUnpublished.clear()
    participantDisconnected.clear()
  })

  return {
    phase, notice, takeover, preparing, blockedAudio, supportsOutput, session, epoch, interruptions,
    remoteTracks, activeSpeakerIdentities, permission, connectionQuality, isJoined, isReconnecting,
    actor, join, leave, listen, ensureJoined, waitForSource, allowsSource, reconnect,
    onLocalPublished, onLocalUnpublished, onParticipantDisconnected, getRoom, markAudioBlocked,
    setAudioOutputDevice,
  }
}
