<script setup lang="ts">
import { ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import CreateRoomDialog from '../rooms/CreateRoomDialog.vue'
import { myRooms, type Summary } from '../rooms/api'
import { message } from '../media/api'
import { useAccountStore } from '../auth/account'

const account = useAccountStore()
const scope = ref('created')
const items = ref<Summary[]>([])
const cursor = ref('')
const next = ref('')
const owned = ref<number>()
const limit = ref(3)
const error = ref('')
const busy = ref(false)
const retry = ref(0)
const roomTabs = [
  { value: 'created', label: '我创建的' },
  { value: 'joined', label: '我加入的' },
] as const

function endedAt(timestamp?: number) {
  if (!timestamp) return ''
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

watch(scope, () => {
  cursor.value = ''
  next.value = ''
  items.value = []
}, { flush: 'sync' })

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
        <SlidingSegmented
          v-model="scope"
          :options="roomTabs"
          label="房间分组"
        />
        <p v-if="owned !== undefined" class="room-quota">
          <i aria-hidden="true"></i>
          进行中名额
          <strong>{{ owned }} / {{ limit }}</strong>
        </p>
        <p v-else class="room-quota room-quota--muted">房间按最近活动排列</p>
      </div>
      <div class="create-room-action">
        <CreateRoomDialog><span aria-hidden="true">+</span> 建房共看</CreateRoomDialog>
      </div>
    </header>

    <div v-if="error" class="room-error workspace-stagger-item" :style="{ '--stagger-index': 0 }" role="alert">
      <span class="state-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5m0 3h.01"/></svg>
      </span>
      <div class="state-copy">
        <strong>暂时没有读到房间</strong>
        <p>{{ error }}</p>
      </div>
      <AppButton variant="plain" @click="retry++">重新读取</AppButton>
    </div>

    <div v-if="busy && !items.length" class="room-loading state-card workspace-stagger-item" :style="{ '--stagger-index': 0 }" role="status">
      <span class="loading-orbit" aria-hidden="true"><i></i></span>
      <div class="state-copy">
        <strong>正在整理房间记录</strong>
        <p>进行中的房间和已归档房间都会显示在这里。</p>
      </div>
    </div>

    <ul v-else-if="items.length" class="room-list">
      <li
        v-for="(room, index) in items"
        :key="room.id"
        class="workspace-stagger-item"
        :style="{ '--stagger-index': Math.min(index + 1, 8) }"
      >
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
            <svg class="room-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
          </span>
        </RouterLink>
      </li>
    </ul>

    <div
      v-else-if="!error"
      class="room-empty empty-panel workspace-stagger-item"
      :style="{ '--stagger-index': 1 }"
    >
      <span class="state-icon state-icon--lg" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="m4 11 8-7 8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1Z"/><path d="M9 21v-4m6 4v-4"/></svg>
      </span>
      <strong>{{ scope === 'created' ? '还没有创建房间' : '还没有加入房间' }}</strong>
      <p>{{ scope === 'created' ? '选一部有权播放的视频，和同伴从同一进度开始。' : '收到邀请链接后，加入的房间会出现在这里。' }}</p>
      <CreateRoomDialog v-if="scope === 'created'">创建第一间</CreateRoomDialog>
      <RouterLink v-else class="app-button" data-variant="plain" to="/library">去片库看看</RouterLink>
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
.workspace-rooms {
  display: grid;
  gap: 14px;
  min-width: 0;
}

.panel-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 14px;
  min-width: 0;
}

.toolbar-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 9px 12px;
  min-width: 0;
}

.room-quota {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  margin: 0;
  padding: 3px 11px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 999px;
  background: var(--ws-card-soft, transparent);
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.3;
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
  font: 650 11px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.room-quota--muted { opacity: .78; }

.create-room-action :deep(.app-button) {
  min-height: 36px;
  padding: 6px 14px;
  font-size: 12.5px;
}

.room-list {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.room-list li { min-width: 0; }

.room-list a {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 13px;
  min-height: 68px;
  padding: 13px 15px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 15px;
  background: var(--ws-card, var(--surface));
  box-shadow: var(--ws-shadow, none);
  color: var(--text);
  text-decoration: none;
  transition: border-color 180ms ease, transform 200ms var(--ease), box-shadow 220ms var(--ease);
}

.room-glyph {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  color: var(--text-muted);
  background: color-mix(in srgb, var(--selection) 72%, transparent);
}

.room-glyph.is-active {
  color: var(--ink);
  background: color-mix(in srgb, var(--published-bg) 88%, transparent);
}

.room-glyph svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.room-copy {
  display: grid;
  min-width: 0;
  gap: 3px;
}

.room-copy strong {
  overflow: hidden;
  color: var(--text);
  font-size: 13.5px;
  font-weight: 650;
  line-height: 1.45;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.room-copy small {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.5;
}

.room-copy small span + span::before {
  content: '·';
  padding-inline: 6px;
  color: var(--text-muted);
  opacity: .6;
}

.room-side {
  display: flex;
  align-items: center;
  gap: 9px;
}

.room-state {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--selection) 66%, transparent);
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
}

.room-state i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.room-state.is-active {
  background: color-mix(in srgb, var(--published-bg) 88%, transparent);
  color: var(--ink);
}

.room-chevron {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: var(--text-muted);
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 180ms var(--ease);
}

.room-error,
.room-loading {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 76px;
  padding: 16px 18px;
  border: 1px solid var(--ws-border, var(--divider));
  border-radius: 15px;
  background: var(--ws-card, var(--surface));
  box-shadow: var(--ws-shadow, none);
}

.room-error {
  border-color: color-mix(in srgb, var(--error) 24%, var(--ws-border, var(--divider)));
}

.room-error .state-icon {
  color: var(--error);
  background: color-mix(in srgb, var(--error) 10%, transparent);
}

.state-icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  color: var(--text-muted);
  background: color-mix(in srgb, var(--selection) 72%, transparent);
}

.state-icon--lg {
  width: 42px;
  height: 42px;
  border-radius: 13px;
}

.state-icon svg {
  width: 19px;
  height: 19px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.state-copy {
  display: grid;
  flex: 1;
  gap: 2px;
  min-width: 0;
}

.state-copy strong {
  color: var(--text);
  font-size: 13px;
  font-weight: 650;
}

.state-copy p {
  margin: 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.room-error :deep(.app-button),
.room-loading :deep(.app-button) {
  flex: none;
}

.loading-orbit {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: color-mix(in srgb, var(--selection) 72%, transparent);
}

.loading-orbit i {
  width: 16px;
  height: 16px;
  border: 2px solid var(--link);
  border-right-color: transparent;
  border-radius: 50%;
}

.empty-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 290px;
  padding: 38px 18px;
  border: 1px dashed var(--ws-border, var(--divider));
  border-radius: 16px;
  background: color-mix(in srgb, var(--surface) 60%, transparent);
  text-align: center;
}

.empty-panel strong {
  margin-top: 4px;
  font-size: 13.5px;
  font-weight: 650;
  line-height: 1.5;
}

.empty-panel p {
  max-width: 360px;
  margin: 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.empty-panel :deep(.app-button),
.empty-panel > .app-button {
  margin-top: 8px;
  font-size: 12.5px;
}

.load-more {
  justify-self: center;
  margin-top: 2px;
  font-size: 12px;
}

@media (hover: hover) {
  .room-list a:hover {
    border-color: var(--ws-border-strong, var(--divider));
    box-shadow: 0 14px 30px -24px light-dark(rgb(15 23 42 / .3), rgb(0 0 0 / .7));
  }

  .room-list a:hover .room-chevron { transform: translateX(2px); }
}

.room-list a:active { transform: scale(.992); }

@media (prefers-reduced-motion: no-preference) {
  .loading-orbit i { animation: room-spin .8s linear infinite; }
  @keyframes room-spin { to { transform: rotate(360deg); } }
}

@media (max-width: 620px) {
  .panel-toolbar { align-items: flex-start; }
  .toolbar-main { flex: 1 1 auto; }
  .room-quota { white-space: normal; }
  .room-side { gap: 4px; }
  .room-state { font-size: 0; padding: 6px; gap: 0; }
  .room-state i { width: 6px; height: 6px; }
  .room-error { flex-wrap: wrap; }
  .room-error :deep(.app-button) { margin-left: 48px; }
  .empty-panel { min-height: 250px; }
}

@media (max-width: 430px) {
  .create-room-action { flex: 1 1 auto; }
  .create-room-action :deep(.app-button) { width: 100%; }
  .room-list a { padding: 12px; gap: 11px; }
  .room-glyph { width: 33px; height: 33px; border-radius: 10px; }
  .room-chevron { display: none; }
  .empty-panel :deep(.app-button),
  .empty-panel > .app-button { width: 100%; max-width: 190px; }
}

@media (prefers-reduced-motion: reduce) {
  .room-list a,
  .room-chevron { transition: none; }
}
</style>
