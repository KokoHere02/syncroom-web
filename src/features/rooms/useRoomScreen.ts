import { computed, onMounted, onUnmounted, ref, shallowRef, watch, type Ref } from 'vue'
import {
  createLocalScreenTracks,
  LocalVideoTrack,
  RemoteVideoTrack,
  Track,
  TrackEvent,
} from 'livekit-client'
import { message } from '../media/api'
import type {
  Ack,
  ScreenShareChangedEvent,
  ScreenShareCommand,
  Snapshot,
  VoiceScreenShare,
} from './api'
import type { useRoomCall } from './useRoomCall'

export type ScreenState = 'idle' | 'requesting' | 'starting' | 'live' | 'stopping' | 'error'
export interface RoomScreen {
  share?:VoiceScreenShare
  track?:LocalVideoTrack | RemoteVideoTrack
  sharerName:string
  local:boolean
}

function screenState(share:VoiceScreenShare | undefined) {
  return !!share && (share.state === 'starting' || share.state === 'live'
    || share.state === 'suspended' || share.state === 'stopping')
}

function screenError(cause:unknown) {
  if (cause instanceof Error && cause.name === 'NotAllowedError') return '已取消屏幕选择。'
  if (cause instanceof Error && cause.name === 'NotSupportedError') return '当前浏览器不支持屏幕共享。'
  return message(cause)
}

export function useRoomScreen(
  snapshot:Ref<Snapshot | undefined>,
  actor:()=>string | undefined,
  call:ReturnType<typeof useRoomCall>,
  send:(command:ScreenShareCommand, allowed?:()=>boolean)=>Promise<Ack>,
) {
  const state = ref<ScreenState>('idle')
  const notice = ref('')
  const localShareID = ref('')
  const localShareRevision = ref(0)
  const localStoppedShareID = ref('')
  const localStoppedShareRevision = ref(0)
  const stopFailed = ref(false)
  const stopRemoteBusy = ref(false)
  const pendingStart = ref(0)
  const remoteInterruptedShareID = ref('')
  const remoteInterruptedRevision = ref(-1)
  const localTrack = shallowRef<LocalVideoTrack>()
  const latestEvent = shallowRef<{share:VoiceScreenShare;seq:number}>()
  let capture = 0
  let localStartSeq = 0
  let commandQueue: Promise<void> = Promise.resolve()
  let cancelStartStep: (() => void) | undefined
  let unsubscribePublished: (() => boolean) | undefined
  let unsubscribeLocal: (() => boolean) | undefined
  let unsubscribeParticipant: (() => boolean) | undefined
  const supported = window.isSecureContext && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
  const screenAllowed = computed(() => {
    const room = snapshot.value
    if (!room?.voice) return false
    if (room.voice.can_publish_screen !== undefined) return room.voice.can_publish_screen
    return room.self.role === 'owner' || !!room.self.grants.publish_screen
  })
  function memberName(userID:string) {
    return snapshot.value?.members.find(member => member.user_id === userID)?.nickname ?? '成员'
  }
  const lease = computed(() => {
    const room = snapshot.value
    const event = latestEvent.value
    const current = room && event && event.seq > room.last_seq
      ? event.share
      : room?.voice?.screen_share
    return screenState(current) ? current : undefined
  })
  const share = computed(() => {
    const current = lease.value
    if (!current || current.state === 'stopping') return undefined
    if (current?.share_id === localStoppedShareID.value && current.state !== 'ended') return undefined
    return current
  })
  const expectedShareRevision = computed(() => Math.max(
    snapshot.value?.voice?.screen_share?.revision ?? 0,
    latestEvent.value?.share.revision ?? 0,
  ))
  const active = computed(() => !!lease.value)
  const joined = computed(() => call.phase.value === 'joined')
  const reconnecting = computed(() => call.phase.value === 'reconnecting')
  const permissionReady = computed(() => call.allowsSource('screen_share'))
  const sharerName = computed(() => {
    const userID = share.value?.sharer_id ?? lease.value?.sharer_id
    return userID ? memberName(userID) : ''
  })
  const sharing = computed(() => !!share.value)
  const isSelf = computed(() => !!share.value && share.value.sharer_id === actor())
  const remoteInterrupted = computed(() => {
    const current = share.value
    return !!current && current.sharer_id !== actor()
      && current.share_id === remoteInterruptedShareID.value && current.state !== 'ended'
  })
  const remoteScreen = computed(() => {
    const current = share.value
    if (!current || current.sharer_id === actor()) return undefined
    const tracks = call.remoteTracks.value.filter(item => item.source === 'screen_share')
    return (current.track_sid ? tracks.find(item => item.sid === current.track_sid) : undefined)
      ?? tracks.find(item => item.trackName === current.share_id)
  })
  const track = computed<LocalVideoTrack | RemoteVideoTrack | undefined>(() => {
    const current = share.value
    if (!current) return undefined
    if (current.sharer_id === actor() && localShareID.value === current.share_id && localTrack.value) {
      return localTrack.value
    }
    return remoteScreen.value?.track instanceof RemoteVideoTrack ? remoteScreen.value.track : undefined
  })
  const muted = computed(() => {
    if (!share.value) return false
    if (share.value.sharer_id === actor() && localShareID.value === share.value.share_id) return false
    return remoteScreen.value?.muted ?? share.value.state === 'suspended'
  })
  const canStart = computed(() => supported && screenAllowed.value && !lease.value && !pendingStart.value
    && state.value !== 'requesting' && state.value !== 'starting'
    && state.value !== 'stopping' && state.value !== 'live')
  const canStopLease = computed(() => !!lease.value && lease.value.sharer_id === actor()
    && (stopFailed.value || (!localStoppedShareID.value
      && (state.value === 'error' || state.value === 'idle' && !localTrack.value))))
  const blockReason = computed(() => {
    if (!supported) return '当前浏览器不能共享屏幕。'
    if (!snapshot.value?.voice?.enabled) return '房间媒体尚未启用。'
    if (!screenAllowed.value) return '需要房主授予屏幕共享权限。'
    if (remoteInterrupted.value) return '共享连接中断，正在确认状态。'
    if (lease.value && !share.value) {
      if (lease.value.state === 'stopping') return '上一路屏幕共享正在结束，请稍候。'
      if (lease.value.share_id === localStoppedShareID.value) return '正在确认屏幕共享已停止。'
      return '当前共享状态正在确认，请稍候。'
    }
    if (share.value && share.value.sharer_id !== actor()) return sharerName.value+'正在共享。'
    return ''
  })

  function endNotice(current:VoiceScreenShare, local:boolean) {
    switch (current.end_reason) {
      case 'revoked': return '房主已收回屏幕共享权限。'
      case 'host_stopped': return '房主结束了本次屏幕共享。'
      case 'left': return memberName(current.sharer_id)+'已离开通话，屏幕共享结束。'
      case 'removed': return memberName(current.sharer_id)+'已被移出，屏幕共享结束。'
      case 'room_closed': return '房间已结束，屏幕共享已停止。'
      case 'disconnected': return memberName(current.sharer_id)+'的共享连接已中断。'
      case 'owner_changed': return '房主已变更，屏幕共享已结束。'
      case 'voice_changed': return '语音会话已重置，屏幕共享已结束。'
      case 'replaced': return '通话已切换到另一台设备，屏幕共享已结束。'
      case 'start_failed': return '共享启动超时，已停止本次画面。'
      case 'self_stopped': return local ? '屏幕共享已停止。' : memberName(current.sharer_id)+'已停止屏幕共享。'
      default: return local ? '屏幕共享已停止。' : '当前屏幕共享已结束。'
    }
  }

  function shareConfirmedEnded(shareID:string, revision:number) {
    const event = latestEvent.value?.share
    if (event) {
      if (event.share_id === shareID) {
        if (event.state === 'ended') return true
      } else if (event.revision > revision) {
        return true
      }
    }
    const current = snapshot.value?.voice?.screen_share
    if (!current) return false
    if (current.share_id === shareID) return current.state === 'ended'
    return current.revision > revision
  }

  function acceptEvent(event:ScreenShareChangedEvent) {
    if (latestEvent.value && event.seq <= latestEvent.value.seq) return
    if (localShareID.value && event.payload.share_id !== localShareID.value
      && event.payload.revision <= localShareRevision.value) return
    latestEvent.value = {share:event.payload,seq:event.seq}
    if (event.payload.share_id === localShareID.value) {
      localShareRevision.value = Math.max(localShareRevision.value,event.payload.revision)
    }
    if ((event.payload.state === 'stopping' || event.payload.state === 'ended')
      && event.payload.sharer_id === actor() && pendingStart.value && !localShareID.value && localTrack.value) {
      releaseLocalTrack()
    } else if (event.payload.state === 'stopping' && event.payload.sharer_id === actor() && localTrack.value) {
      releaseLocalTrack()
    }
    if (event.payload.state !== 'ended') return
    const local = event.payload.sharer_id === actor()
    if (localShareID.value === event.payload.share_id) releaseLocalTrack()
    notice.value = endNotice(event.payload,local)
  }

  function releaseLocalTrack() {
    if (state.value !== 'stopping') {
      ++capture
      cancelStartStep?.()
      cancelStartStep = undefined
      if (localShareID.value) {
        localStoppedShareID.value = localShareID.value
        localStoppedShareRevision.value = localShareRevision.value
      }
      localShareID.value = ''
      localShareRevision.value = 0
      localStartSeq = 0
      state.value = pendingStart.value ? 'stopping' : 'idle'
    }
    const current = localTrack.value
    localTrack.value = undefined
    if (!current) return
    const unpublished = call.getRoom()?.localParticipant.unpublishTrack(current).catch(() => undefined)
    current.stop()
    void unpublished
  }

  function runScreenCommand(command:ScreenShareCommand, allowed?:() => boolean) {
    const execute = () => allowed && !allowed()
      ? Promise.reject(new DOMException('屏幕共享操作已取消','AbortError'))
      : send(command,allowed)
    const result = commandQueue.then(execute,execute)
    commandQueue = result.then(() => undefined,() => undefined)
    return result
  }

  function waitStartStep(task:Promise<unknown>) {
    return new Promise<boolean>((resolve,reject) => {
      let settled = false
      cancelStartStep = () => {
        if (settled) return
        settled = true
        cancelStartStep = undefined
        resolve(false)
      }
      task.then(() => {
        if (settled) return
        settled = true
        cancelStartStep = undefined
        resolve(true)
      },cause => {
        if (settled) return
        settled = true
        cancelStartStep = undefined
        reject(cause)
      })
    })
  }

  async function settleCanceledStart(ticket:number, shareID:string, revision:number, failure = '') {
    if (pendingStart.value !== ticket) {
      if (shareID) {
        try {
          await runScreenCommand({
            type:'screen_share.stop',
            share_id:shareID,
            expected_share_revision:revision,
          })
        } catch (cause) {
          notice.value = '上一次屏幕共享停止确认失败：'+message(cause)
        }
      }
      return
    }
    let stopCause: unknown
    if (shareID) {
      localStoppedShareID.value = shareID
      localStoppedShareRevision.value = revision
      try {
        await runScreenCommand({
          type:'screen_share.stop',
          share_id:shareID,
          expected_share_revision:revision,
        })
      } catch (cause) {
        stopCause = cause
      }
    }
    if (pendingStart.value !== ticket) return
    pendingStart.value = 0
    cancelStartStep = undefined
    if (stopCause) {
      if (shareConfirmedEnded(shareID,revision)) {
        localStoppedShareID.value = ''
        localStoppedShareRevision.value = 0
        stopFailed.value = false
        state.value = failure ? 'error' : 'idle'
        if (failure) notice.value = failure
        return
      }
      stopFailed.value = true
      state.value = 'error'
      notice.value = failure
        ? failure+'（停止确认失败：'+message(stopCause)+'）'
        : '停止确认失败：'+message(stopCause)
      return
    }
    stopFailed.value = false
    if (failure) {
      state.value = 'error'
      notice.value = failure
    } else {
      state.value = 'idle'
    }
  }

  async function stopLocal(reason = '') {
    if (state.value === 'stopping') return
    if (pendingStart.value) {
      releaseLocalTrack()
      if (reason) notice.value = reason
      return
    }
    const current = localTrack.value
    const fallback = lease.value?.sharer_id === actor() ? lease.value : undefined
    const shareID = localShareID.value || fallback?.share_id || localStoppedShareID.value
    const revision = localShareID.value
      ? localShareRevision.value
      : fallback?.revision ?? localStoppedShareRevision.value
    const operation = ++capture
    state.value = 'stopping'
    localTrack.value = undefined
    localShareID.value = ''
    localShareRevision.value = 0
    localStartSeq = 0
    if (shareID) {
      localStoppedShareID.value = shareID
      localStoppedShareRevision.value = revision
    }
    if (current) {
      const room = call.getRoom()
      void room?.localParticipant.unpublishTrack(current).catch(() => undefined)
      current.stop()
    }
    if (shareID) {
      try {
        await runScreenCommand({type:'screen_share.stop',share_id:shareID,expected_share_revision:revision})
        if (operation !== capture || state.value !== 'stopping') return
        stopFailed.value = false
        state.value = 'idle'
      } catch (cause) {
        if (operation !== capture || state.value !== 'stopping') return
        if (shareConfirmedEnded(shareID,revision)) {
          localStoppedShareID.value = ''
          localStoppedShareRevision.value = 0
          stopFailed.value = false
          state.value = 'idle'
          if (reason) notice.value = reason
          return
        }
        stopFailed.value = true
        state.value = 'error'
        notice.value = reason ? reason+'（停止确认失败：'+message(cause)+'）' : message(cause)
      }
    } else {
      if (operation !== capture || state.value !== 'stopping') return
      state.value = 'idle'
      stopFailed.value = false
    }
    if (reason && !stopFailed.value) notice.value = reason
  }

  async function start() {
    if (!canStart.value) {
      if (blockReason.value) notice.value = blockReason.value
      return
    }
    const ticket = ++capture
    state.value = 'requesting'
    notice.value = ''
    let track:LocalVideoTrack | undefined
    let ack:Ack | undefined
    try {
      const tracks = await createLocalScreenTracks({audio:false,video:true})
      if (ticket !== capture) {
        for (const item of tracks) item.stop()
        return
      }
      const video = tracks.find(item => item.kind === Track.Kind.Video)
      for (const item of tracks) {
        if (item !== video) item.stop()
      }
      if (!(video instanceof LocalVideoTrack)) {
        video?.stop()
        throw new Error('没有取得屏幕画面')
      }
      if (!screenAllowed.value) {
        video.stop()
        state.value = 'idle'
        notice.value = '房主已收回屏幕共享权限。'
        return
      }
      track = video
      localTrack.value = track
      state.value = 'starting'
      track.once(TrackEvent.Ended,() => {
        if (localTrack.value === track) {
          void stopLocal('屏幕共享已停止。')
        }
      })
      await call.ensureJoined()
      if (ticket !== capture || localTrack.value !== track) return
      if (!screenAllowed.value) {
        releaseLocalTrack()
        notice.value = '房主已收回屏幕共享权限。'
        return
      }
      pendingStart.value = ticket
      ack = await runScreenCommand({
        type:'screen_share.start',
        expected_share_revision:expectedShareRevision.value,
      },() => ticket === capture && localTrack.value === track)
      if (!ack.share_id || typeof ack.share_revision !== 'number' || !Number.isSafeInteger(ack.share_revision)) {
        throw new Error('共享确认不完整，请重试。')
      }
      if (ticket !== capture || localTrack.value !== track) {
        if (localTrack.value === track) localTrack.value = undefined
        track.stop()
        localShareID.value = ''
        localShareRevision.value = 0
        localStartSeq = 0
        state.value = 'stopping'
        await settleCanceledStart(ticket,ack.share_id,ack.share_revision)
        return
      }
      pendingStart.value = ticket
      localShareID.value = ack.share_id
      localShareRevision.value = ack.share_revision
      localStoppedShareID.value = ''
      localStoppedShareRevision.value = 0
      stopFailed.value = false
      localStartSeq = ack.seq
      const permitted = await waitStartStep(call.waitForSource('screen_share'))
      if (!permitted || ticket !== capture || localTrack.value !== track) {
        if (localTrack.value === track) localTrack.value = undefined
        track.stop()
        localShareID.value = ''
        localShareRevision.value = 0
        localStartSeq = 0
        state.value = 'stopping'
        await settleCanceledStart(ticket,ack.share_id,ack.share_revision)
        return
      }
      const room = call.getRoom()
      if (!room) throw new Error('媒体连接已断开。')
      const published = await waitStartStep(room.localParticipant.publishTrack(track,{
        source:Track.Source.ScreenShare,
        name:ack.share_id,
      }))
      if (!published || ticket !== capture || localTrack.value !== track) {
        if (localTrack.value === track) localTrack.value = undefined
        track.stop()
        localShareID.value = ''
        localShareRevision.value = 0
        localStartSeq = 0
        state.value = 'stopping'
        await settleCanceledStart(ticket,ack.share_id,ack.share_revision)
        return
      }
      if (pendingStart.value !== ticket) return
      state.value = 'live'
      pendingStart.value = 0
    } catch (cause) {
      const failure = screenError(cause)
      const canceled = ticket !== capture || localTrack.value !== track
      const fallbackLease = lease.value?.sharer_id === actor() ? lease.value : undefined
      const startedShareID = ack?.share_id || localShareID.value || fallbackLease?.share_id || ''
      const startedRevision = ack?.share_revision ?? (localShareID.value
        ? localShareRevision.value
        : fallbackLease?.revision ?? 0)
      if (pendingStart.value === ticket) {
        ++capture
        cancelStartStep?.()
        cancelStartStep = undefined
        track?.stop()
        if (localTrack.value === track) localTrack.value = undefined
        localShareID.value = ''
        localShareRevision.value = 0
        localStartSeq = 0
        state.value = 'stopping'
        await settleCanceledStart(ticket,startedShareID,startedRevision,canceled ? '' : failure)
        return
      }
      if (ticket !== capture) {
        track?.stop()
        return
      }
      track?.stop()
      if (localTrack.value === track) {
        localTrack.value = undefined
        localShareID.value = ''
        localShareRevision.value = 0
        localStartSeq = 0
      }
      state.value = 'error'
      notice.value = failure
    }
  }

  async function stop() {
    await stopLocal()
  }

  async function stopRemote() {
    if (stopRemoteBusy.value) return
    const current = share.value
    if (!current) return
    stopRemoteBusy.value = true
    try {
      await runScreenCommand({
        type:'screen_share.stop',
        share_id:current.share_id,
        expected_share_revision:current.revision,
      })
      notice.value = '已结束当前屏幕共享。'
    } catch (cause) {
      notice.value = message(cause)
    } finally {
      stopRemoteBusy.value = false
    }
  }

  watch(() => call.allowsSource('screen_share'), allowed => {
    if (!allowed && localTrack.value && call.phase.value === 'joined') {
      releaseLocalTrack()
      notice.value = '屏幕共享权限已收回，当前共享已停止。'
    }
  })
  watch(() => snapshot.value?.voice?.can_publish_screen, (allowed, before) => {
    if (before === true && allowed === false && localTrack.value) {
      releaseLocalTrack()
      notice.value = '房主已收回屏幕共享权限。'
    }
  })
  watch(share, (current, previous) => {
    if (current || !previous) return
    if (call.phase.value === 'reconnecting' || call.phase.value === 'idle') return
    const event = latestEvent.value?.share
    const ended = event?.share_id === previous.share_id ? event : previous
    notice.value = endNotice(ended, ended.sharer_id === actor())
  })
  watch(() => snapshot.value?.voice?.screen_share, current => {
    if (!localShareID.value) return
    if (current?.share_id === localShareID.value) {
      localShareRevision.value = Math.max(localShareRevision.value,current.revision)
    }
    if (current?.share_id === localShareID.value && current.state !== 'ended') return
    if ((snapshot.value?.last_seq ?? 0) < localStartSeq) return
    if (!current || current.share_id !== localShareID.value || current.state === 'ended') {
      releaseLocalTrack()
      notice.value = current ? endNotice(current,true) : '当前屏幕共享已结束。'
    }
  },{deep:true})
  watch([lease, () => snapshot.value?.last_seq, () => latestEvent.value?.seq], () => {
    if (localStoppedShareID.value
      && shareConfirmedEnded(localStoppedShareID.value,localStoppedShareRevision.value)) {
      localStoppedShareID.value = ''
      localStoppedShareRevision.value = 0
      stopFailed.value = false
    }
  },{flush:'sync'})
  watch([lease, () => call.remoteTracks.value, remoteInterruptedShareID], ([current, tracks]) => {
    const interrupted = remoteInterruptedShareID.value
    if (!interrupted) return
    if (!current || current.share_id !== interrupted || current.state === 'ended') {
      remoteInterruptedRevision.value = -1
      remoteInterruptedShareID.value = ''
      return
    }
    const recoveredTrack = current.track_sid
      ? tracks.some(item => item.source === 'screen_share' && item.sid === current.track_sid)
      : tracks.some(item => item.source === 'screen_share' && item.trackName === current.share_id)
    const serverRecovered = current.state === 'live'
      && current.revision > remoteInterruptedRevision.value
    if (recoveredTrack || serverRecovered) {
      remoteInterruptedRevision.value = -1
      remoteInterruptedShareID.value = ''
      notice.value = ''
    }
  },{flush:'sync'})
  watch(() => call.phase.value, (value, before) => {
    if (value === 'idle' || value === 'reconnecting' && before === 'joined') {
      if (localTrack.value) {
        releaseLocalTrack()
        notice.value = '媒体连接中断，本机屏幕共享已停止。'
      } else if (state.value === 'requesting') {
        ++capture
        state.value = 'idle'
        notice.value = '通话已退出，屏幕共享已取消。'
      }
    }
  },{flush:'sync'})
  watch(() => call.interruptions.value, () => {
    if (state.value === 'requesting') {
      ++capture
      state.value = 'idle'
      notice.value = '媒体连接中断，屏幕共享已取消。'
    }
    if (localTrack.value) {
      releaseLocalTrack()
      notice.value = '媒体连接中断，本机屏幕共享已停止。'
    }
  }, {flush:'sync'})
  onMounted(() => {
    unsubscribePublished = call.onLocalPublished(track => {
      if (track === localTrack.value) state.value = 'live'
    })
    unsubscribeLocal = call.onLocalUnpublished(track => {
      if (track !== localTrack.value) return
      releaseLocalTrack()
      if (call.phase.value !== 'joined') notice.value = '媒体连接中断，本机屏幕共享已停止。'
      else if (snapshot.value?.voice?.can_publish_screen === false) notice.value = '房主已收回屏幕共享权限。'
      else notice.value = '屏幕共享轨道已停止。'
    })
    unsubscribeParticipant = call.onParticipantDisconnected(identity => {
      const current = share.value
      if (!current || current.sharer_id === actor()) return
      if (snapshot.value?.voice?.members[current.sharer_id]?.session_id === identity) {
        remoteInterruptedRevision.value = current.revision
        remoteInterruptedShareID.value = current.share_id
      }
    })
  })
  onUnmounted(() => {
    unsubscribePublished?.()
    unsubscribeLocal?.()
    unsubscribeParticipant?.()
    releaseLocalTrack()
  })

  return {
    state, notice, supported, screenAllowed, permissionReady, joined, reconnecting, lease, share, active, sharing, stopFailed,
    stopRemoteBusy, remoteInterrupted, canStopLease, sharerName, isSelf, track, muted, expectedShareRevision, canStart, blockReason, input: computed(() => ''),
    start, stop, stopRemote, releaseLocalTrack, acceptEvent,
  }
}
