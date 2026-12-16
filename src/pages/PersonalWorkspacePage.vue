<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, useTemplateRef, watch, type Component } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import WorkspaceNotes from '../features/personal/WorkspaceNotes.vue'
import WorkspaceRooms from '../features/personal/WorkspaceRooms.vue'
import WorkspaceVideos from '../features/personal/WorkspaceVideos.vue'
import WorkspacePreferences from '../features/personal/WorkspacePreferences.vue'
import StudyList from '../features/personal/StudyList.vue'
import AccountSecurity from '../features/personal/AccountSecurity.vue'
import ReportsPanel from '../features/operations/ReportsPanel.vue'
import { useAccountStore } from '../features/auth/account'
import { myRooms } from '../features/rooms/api'
import { listVideos } from '../features/media/api'
import { notes } from '../features/notes/api'
import '../styles/workspace.css'

type SectionKey = 'rooms' | 'videos' | 'notes' | 'history' | 'favorites' | 'preferences' | 'security' | 'reports'

interface WorkspaceSection {
  key: SectionKey
  routeName: string
  to: string
  label: string
  icon: readonly string[]
  group: 'space' | 'safety'
}

interface PanelHandle {
  openUpload?: () => void
  openComposer?: () => void
}

interface WorkspaceSummary {
  roomsOwned?: number
  roomsLimit?: number
  videos?: number
  notes?: number
  notesMore?: boolean
}

const account = useAccountStore()
const route = useRoute()

const sections: readonly WorkspaceSection[] = [
  {
    key: 'rooms',
    routeName: 'my-rooms',
    to: '/me/rooms',
    label: '房间与归档',
    group: 'space',
    icon: ['M3.5 10.5 12 3l8.5 7.5V20a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1Z'],
  },
  {
    key: 'videos',
    routeName: 'my-videos',
    to: '/me/videos',
    label: '我的视频',
    group: 'space',
    icon: ['M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5Z', 'M10 9l5 3-5 3Z'],
  },
  {
    key: 'notes',
    routeName: 'notes',
    to: '/me/notes',
    label: '笔记与复习',
    group: 'space',
    icon: ['M6 3.5h8l4 4V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20Z', 'M14 3.5v4h4', 'M9 12h6M9 15.5h4'],
  },
  {
    key: 'history',
    routeName: 'study-history',
    to: '/me/history',
    label: '学习记录',
    group: 'space',
    icon: ['M4 12a8 8 0 1 0 2.3-5.6L4 8.5', 'M4 4v4.5h4.5', 'M12 8v4.5l3 1.8'],
  },
  {
    key: 'favorites',
    routeName: 'favorites',
    to: '/me/favorites',
    label: '我的收藏',
    group: 'space',
    icon: ['M6.5 4.5h11a1 1 0 0 1 1 1v15l-6.5-4-6.5 4v-15a1 1 0 0 1 1-1Z'],
  },
  {
    key: 'preferences',
    routeName: 'preferences',
    to: '/me/preferences',
    label: '播放与提示',
    group: 'safety',
    icon: ['M4 7h10M18 7h2M4 17h2M10 17h10', 'M16 5a2 2 0 1 0 0 4a2 2 0 1 0 0-4', 'M8 15a2 2 0 1 0 0 4a2 2 0 1 0 0-4'],
  },
  {
    key: 'security',
    routeName: 'account-security',
    to: '/me/security',
    label: '账号安全',
    group: 'safety',
    icon: ['M12 3 4.5 6v5.5c0 4.5 3 7.8 7.5 9.5 4.5-1.7 7.5-5 7.5-9.5V6Z', 'm9 12 2.2 2.2L15.4 10'],
  },
  {
    key: 'reports',
    routeName: 'my-reports',
    to: '/me/reports',
    label: '我的举报',
    group: 'safety',
    icon: ['M6 21V4', 'M6 5h11l-2 4 2 4H6'],
  },
]

const groups = [
  { key: 'space', label: '学习空间', items: sections.filter(section => section.group === 'space') },
  { key: 'safety', label: '偏好与安全', items: sections.filter(section => section.group === 'safety') },
] as const

const active = computed<SectionKey>(() => sections.find(section => section.routeName === route.name)?.key ?? 'rooms')
const current = computed(() => sections.find(section => section.key === active.value) ?? sections[0])
const displayName = computed(() => account.user?.nickname || '我')
const initial = computed(() => Array.from(account.user?.nickname ?? '我')[0] ?? '我')

const panel = computed<Component>(() => {
  switch (active.value) {
    case 'videos': return WorkspaceVideos
    case 'notes': return WorkspaceNotes
    case 'history':
    case 'favorites': return StudyList
    case 'preferences': return WorkspacePreferences
    case 'security': return AccountSecurity
    case 'reports': return ReportsPanel
    default: return WorkspaceRooms
  }
})

const panelProps = computed(() => {
  if (active.value === 'videos') return { embedded: true }
  if (active.value === 'notes') return { showCreate: false }
  return {}
})

const activePanel = useTemplateRef<PanelHandle>('activePanel')

const headerAction = computed(() => {
  if (active.value === 'videos') return { kind: 'videos' as const, label: '上传 MP4' }
  if (active.value === 'notes') return { kind: 'notes' as const, label: '新建笔记' }
  return null
})

function runHeaderAction() {
  if (active.value === 'videos') activePanel.value?.openUpload?.()
  else if (active.value === 'notes') activePanel.value?.openComposer?.()
}

const summary = ref<WorkspaceSummary>({})
let summaryCtrl: AbortController | undefined

async function loadSummary() {
  const actor = account.user?.id
  summaryCtrl?.abort()
  summaryCtrl = undefined
  if (!actor) {
    summary.value = {}
    return
  }
  const ctrl = new AbortController()
  summaryCtrl = ctrl
  const [roomsResult, videosResult, notesResult] = await Promise.allSettled([
    myRooms('created', '', ctrl.signal),
    listVideos(false, ctrl.signal),
    notes(new URLSearchParams({ q: '', room_id: '', asset_id: '', cursor: '' }), ctrl.signal),
  ])
  if (ctrl.signal.aborted || summaryCtrl !== ctrl) return
  const next: WorkspaceSummary = {}
  if (roomsResult.status === 'fulfilled') {
    next.roomsOwned = roomsResult.value.owned
    next.roomsLimit = roomsResult.value.limit
  }
  if (videosResult.status === 'fulfilled') next.videos = videosResult.value.length
  if (notesResult.status === 'fulfilled') {
    next.notes = notesResult.value.items.length
    next.notesMore = !!notesResult.value.next
  }
  summary.value = next
}

const summaryLine = computed(() => {
  const entries = summary.value
  const parts: string[] = []
  if (entries.roomsOwned !== undefined && entries.roomsLimit !== undefined) {
    parts.push(`进行中名额 ${entries.roomsOwned} / ${entries.roomsLimit}`)
  }
  if (entries.videos !== undefined) parts.push(`${entries.videos} 支视频`)
  if (entries.notes !== undefined) parts.push(`${entries.notes}${entries.notesMore ? '+' : ''} 条笔记`)
  return parts.length ? parts.join(' · ') : '正在同步空间数据…'
})

function badgeOf(key: SectionKey) {
  if (key === 'rooms') return summary.value.roomsOwned === undefined ? '' : String(summary.value.roomsOwned)
  if (key === 'videos') return summary.value.videos === undefined ? '' : String(summary.value.videos)
  if (key === 'notes' && summary.value.notes !== undefined) {
    return `${summary.value.notes}${summary.value.notesMore ? '+' : ''}`
  }
  return ''
}

const navRef = useTemplateRef<HTMLElement>('navRef')
const indicatorReady = ref(false)
const indicatorStyle = ref<Record<string, string>>({ opacity: '0' })
let navObserver: ResizeObserver | undefined

function positionIndicator() {
  const nav = navRef.value
  if (!nav) return
  const target = nav.querySelector<HTMLElement>('.nav-item.is-active')
  if (!target) return
  const { left, top } = offsetWithin(target, nav)
  indicatorStyle.value = {
    width: `${target.offsetWidth}px`,
    height: `${target.offsetHeight}px`,
    transform: `translate3d(${left}px, ${top}px, 0)`,
  }
}

function offsetWithin(target: HTMLElement, container: HTMLElement) {
  let left = 0
  let top = 0
  let current: HTMLElement | null = target
  while (current && current !== container) {
    left += current.offsetLeft
    top += current.offsetTop
    const parent: Element | null = current.offsetParent
    current = parent instanceof HTMLElement ? parent : null
  }
  return { left, top }
}

function revealActive() {
  const nav = navRef.value
  const target = nav?.querySelector<HTMLElement>('.nav-item.is-active')
  if (!nav || !target || nav.scrollWidth <= nav.clientWidth + 2) return
  const { left: targetLeft } = offsetWithin(target, nav)
  const left = targetLeft - (nav.clientWidth - target.offsetWidth) / 2
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  nav.scrollTo({ left: Math.max(0, left), behavior: reduceMotion ? 'auto' : 'smooth' })
}

function scheduleIndicator() {
  void nextTick(() => {
    requestAnimationFrame(() => {
      positionIndicator()
    })
  })
}

watch(() => account.user?.id, () => {
  void loadSummary()
}, { immediate: true })

watch(() => route.name, () => {
  void loadSummary()
  void nextTick(() => {
    requestAnimationFrame(() => {
      positionIndicator()
      revealActive()
    })
  })
})

watch(summary, () => {
  scheduleIndicator()
}, { deep: true })

onMounted(() => {
  requestAnimationFrame(() => {
    positionIndicator()
    requestAnimationFrame(() => {
      indicatorReady.value = true
      revealActive()
    })
  })
  navObserver = new ResizeObserver(positionIndicator)
  if (navRef.value) navObserver.observe(navRef.value)
  window.addEventListener('resize', positionIndicator)
})

onUnmounted(() => {
  summaryCtrl?.abort()
  navObserver?.disconnect()
  window.removeEventListener('resize', positionIndicator)
})
</script>

<template>
  <main class="personal-workspace">
    <div class="workspace-shell">
      <div class="workspace-layout">
        <aside class="workspace-sidebar">
          <nav
            ref="navRef"
            class="workspace-nav"
            aria-label="学习空间导航"
          >
            <span
              class="nav-indicator"
              :class="{ 'is-ready': indicatorReady }"
              :style="indicatorStyle"
              aria-hidden="true"
            ></span>
            <div
              v-for="group in groups"
              :key="group.key"
              class="nav-group"
            >
              <span class="nav-group-label">{{ group.label }}</span>
              <RouterLink
                v-for="section in group.items"
                :key="section.key"
                :to="section.to"
                class="nav-item"
                :class="{ 'is-active': active === section.key }"
                :aria-current="active === section.key ? 'page' : undefined"
                :data-section="section.key"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    v-for="(path, index) in section.icon"
                    :key="index"
                    :d="path"
                  />
                </svg>
                <span class="nav-label">{{ section.label }}</span>
                <span
                  v-if="badgeOf(section.key)"
                  class="nav-badge"
                  aria-hidden="true"
                >{{ badgeOf(section.key) }}</span>
              </RouterLink>
            </div>
          </nav>
        </aside>

        <div class="workspace-main">
          <header class="workspace-header">
            <div class="profile-identity">
              <span class="profile-avatar" aria-hidden="true">{{ initial }}</span>
              <div class="profile-copy">
                <div class="profile-title">
                  <h1>{{ displayName }}的学习空间</h1>
                  <span class="online-pill"><i aria-hidden="true"></i>在线</span>
                </div>
                <p class="profile-summary">{{ summaryLine }}</p>
              </div>
            </div>
            <div class="profile-actions">
              <AppButton
                v-if="headerAction"
                class="header-action"
                @click="runHeaderAction"
              >
                <svg v-if="headerAction.kind === 'videos'" viewBox="0 0 18 18" aria-hidden="true">
                  <path d="M9 12V3m-3 3 3-3 3 3M3 12v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2"/>
                </svg>
                <svg v-else viewBox="0 0 18 18" aria-hidden="true">
                  <path d="M9 3v12M3 9h12"/>
                </svg>
                {{ headerAction.label }}
              </AppButton>
            </div>
          </header>

          <section class="workspace-content" :aria-label="current.label">
            <Transition name="workspace-view" mode="out-in">
              <component
                :is="panel"
                :key="active"
                ref="activePanel"
                v-bind="panelProps"
              />
            </Transition>
          </section>
        </div>
      </div>
    </div>
  </main>
</template>

<style scoped>
.personal-workspace {
  width: min(calc(100% - 48px), 1160px);
  margin: 22px auto 64px;
  overflow-wrap: anywhere;
}

.workspace-layout {
  display: grid;
  grid-template-columns: 194px minmax(0, 1fr);
  align-items: start;
  gap: clamp(20px, 2.6vw, 36px);
  min-width: 0;
}

.workspace-sidebar {
  position: sticky;
  top: 20px;
  min-width: 0;
}

.workspace-nav {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 13px;
  min-width: 0;
  padding: 4px;
  border-radius: 16px;
}

.nav-indicator {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 0;
  border: 1px solid var(--ws-border);
  border-radius: 11px;
  background: var(--ws-card);
  box-shadow: var(--ws-active-shadow);
  opacity: 0;
  pointer-events: none;
  will-change: transform, width, height;
}

.nav-indicator.is-ready {
  opacity: 1;
  transition:
    transform 360ms cubic-bezier(.22, 1.26, .36, 1),
    width 280ms var(--ease),
    height 280ms var(--ease),
    opacity 160ms ease;
}

.nav-group {
  position: relative;
  z-index: 1;
  display: grid;
  gap: 3px;
  min-width: 0;
}

.nav-group-label {
  padding: 5px 10px 6px;
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 550;
  letter-spacing: .02em;
  line-height: 1.4;
}

.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  min-height: 36px;
  padding: 0 10px;
  border-radius: 11px;
  color: var(--text-muted);
  font-size: 12.5px;
  font-weight: 550;
  line-height: 1.2;
  text-decoration: none;
  transition: color 180ms ease, transform 140ms var(--ease);
}

.nav-item svg {
  flex: none;
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: .76;
  transition: opacity 180ms ease, color 180ms ease;
}

.nav-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nav-badge {
  flex: none;
  min-width: 18px;
  margin-left: auto;
  padding: 1px 5px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--selection) 72%, transparent);
  color: var(--text-muted);
  font: 600 10px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  text-align: center;
}

.nav-item.is-active {
  color: var(--text);
  font-weight: 650;
}

.nav-item.is-active svg {
  color: var(--link);
  opacity: 1;
}

.nav-item.is-active .nav-badge {
  background: var(--selection);
  color: var(--link);
}

@media (hover: hover) {
  .nav-item:not(.is-active):hover { color: var(--text); }
  .nav-item:not(.is-active):hover svg { opacity: 1; }
}

.nav-item:active { transform: scale(.97); }

.workspace-main {
  min-width: 0;
}

.workspace-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-width: 0;
  padding: 2px 0 16px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--ws-border);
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
  width: 40px;
  height: 40px;
  border-radius: 12px;
  color: #fff;
  background: linear-gradient(150deg, #4b93f4, #246fe4 58%, #5f52cd);
  box-shadow: inset 0 1px 0 #ffffff59, 0 8px 18px -12px #246fe480;
  font-size: 17px;
  font-weight: 700;
}

.profile-copy { min-width: 0; }

.profile-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.profile-title h1 {
  margin: 0;
  font-size: clamp(18px, 2vw, 21px);
  font-weight: 700;
  line-height: 1.35;
  letter-spacing: -.025em;
}

.online-pill {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--published-bg) 88%, transparent);
  color: var(--ink);
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1;
}

.online-pill i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.profile-summary {
  margin: 3px 0 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}

.profile-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
}

.header-action svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.workspace-content {
  min-width: 0;
  min-height: 460px;
}

.workspace-view-enter-active {
  transition: opacity 240ms ease, transform 260ms cubic-bezier(.16, 1, .3, 1);
}

.workspace-view-leave-active {
  transition: opacity 120ms ease, transform 120ms ease;
}

.workspace-view-enter-from {
  opacity: 0;
  transform: translateY(8px);
}

.workspace-view-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media (max-width: 860px) {
  .personal-workspace {
    width: min(calc(100% - 32px), 1160px);
    margin-top: 16px;
  }

  .workspace-layout {
    grid-template-columns: 168px minmax(0, 1fr);
    gap: 18px;
  }
}

@media (max-width: 760px) {
  .workspace-layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }

  .workspace-sidebar {
    top: 8px;
    z-index: 20;
  }

  .workspace-nav {
    flex-direction: row;
    align-items: center;
    gap: 0;
    padding: 5px;
    overflow-x: auto;
    border: 1px solid var(--ws-border);
    border-radius: 14px;
    background: color-mix(in srgb, var(--surface) 92%, transparent);
    box-shadow: 0 10px 28px -22px light-dark(rgb(15 23 42 / .35), rgb(0 0 0 / .7));
    backdrop-filter: blur(16px) saturate(1.06);
    scrollbar-width: none;
  }

  .workspace-nav::-webkit-scrollbar { display: none; }

  .nav-group {
    display: flex;
    flex: none;
    flex-direction: row;
    align-items: center;
    gap: 2px;
  }

  .nav-group + .nav-group {
    margin-left: 5px;
    padding-left: 5px;
    border-left: 1px solid var(--ws-border);
  }

  .nav-group-label { display: none; }

  .nav-item {
    min-height: 34px;
    padding: 0 10px;
    font-size: 12px;
    white-space: nowrap;
  }

  .nav-badge { margin-left: 2px; }

  .workspace-header {
    flex-wrap: wrap;
    gap: 12px;
    padding-bottom: 14px;
    margin-bottom: 14px;
  }

  .workspace-content { min-height: 380px; }
}

@media (max-width: 420px) {
  .personal-workspace {
    width: calc(100% - 24px);
    margin-bottom: 48px;
  }

  .profile-actions { width: 100%; }
  .header-action { flex: 1 1 auto; }
  .profile-avatar { width: 36px; height: 36px; border-radius: 10px; }
}

@media (prefers-reduced-motion: reduce) {
  .nav-indicator.is-ready,
  .nav-item,
  .workspace-view-enter-active,
  .workspace-view-leave-active { transition: none; }
}
</style>
