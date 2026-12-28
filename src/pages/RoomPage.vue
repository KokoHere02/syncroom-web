<script setup lang="ts">
import { computed,defineAsyncComponent,nextTick,ref,watch } from 'vue'
import { useRoute } from 'vue-router'
import RoomEpisodes from '../features/operations/RoomEpisodes.vue'
import ReportButton from '../features/operations/ReportButton.vue'
import AppButton from '../components/ui/AppButton.vue'
import ConfirmDialog from '../components/ui/ConfirmDialog.vue'
import SlidingSegmented from '../components/ui/SlidingSegmented.vue'
import { useToastStore } from '../components/ui/toast'
import { useAccountStore } from '../features/auth/account'
import { roomCapabilities, type Member } from '../features/rooms/api'
import type { PeerSelection } from '../features/rooms/peerFile'
import RoomMediaPicker from '../features/rooms/RoomMediaPicker.vue'
import RoomPlaybackCatalog from '../features/rooms/RoomPlaybackCatalog.vue'
import RoomLearningCatalog from '../features/rooms/RoomLearningCatalog.vue'
import RoomDeparture from '../features/rooms/RoomDeparture.vue'
import RoomChat from '../features/rooms/RoomChat.vue'
import type { ChatAnchor } from '../features/rooms/useRoomChat'
import RoomCallBar from '../features/rooms/RoomCallBar.vue'
import RoomCallStatus from '../features/rooms/RoomCallStatus.vue'
import RoomInfoPopover from '../features/rooms/RoomInfoPopover.vue'
import RoomMediaStage from '../features/rooms/RoomMediaStage.vue'
import MemberActions from '../features/rooms/MemberActions.vue'
import PermissionHistory from '../features/rooms/PermissionHistory.vue'
import RoomInvites from '../features/rooms/RoomInvites.vue'
import { useRoomSession } from '../features/rooms/useRoomSession'
import { message } from '../features/media/api'
import '../features/rooms/rooms.css'
import NoteEditor from '../features/notes/NoteEditor.vue'
import NoteList from '../features/notes/NoteList.vue'
import type { Anchor, Note } from '../features/notes/api'
import type { Mark } from '../features/rooms/useRoomAnnotations'
const ArchivePlayer = defineAsyncComponent(() => import('../features/rooms/ArchivePlayer.vue'))
const toast = useToastStore()
const archive = ref<InstanceType<typeof ArchivePlayer>>()
const editor = ref<InstanceType<typeof NoteEditor>>()
const editForm = ref<InstanceType<typeof NoteEditor>>()
const editingNote = ref<Note>()
const editingMain = ref(false)
let switchingNote = false
async function editNote(n:Note) {
  if (switchingNote) return
  switchingNote = true
  try {
    const previous = editingMain.value ? editor.value : editForm.value
    if (editingNote.value && editingNote.value.id !== n.id && previous && !await previous.flushEdit()) {
      await previous.focusEditor()
      return
    }
    editingMain.value = editor.value?.recordId === n.id
    editingNote.value = n
    await nextTick()
    await (editingMain.value ? editor.value : editForm.value)?.focusEditor()
  } finally { switchingNote = false }
}
function finishEditing() {
  editingNote.value = undefined
  editingMain.value = false
  void nextTick(() => editor.value?.focusEditor())
}
const notesRevision = ref(0)
const noteCount = ref<number>()
const notesHost = ref<HTMLElement>()
const notesDrawerOpen = ref(false)
const notesPortalTarget = computed(() => notesDrawerOpen.value
  ? notesHost.value?.closest<HTMLElement>('.viewer') ?? undefined
  : undefined)
const chatHost = ref<HTMLElement>()
const annotationPanelOpen = ref(false)
const annotationCloseSignal = ref(0)
const chatCloseSignal = ref(0)
const route=useRoute()
const id = String(route.params.id)
const RoomAnnotationTools = defineAsyncComponent(() => import('../features/rooms/RoomAnnotationTools.vue'))
const { snapshot,connection,error,peer,send,control,clock,chat,managementSeq,shareRevision,annotations,voice,video,screen } = useRoomSession(id)
const cameras = video.cameras
const hasShare = computed(() => !!screen.share.value)
const videoMain = ref(false)
const cameraMainId = ref('')
const cameraMain = computed(() => cameras.value.some(camera => camera.user_id === cameraMainId.value))
const cameraReturnVideo = ref(false)
const screenDocked = computed(() => hasShare.value && (videoMain.value || cameraMain.value))
watch(cameraMain, exists => { if (!exists) cameraMainId.value = '' })
watch(() => screen.share.value?.share_id ?? '', (shareId, before) => {
  videoMain.value = false
  if (shareId && shareId !== before) cameraMainId.value = ''
})
const canShowPlayer = computed(() => {
  const room = snapshot.value
  return !!(room?.self.can_watch && room.playback_resource_id && (!room.peer_source || peer.url.value))
})
watch(canShowPlayer, show => { if (!show) videoMain.value = false })
function toggleScreenDock() {
  if (!hasShare.value) return
  if (screenDocked.value) {
    cameraMainId.value = ''
    videoMain.value = false
    return
  }
  if (!canShowPlayer.value) return
  videoMain.value = true
}
function toggleCameraMain(userId: string) {
  if (cameraMainId.value === userId) {
    cameraMainId.value = ''
    videoMain.value = cameraReturnVideo.value && hasShare.value && canShowPlayer.value
    return
  }
  if (!cameraMain.value) cameraReturnVideo.value = canShowPlayer.value && videoMain.value
  cameraMainId.value = userId
  videoMain.value = false
}
watch(error, reason => {
  if (reason) toast.push({ tone: 'error', title: '无法进入房间', message: reason, timeout: 8000 })
})
function reloadRoom() {
  window.location.reload()
}
async function changeEpisode(resource:string,revision:number,epoch:number){await send('room.media.change',{media_epoch:epoch,playback_resource_id:resource,asset_revision:revision})}
async function changePeer(selection: PeerSelection) {
  const epoch = snapshot.value?.media_epoch
  if (!epoch) throw new Error('请等待房间同步')
  peer.prepare(selection, epoch + 1)
  await send('room.media.change', { media_epoch: epoch, peer_source: selection.metadata })
}
function restoreFile(event: Event) {
  if (event.target instanceof HTMLInputElement) void peer.restore(event.target.files?.[0])
}
const owner = computed(() => snapshot.value?.self.role === 'owner')
const live = computed(() => connection.value === '已连接')
const modal = ref<'settings' | ''>('')
const draft = ref({name:'',description:'',capacity:10,join_policy:'invite_only'})
const version = ref(0)
const busy = ref(false)
const feedback = ref('')
const memberNotice = ref('')
const RoomPlayer = defineAsyncComponent(() => import('../features/media/RoomPlayer.vue'))
const account = useAccountStore()
const invitePanel = ref<InstanceType<typeof RoomInvites>>()
const player = ref<InstanceType<typeof RoomPlayer>>()
function readPosition() { return player.value?.readPosition() }
function capture() {
  const s=snapshot.value
  if(s?.status==='ended')return archive.value?.capture()
  const pos=readPosition(), playback=s?.playback
  if(pos===undefined || !playback || !s?.self.can_watch || !live.value)return
  return {anchor:{room_id:id,playback_resource_id:playback.playback_resource_id,media_epoch:playback.media_epoch,position_ms:Math.round(pos)},title:s.title}
}
function snapshotFrame() {
  const source = snapshot.value?.status === 'ended' ? archive.value : player.value
  if (!source) throw new Error('请等待播放器就绪')
  return source.snapshotFrame()
}
async function reference(anchor:Anchor,title:string) {
  if (editForm.value && !await editForm.value.flushEdit()) return
  editingNote.value = undefined
  editingMain.value = false
  tab.value = 'notes'
  editor.value?.reference(anchor,title)
}
function publishAnchor(n:Note) {
  const s = snapshot.value
  if (!s || s.status !== 'active' || !live.value || !s.self.capabilities.annotate) return
  const current = capture()?.anchor
  if (!current || n.anchor && n.anchor.playback_resource_id !== current.playback_resource_id) return
  return {...current,position_ms:n.anchor?.position_ms ?? current.position_ms}
}
async function publish(anchor:Anchor,text:string,command:string,mark:string) {
  const s = snapshot.value
  if (!s?.self.capabilities.annotate || s.status !== 'active' || !live.value || anchor.playback_resource_id !== s.playback_resource_id || anchor.media_epoch !== s.media_epoch) throw new Error('当前片源或批注权限已变化')
  const ack = await send('annotation.create',{annotation_id:mark,playback_resource_id:anchor.playback_resource_id,media_epoch:anchor.media_epoch,expected_revision:0,
    drawing:{kind:'text',color:'#ffffff',paths:[[0.5,0.5]],at_ms:anchor.position_ms,text}},command)
  await annotations.sync(ack.seq)
}
async function flushNote(id:string){
  for(const form of [editor.value,editForm.value]){
    if(form?.recordId===id && !await form.flushEdit())return false
  }
  return true
}
function removeDraftFrame(id:string) {
  return !!(editForm.value?.removeRecordFrame(id) || editor.value?.removeRecordFrame(id))
}
function noteChanged(id:string,item?:Note) {
  editor.value?.syncRecord(id,item)
  if (!item && editingNote.value?.id === id) finishEditing()
  notesRevision.value++
}
function markNote(m:Mark){
  const s=snapshot.value
  if(s?.playback_resource_id && s.media_epoch && m.drawing)reference({room_id:id,playback_resource_id:s.playback_resource_id,media_epoch:s.media_epoch,position_ms:m.drawing.at_ms,annotation_id:m.annotation_id},s.title)
}
function canJump(a:Anchor){const s=snapshot.value; return !!(live.value && s?.self.capabilities.seek && s.media_epoch===a.media_epoch && s.playback_resource_id===a.playback_resource_id)}
async function jumpNote(a:Anchor){try {await locate(a)} catch(e){memberNotice.value=message(e)}}
async function locate(anchor:ChatAnchor) {
  const room = snapshot.value
  if (room?.status === 'ended') { if (!archive.value) throw new Error('请等待归档加载'); return archive.value.locate(anchor) }
  if (!room?.self.can_watch || room.playback_resource_id !== anchor.playback_resource_id || room.media_epoch !== anchor.media_epoch) throw new Error('片源已变化，请查看当前讨论')
  if (!room.self.capabilities.seek) throw new Error('需要房主授予拖动进度权限')
  await control('playback.seek',{position_ms:anchor.position_ms})
}
const tab = ref('chat')
function annotationPanelChanged(open:boolean) {
  annotationPanelOpen.value = open
  if (!open) return
  chatCloseSignal.value++
  player.value?.closeQuick()
  if (tab.value === 'notes') tab.value = 'chat'
}
function annotationWillOpen() {
  chatCloseSignal.value++
  player.value?.closeQuick()
  if (tab.value === 'notes') tab.value = 'chat'
}
function annotationCloseForSidePanel() {
  annotationPanelOpen.value = false
  annotationCloseSignal.value++
}
function openRoomTab(key:string) {
  annotationCloseForSidePanel()
  tab.value = key
}
watch(tab, value => {
  if (value !== 'notes') return
  if (annotationPanelOpen.value) {
    annotationPanelOpen.value = false
  }
  annotationCloseSignal.value++
})
const pendingRequestCount = computed(() => (snapshot.value?.capability_requests ?? [])
  .filter(request => request.state === 'pending' && (owner.value || request.user_id === account.user?.id)).length)
const ownPendingCount = computed(() => (snapshot.value?.capability_requests ?? [])
  .filter(request => request.state === 'pending' && request.user_id === account.user?.id).length)
const tabs = computed(() => [
  {key:'chat',name: pendingRequestCount.value ? '讨论（'+pendingRequestCount.value+'）':'讨论'}, {key:'members',name:'成员'}, {key:'notes',name:'笔记'},
  ...(owner.value && snapshot.value?.status === 'active' ? [{key:'invites',name:'邀请'}] : []),
  ...(owner.value ? [{key:'history',name:'变更记录'}] : []),
])
const roomTabOptions = computed(() => tabs.value.map(item => ({ value: item.key, label: item.name })))
watch(tabs, items => { if (!items.some(item => item.key === tab.value)) tab.value = 'members' })
const members = computed(() => [...(snapshot.value?.members ?? [])].sort((a,b) =>
  Number(b.user_id === snapshot.value?.owner_id) - Number(a.user_id === snapshot.value?.owner_id)))

function permissionTags(member: Member) {
  const room = snapshot.value
  if (!room || member.user_id === room.owner_id) return []
  const grants = member.user_id === account.user?.id ? room.self.grants
    : owner.value ? member.grants : undefined
  return roomCapabilities.filter(({key}) => grants?.[key])
}

function presenceText(member: Member) {
  if (snapshot.value?.status === 'ended') return '已归档'
  if (!live.value) return '待刷新'
  if (member.presence === 'online') return '在线'
  if (member.presence === 'reconnecting') return '暂时断线'
  return '离线'
}

function memberMediaTags(member: Member) {
  const voice = snapshot.value?.voice?.members[member.user_id]
  if (!voice?.connected) return []
  const tags: { key: string; label: string; tone: 'live' | 'quiet' }[] = []
  if (voice.microphone_on) tags.push({ key: 'microphone', label: '麦克风已开', tone: 'live' })
  else if (voice.allowed) tags.push({ key: 'voice', label: '可发言', tone: 'quiet' })
  else tags.push({ key: 'listen', label: '语音旁听', tone: 'quiet' })
  if (voice.camera_on) tags.push({ key: 'camera', label: '摄像头已开', tone: 'live' })
  if (voice.screen_sharing) tags.push({ key: 'screen', label: '共享中', tone: 'live' })
  return tags
}

function notifyMemberChanged(text: string) {
  toast.push({ tone: text.startsWith('正在') ? 'info' : 'success', title: '成员管理', message: text, timeout: 4200 })
}

const desk = ref<HTMLElement>()
const watchWidth = ref(74)
function resize(event: PointerEvent) {
  const box = desk.value?.getBoundingClientRect()
  if (box && (event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) {
    watchWidth.value = Math.min(76, Math.max(50, (event.clientX - box.left) / box.width * 100))
  }
}
function edit() {
  const s = snapshot.value
  if (!s) return
  draft.value = {name:s.name,description:s.description,capacity:s.capacity,join_policy:s.join_policy}
  version.value = s.settings_version
  feedback.value = ''; modal.value = 'settings'
}
async function setInvitesPaused(paused: boolean) {
  const s = snapshot.value
  if (!s || !live.value) throw new Error('请等待房间重新连接')
  await send('room.settings.update', {name:s.name,description:s.description,capacity:s.capacity,
    join_policy:paused ? 'paused' : 'invite_only',expected_settings_version:s.settings_version})
}
async function confirm() {
  if (!live.value || busy.value) return
  busy.value = true
  try {
    await send('room.settings.update',{...draft.value,expected_settings_version:version.value})
    modal.value = ''; feedback.value = ''
  } catch (e) { feedback.value = message(e) }
  finally { busy.value = false }
}
</script>
<template>
  <main class="room-page">
    <RouterLink v-if="!snapshot && !error" to="/me/rooms">‹ 我的房间</RouterLink>
    <section v-if="error && !snapshot" class="room-entry-error" aria-labelledby="room-entry-title">
      <span class="entry-error-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5m0 3h.01"/></svg>
      </span>
      <p class="context">房间入口</p>
      <h1 id="room-entry-title">没能进入这个房间</h1>
      <p class="entry-error-copy">{{ error }}</p>
      <div class="entry-error-actions">
        <AppButton @click="reloadRoom">重新检查</AppButton>
        <RouterLink class="app-button" data-variant="plain" to="/me/rooms">回到我的房间</RouterLink>
        <RouterLink class="entry-error-link" to="/library">返回片库</RouterLink>
      </div>
      <p class="entry-error-hint">如果这是房主刚发来的链接，请确认登录的是正确账号，或请房主检查你的成员身份与观看授权。</p>
    </section>
    <template v-if="snapshot">
      <header class="room-head"><div><p class="context"><i :class="{ online:live }"></i>{{ snapshot.status === 'ended' ? '房间已归档' : live ? '进行中' : connection }} <span>·</span> <span class="short-id" :title="id">{{ id.slice(0,8) }}</span></p><h1>{{ snapshot.name }}</h1>
        <p v-if="snapshot.description" class="muted">{{ snapshot.description }}</p></div>
        <div v-if="snapshot.status === 'active'" class="row actions">
          <template v-if="owner"><AppButton variant="plain" class="tool" :disabled="!invitePanel?.canCopy" :title="snapshot.join_policy === 'paused' ? '已暂停加入，可在邀请页签恢复' : undefined" @click="invitePanel?.copyCurrent()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 14 4-4m-6 3-1 1a3.5 3.5 0 0 0 5 5l3-3a3.5 3.5 0 0 0 0-5m1 0 1-1a3.5 3.5 0 0 0-5-5l-3 3a3.5 3.5 0 0 0 0 5"/></svg>
            <span aria-live="polite">{{ invitePanel?.copied ? '已复制' : '复制邀请链接' }}</span></AppButton><AppButton class="tool" variant="plain" :disabled="!live" @click="edit">房间设置</AppButton></template>
          <RoomDeparture :room="snapshot" :live="live" :send="send" />
        </div>
      </header>
      <div ref="desk" class="columns" :class="{ 'annotation-open': annotationPanelOpen }" :style="{ '--watch-width': watchWidth + '%' }">
        <div class="watch-pane">
          <ArchivePlayer v-if="snapshot.status==='ended' && account.user" ref="archive" @notes-changed="notesRevision++" @open-chat="tab='chat'" :note-count="noteCount" :room="snapshot" :actor="account.user.id" @reference="reference" @notes-host="notesHost=$event" @notes-visible="notesDrawerOpen=$event" @chat-host="chatHost=$event"/>
          <template v-else>
            <RoomPlayer v-if="canShowPlayer" ref="player" :note-actor="account.user?.id" :capture-note="capture" :chat-close-signal="chatCloseSignal" @notes-changed="notesRevision++" @chat-host="chatHost=$event" @open-chat="tab='chat'" @chat-will-open="annotationCloseForSidePanel" @note-will-open="annotationCloseForSidePanel" :screening="hasShare" :screen-docked="screenDocked" :camera-main="cameraMain" :has-cameras="cameras.length > 0" :peer-url="peer.url.value || undefined" :key="snapshot.playback_resource_id + '/' + snapshot.media_epoch + (peer.url.value ?? '')" :room-id="id" :marks="annotations.shown.value ? annotations.marks.value : undefined" :sync="{room:snapshot,live,clock,control}" :video="{ title:snapshot.title,playback_resource_id:snapshot.playback_resource_id ?? '' }">
              <template #stage="{ full }"><RoomMediaStage :screen="screen" :owner="owner" :cameras="cameras" embedded :fullscreen="full" :screen-docked="screenDocked" :camera-main-id="cameraMainId" can-swap-video @toggle-screen-dock="toggleScreenDock" @toggle-camera="toggleCameraMain"/></template>
              <template #annotations="{media,host,actionsHost}"><RoomAnnotationTools v-if="account.user" :session="annotations" :note-count="noteCount" :room="snapshot" :actor="account.user.id" :media="media" :host="host" :action-host="actionsHost" :close-signal="annotationCloseSignal" :live="live" :send="send" :locate="locate" @reference="markNote" @notes-host="notesHost=$event" @notes-visible="notesDrawerOpen=$event" @panel-change="annotationPanelChanged" @panel-will-open="annotationWillOpen"/></template>
              <template #picker="{menuHost}"><RoomMediaPicker :change-peer="changePeer" :menu-host="menuHost" v-if="owner && snapshot.status === 'active' && snapshot.media_epoch" :room="snapshot" :live="live" :send="send" /></template>
              <template #call="{ full, menuHost }"><RoomCallBar v-if="account.user && snapshot.status==='active'" :voice="voice" :video="video" :screen="screen" :room="snapshot" :actor="account.user.id" :live="live" :send="send" :show-status="full" :menu-host="menuHost"/></template>
            </RoomPlayer>
            <div v-else class="room-stage-fallback" :class="{ sharing:hasShare, 'screen-docked':screenDocked, 'camera-main':cameraMain }">
              <RoomMediaStage :screen="screen" :owner="owner" :cameras="cameras" :screen-docked="screenDocked" :camera-main-id="cameraMainId" @toggle-screen-dock="toggleScreenDock" @toggle-camera="toggleCameraMain"/>
              <div v-if="snapshot.peer_source" class="unavailable peer-wait"><strong role="status">{{ peer.status.value }}</strong>
                <label v-if="owner && !peer.file.value">恢复供片 · 选择原 MP4 文件<input type="file" accept=".mp4,video/mp4" :disabled="peer.checking.value || !live" @change="restoreFile" /></label>
                <AppButton v-if="live && !peer.checking.value" variant="plain" @click="peer.retry">重试直连</AppButton>
              </div>
              <div v-else class="unavailable"><strong>当前片源不可观看</strong><p>请联系片源所有者获取观看权，观看授权后可查看画面批注。</p></div>
              <div v-if="account.user && snapshot.status==='active'" class="room-call-overlay">
                <RoomCallBar :voice="voice" :video="video" :screen="screen" :room="snapshot" :actor="account.user.id" :live="live" :send="send"/>
              </div>
            </div>
          </template>
        </div>
        <div class="watch-detail">
          <RoomPlaybackCatalog
            v-if="owner && live && snapshot.status === 'active' && snapshot.playback_selection?.provider === 'cms'"
            :room="snapshot"
            :live="live"
            :send="send"
          />
          <RoomLearningCatalog
            v-if="live && snapshot.status === 'active' && snapshot.playback_selection?.provider === 'learning'"
            :room="snapshot"
            :live="live"
            :owner="owner"
            :send="send"
          />
          <div class="watch-meta">
            <div class="film-caption">
              <small>{{ snapshot.status==='ended' ? '结束时片源' : '当前片源' }}</small>
              <h2>{{ snapshot.title || '片源不可用' }}</h2>
              <p v-if="snapshot.playback_selection" class="catalog-caption">
                <template v-if="snapshot.playback_selection.collection_title">{{ snapshot.playback_selection.collection_title }}</template>
                <template v-if="snapshot.playback_selection.item_title && snapshot.playback_selection.item_title !== snapshot.playback_selection.collection_title"> · {{ snapshot.playback_selection.item_title }}</template>
                <template v-if="snapshot.playback_selection.line_title"> · {{ snapshot.playback_selection.line_title }}</template>
              </p>
              <RoomCallStatus v-if="account.user && snapshot.status==='active'" :voice="voice" :video="video" :screen="screen" :room="snapshot" :live="live"/>
            </div>
            <p v-if="snapshot.peer_source && peer.url.value" role="status">{{ peer.status.value }}<template v-if="owner && peer.file.value"> · {{ peer.viewers.value }} 位观众 · 预计上行 {{ (peer.viewers.value * snapshot.peer_source.size_bytes * 0.008 / snapshot.peer_source.duration_ms).toFixed(1) }} Mbps<span v-if="peer.relayBytes.value"> · 中继已发送约 {{ (peer.relayBytes.value / 1e6).toFixed(1) }} MB</span></template></p>
            <RoomMediaPicker :change-peer="changePeer" v-if="(!snapshot.playback || (snapshot.peer_source && !peer.url.value)) && owner && snapshot.status === 'active' && snapshot.media_epoch" :room="snapshot" :live="live" :send="send" />
            <RoomEpisodes v-if="owner && live && snapshot.playback_resource_id && snapshot.media_epoch && snapshot.status==='active' && typeof route.query.collection==='string'" :collection="route.query.collection" :asset="snapshot.asset_id" :resource="snapshot.playback_resource_id" :epoch="snapshot.media_epoch" :change="changeEpisode"/><div class="meta-tools"><ReportButton compact kind="room" :id="id"/><RoomInfoPopover :id="id" :status="snapshot.status" :member-count="snapshot.members.length" :capacity="snapshot.capacity"/></div>
          </div>
        </div>
        <div class="divider" role="separator" tabindex="0" aria-label="调整播放器宽度" aria-orientation="vertical" :aria-valuenow="Math.round(watchWidth)" :aria-valuemin="50" :aria-valuemax="76" @pointerdown="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId)" @pointermove="resize" @keydown.left.prevent="watchWidth=Math.max(50,watchWidth-2)" @keydown.right.prevent="watchWidth=Math.min(76,watchWidth+2)"></div>
        <aside class="room-sidebar"><nav aria-label="房间面板">
          <SlidingSegmented
            :model-value="tab"
            :options="roomTabOptions"
            label="房间面板"
            variant="underline"
            layout="auto"
            mode="toggle"
            wrap
            @update:model-value="openRoomTab"
          />
        </nav>
          <div class="panel-body">
          <Teleport v-if="account.user" :to="chatHost || 'body'" :disabled="!chatHost">
            <RoomChat v-show="tab==='chat' || !!chatHost" :capture="capture" :locate="locate" :send-command="send" :active="tab==='chat' || !!chatHost" :chat="chat" :room="snapshot" :live="live" :actor="account.user.id" :nickname="account.user.nickname"/>
          </Teleport>
          <Teleport :to="notesHost || 'body'" :disabled="!notesHost || !notesDrawerOpen">
          <section v-if="account.user" v-show="tab==='notes' || notesDrawerOpen" class="room-notes" :class="{ 'in-drawer': notesDrawerOpen }">
            <NoteEditor v-show="!editingNote || editingMain" ref="editor" :key="account.user.id" :editing="editingMain" @finished="finishEditing" :actor="account.user.id" :context="'room/'+id" :capture="capture" :snapshot-frame="snapshotFrame" :active="(!editingNote || editingMain) && (tab==='notes' || notesDrawerOpen)" :portal-target="notesPortalTarget" @saved="notesRevision++" @deleted="notesRevision++"/>
            <NoteEditor v-if="editingNote && !editingMain" ref="editForm" :key="editingNote.id" editing :initial="editingNote" :actor="account.user.id" :context="'note/'+editingNote.id"
              :capture="capture" :snapshot-frame="snapshotFrame" :active="tab==='notes' || notesDrawerOpen" :portal-target="notesPortalTarget"
              @saved="notesRevision++" @finished="finishEditing"/>
            <NoteList :room-share-revision="shareRevision" :flush-note="flushNote" :remove-draft-frame="removeDraftFrame" @edit="editNote" :actor="account.user.id" :publish-anchor="publishAnchor" :publish="publish" @changed="noteChanged" @count="noteCount=$event" :room-id="id" :current-resource="snapshot.status==='ended' ? archive?.selectedSegment?.playback_resource_id : snapshot.playback_resource_id" :portal-target="notesPortalTarget" :revision="notesRevision" :can-jump="snapshot.status==='active'?canJump:undefined" @jump="jumpNote"/>
            <p v-if="memberNotice" role="status">{{ memberNotice }}</p>
          </section>
          </Teleport>
          <PermissionHistory v-if="owner && tab==='history'" :key="id" :id="id" :seq="managementSeq" />
          <section v-else-if="tab === 'members'" class="member-panel">
            <header class="member-panel-head">
              <div><h2>房间成员</h2><small>{{ members.length }} / {{ snapshot.capacity }} 人</small></div>
              <small v-if="owner && snapshot.status === 'active'">权限申请统一在「讨论」中处理</small>
            </header>
            <ul class="roster"><li v-for="m in members" :key="m.user_id"
              :class="{ self: m.user_id === account.user?.id, host: m.user_id === snapshot.owner_id }">
              <div class="member-line">
                <span class="avatar" :class="{ host: m.user_id === snapshot.owner_id }" aria-hidden="true">{{ Array.from(m.nickname)[0] }}</span>
                <div class="member-identity">
                  <div class="member-title">
                    <b>{{ m.nickname }}</b>
                    <span v-if="m.user_id === account.user?.id" class="self-label">我</span>
                    <span v-if="m.user_id === snapshot.owner_id" class="role-label">房主</span>
                    <span v-if="m.muted" class="muted-label">已禁言</span>
                  </div>
                  <div class="member-status">
                    <small class="presence"><i :class="{ online: live && m.presence === 'online' }"></i>{{ presenceText(m) }}</small>
                    <span v-for="tag in memberMediaTags(m)" :key="tag.key" class="media-tag" :data-tone="tag.tone">{{ tag.label }}</span>
                  </div>
                  <div v-if="permissionTags(m).length" class="member-grants" :aria-label="m.nickname + ' 已获授权'">
                    <span class="grants-label">已授权</span>
                    <span v-for="permission in permissionTags(m)" :key="permission.key" class="permission-tag"
                      :title="snapshot.status === 'ended' ? '归档时已获授权' : '已获授权'">{{ permission.label }}</span>
                  </div>
                  <AppButton v-if="m.user_id === account.user?.id && ownPendingCount" variant="bare"
                    class="pending-jump" @click="openRoomTab('chat')">
                    <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5.2v3.2l2 1.2"/></svg>
                    {{ ownPendingCount }} 项申请等待房主处理 · 去讨论查看
                  </AppButton>
                </div>
                <MemberActions v-if="owner && m.user_id !== snapshot.owner_id && snapshot.status === 'active'"
                  :member="m" :voice-enabled="!!snapshot.voice" :voice-closing="snapshot.voice?.closing"
                  :voice-member="snapshot.voice?.members[m.user_id]" :screen-share="snapshot.voice?.screen_share"
                  :seq="snapshot.last_seq" :live="live" :send="send" @changed="notifyMemberChanged" />
              </div>
            </li></ul>
            <template v-if="owner && snapshot.banned?.length">
              <div class="banned-section">
                <h2>禁入名单</h2>
                <ul class="banned-list"><li v-for="m in snapshot.banned" :key="m.user_id">
                  <span class="avatar banned-avatar" aria-hidden="true">{{ Array.from(m.nickname)[0] }}</span>
                  <b>{{ m.nickname }}</b>
                  <MemberActions :member="m" :seq="snapshot.last_seq" banned :live="live" :send="send" @changed="notifyMemberChanged" />
                </li></ul>
              </div>
            </template>
          </section>
          <RoomInvites v-if="owner && snapshot.invite_rules && snapshot.status === 'active'" v-show="tab === 'invites'" ref="invitePanel"
            :key="id" :id="id" :rules="snapshot.invite_rules" :seq="managementSeq" :live="live" :share="snapshot.share_target" :access="snapshot.media_access"
            :paused="snapshot.join_policy === 'paused'" :set-paused="setInvitesPaused" @reveal="tab = 'invites'" />
          </div>
        </aside>
      </div>
      <ConfirmDialog :open="owner && snapshot.status === 'active' && !!modal" :busy="busy" :disabled="!live" title="保存房间设置" description="设置对本房间的所有成员生效。" @update:open="v => { if (!v) modal = '' }" @confirm="confirm">
        <div v-if="modal === 'settings'" class="room-form">
          <label>房间名称<input v-model.trim="draft.name" maxlength="100" required /></label><label>房间说明<textarea v-model="draft.description" maxlength="500" /></label><label>人数上限<input v-model.number="draft.capacity" type="number" :min="snapshot.members.length" required /></label>
          <label><input type="checkbox" v-model="draft.join_policy" true-value="paused" false-value="invite_only"/> 暂停新成员加入</label>
          <p v-if="snapshot.settings_version !== version">最新设置 · {{ snapshot.name }} · {{ snapshot.description }} · 限 {{ snapshot.capacity }} 人 · {{ snapshot.join_policy === 'paused' ? '暂停加入' : '凭邀请加入' }} <AppButton variant="plain" @click="version = snapshot.settings_version">已核对，保留我的修改</AppButton></p>
        </div><p v-if="feedback" role="alert">{{ feedback }}</p>
      </ConfirmDialog>
    </template><p v-else-if="!error">{{ connection }}…</p>
  </main>
</template>
<style scoped>
.room-notes {
  display:flex;
  flex-direction:column;
  gap:10px;
  min-width:0;
  min-height:0;
  height:100%;
  color-scheme:light;
  --surface:light-dark(#fff,#191b1e);
  --input-bg:light-dark(#fff,#0d0e10);
  --divider:light-dark(#cbd4e0,rgba(190,196,205,.16));
  --page-bg:light-dark(#f8fafc,#111213);
}
:global(:root[data-theme="dark"]) .room-notes { color-scheme:dark; }
:global(:root[data-theme="light"]) .room-notes { color-scheme:light; }
:global(:root:not([data-theme])) .room-notes { color-scheme:light dark; }
.room-notes > section { margin:0; }
.room-notes > .records { flex:1; min-height:110px; overflow:auto; overscroll-behavior:contain; }
.room-page { max-width:1640px; padding:0 clamp(15px,3vw,48px) 40px; }
.room-page > a,.context,.presence,small { font-size:13px; color:var(--text-muted); }
.room-head { border-bottom:1px solid var(--divider); padding:16px 0; }
.room-head { display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; }
.room-head h1 { font-size:clamp(22px,2.2vw,35px); font-weight:650; letter-spacing:-.03em; line-height:1.25; margin:6px 0; }
.context,.presence { display:inline-flex; align-items:center; gap:7px; margin:0; }
i { display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--text-muted); }
i.online { background:var(--ink); }
.actions .tool { font-size:13px; }
.columns { display:grid; grid-template-areas:'player divider side' 'meta . .'; grid-template-columns:minmax(0,min(var(--watch-width),calc(100% - 288px))) 18px minmax(0,1fr); padding-top:20px; }
.columns.annotation-open { grid-template-areas:'player' 'meta'; grid-template-columns:minmax(0,1fr); }
.columns.annotation-open > .divider,.columns.annotation-open > .room-sidebar { display:none; }
.watch-pane {grid-area:player;min-width:0;}
.watch-detail {grid-area:meta;min-width:0;}
.divider { grid-area:divider; position:relative; cursor:col-resize; touch-action:none; }
.divider::before,.divider::after { content:''; position:absolute; left:50%; background:var(--divider); width:1px; inset-block:0; }
.divider::after { inset-block:44% auto; height:34px; width:3px; border-radius:2px; background:var(--link); }
.room-sidebar { grid-area:side; contain:size; min-width:0; min-height:0; display:flex; flex-direction:column; padding-inline-start:8px; background:linear-gradient(180deg,color-mix(in srgb,var(--surface) 56%,transparent),color-mix(in srgb,var(--surface) 34%,transparent));backdrop-filter:blur(20px) saturate(130%); }
.room-sidebar nav { flex:none; }
.panel-body { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; padding:8px 0 10px; }
.room-sidebar :deep(.composer-card) { background:transparent; }
.panel-body > .room-notes { max-height:100%; }
@media(min-width:1024px) { .watch-pane:not(:has(.viewer,.unavailable)) {min-height:min(420px,65dvh);} }
    aside nav { display:block; width:100%; }
    .room-sidebar :deep(.sliding-segments) { width:100%; gap:4px clamp(10px,1.5vw,22px); }
    .room-sidebar :deep(.segment-button) { min-height:38px; padding:6px 1px 10px; font-size:14px; }
.panel-body > section { margin:0; }
.watch-meta { display:flex; align-items:baseline; flex-wrap:wrap; justify-content:space-between; gap:4px 16px; padding:12px 0; font-size:13px; color:var(--text-muted); }
.watch-meta p { margin:4px 0; }
.meta-tools { display:flex; align-items:center; flex-wrap:wrap; justify-content:flex-end; gap:2px 4px; min-width:0; margin-inline-start:auto; align-self:center; }
.permission-tag { display:inline-block; padding:1px 6px; border-radius:6px; font-size:10.5px; line-height:1.55; color:var(--text-accent); background:var(--published-bg); }
.short-id { font-variant-numeric:tabular-nums; }
.room-head .context { font-size:12px; }
.actions svg { width:15px; height:15px; fill:none; stroke:currentColor; stroke-width:1.7; }
.film-caption { min-width:0; }
.film-caption h2 { margin:1px 0; font-size:clamp(18px,1.6vw,25px); color:var(--text); overflow-wrap:anywhere; }
.catalog-caption { margin:2px 0 0; color:var(--text-muted); font-size:12px; line-height:1.5; overflow-wrap:anywhere; }
.film-caption :deep(.call-status) { margin-top:4px; }

.member-panel { display:grid; align-content:start; gap:11px; }
.member-panel-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px 12px; flex-wrap:wrap; padding-top:4px; }
.member-panel-head > div { display:flex; align-items:baseline; gap:7px; }
.member-panel-head h2 { margin:0; color:var(--text); font-size:15px; font-weight:650; }
.member-panel-head small { color:var(--text-muted); font-size:11px; }
.roster { list-style:none; margin:0; padding:0; display:grid; gap:8px; }
.roster li {
  min-width:0;
  padding:11px 12px;
  border:1px solid color-mix(in srgb, var(--divider) 86%, transparent);
  border-radius:13px;
  background:color-mix(in srgb, var(--surface) 88%, transparent);
}
.roster li.self { border-color:color-mix(in srgb, var(--link) 22%, var(--divider)); background:color-mix(in srgb, var(--surface) 92%, var(--selection)); }
.roster li.host { border-color:color-mix(in srgb, var(--link) 28%, var(--divider)); }
.member-line { display:flex; align-items:flex-start; gap:10px; min-width:0; }
.member-identity { display:grid; flex:1; gap:5px; min-width:0; font-size:14px; }
.member-title { display:flex; align-items:center; flex-wrap:wrap; gap:3px 6px; min-width:0; }
.member-title b { min-width:0; color:var(--text); font-size:13.5px; font-weight:650; line-height:1.45; overflow-wrap:anywhere; }
.avatar { flex:none; display:grid; place-items:center; width:36px; height:36px; border-radius:12px; background:var(--published-bg); color:var(--text-accent); font-weight:700; }
.avatar.host { background:linear-gradient(180deg,var(--button-top),var(--button-base)); color:var(--button-text); }
.role-label, .self-label, .muted-label { display:inline-block; border-radius:999px; padding:1px 7px; font-size:10.5px; line-height:1.5; white-space:nowrap; }
.role-label, .self-label { color:var(--link); background:var(--selection); }
.muted-label { color:var(--caution-text); background:var(--caution-top); }
.member-status { display:flex; align-items:center; flex-wrap:wrap; gap:5px 6px; min-width:0; }
.member-identity .presence { display:inline-flex; align-items:center; gap:5px; margin:0; color:var(--text-muted); font-size:11.5px; }
.media-tag { padding:1px 6px; border:1px solid var(--divider); border-radius:6px; color:var(--text-muted); font-size:10.5px; line-height:1.5; }
.media-tag[data-tone="live"] { border-color:transparent; color:var(--ink); background:var(--published-bg); }
.member-grants { display:flex; align-items:center; flex-wrap:wrap; gap:4px 5px; min-width:0; }
.grants-label { color:var(--text-muted); font-size:10px; line-height:1.55; }
.pending-jump {
  display:inline-flex;
  align-items:center;
  justify-self:start;
  gap:5px;
  min-height:26px;
  padding:2px 7px;
  border-radius:7px;
  color:var(--caution-text);
  background:var(--caution-top);
  font-size:11px;
  line-height:1.5;
  text-align:start;
}
.pending-jump svg { flex:none; width:13px; height:13px; fill:none; stroke:currentColor; stroke-width:1.45; stroke-linecap:round; stroke-linejoin:round; }
.banned-section { display:grid; gap:8px; margin-top:2px; padding-top:12px; border-top:1px solid var(--divider); }
.banned-section h2 { margin:0; color:var(--text-muted); font-size:12px; font-weight:650; }
.banned-list { display:grid; gap:6px; margin:0; padding:0; list-style:none; }
.banned-list li { display:flex; align-items:center; gap:8px; min-width:0; padding:8px 10px; border:1px solid var(--divider); border-radius:11px; }
.banned-list b { flex:1; min-width:0; color:var(--text-muted); font-size:12.5px; overflow-wrap:anywhere; }
.banned-avatar { width:28px; height:28px; border-radius:9px; font-size:11px; opacity:.82; }
.presence i,.context i { width:6px; height:6px; }
.room-entry-error {
  width: min(100%, 650px);
  margin: clamp(42px, 10vh, 104px) auto 0;
  padding: clamp(24px, 4vw, 38px);
  border: 1px solid var(--divider);
  border-radius: 22px;
  background: linear-gradient(145deg, color-mix(in srgb, var(--surface) 96%, var(--selection)), var(--surface));
  box-shadow: 0 26px 60px -42px var(--button-shadow), inset 0 1px 0 var(--button-highlight);
}
.entry-error-mark {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  margin-bottom: 20px;
  border: 1px solid var(--danger-edge);
  border-radius: 14px;
  color: var(--danger-text);
  background: var(--danger-bottom);
}
.entry-error-mark svg {
  width: 23px;
  height: 23px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.room-entry-error h1 {
  margin: 4px 0 10px;
  font-size: clamp(25px, 3vw, 35px);
  line-height: 1.3;
  letter-spacing: -.03em;
}
.entry-error-copy {
  margin: 0;
  padding: 13px 15px;
  border-left: 3px solid var(--danger-edge);
  border-radius: 0 12px 12px 0;
  color: var(--text);
  background: var(--danger-bottom);
  font-size: 14px;
  line-height: 1.7;
}
.entry-error-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 16px;
  margin-top: 20px;
}
.entry-error-link {
  display: inline-flex;
  align-items: center;
  min-height: 38px;
  color: var(--link);
  font-size: 13px;
  text-decoration: none;
}
.entry-error-hint {
  margin: 17px 0 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.7;
}
@media(pointer:coarse) { .actions .tool,aside nav button,.pending-jump { min-height:44px; } }
.peer-wait { padding:12px; gap:12px; text-align:center; }
.peer-wait input { display:block; max-width:100%; margin:6px auto; }
.unavailable { aspect-ratio:16/9; background:var(--input-bg); display:grid; align-content:center; justify-items:center; border-radius:16px; border:1px solid var(--divider); }
.room-stage-fallback {
  position:relative;
  aspect-ratio:16/9;
  container-type:size;
  --screen-dock:clamp(220px,30cqw,360px);
  --screen-dock-height:calc(var(--screen-dock) * 0.5625);
  overflow:hidden;
  border:1px solid var(--divider);
  border-radius:16px;
  background:var(--input-bg);
}
.room-stage-fallback > .unavailable { position:absolute; inset:0; z-index:0; aspect-ratio:auto; border:0; border-radius:0; }
.room-stage-fallback.sharing:not(.screen-docked) :deep(.stage-screen) { z-index:1; }
.room-stage-fallback.camera-main > .unavailable { display:none; }
.room-call-overlay {
  position:absolute;
  z-index:5;
  left:max(10px,env(safe-area-inset-left));
  bottom:10px;
  max-width:calc(100% - 20px);
  padding:4px;
  border:1px solid rgba(255,255,255,.18);
  border-radius:999px;
  background:var(--media-control-panel-bg);
  box-shadow:0 12px 30px rgba(0,0,0,.28),inset 0 1px 0 rgba(255,255,255,.22);
  backdrop-filter:blur(18px) saturate(125%);
}
@container (min-width:720px) {
  .room-stage-fallback.sharing > .unavailable {
    inset:46px 10px auto auto;
    z-index:2;
    width:var(--screen-dock);
    height:var(--screen-dock-height);
    border:1px solid rgba(214,230,249,.24);
    border-radius:12px;
  }
}
@media(max-width:1023px){ .columns { display:block; }.divider{display:none}.room-sidebar{contain:none;height:clamp(280px,64dvh,520px);padding:0;margin-top:10px}.room-head{gap:8px}.room-head .row{gap:8px}.room-entry-error{margin-top:28px;padding:22px 18px;border-radius:18px}.entry-error-actions{align-items:stretch}.entry-error-actions > *{flex:1 1 100%;justify-content:center} }
</style>
