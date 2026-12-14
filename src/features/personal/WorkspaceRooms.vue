<script setup lang="ts">
import { ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import CreateRoomDialog from '../rooms/CreateRoomDialog.vue'
import { myRooms, type Summary } from '../rooms/api'
import { message } from '../media/api'
import { useAccountStore } from '../auth/account'

const account = useAccountStore()
const scope = ref<'created' | 'joined'>('created')
const items = ref<Summary[]>([])
const cursor = ref('')
const next = ref('')
const owned = ref<number>()
const limit = ref(3)
const error = ref('')
const busy = ref(false)
const retry = ref(0)
const roomTabs = [
  { id: 'created', label: '我创建的' },
  { id: 'joined', label: '我加入的' },
] as const

function select(value: 'created' | 'joined') {
  scope.value = value
  cursor.value = ''
}

function endedAt(timestamp?: number) {
  if (!timestamp) return ''
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

watch([scope, cursor, retry], async (_, __, cleanup) => {
  const ctrl = new AbortController()
  cleanup(() => ctrl.abort())
  if (!cursor.value) items.value = []
  busy.value = true
  error.value = ''
  try {
    const page = await myRooms(scope.value, cursor.value, ctrl.signal)
    if (!ctrl.signal.aborted) {
      items.value = [...items.value, ...page.items]
      owned.value = page.owned
      limit.value = page.limit
      next.value = page.next
    }
  } catch (cause) {
    if (!ctrl.signal.aborted) error.value = message(cause)
  } finally {
    if (!ctrl.signal.aborted) busy.value = false
  }
}, { immediate: true })
</script>

<template>
  <section class="workspace-rooms" aria-label="我的房间">
    <header class="panel-toolbar">
      <div class="toolbar-main">
        <nav class="room-groups" aria-label="房间分组">
          <AppButton
            v-for="tab in roomTabs"
            :key="tab.id"
            variant="bare"
            class="control-tab"
            :aria-pressed="scope === tab.id"
            @click="select(tab.id)"
          >
            {{ tab.label }}
          </AppButton>
        </nav>
        <p v-if="owned !== undefined" class="room-quota">
          <i aria-hidden="true"></i>
          进行中名额
          <strong>{{ owned }} / {{ limit }}</strong>
        </p>
        <p v-else class="room-quota room-quota--muted">房间按最近活动排列</p>
      </div>
      <div class="create-room-action">
        <CreateRoomDialog><span aria-hidden="true">+</span> 建房共学</CreateRoomDialog>
      </div>
    </header>

    <div v-if="error" class="room-error">
      <span aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5m0 3h.01"/></svg>
      </span>
      <div>
        <strong>暂时没有读到房间</strong>
        <p>{{ error }}</p>
      </div>
      <AppButton variant="plain" @click="retry++">重新读取</AppButton>
    </div>

    <div v-if="busy && !items.length" class="room-loading" role="status">
      <span class="loading-orbit" aria-hidden="true"><i></i></span>
      <div><strong>正在整理房间记录</strong><p>进行中的房间和已归档共学都会显示在这里。</p></div>
    </div>

    <ul v-else-if="items.length" class="room-list">
      <li v-for="room in items" :key="room.id">
        <RouterLink :to="'/rooms/' + room.id">
          <span class="room-glyph" :class="{ 'is-active': room.status === 'active' }" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="m4 11 8-7 8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1Z"/></svg>
          </span>
          <span class="room-copy">
            <strong>{{ room.name }}</strong>
            <small>
              <span>{{ account.user?.id === room.owner_id ? '房主' : '成员' }}</span>
              <span>{{ room.member_count }} 人</span>
              <span v-if="room.ended_at_ms">{{ endedAt(room.ended_at_ms) }} 归档</span>
            </small>
          </span>
          <span class="room-side">
            <span class="room-state" :class="{ 'is-active': room.status === 'active' }">
              <i aria-hidden="true"></i>{{ room.status === 'active' ? '进行中' : '已结束' }}
            </span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
          </span>
        </RouterLink>
      </li>
    </ul>

    <div v-else-if="!error" class="room-empty empty-panel">
      <span aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="m4 11 8-7 8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1Z"/><path d="M9 21v-4m6 4v-4"/></svg>
      </span>
      <strong>{{ scope === 'created' ? '还没有创建房间' : '还没有加入房间' }}</strong>
      <p>{{ scope === 'created' ? '选一部有权播放的视频，和同伴从同一进度开始。' : '收到邀请链接后，加入的共学会出现在这里。' }}</p>
      <CreateRoomDialog v-if="scope === 'created'">创建第一间</CreateRoomDialog>
      <RouterLink v-else class="app-button" data-variant="primary" to="/library">去片库看看</RouterLink>
    </div>

    <AppButton
      v-if="next"
      variant="plain"
      class="load-more"
      :busy="busy"
      @click="cursor = next"
    >
      加载更多房间
    </AppButton>
  </section>
</template>

<style scoped>
.workspace-rooms { min-width: 0; }
.panel-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--divider);
}
.toolbar-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px 16px;
  min-width: 0;
}
.room-groups {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--divider);
  border-radius: 6px;
  background: color-mix(in srgb, var(--surface) 28%, transparent);
}
.room-groups .control-tab {
  min-height: 26px;
  padding: 2px 9px;
  border: 0;
  border-radius: 4px;
  color: var(--text-muted);
  font-size: 10px;
  font-weight: 500;
}
.room-groups .control-tab[aria-pressed="true"] {
  background: var(--selection);
  color: var(--text);
  font-weight: 650;
}
.room-quota {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--text-muted);
  font-size: 10px;
  white-space: nowrap;
}
.room-quota i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ink);
}
.room-quota strong {
  color: var(--text);
  font: 600 10px/1.4 Consolas, monospace;
}
.room-quota--muted { opacity: .72; }
.create-room-action :deep(.app-button) {
  min-height: 32px;
  padding: 4px 11px;
  border-radius: 6px;
  font-size: 11px;
}
.room-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.room-list li + li { border-top: 1px solid var(--divider); }
.room-list a {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-height: 62px;
  padding: 11px 2px;
  color: var(--text);
  text-decoration: none;
}
.room-glyph {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 1px solid var(--divider);
  border-radius: 7px;
  color: var(--text-muted);
  background: color-mix(in srgb, var(--surface) 46%, transparent);
}
.room-glyph.is-active {
  border-color: color-mix(in srgb, var(--ink) 44%, var(--divider));
  color: var(--ink);
  background: color-mix(in srgb, var(--published-bg) 70%, transparent);
}
.room-glyph svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.room-copy { display: grid; min-width: 0; gap: 2px; }
.room-copy strong {
  overflow: hidden;
  font-size: 12px;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.room-copy small {
  display: flex;
  flex-wrap: wrap;
  color: var(--text-muted);
  font-size: 9px;
}
.room-copy small span + span::before {
  content: '·';
  padding-inline: 6px;
  color: var(--divider);
}
.room-side { display: flex; align-items: center; gap: 12px; }
.room-state {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--text-muted);
  font-size: 9px;
  white-space: nowrap;
}
.room-state i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}
.room-state.is-active { color: var(--ink); }
.room-side > svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.room-error {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 12px 2px;
  border-bottom: 1px solid var(--divider);
  color: var(--danger-text);
}
.room-error > span {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
}
.room-error svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.room-error strong { font-size: 12px; }
.room-error p { margin: 2px 0 0; color: var(--text-muted); font-size: 10px; }
.room-error :deep(.app-button) {
  min-height: 30px;
  padding: 3px 9px;
  border-radius: 5px;
  font-size: 10px;
}
.room-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 260px;
  padding: 32px 16px;
  text-align: start;
}
.room-loading strong { font-size: 12px; }
.room-loading p { margin: 2px 0 0; color: var(--text-muted); font-size: 10px; line-height: 1.55; }
.loading-orbit {
  display: grid;
  flex: none;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--divider);
  border-radius: 50%;
}
.loading-orbit i {
  width: 14px;
  height: 14px;
  border: 2px solid var(--link);
  border-right-color: transparent;
  border-radius: 50%;
}
.empty-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 330px;
  padding: 40px 16px;
  text-align: center;
}
.empty-panel > span {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  margin-bottom: 3px;
  border: 1px solid var(--divider);
  border-radius: 7px;
  color: var(--text-muted);
  background: color-mix(in srgb, var(--surface) 46%, transparent);
}
.empty-panel > span svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.empty-panel strong { font-size: 12px; line-height: 1.5; }
.empty-panel p {
  max-width: 430px;
  margin: 0;
  color: var(--text-muted);
  font-size: 10px;
  line-height: 1.6;
}
.empty-panel :deep(.app-button),
.empty-panel > .app-button {
  min-height: 32px;
  padding: 4px 11px;
  margin-top: 8px;
  border-radius: 6px;
  font-size: 11px;
}
.load-more {
  display: flex;
  margin: 12px auto 0;
  font-size: 10px;
}
@media (hover: hover) {
  .room-list a:hover { color: var(--link); }
}
@media (prefers-reduced-motion: no-preference) {
  .loading-orbit i { animation: room-spin .8s linear infinite; }
  @keyframes room-spin { to { transform: rotate(360deg); } }
}
@media (max-width: 620px) {
  .panel-toolbar { align-items: flex-start; }
  .toolbar-main { flex: 1 1 auto; }
  .room-quota { white-space: normal; }
  .room-side { gap: 4px; }
  .room-state { font-size: 0; }
  .room-state i { width: 6px; height: 6px; }
  .room-error { grid-template-columns: auto minmax(0, 1fr); }
  .room-error :deep(.app-button) { grid-column: 1 / -1; justify-self: start; }
  .empty-panel { min-height: 280px; }
}
@media (max-width: 430px) {
  .panel-toolbar { flex-wrap: wrap; }
  .create-room-action { width: 100%; }
  .create-room-action :deep(.app-button) { width: 100%; }
  .room-glyph { width: 31px; height: 31px; border-radius: 6px; }
  .empty-panel :deep(.app-button),
  .empty-panel > .app-button { width: 100%; max-width: 190px; }
}
</style>
