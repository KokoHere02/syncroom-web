<script setup lang="ts">
import { computed,defineAsyncComponent,ref,watch } from 'vue'
import { useRoute } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import ConfirmDialog from '../components/ui/ConfirmDialog.vue'
import { useAccountStore } from '../features/auth/account'
import { capabilities, type Member } from '../features/rooms/api'
import RoomMediaPicker from '../features/rooms/RoomMediaPicker.vue'
import RoomDeparture from '../features/rooms/RoomDeparture.vue'
import RoomChat from '../features/rooms/RoomChat.vue'
import type { ChatAnchor } from '../features/rooms/useRoomChat'
import MemberActions from '../features/rooms/MemberActions.vue'
import PermissionHistory from '../features/rooms/PermissionHistory.vue'
import RoomInvites from '../features/rooms/RoomInvites.vue'
import { useRoomSession } from '../features/rooms/useRoomSession'
import { message } from '../features/media/api'
import '../features/rooms/rooms.css'
const id = String(useRoute().params.id)
const RoomAnnotationTools = defineAsyncComponent(() => import('../features/rooms/RoomAnnotationTools.vue'))
const { snapshot,connection,error,send,control,clock,chat,managementSeq,annotations } = useRoomSession(id)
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
async function locate(anchor:ChatAnchor) {
  const room = snapshot.value
  if (!room?.self.can_watch || room.media_version_id !== anchor.media_version_id || room.media_epoch !== anchor.media_epoch) throw new Error('片源已变化，请查看当前讨论')
  if (room.status === 'ended') {
    if (!player.value) throw new Error('请等待视频就绪后定位')
    player.value.locateLocal(anchor.position_ms)
  } else {
    if (!room.self.capabilities.seek) throw new Error('需要房主授予拖动进度权限')
    await control('playback.seek',{position_ms:anchor.position_ms})
  }
}
const tab = ref('chat')
const tabs = computed(() => [
  {key:'chat',name:'讨论'}, {key:'members',name:'成员'},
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
const watchWidth = ref(68)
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
    <RouterLink v-if="!snapshot" to="/me/rooms">‹ 我的房间</RouterLink><p v-if="error" role="alert">{{ error }}</p>
    <template v-if="snapshot">
      <header class="room-head"><div><p class="context"><i :class="{ online:live }"></i>{{ snapshot.status === 'ended' ? '共学已归档' : live ? '共学进行中' : connection }} <span>·</span> <span class="short-id" :title="id">{{ id.slice(0,8) }}</span></p><h1>{{ snapshot.name }}</h1>
        <p v-if="snapshot.description" class="muted">{{ snapshot.description }}</p></div>
        <div v-if="snapshot.status === 'active'" class="row actions">
          <template v-if="owner"><AppButton variant="plain" class="tool" :disabled="!invitePanel?.canCopy" :title="snapshot.join_policy === 'paused' ? '已暂停加入，可在邀请页签恢复' : undefined" @click="invitePanel?.copyCurrent()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 14 4-4m-6 3-1 1a3.5 3.5 0 0 0 5 5l3-3a3.5 3.5 0 0 0 0-5m1 0 1-1a3.5 3.5 0 0 0-5-5l-3 3a3.5 3.5 0 0 0 0 5"/></svg>
            <span aria-live="polite">{{ invitePanel?.copied ? '已复制' : '复制邀请链接' }}</span></AppButton><AppButton class="tool" variant="plain" :disabled="!live" @click="edit">房间设置</AppButton></template>
          <RoomDeparture :room="snapshot" :live="live" :send="send" />
        </div>
      </header>
      <div ref="desk" class="columns" :style="{ '--watch-width': watchWidth + '%' }">
        <div class="watch-pane">
          <RoomPlayer ref="player" v-if="snapshot.self.can_watch && snapshot.media_version_id" :key="snapshot.media_version_id + '/' + snapshot.media_epoch + '/' + snapshot.status" :room-id="id" :marks="annotations.shown.value ? annotations.marks.value : undefined" :sync="snapshot.status === 'active' ? {room:snapshot,live,clock,control} : undefined" :video="{ title:snapshot.title,version_id:snapshot.media_version_id }">
            <template #annotations="{media,host}"><RoomAnnotationTools v-if="account.user" :session="annotations" :room="snapshot" :actor="account.user.id" :media="media" :host="host" :live="live" :send="send" :locate="locate" /></template>
            <template #picker="{menuHost}"><RoomMediaPicker :menu-host="menuHost" v-if="owner && snapshot.status === 'active' && snapshot.media_epoch" :room="snapshot" :live="live" :send="send" /></template>
          </RoomPlayer>
          <div v-else class="unavailable"><strong>当前片源不可观看</strong><p>请联系片源所有者获取观看权，观看授权后可查看画面批注。</p></div>
          <div class="watch-meta">
            <div class="film-caption"><small>当前片源</small><h2>{{ snapshot.title || '片源不可用' }}</h2></div>
            <RoomMediaPicker v-if="!snapshot.playback && owner && snapshot.status === 'active' && snapshot.media_epoch" :room="snapshot" :live="live" :send="send" />
            <details><summary>房间信息</summary><p>房间 ID · {{ id }}</p></details>
          </div>
        </div>
        <div class="divider" role="separator" tabindex="0" aria-label="调整播放器宽度" aria-orientation="vertical" :aria-valuenow="Math.round(watchWidth)" :aria-valuemin="50" :aria-valuemax="76" @pointerdown="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId)" @pointermove="resize" @keydown.left.prevent="watchWidth=Math.max(50,watchWidth-2)" @keydown.right.prevent="watchWidth=Math.min(76,watchWidth+2)"></div>
        <aside><nav aria-label="房间面板"><AppButton v-for="t in tabs" :key="t.key" variant="bare" class="control-tab" :aria-pressed="tab===t.key" @click="tab=t.key">{{ t.name }}</AppButton></nav>
          <RoomChat v-if="account.user" v-show="tab==='chat'" :active="tab==='chat'" :chat="chat" :room="snapshot" :live="live" :actor="account.user.id" :nickname="account.user.nickname" :read-position="readPosition" :locate="locate"/>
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
                  <span v-for="permission in permissionTags(m)" :key="permission.key" class="permission-tag"
                    :title="snapshot.status === 'ended' ? '归档时已获授权' : '已获授权'">{{ permission.label }}</span>
                </div>
              </div>
              <MemberActions v-if="owner && m.user_id !== snapshot.owner_id && snapshot.status === 'active'"
                :member="m" :seq="snapshot.last_seq" :live="live" :send="send" @changed="memberNotice = $event" />
            </li></ul>
          <template v-if="owner && snapshot.banned?.length"><h2>禁入名单</h2><ul class="list"><li v-for="m in snapshot.banned" :key="m.user_id">{{ m.nickname }}<MemberActions :member="m" :seq="snapshot.last_seq" banned :live="live" :send="send" @changed="memberNotice = $event" /></li></ul></template>
          </section>
          <RoomInvites v-if="owner && snapshot.invite_rules && snapshot.status === 'active'" v-show="tab === 'invites'" ref="invitePanel"
            :key="id" :id="id" :rules="snapshot.invite_rules" :seq="managementSeq" :live="live" :share="snapshot.share_target" :access="snapshot.media_access"
            :paused="snapshot.join_policy === 'paused'" :set-paused="setInvitesPaused" @reveal="tab = 'invites'" />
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
.room-page { max-width:1640px; padding:0 clamp(15px,3vw,48px) 40px; }
.room-page > a,.context,.presence,small,summary { font-size:13px; color:var(--text-muted); }
.room-head { border-bottom:1px solid var(--divider); padding:16px 0; }
.room-head { display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; }
.room-head h1 { font-size:clamp(22px,2.2vw,35px); font-weight:650; letter-spacing:-.03em; line-height:1.25; margin:6px 0; }
.context,.presence { display:inline-flex; align-items:center; gap:7px; margin:0; }
i { display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--text-muted); }
i.online { background:var(--ink); }
.actions .tool { font-size:13px; }
.columns { display:grid; grid-template-columns:minmax(0,min(var(--watch-width),calc(100% - 288px))) 18px minmax(0,1fr); padding-top:20px; }
.divider { position:relative; cursor:col-resize; touch-action:none; }
.divider::before,.divider::after { content:''; position:absolute; left:50%; background:var(--divider); width:1px; inset-block:0; }
.divider::after { inset-block:44% auto; height:34px; width:3px; border-radius:2px; background:var(--link); }
aside { min-width:0; padding-inline-start:12px; }
aside nav { display:flex; flex-wrap:wrap; gap:4px clamp(10px,1.5vw,22px); border-bottom:1px solid var(--divider); }
aside nav button { font-size:14px; }
aside section { margin:16px 0; }
.watch-meta { display:flex; align-items:baseline; flex-wrap:wrap; justify-content:space-between; gap:4px 16px; padding:12px 0; font-size:13px; color:var(--text-muted); }
.watch-meta details { min-width:0; text-align:end; }.watch-meta p { margin:4px 0; }summary { cursor:pointer; }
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
@media(pointer:coarse) { .actions .tool,aside nav button { min-height:44px; } }
.unavailable { aspect-ratio:16/9; background:var(--input-bg); display:grid; align-content:center; justify-items:center; border-radius:16px; border:1px solid var(--divider); }
@media(max-width:800px){ .columns { display:block; }.divider{display:none}aside{padding:0; margin-top:10px}.room-head{gap:8px}.room-head .row{gap:8px} }
</style>
