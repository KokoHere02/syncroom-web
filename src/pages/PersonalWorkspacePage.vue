<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import WorkspaceNotes from '../features/personal/WorkspaceNotes.vue'
import WorkspaceRooms from '../features/personal/WorkspaceRooms.vue'
import WorkspaceVideos from '../features/personal/WorkspaceVideos.vue'
import { useAccountStore } from '../features/auth/account'

const account = useAccountStore()
const route = useRoute()

const sections = [
  {
    key: 'rooms',
    to: '/me/rooms',
    label: '房间与归档',
    icon: 'M3.5 10.5 12 3l8.5 7.5V20a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1ZM9 21v-6h6v6',
  },
  {
    key: 'videos',
    to: '/me/videos',
    label: '我的视频',
    icon: 'M4 5h16v14H4ZM10 9l5 3-5 3Z',
  },
  {
    key: 'notes',
    to: '/me/notes',
    label: '笔记与复习',
    icon: 'M6 3.5h8l4 4V20H6ZM14 3.5v4h4M9 12h6M9 15.5h5',
  },
] as const

const active = computed(() => {
  if (route.name === 'my-videos') return 'videos'
  if (route.name === 'notes') return 'notes'
  return 'rooms'
})
const current = computed(() => sections.find(section => section.key === active.value) ?? sections[0])
const displayName = computed(() => account.user?.nickname || '我')
const panel = computed(() => {
  if (active.value === 'videos') return WorkspaceVideos
  if (active.value === 'notes') return WorkspaceNotes
  return WorkspaceRooms
})
const initial = computed(() => Array.from(account.user?.nickname ?? '我')[0] ?? '我')
</script>

<template>
  <main class="personal-workspace">
    <div class="workspace-shell">
      <header class="workspace-profile">
        <div class="profile-identity">
          <span class="profile-avatar" aria-hidden="true">{{ initial }}</span>
          <div class="profile-copy">
            <div class="profile-title">
              <h1>{{ displayName }}的学习空间</h1>
            </div>
          </div>
        </div>
        <div class="profile-actions">
          <RouterLink to="/me/history">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="10" cy="10" r="7"/>
              <path d="M10 5.7v4.7l3 1.8"/>
            </svg>
            学习记录
          </RouterLink>
          <RouterLink to="/me/security">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <circle cx="10" cy="7" r="3.1"/>
              <path d="M4.6 16c.5-3 2.5-4.5 5.4-4.5s4.9 1.5 5.4 4.5"/>
            </svg>
            账号与偏好
          </RouterLink>
        </div>
      </header>

      <nav class="workspace-tabs" aria-label="个人内容">
        <RouterLink
          v-for="section in sections"
          :key="section.key"
          :to="section.to"
          class="workspace-tab"
          :class="{ 'is-active': active === section.key }"
          :aria-current="active === section.key ? 'page' : undefined"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="section.icon"/></svg>
          <span>{{ section.label }}</span>
        </RouterLink>
      </nav>

      <section class="workspace-content" :aria-label="current.label">
        <Transition name="workspace-panel" mode="out-in">
          <component :is="panel" :key="active" />
        </Transition>
      </section>
    </div>
  </main>
</template>

<style scoped>
.personal-workspace {
  width: min(calc(100% - 32px), 900px);
  margin: clamp(16px, 3vh, 28px) auto 56px;
  overflow-wrap: anywhere;
}
.workspace-shell { min-width: 0; }
.workspace-profile {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 22px;
  padding: 2px 2px 18px;
}
.profile-identity {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.profile-avatar {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 1px solid color-mix(in srgb, var(--button-mid) 58%, var(--divider));
  border-radius: 8px;
  color: #fff;
  background: linear-gradient(145deg, #4b93f4, #246fe4 58%, #5f52cd);
  box-shadow: inset 0 1px 0 #ffffff59;
  font-size: 18px;
  font-weight: 700;
}
.profile-copy { min-width: 0; }
.profile-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 9px;
}
.profile-title h1 {
  margin: 0;
  font-size: clamp(18px, 2.3vw, 21px);
  line-height: 1.35;
  letter-spacing: -.025em;
}
.profile-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
}
.profile-actions a {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid var(--divider);
  border-radius: 6px;
  color: var(--text);
  background: color-mix(in srgb, var(--surface) 22%, transparent);
  font-size: 10px;
  text-decoration: none;
}
.profile-actions svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.45;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.workspace-tabs {
  display: flex;
  align-items: stretch;
  gap: clamp(18px, 3vw, 28px);
  min-width: 0;
  overflow-x: auto;
  border-bottom: 1px solid var(--divider);
  scrollbar-width: none;
}
.workspace-tabs::-webkit-scrollbar { display: none; }
.workspace-tab {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 7px;
  min-height: 42px;
  padding: 0 2px;
  margin-bottom: -1px;
  border-bottom: 2px solid transparent;
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 500;
  text-decoration: none;
}
.workspace-tab svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.45;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.workspace-tab.is-active {
  border-bottom-color: var(--link);
  color: var(--text);
  font-weight: 650;
}
.workspace-content {
  min-width: 0;
  min-height: 500px;
  padding-top: 16px;
}
.workspace-panel-enter-active,
.workspace-panel-leave-active {
  transition: opacity 120ms ease;
}
.workspace-panel-enter-from,
.workspace-panel-leave-to { opacity: 0; }
@media (hover: hover) {
  .workspace-tab:hover,
  .profile-actions a:hover { color: var(--text); }
}
@media (max-width: 680px) {
  .personal-workspace {
    width: calc(100% - 24px);
    margin-top: 14px;
  }
  .workspace-profile {
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 12px;
    padding-bottom: 15px;
  }
  .profile-actions { width: 100%; }
  .profile-actions a { flex: 1 1 0; justify-content: center; }
  .workspace-content { min-height: 430px; padding-top: 14px; }
}
@media (max-width: 380px) {
  .profile-title { gap: 6px; }
  .workspace-tabs { gap: 16px; }
  .workspace-tab { font-size: 10px; }
}
@media (prefers-reduced-motion: reduce) {
  .workspace-panel-enter-active,
  .workspace-panel-leave-active { transition: none; }
}
</style>
