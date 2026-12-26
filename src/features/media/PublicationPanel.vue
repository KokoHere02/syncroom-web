<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { mediaPost, message } from './api'
import { actionLabels, findRecipient, grantTarget, type CatalogItem, type Management, type Person } from './library'

const props = defineProps<{ item: CatalogItem; management: Management; review: boolean }>()
const emit = defineEmits<{ changed: [action: string] }>()
const status = computed(() => props.item.publication_status)
const recipient = ref<Person>()
const identifier = ref('')
const roomId = ref('')
const note = ref('')
const pending = ref('')
const target = ref<Person>()
const busy = ref(false)
const error = ref('')
const signal = new AbortController()
onUnmounted(() => signal.abort())
async function lookup() {
  if (busy.value) return
  busy.value = true
  recipient.value = undefined
  error.value = ''
  try { recipient.value = await findRecipient(props.item.id, identifier.value, signal.signal) }
  catch (cause) { if (!signal.signal.aborted) error.value = message(cause) }
  finally { busy.value = false }
}
async function lookupRoom() {
  if (busy.value) return
  busy.value = true; error.value = ''
  try {
    const room = await grantTarget(props.item.id,roomId.value,signal.signal)
    ask('grant_room',{id:room.id,nickname:room.name})
  } catch(e) { error.value = message(e) }
  finally { busy.value = false }
}
function ask(action: string, person?: Person) {
  error.value = ''
  target.value = person
  pending.value = action
  note.value = action === 'submit'
    ? props.item.rights_source ?? ''
    : action === 'delete' && props.review && props.item.status === 'failed'
      ? '清理上传失败视频'
      : ''
}
const needsNote = computed(() => ['submit', 'reject', 'takedown'].includes(pending.value)
  || pending.value === 'delete' && props.review && props.item.status === 'failed')
const pendingTitle = computed(() => pending.value === 'delete' && props.review && props.item.status === 'failed'
  ? '删除失败视频'
  : actionLabels[pending.value] ?? '')
const confirmVariant = computed(() => {
  if (['delete', 'takedown'].includes(pending.value)) return 'danger'
  if (['grant', 'grant_room', 'publish'].includes(pending.value)) return 'allow'
  if (['reject', 'withdraw', 'revoke', 'revoke_room'].includes(pending.value)) return 'caution'
  return 'primary'
})
const explanation = computed(() => {
  const limit = '已签发的播放地址最长仍可使用 15 分钟。'
  switch (pending.value) {
    case 'grant_room': return '允许「' + target.value?.nickname + '」房间的成员观看《' + props.item.title + '》。'
    case 'revoke_room': return '撤销「' + target.value?.nickname + '」的片源观看权。' + limit
    case 'delete': return props.item.status === 'failed'
      ? '删除「' + props.item.title + '」后将从列表移除，并清理已上传的临时文件；后台清理完成前仍会占用存储额度。'
      : '删除《' + props.item.title + '》后将从片库移除，同时解除 ' + props.management.grants.length + ' 项用户授权。' + limit
    case 'revoke': return '撤销 ' + target.value?.nickname + ' 的定向观看权。' + limit
    case 'grant': return '允许 ' + target.value?.nickname + ' 登录后在私有片库中观看此视频。'
    case 'submit': return '请填写授权来源，审核人员将核对视频与发布信息。'
    case 'publish': return '通过后，游客可浏览详情，登录用户可播放。'
    case 'reject': return '投稿人可在操作记录里查看原因并重新提交。'
    case 'takedown': return '视频将从公开片库移除，暂停签发新的播放地址。' + limit
    default: return '视频将退出公开片库或待审队列，已有定向授权保留。'
  }
})
async function confirm() {
  if (busy.value || !pending.value) return
  if (needsNote.value && !note.value.trim()) { error.value = '请填写' + (pending.value === 'submit' ? '授权来源' : '原因'); return }
  busy.value = true
  error.value = ''
  const action = pending.value
  try {
    await mediaPost(props.item.id + '/actions/' + action, { revision: props.management.revision, note: note.value.trim(), target: target.value?.id ?? '' }, signal.signal)
    if (!signal.signal.aborted) { pending.value = ''; emit('changed', action) }
  } catch (cause) { if (!signal.signal.aborted) error.value = message(cause) }
  finally { busy.value = false }
}
</script>
<template>
  <section class="panel">
    <h2>{{ review ? '审核处理' : '发布管理' }}</h2>
    <p v-if="item.rights_source">授权来源 · {{ item.rights_source }}</p>
    <div class="actions" v-if="review">
      <template v-if="status === 'pending'"><AppButton variant="allow" @click="ask('publish')">通过并发布</AppButton><AppButton variant="caution" @click="ask('reject')">退回投稿</AppButton></template>
      <AppButton v-if="status === 'published'" variant="danger" @click="ask('takedown')">下架视频</AppButton>
      <AppButton v-if="item.status === 'failed'" variant="danger" @click="ask('delete')">删除失败视频</AppButton>
    </div>
    <template v-else>
      <div class="actions">
        <AppButton v-if="status === 'pending' || status === 'published'" variant="caution" @click="ask('withdraw')">{{ status === 'pending' ? '撤回投稿' : '撤回公开发布' }}</AppButton>
        <AppButton v-else-if="item.status === 'ready'" @click="ask('submit')">提交公开审核</AppButton>
        <AppButton variant="danger" @click="ask('delete')">删除视频</AppButton>
      </div>
      <h2>定向分享</h2>
      <p>已授权 {{ management.grants.length }} 人。撤销后停止签发新的播放地址，已有地址最长 15 分钟到期。</p>
      <form v-if="item.status === 'ready' && !item.playback_blocked && status !== 'published'" @submit.prevent="lookup">
        <label>接收用户<input v-model.trim="identifier" required maxlength="255" placeholder="完整用户名或用户 ID" :disabled="busy" @input="recipient = undefined" /></label>
        <AppButton type="submit" variant="plain" :busy="busy">查找用户</AppButton>
      </form>
      <div v-if="recipient" class="line"><span>{{ recipient.nickname }}<small>{{ recipient.id }}</small></span><AppButton variant="allow" @click="ask('grant', recipient)">授权观看</AppButton></div>
      <div v-for="person in management.grants" :key="person.id" class="line"><span>{{ person.nickname }}<small>{{ person.id }}</small></span><AppButton variant="caution" @click="ask('revoke', person)">撤销授权</AppButton></div>
      <h2>房间观看授权</h2>
      <form v-if="item.status === 'ready' && !item.playback_blocked && status !== 'published'" @submit.prevent="lookupRoom">
        <label>房间 ID<input v-model.trim="roomId" required maxlength="36" placeholder="填写使用本片的房间 ID" /></label>
        <AppButton type="submit" variant="plain" :busy="busy">确认目标房间</AppButton>
      </form>
      <div v-for="room in management.roomGrants" :key="room.id" class="line"><span>{{ room.name }}<small>{{ room.id }}</small></span><AppButton variant="caution" @click="ask('revoke_room',{id:room.id,nickname:room.name})">撤销房间授权</AppButton></div>
    </template>
    <p v-if="error && !pending" role="alert">{{ error }}</p>
    <details v-if="management.events.length"><summary>操作记录</summary><ul><li v-for="entry in management.events" :key="entry.id"><strong>{{ actionLabels[entry.action] ?? entry.action }}</strong> · {{ entry.actor }} · {{ new Date(entry.at_ms).toLocaleString() }}<p v-if="entry.note">{{ entry.note }}</p></li></ul></details>
    <ConfirmDialog :variant="confirmVariant" :open="!!pending" :busy="busy" :title="pendingTitle" :confirm-label="pendingTitle" :description="explanation" @update:open="value => { if (!value) pending = '' }" @confirm="confirm">
      <label v-if="needsNote">{{ pending === 'submit' ? '授权来源' : '原因' }}<textarea v-model="note" maxlength="500" rows="3" /></label>
      <p v-if="error" role="alert">{{ error }}</p>
    </ConfirmDialog>
  </section>
</template>
<style scoped>
.panel { margin-top: 28px; border-top: 1px solid var(--divider); max-width: 840px; }
h2 { font-size: 18px; margin: 22px 0 8px; }
p, small, details { font-size: 14px; color: var(--text-muted); overflow-wrap: anywhere; }
.actions, form, .line { display: flex; flex-wrap: wrap; align-items: end; gap: 16px; }
.actions { align-items: center; }
[role=alert] { color: var(--error); }
label, small { display: block; } label { font-size: 14px; }
input, textarea { display: block; width: 100%; border: 1px solid var(--divider); color: var(--text); background: var(--input-bg); border-radius: 13px; padding: 8px 12px; font: inherit; }
.line { justify-content: space-between; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--divider); }
small { font-size: 12px; }
details { margin: 22px 0; } summary { cursor: pointer; }
li { padding: 6px 0; } li p { margin: 0; }
</style>
