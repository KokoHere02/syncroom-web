<script setup lang="ts">
import { computed,defineAsyncComponent,nextTick,ref,watch } from 'vue'
import { useRoute } from 'vue-router'
import RoomEpisodes from '../features/operations/RoomEpisodes.vue'
import ReportButton from '../features/operations/ReportButton.vue'
import AppButton from '../components/ui/AppButton.vue'
import ConfirmDialog from '../components/ui/ConfirmDialog.vue'
import { useToastStore } from '../components/ui/toast'
import { useAccountStore } from '../features/auth/account'
import { capabilities, type Member } from '../features/rooms/api'
import type { PeerSelection } from '../features/rooms/peerFile'
import RoomMediaPicker from '../features/rooms/RoomMediaPicker.vue'
import RoomDeparture from '../features/rooms/RoomDeparture.vue'
import RoomChat from '../features/rooms/RoomChat.vue'
import type { ChatAnchor } from '../features/rooms/useRoomChat'
import RoomVoice from '../features/rooms/RoomVoice.vue'
import MemberCollaboration from '../features/rooms/MemberCollaboration.vue'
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
const chatHost = ref<HTMLElement>()
const annotationPanelOpen = ref(false)
const annotationCloseSignal = ref(0)
const chatCloseSignal = ref(0)
const route=useRoute()
const id = String(route.params.id)
const RoomAnnotationTools = defineAsyncComponent(() => import('../features/rooms/RoomAnnotationTools.vue'))
const { snapshot,connection,error,peer,send,control,clock,chat,managementSeq,shareRevision,annotations,voice } = useRoomSession(id)
watch(error, reason => {
  if (reason) toast.push({ tone: 'error', title: '无法进入房间', message: reason, timeout: 8000 })
})
function reloadRoom() {
  window.location.reload()
}
async function changeEpisode(version:string,revision:number,epoch:number){await send('room.media.change',{media_epoch:epoch,media_version_id:version,asset_revision:revision})}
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
  return {anchor:{room_id:id,media_version_id:playback.media_version_id,media_epoch:playback.media_epoch,position_ms:Math.round(pos)},title:s.title}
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
  if (!current || n.anchor && n.anchor.media_version_id !== current.media_version_id) return
  return {...current,position_ms:n.anchor?.position_ms ?? current.position_ms}
}
async function publish(anchor:Anchor,text:string,command:string,mark:string) {
  const s = snapshot.value
  if (!s?.self.capabilities.annotate || s.status !== 'active' || !live.value || anchor.media_version_id !== s.media_version_id || anchor.media_epoch !== s.media_epoch) throw new Error('当前片源或批注权限已变化')
  const ack = await send('annotation.create',{annotation_id:mark,media_version_id:anchor.media_version_id,media_epoch:anchor.media_epoch,expected_revision:0,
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
  if(s?.media_version_id && s.media_epoch && m.drawing)reference({room_id:id,media_version_id:s.media_version_id,media_epoch:s.media_epoch,position_ms:m.drawing.at_ms,annotation_id:m.annotation_id},s.title)
}
function canJump(a:Anchor){const s=snapshot.value; return !!(live.value && s?.self.capabilities.seek && s.media_epoch===a.media_epoch && s.media_version_id===a.media_version_id)}
async function jumpNote(a:Anchor){try {await locate(a)} catch(e){memberNotice.value=message(e)}}
async function locate(anchor:ChatAnchor) {
  const room = snapshot.value
  if (room?.status === 'ended') { if (!archive.value) throw new Error('请等待归档加载'); return archive.value.locate(anchor) }
  if (!room?.self.can_watch || room.media_version_id !== anchor.media_version_id || room.media_epoch !== anchor.media_epoch) throw new Error('片源已变化，请查看当前讨论')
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
const tabs = computed(() => [
  {key:'chat',name:'讨论'}, {key:'members',name:owner.value && snapshot.value?.capability_requests?.some(r=>r.state==='pending') ? '成员（'+snapshot.value.capability_requests.filter(r=>r.state==='pending').length+' 待处理）':'成员'}, {key:'notes',name:'笔记'},
  ...(owner.value && snapshot.value?.status === 'active' ? [{key:'invites',name:'邀请'}] : []),
  ...(owner.value ? [{key:'history',name:'变更记录'}] : []),
])
watch(tabs, items => { if (!items.some(item => item.key === tab.value)) tab.value = 'members' })
const members = computed(() => [...(snapshot.value?.members ?? [])].sort((a,b) =>
  Number(b.user_id === snapshot.value?.owner_id) - Number(a.user_id === snapshot.value?.owner_id)))

function permissionTags(member: Member) {
  const room = snapshot.value
  if (!room || member.user_id === room.owner_id) return []
  const grants = member.user_id === account.user?.id ? room.self.grants
    : owner.value && room.status === 'ended' ? member.grants : undefined
  return capabilities.filter(({key}) => grants?.[key])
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
      <h1 id="room-entry-title">没能进入这间共学</h1>
      <p class="entry-error-copy">{{ error }}</p>
      <div class="entry-error-actions">
        <AppButton @click="reloadRoom">重新检查</AppButton>
        <RouterLink class="app-button" data-variant="plain" to="/me/rooms">回到我的房间</RouterLink>
        <RouterLink class="entry-error-link" to="/library">返回片库</RouterLink>
      </div>
      <p class="entry-error-hint">如果这是房主刚发来的链接，请确认登录的是正确账号，或请房主检查你的成员身份与观看授权。</p>
    </section>
    <template v-if="snapshot">
      <header class="room-head"><div><p class="context"><i :class="{ online:live }"></i>{{ snapshot.status === 'ended' ? '共学已归档' : live ? '进行中' : connection }} <span>·</span> <span class="short-id" :title="id">{{ id.slice(0,8) }}</span></p><h1>{{ snapshot.name }}</h1>
        <p v-if="snapshot.description" class="muted">{{ snapshot.description }}</p></div>
        <div v-if="snapshot.status === 'active'" class="row actions">
          <template v-if="owner"><AppButton variant="plain" class="tool" :disabled="!invitePanel?.canCopy" :title="snapshot.join_policy === 'paused' ? '已暂停加入，可在邀请页签恢复' : undefined" @click="invitePanel?.copyCurrent()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 14 4-4m-6 3-1 1a3.5 3.5 0 0 0 5 5l3-3a3.5 3.5 0 0 0 0-5m1 0 1-1a3.5 3.5 0 0 0-5-5l-3 3a3.5 3.5 0 0 0 0 5"/></svg>
            <span aria-live="polite">{{ invitePanel?.copied ? '已复制' : '复制邀请链接' }}</span></AppButton><AppButton class="tool" variant="plain" :disabled="!live" @click="edit">房间设置</AppButton></template>
          <RoomDeparture :room="snapshot" :live="live" :send="send" />
        </div>
      </header>
      <RoomVoice v-if="snapshot.voice && account.user && snapshot.status==='active'" :voice="voice" :room="snapshot" :actor="account.user.id" :live="live" :send="send"/>
      <div ref="desk" class="columns" :class="{ 'annotation-open': annotationPanelOpen }" :style="{ '--watch-width': watchWidth + '%' }">
        <div class="watch-pane">
          <ArchivePlayer v-if="snapshot.status==='ended' && account.user" ref="archive" @notes-changed="notesRevision++" @open-chat="tab='chat'" :note-count="noteCount" :room="snapshot" :actor="account.user.id" @reference="reference" @notes-host="notesHost=$event" @chat-host="chatHost=$event"/>
          <RoomPlayer ref="player" :note-actor="account.user?.id" :capture-note="capture" :chat-close-signal="chatCloseSignal" @notes-changed="notesRevision++" @chat-host="chatHost=$event" @open-chat="tab='chat'" @chat-will-open="annotationCloseForSidePanel" @note-will-open="annotationCloseForSidePanel" v-else-if="snapshot.self.can_watch && snapshot.media_version_id && (!snapshot.peer_source || peer.url.value)" :peer-url="peer.url.value || undefined" :key="snapshot.media_version_id + '/' + snapshot.media_epoch + peer.url.value" :room-id="id" :marks="annotations.shown.value ? annotations.marks.value : undefined" :sync="{room:snapshot,live,clock,control}" :video="{ title:snapshot.title,version_id:snapshot.media_version_id }">
            <template #annotations="{media,host,actionsHost}"><RoomAnnotationTools v-if="account.user" :session="annotations" :note-count="noteCount" :room="snapshot" :actor="account.user.id" :media="media" :host="host" :action-host="actionsHost" :close-signal="annotationCloseSignal" :live="live" :send="send" :locate="locate" @reference="markNote" @notes-host="notesHost=$event" @panel-change="annotationPanelChanged" @panel-will-open="annotationWillOpen"/></template>
            <template #picker="{menuHost}"><RoomMediaPicker :change-peer="changePeer" :menu-host="menuHost" v-if="owner && snapshot.status === 'active' && snapshot.media_epoch" :room="snapshot" :live="live" :send="send" /></template>
          </RoomPlayer>
          <div v-else-if="snapshot.peer_source" class="unavailable peer-wait"><strong role="status">{{ peer.status.value }}</strong>
            <label v-if="owner && !peer.file.value">恢复供片 · 选择原 MP4 文件<input type="file" accept=".mp4,video/mp4" :disabled="peer.checking.value || !live" @change="restoreFile" /></label>
            <AppButton v-if="live && !peer.checking.value" variant="plain" @click="peer.retry">重试直连</AppButton>
          </div>
          <div v-else class="unavailable"><strong>当前片源不可观看</strong><p>请联系片源所有者获取观看权，观看授权后可查看画面批注。</p></div>
        </div>
        <div class="watch-meta">
            <div class="film-caption"><small>{{ snapshot.status==='ended' ? '结束时片源' : '当前片源' }}</small><h2>{{ snapshot.title || '片源不可用' }}</h2></div>
            <AppButton v-if="live && !owner && snapshot.status==='active' && capabilities.some(c=>!snapshot?.self.grants[c.key])" variant="bare" @click="tab='members'">申请房间操作权</AppButton>
            <p v-if="snapshot.peer_source && peer.url.value" role="status">{{ peer.status.value }}<template v-if="owner && peer.file.value"> · {{ peer.viewers.value }} 位观众 · 预计上行 {{ (peer.viewers.value * snapshot.peer_source.size_bytes * 0.008 / snapshot.peer_source.duration_ms).toFixed(1) }} Mbps<span v-if="peer.relayBytes.value"> · 中继已发送约 {{ (peer.relayBytes.value / 1e6).toFixed(1) }} MB</span></template></p>
            <RoomMediaPicker :change-peer="changePeer" v-if="(!snapshot.playback || (snapshot.peer_source && !peer.url.value)) && owner && snapshot.status === 'active' && snapshot.media_epoch" :room="snapshot" :live="live" :send="send" />
            <RoomEpisodes v-if="owner && live && snapshot.media_version_id && snapshot.media_epoch && snapshot.status==='active' && typeof route.query.collection==='string'" :collection="route.query.collection" :asset="snapshot.asset_id" :version="snapshot.media_version_id" :epoch="snapshot.media_epoch" :change="changeEpisode"/><div class="meta-tools"><ReportButton compact kind="room" :id="id"/><details><summary>房间信息</summary><p>房间 ID · {{ id }}</p></details></div>
        </div>
        <div class="divider" role="separator" tabindex="0" aria-label="调整播放器宽度" aria-orientation="vertical" :aria-valuenow="Math.round(watchWidth)" :aria-valuemin="50" :aria-valuemax="76" @pointerdown="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId)" @pointermove="resize" @keydown.left.prevent="watchWidth=Math.max(50,watchWidth-2)" @keydown.right.prevent="watchWidth=Math.min(76,watchWidth+2)"></div>
        <aside class="room-sidebar"><nav aria-label="房间面板"><AppButton v-for="t in tabs" :key="t.key" variant="bare" class="control-tab" :aria-pressed="tab===t.key" @click="openRoomTab(t.key)">{{ t.name }}</AppButton></nav>
          <div class="panel-body">
          <Teleport v-if="account.user" :to="chatHost || 'body'" :disabled="!chatHost">
            <RoomChat v-show="tab==='chat' || !!chatHost" :capture="capture" :locate="locate" :send-command="send" :active="tab==='chat' || !!chatHost" :chat="chat" :room="snapshot" :live="live" :actor="account.user.id" :nickname="account.user.nickname"/>
          </Teleport>
          <Teleport :to="notesHost || 'body'" :disabled="!notesHost">
          <section v-if="account.user" v-show="tab==='notes' || !!notesHost" class="room-notes">
            <NoteEditor v-show="!editingNote || editingMain" ref="editor" :key="account.user.id" :editing="editingMain" @finished="finishEditing" :actor="account.user.id" :context="'room/'+id" :capture="capture" :snapshot-frame="snapshotFrame" :active="(!editingNote || editingMain) && (tab==='notes' || !!notesHost)" :portal-target="notesHost?.closest<HTMLElement>('.viewer') ?? undefined" @saved="notesRevision++" @deleted="notesRevision++"/>
            <NoteEditor v-if="editingNote && !editingMain" ref="editForm" :key="editingNote.id" editing :initial="editingNote" :actor="account.user.id" :context="'note/'+editingNote.id"
              :capture="capture" :snapshot-frame="snapshotFrame" :active="tab==='notes' || !!notesHost" :portal-target="notesHost?.closest<HTMLElement>('.viewer') ?? undefined"
              @saved="notesRevision++" @finished="finishEditing"/>
            <NoteList :room-share-revision="shareRevision" :flush-note="flushNote" :remove-draft-frame="removeDraftFrame" @edit="editNote" :actor="account.user.id" :publish-anchor="publishAnchor" :publish="publish" @changed="noteChanged" @count="noteCount=$event" :room-id="id" :current-version="snapshot.status==='ended' ? archive?.selectedSegment?.media_version_id : snapshot.media_version_id" :portal-target="notesHost?.closest<HTMLElement>('.viewer') ?? undefined" :revision="notesRevision" :can-jump="snapshot.status==='active'?canJump:undefined" @jump="jumpNote"/>
            <p v-if="memberNotice" role="status">{{ memberNotice }}</p>
          </section>
          </Teleport>
          <PermissionHistory v-if="owner && tab==='history'" :key="id" :id="id" :seq="managementSeq" />
          <section v-else-if="tab === 'members'" class="member-panel">
            <p v-if="owner && memberNotice" role="status">{{ memberNotice }}</p>
            <h2>房间成员 <small>({{ members.length }}/{{ snapshot.capacity }})</small></h2>
            <ul class="roster"><li v-for="m in members" :key="m.user_id">
              <div class="member-line">
                <span class="avatar" :class="{ host:m.user_id === snapshot.owner_id }" aria-hidden="true">{{ Array.from(m.nickname)[0] }}</span>
                <div class="member-identity">
                  <b>{{ m.nickname }}{{ m.user_id === account.user?.id ? '（我）' : '' }}</b>
                  <span v-if="m.user_id === snapshot.owner_id" class="role-label">房主</span>
                  <small class="presence"><i :class="{online:live && m.presence==='online'}"></i>{{ snapshot.status === 'ended' ? '已归档' : !live ? '待刷新' : m.presence === 'online' ? '在线' : m.presence === 'reconnecting' ? '暂时断线' : '离线' }}</small>
                  <small v-if="snapshot.voice?.members[m.user_id]?.connected">{{ snapshot.voice.members[m.user_id]?.microphone_on ? '麦克风已开' : snapshot.voice.members[m.user_id]?.allowed ? '已获发言权 · 麦克风关闭' : '语音旁听中' }}</small>
                  <span v-for="permission in permissionTags(m)" :key="permission.key" class="permission-tag"
                    :title="snapshot.status === 'ended' ? '归档时已获授权' : '已获授权'">{{ permission.label }}</span>
                </div>
              </div>
              <MemberCollaboration v-if="account.user && snapshot.status==='active'" :actor="account.user.id" :member="m" :room="snapshot" :live="live" :send="send"/>
              <MemberActions v-if="owner && m.user_id !== snapshot.owner_id && snapshot.status === 'active'"
                :member="m" :voice-enabled="!!snapshot.voice" :voice-closing="snapshot.voice?.closing" :seq="snapshot.last_seq" :live="live" :send="send" @changed="memberNotice = $event" />
            </li></ul>
          <template v-if="owner && snapshot.banned?.length"><h2>禁入名单</h2><ul class="list"><li v-for="m in snapshot.banned" :key="m.user_id">{{ m.nickname }}<MemberActions :member="m" :seq="snapshot.last_seq" banned :live="live" :send="send" @changed="memberNotice = $event" /></li></ul></template>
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
.room-notes {display:grid;gap:12px;min-width:0;} .room-notes > section {margin:0;}
.room-page { max-width:1640px; padding:0 clamp(15px,3vw,48px) 40px; }
.room-page > a,.context,.presence,small,summary { font-size:13px; color:var(--text-muted); }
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
.watch-meta {grid-area:meta;}
.divider { grid-area:divider; position:relative; cursor:col-resize; touch-action:none; }
.divider::before,.divider::after { content:''; position:absolute; left:50%; background:var(--divider); width:1px; inset-block:0; }
.divider::after { inset-block:44% auto; height:34px; width:3px; border-radius:2px; background:var(--link); }
.room-sidebar { grid-area:side; contain:size; min-width:0; min-height:0; display:flex; flex-direction:column; padding-inline-start:8px; background:linear-gradient(180deg,color-mix(in srgb,var(--surface) 56%,transparent),color-mix(in srgb,var(--surface) 34%,transparent));backdrop-filter:blur(20px) saturate(130%); }
.room-sidebar nav { flex:none; }
.panel-body { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; padding:8px 0 10px; }
.room-sidebar :deep(.composer-card) { background:transparent; }
.panel-body > .room-notes { display:flex; flex-direction:column; gap:8px; max-height:100%; }
.panel-body .room-notes > .records { min-height:110px; overflow:auto; }
.panel-body .room-notes :deep(.records li) { padding:8px 0; }
.panel-body .room-notes :deep(.record-actions) { margin-top:2px; }
@media(min-width:801px) { .watch-pane:not(:has(.viewer,.unavailable)) {min-height:min(420px,65dvh);} }
aside nav { display:flex; flex-wrap:wrap; gap:4px clamp(10px,1.5vw,22px); border-bottom:1px solid var(--divider); }
aside nav button { font-size:14px; }
.panel-body > section { margin:0; }
.watch-meta { display:flex; align-items:baseline; flex-wrap:wrap; justify-content:space-between; gap:4px 16px; padding:12px 0; font-size:13px; color:var(--text-muted); }
.watch-meta details { min-width:0; }.watch-meta p { margin:4px 0; }summary { cursor:pointer; }
.meta-tools { display:flex; align-items:center; gap:6px; margin-inline-start:auto; }
.meta-tools details { padding-inline-start:4px; }
.permission-tag { display:inline-block; margin:4px 4px 0 0; padding:1px 7px; border-radius:20px; font-size:12px; line-height:1.5; color:var(--ink); background:var(--published-bg); }
.short-id { font-variant-numeric:tabular-nums; }
.room-head .context { font-size:12px; }
.actions svg { width:15px; height:15px; fill:none; stroke:currentColor; stroke-width:1.7; }
.film-caption h2 { margin:1px 0; font-size:clamp(18px,1.6vw,25px); color:var(--text); }

.member-panel h2 { font-size:14px; color:var(--text-muted); font-weight:600; }
.roster { list-style:none; margin:10px 0; padding:0; display:grid; gap:10px; }
.roster li { padding:12px 14px; border:1px solid var(--divider); border-radius:14px; background:var(--surface); min-width:0; }
.member-line { display:flex; align-items:center; gap:10px; }
.member-line:has(+ *) { margin-bottom:10px; }
.member-identity { min-width:0; font-size:14px; }
.avatar { flex:none; display:grid; place-items:center; width:36px; height:36px; border-radius:12px; background:var(--published-bg); color:var(--text-accent); font-weight:700; }
.avatar.host { background:linear-gradient(180deg,var(--button-top),var(--button-base)); color:var(--button-text); }
.role-label { display:inline-block; margin-left:6px; border-radius:20px; padding:0 7px; color:var(--link); background:var(--page-bg); font-size:11px; }
.member-identity .presence { display:flex; font-size:12px; }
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
@media(pointer:coarse) { .actions .tool,aside nav button { min-height:44px; } }
.peer-wait { padding:12px; gap:12px; text-align:center; }
.peer-wait input { display:block; max-width:100%; margin:6px auto; }
.unavailable { aspect-ratio:16/9; background:var(--input-bg); display:grid; align-content:center; justify-items:center; border-radius:16px; border:1px solid var(--divider); }
@media(max-width:800px){ .columns { display:block; }.divider{display:none}.room-sidebar{contain:none;height:clamp(280px,64dvh,520px);padding:0;margin-top:10px}.room-head{gap:8px}.room-head .row{gap:8px}.room-entry-error{margin-top:28px;padding:22px 18px;border-radius:18px}.entry-error-actions{align-items:stretch}.entry-error-actions > *{flex:1 1 100%;justify-content:center} }
</style>
