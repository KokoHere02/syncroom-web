<script setup lang="ts">
import { computed,defineAsyncComponent,ref } from 'vue'
import { useRoute } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import ConfirmDialog from '../components/ui/ConfirmDialog.vue'
import RoomInvites from '../features/rooms/RoomInvites.vue'
import { useRoomSession } from '../features/rooms/useRoomSession'
import { message } from '../features/media/api'
import '../features/rooms/rooms.css'
const id = String(useRoute().params.id)
const { snapshot,connection,error,send } = useRoomSession(id)
const owner = computed(() => snapshot.value?.self.role === 'owner')
const live = computed(() => connection.value === '已连接')
const modal = ref<'settings' | 'end' | ''>('')
const draft = ref({name:'',description:'',capacity:10,join_policy:'invite_only'})
const version = ref(0)
const busy = ref(false)
const feedback = ref('')
const RoomPlayer = defineAsyncComponent(() => import('../features/media/RoomPlayer.vue'))
const tab = ref('members')
const desk = ref<HTMLElement>()
const watchWidth = ref(68)
function resize(event: PointerEvent) {
  const box = desk.value?.getBoundingClientRect()
  if (box && (event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId)) {
    watchWidth.value = Math.min(76, Math.max(50, (event.clientX - box.left) / box.width * 100))
  }
}
const capabilities = [{key:'play_pause',label:'播放与暂停'},{key:'seek',label:'拖动进度'},{key:'rate',label:'修改倍速'},{key:'annotate',label:'画面批注'}]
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
    if (modal.value === 'end') await send('room.end')
    else await send('room.settings.update',{...draft.value,expected_settings_version:version.value})
    modal.value = ''; feedback.value = ''
  } catch (e) { feedback.value = message(e) }
  finally { busy.value = false }
}
</script>
<template>
  <main class="room-page">
    <RouterLink to="/me/rooms">‹ 我的房间</RouterLink><p v-if="error" role="alert">{{ error }}</p>
    <template v-if="snapshot">
      <header class="room-head"><div><p class="context"><i :class="{ online:live }"></i>{{ snapshot.status === 'ended' ? '共学已归档' : '共学房间' }} · {{ connection }}</p><h1>{{ snapshot.name }}</h1>
        <p v-if="snapshot.description" class="muted">{{ snapshot.description }}</p></div>
        <div v-if="owner && snapshot.status === 'active'" class="row actions"><AppButton @click="tab = 'invites'">邀请成员</AppButton><AppButton class="tool" variant="plain" :disabled="!live" @click="edit">房间设置</AppButton><AppButton class="tool end" variant="plain" :disabled="!live" @click="feedback = ''; modal = 'end'">结束并归档</AppButton></div>
      </header>
      <div ref="desk" class="columns" :style="{ '--watch-width': watchWidth + '%' }">
        <div class="watch-pane">
          <RoomPlayer v-if="snapshot.self.can_watch && snapshot.media_version_id" :key="snapshot.media_version_id" :room-id="id" :video="{ title:snapshot.title,version_id:snapshot.media_version_id }"/>
          <div v-else class="unavailable"><strong>当前片源不可观看</strong><p>请联系片源所有者获取观看权</p></div>
          <div class="watch-meta">
            <span>{{ owner ? '房主' : '成员' }} · {{ snapshot.members.length }}/{{ snapshot.capacity }} 人</span>
            <details><summary>房间信息</summary><p>房间 ID · {{ id }}</p></details>
          </div>
        </div>
        <div class="divider" role="separator" tabindex="0" aria-label="调整播放器宽度" aria-orientation="vertical" :aria-valuenow="Math.round(watchWidth)" :aria-valuemin="50" :aria-valuemax="76" @pointerdown="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId)" @pointermove="resize" @keydown.left.prevent="watchWidth=Math.max(50,watchWidth-2)" @keydown.right.prevent="watchWidth=Math.min(76,watchWidth+2)"></div>
        <aside><nav aria-label="房间面板"><AppButton v-for="t in [{key:'members',name:'成员'},{key:'rights',name:'我的权限'},...(owner && snapshot.status === 'active' ? [{key:'invites',name:'邀请'}] : [])]" :key="t.key" variant="plain" :aria-pressed="tab===t.key" @click="tab=t.key">{{ t.name }}</AppButton></nav>
          <section v-if="tab==='rights'"><h2>我的操作权限</h2><p class="muted">以下权限用于房间共同操作。</p><ul class="list"><li v-for="c in capabilities" :key="c.key"><b>{{ c.label }}</b><span>{{ snapshot.self.capabilities[c.key] ? '已授权' : snapshot.self.reason }}</span></li></ul></section>
          <RoomInvites v-else-if="tab==='invites' && owner && snapshot.status==='active'" :id="id" :seq="snapshot.last_seq" :share="snapshot.share_target" :access="snapshot.media_access" :paused="snapshot.join_policy==='paused'" :set-paused="setInvitesPaused"/>
          <section v-else><h2>房间成员 <small>{{ snapshot.members.length }}</small></h2><ul class="list"><li v-for="m in snapshot.members" :key="m.user_id"><span class="avatar" aria-hidden="true">{{ Array.from(m.nickname)[0] }}</span><div><b>{{ m.nickname }}</b><small>{{ m.user_id === snapshot.owner_id ? '房主' : '成员' }}</small></div><span class="presence"><i :class="{online:live && m.presence==='online'}"></i>{{ snapshot.status === 'ended' ? '已归档' : !live ? '待刷新' : m.presence === 'online' ? '在线' : m.presence === 'reconnecting' ? '暂时断线' : '离线' }}</span></li></ul></section>
        </aside>
      </div>
      <ConfirmDialog :open="!!modal" :busy="busy" :title="modal === 'end' ? '结束并归档' : '保存房间设置'" :description="modal === 'end' ? '所有邀请将停止接纳成员。房间转为只读，并释放一个房主名额。' : '设置对本房间的所有成员生效。'" @update:open="v => { if (!v) modal = '' }" @confirm="confirm">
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
.room-page { max-width:1600px; padding-top:18px; }
.room-page > a,.context,.presence,small,summary { font-size:13px; color:var(--text-muted); }
.room-head { border-bottom:1px solid var(--divider); padding:16px 0; }
.room-head { display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; }
.room-head h1 { font-size:clamp(24px,3vw,38px); letter-spacing:-.03em; line-height:1.25; margin:6px 0; }
.context,.presence { display:inline-flex; align-items:center; gap:7px; margin:0; }
i { display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--text-muted); }
i.online { background:var(--ink); }
.actions .tool { border:1px solid var(--divider); padding:8px 12px; border-radius:8px; background:var(--surface); }
.end { color:var(--error); }
.columns { display:grid; grid-template-columns:minmax(0,var(--watch-width)) 20px minmax(0,1fr); padding-top:20px; }
.divider { position:relative; cursor:col-resize; touch-action:none; }
.divider::before,.divider::after { content:''; position:absolute; left:50%; background:var(--divider); width:1px; inset-block:0; }
.divider::after { inset-block:44% auto; height:34px; width:3px; border-radius:2px; background:var(--link); }
aside { min-width:0; padding-inline-start:12px; }
aside nav { display:flex; gap:16px; border-bottom:1px solid var(--divider); }
aside nav button { padding:8px 0; border-bottom:2px solid transparent; color:var(--text-muted); }
aside nav [aria-pressed=true] { border-color:var(--link); color:var(--text); font-weight:650; }
aside section { margin:16px 0; }
.watch-meta { display:flex; align-items:baseline; flex-wrap:wrap; justify-content:space-between; gap:4px 16px; padding:12px 0; font-size:13px; color:var(--text-muted); }
.watch-meta details { min-width:0; text-align:end; }.watch-meta p { margin:4px 0; }summary { cursor:pointer; }
.avatar { display:grid; place-items:center; width:36px; height:36px; border-radius:50%; background:var(--published-bg); color:var(--text-accent); font-weight:700; }
.presence { margin-left:auto; }li small { display:block; }
.unavailable { aspect-ratio:16/9; background:var(--input-bg); display:grid; align-content:center; justify-items:center; border-radius:16px; border:1px solid var(--divider); }
@media(max-width:800px){ .columns { display:block; }.divider{display:none}aside{padding:0}.room-head{gap:8px}.room-head .row{gap:8px} }
</style>
