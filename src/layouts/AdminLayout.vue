<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from 'reka-ui'
import AppButton from '../components/ui/AppButton.vue'
import AppPopover from '../components/ui/AppPopover.vue'
import ConfirmDialog from '../components/ui/ConfirmDialog.vue'
import { useTheme } from '../composables/useTheme'
import { useAccountStore } from '../features/auth/account'
import { activeDrafts, clearDrafts, draftCount } from '../features/notes/drafts'
import { settlePageTransition } from '../router/pageScroll'

interface NavigationItem {
  label: string
  to: string
  paths: readonly string[]
  adminOnly?: boolean
}

interface NavigationGroup {
  title: string
  items: readonly NavigationItem[]
}

const NAVIGATION_GROUPS: readonly NavigationGroup[] = [
  {
    title: '工作台',
    items: [
      {
        label: '总览',
        to: '/admin/overview',
        paths: [
          'M4.5 4.5h6v6h-6z',
          'M13.5 4.5h6v6h-6z',
          'M4.5 13.5h6v6h-6z',
          'M13.5 13.5h6v6h-6z',
        ],
      },
    ],
  },
  {
    title: '内容运营',
    items: [
      {
        label: '公共内容',
        to: '/admin/content',
        paths: [
          'M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-11Z',
          'M10 9l5 3-5 3V9Z',
        ],
      },
      {
        label: '学习资源',
        to: '/admin/learning',
        paths: [
          'M4 5.5h6.5A2.5 2.5 0 0 1 13 8v10.5a2.5 2.5 0 0 0-2.5-2.5H4V5.5Z',
          'M20 5.5h-6.5A2.5 2.5 0 0 0 11 8v10.5a2.5 2.5 0 0 1 2.5-2.5H20V5.5Z',
        ],
      },
      {
        label: '片源与线路',
        to: '/admin/playback-cms',
        paths: [
          'M4 5h16v14H4z',
          'M8 9h8',
          'M8 13h5',
          'M17.5 9v.01',
        ],
      },
      {
        label: '举报受理',
        to: '/admin/reports',
        paths: [
          'M6 3v18',
          'M6 5h10l-2 4 2 4H6',
          'M10 13v5',
        ],
      },
      {
        label: '统计数据',
        to: '/admin/statistics',
        paths: [
          'M4 20V10',
          'M12 20V4',
          'M20 20v-7',
          'M2.5 20h19',
        ],
      },
      {
        label: '分类与标签',
        to: '/admin/catalog/terms',
        paths: [
          'M3.5 5.5 12 4l8 8-7.5 8-9-9v-5.5Z',
          'M8.5 8.5h.01',
        ],
      },
      {
        label: '目录同步',
        to: '/admin/catalog/sync',
        paths: [
          'M12 3v18',
          'M5 12h14',
          'M8 8.5 12 4.5l4 4',
        ],
      },
      {
        label: '合集编排',
        to: '/admin/catalog/collections',
        paths: [
          'M5 7h14v12H5z',
          'M8 4h8',
          'M9 11h6',
          'M9 15h6',
        ],
      },
      {
        label: '首页编排',
        to: '/admin/catalog/homepage',
        paths: [
          'M4 5.5h16v13H4z',
          'M4 10h16',
          'M9.5 10v8.5',
        ],
      },
    ],
  },
  {
    title: '平台治理',
    items: [
      {
        label: '用户管理',
        to: '/admin/users',
        adminOnly: true,
        paths: [
          'M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1',
          'M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z',
          'M17 11a3 3 0 0 0 0-6',
          'M21 20v-1a4 4 0 0 0-3-3.9',
        ],
      },
      {
        label: '房间管理',
        to: '/admin/rooms',
        adminOnly: true,
        paths: [
          'M4 7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z',
          'M16 10l4-2.5v9L16 14',
        ],
      },
      {
        label: '规则与配额',
        to: '/admin/rules',
        adminOnly: true,
        paths: [
          'M4 6h6',
          'M14 6h6',
          'M12 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
          'M4 12h10',
          'M18 12h2',
          'M16 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
          'M4 18h3',
          'M11 18h9',
          'M9 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
        ],
      },
      {
        label: '操作审计',
        to: '/admin/audit',
        adminOnly: true,
        paths: [
          'M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2',
          'M9 3h6v4H9z',
          'M8 12h8',
          'M8 16h5',
        ],
      },
    ],
  },
  {
    title: '系统',
    items: [
      {
        label: '账号安全',
        to: '/admin/account',
        paths: [
          'M12 3 4.5 6v5.5c0 4.5 3.1 7.8 7.5 9.5 4.4-1.7 7.5-5 7.5-9.5V6L12 3Z',
          'M9 12l2 2 4-4',
        ],
      },
    ],
  },
]

const route = useRoute()
const router = useRouter()
const account = useAccountStore()
const { isDark, toggleTheme } = useTheme()

const drawerOpen = ref(false)
const accountMenuOpen = ref(false)
const logoutBusy = ref(false)
const logoutError = ref('')
const confirmDraftsOpen = ref(false)
const pendingActorId = ref('')

const canAccessAdmin = computed(() => account.user?.role === 'operator' || account.user?.role === 'admin')
const isAdmin = computed(() => account.user?.role === 'admin')
const navigationGroups = computed(() => NAVIGATION_GROUPS.flatMap((group) => {
  if (!canAccessAdmin.value) return []
  const items = group.items.filter(item => !item.adminOnly || isAdmin.value)
  return items.length ? [{ title: group.title, items }] : []
}))
const currentGroup = computed(() => NAVIGATION_GROUPS.find(group =>
  group.items.some(item => route.path === item.to || route.path.startsWith(item.to + '/')),
)?.title ?? '')
const currentTitle = computed(() => route.meta.title)
const nickname = computed(() => account.user?.nickname || '后台账号')
const initials = computed(() => [...nickname.value].slice(0, 2).join(''))
const roleLabel = computed(() => {
  if (account.user?.role === 'admin') return '平台管理员'
  if (account.user?.role === 'operator') return '运营人员'
  return '后台账号'
})
const themeLabel = computed(() => isDark.value ? '切换为浅色' : '切换为深色')

watch(() => route.fullPath, () => {
  drawerOpen.value = false
  accountMenuOpen.value = false
  logoutError.value = ''
})

watch(accountMenuOpen, (isOpen) => {
  if (isOpen) logoutError.value = ''
})

async function signOut() {
  if (logoutBusy.value) return
  logoutBusy.value = true
  logoutError.value = ''
  const actorId = account.user?.id ?? ''
  let hasDrafts = false
  try {
    hasDrafts = actorId
      ? [...activeDrafts].some(key => key.startsWith(actorId + '/'))
        || (await draftCount(actorId).catch(() => 0)) > 0
      : false
  } catch (cause) {
    logoutError.value = cause instanceof Error ? cause.message : '退出失败，请重试'
    logoutBusy.value = false
    return
  }
  if (hasDrafts) {
    logoutBusy.value = false
    accountMenuOpen.value = false
    pendingActorId.value = actorId
    confirmDraftsOpen.value = true
    return
  }
  await performSignOut(actorId)
}

async function performSignOut(actorId: string) {
  logoutBusy.value = true
  logoutError.value = ''
  try {
    await account.logout()
    let didDraftCleanupFail = false
    if (actorId) {
      try {
        await clearDrafts(actorId)
      } catch {
        didDraftCleanupFail = true
      }
    }
    confirmDraftsOpen.value = false
    accountMenuOpen.value = false
    if (didDraftCleanupFail) {
      await router.replace({ name: 'admin-login', query: { signed_out: 'drafts' } })
    } else {
      await router.replace({ name: 'admin-login' })
    }
  } catch (cause) {
    logoutError.value = cause instanceof Error ? cause.message : '退出失败，请重试'
  } finally {
    logoutBusy.value = false
  }
}

function handleConfirmDrafts(open: boolean) {
  if (logoutBusy.value) return
  confirmDraftsOpen.value = open
  if (!open) {
    logoutError.value = ''
    pendingActorId.value = ''
  }
}

async function confirmSignOut() {
  if (logoutBusy.value) return
  await performSignOut(pendingActorId.value)
}
</script>

<template>
  <div class="admin-shell">
    <a class="skip-link" href="#admin-main">跳到主要内容</a>

    <aside class="admin-sidebar">
      <RouterLink to="/admin/overview" class="brand" aria-label="同幕管理后台首页">
        <span class="logo" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <rect x="2" y="4" width="20" height="16" rx="5" stroke="currentColor" stroke-width="1.8" />
            <path d="m10 8 5 4-5 4z" fill="currentColor" />
          </svg>
        </span>
        <span class="brand-copy">
          <b>同幕</b>
          <small>管理后台</small>
        </span>
      </RouterLink>

      <nav class="sidebar-nav" aria-label="管理后台导航">
        <section v-for="group in navigationGroups" :key="group.title" class="nav-group">
          <h2>{{ group.title }}</h2>
          <RouterLink
            v-for="item in group.items"
            :key="item.to"
            :to="item.to"
            class="nav-link"
            active-class="is-active"
            :aria-current="route.path === item.to || route.path.startsWith(item.to + '/') ? 'page' : undefined"
          >
            <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path v-for="pathData in item.paths" :key="pathData" :d="pathData" />
            </svg>
            <span>{{ item.label }}</span>
          </RouterLink>
        </section>
      </nav>

      <div class="sidebar-account">
        <span class="avatar" aria-hidden="true">{{ initials }}</span>
        <span class="sidebar-account-copy">
          <strong :title="nickname">{{ nickname }}</strong>
          <small>{{ roleLabel }}</small>
        </span>
      </div>
    </aside>

    <div class="admin-workspace">
      <header class="admin-topbar">
        <div class="topbar-inner">
          <div class="topbar-context">
            <DialogRoot v-model:open="drawerOpen">
              <DialogTrigger as-child>
                <AppButton class="menu-button icon-button" variant="bare" aria-label="打开管理导航">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
                    <path d="M4 7h16M4 12h16M4 17h16" />
                  </svg>
                </AppButton>
              </DialogTrigger>
              <DialogPortal to="body">
                <DialogOverlay class="drawer-overlay" />
                <DialogContent class="drawer-content">
                  <header class="drawer-head">
                    <DialogTitle class="drawer-title">
                      <span class="logo" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none">
                          <rect x="2" y="4" width="20" height="16" rx="5" stroke="currentColor" stroke-width="1.8" />
                          <path d="m10 8 5 4-5 4z" fill="currentColor" />
                        </svg>
                      </span>
                      <span><b>同幕</b><small>管理导航</small></span>
                    </DialogTitle>
                    <DialogDescription class="sr-only">管理后台导航菜单</DialogDescription>
                    <DialogClose as-child>
                      <AppButton class="icon-button" variant="bare" aria-label="关闭导航">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
                          <path d="m6 6 12 12M18 6 6 18" />
                        </svg>
                      </AppButton>
                    </DialogClose>
                  </header>
                  <nav class="drawer-nav" aria-label="管理后台导航">
                    <section v-for="group in navigationGroups" :key="group.title" class="nav-group">
                      <h2>{{ group.title }}</h2>
                      <RouterLink
                        v-for="item in group.items"
                        :key="item.to"
                        :to="item.to"
                        class="nav-link"
                        active-class="is-active"
                        :aria-current="route.path === item.to || route.path.startsWith(item.to + '/') ? 'page' : undefined"
                        @click="drawerOpen = false"
                      >
                        <svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">
                          <path v-for="pathData in item.paths" :key="pathData" :d="pathData" />
                        </svg>
                        <span>{{ item.label }}</span>
                      </RouterLink>
                    </section>
                  </nav>
                  <footer class="drawer-account">
                    <span class="avatar" aria-hidden="true">{{ initials }}</span>
                    <span class="sidebar-account-copy">
                      <strong>{{ nickname }}</strong>
                      <small>{{ roleLabel }}</small>
                    </span>
                  </footer>
                </DialogContent>
              </DialogPortal>
            </DialogRoot>

            <nav class="breadcrumb" aria-label="当前位置">
              <span class="crumb-root">管理后台</span>
              <span class="crumb-separator crumb-root-separator" aria-hidden="true">/</span>
              <template v-if="currentGroup">
                <span class="crumb-group">{{ currentGroup }}</span>
                <span class="crumb-separator crumb-group-separator" aria-hidden="true">/</span>
              </template>
              <strong class="crumb-page" aria-current="page">{{ currentTitle }}</strong>
            </nav>
          </div>

          <div class="topbar-actions">
            <AppButton class="icon-button" variant="bare" :aria-label="themeLabel" :title="themeLabel" @click="toggleTheme">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                <g v-if="isDark">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2" />
                </g>
                <path v-else d="M20.5 14a8.6 8.6 0 0 1-10.6-11A9 9 0 1 0 20.5 14Z" />
              </svg>
            </AppButton>

            <AppPopover
              v-model:open="accountMenuOpen"
              label="账号菜单"
              side="bottom"
              align="end"
              content-class="admin-account-popover"
            >
              <template #trigger>
                <AppButton class="account-trigger" variant="bare" :aria-label="nickname + '的账号菜单'">
                  <span class="avatar" aria-hidden="true">{{ initials }}</span>
                  <span class="account-meta">
                    <strong>{{ nickname }}</strong>
                    <small>{{ roleLabel }}</small>
                  </span>
                  <svg class="account-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="m7 9.5 5 5 5-5" />
                  </svg>
                </AppButton>
              </template>
              <div class="account-menu">
                <div class="account-summary">
                  <strong :title="nickname">{{ nickname }}</strong>
                  <span>{{ roleLabel }}</span>
                </div>
                <div class="menu-divider" aria-hidden="true"></div>
                <RouterLink to="/admin/account" class="menu-item" @click="accountMenuOpen = false">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 3 4.5 6v5.5c0 4.5 3.1 7.8 7.5 9.5 4.4-1.7 7.5-5 7.5-9.5V6L12 3Z" />
                    <path d="M9 12l2 2 4-4" />
                  </svg>
                  <span>账号安全</span>
                </RouterLink>
                <RouterLink to="/library" class="menu-item" @click="accountMenuOpen = false">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5Z" />
                  </svg>
                  <span>返回用户端</span>
                </RouterLink>
                <div class="menu-divider" aria-hidden="true"></div>
                <AppButton
                  class="menu-item menu-item--danger"
                  variant="bare"
                  :busy="logoutBusy"
                  @click="signOut"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4M14.5 8.5 18 12l-3.5 3.5M18 12H9" />
                  </svg>
                  <span>{{ logoutBusy ? '正在退出…' : '退出登录' }}</span>
                </AppButton>
                <p v-if="logoutError" class="menu-error" role="alert">{{ logoutError }}</p>
              </div>
            </AppPopover>
          </div>
        </div>
      </header>

      <div id="admin-main" class="admin-content" tabindex="-1">
        <div class="admin-content-inner">
          <RouterView v-slot="{ Component, route: currentRoute }">
            <Transition name="admin-page" mode="out-in" @after-leave="settlePageTransition">
              <component :is="Component" :key="currentRoute.name || currentRoute.path" />
            </Transition>
          </RouterView>
        </div>
      </div>
    </div>

    <ConfirmDialog
      :open="confirmDraftsOpen"
      title="退出登录"
      description="仍有未保存的私人笔记。退出将清除本机草稿，且无法恢复。"
      :busy="logoutBusy"
      confirm-label="退出并清除"
      variant="danger"
      @update:open="handleConfirmDrafts"
      @confirm="confirmSignOut"
    >
      <p v-if="logoutError" class="menu-error" role="alert">{{ logoutError }}</p>
    </ConfirmDialog>
  </div>
</template>

<style scoped>
.admin-shell {
  --admin-sidebar-width: 232px;
  --admin-bar-height: 64px;
  --admin-sidebar-bg: color-mix(in srgb, var(--surface) 72%, var(--page-bg));
  --admin-bar-bg: color-mix(in srgb, var(--surface) 86%, transparent);
  --admin-hover: color-mix(in srgb, var(--selection) 72%, transparent);
  --admin-border: var(--divider);
  --admin-muted: var(--text-muted);
  --admin-shadow: 0 10px 30px light-dark(rgb(20 35 50 / .1), rgb(0 0 0 / .28));
  display: grid;
  grid-template-columns: var(--admin-sidebar-width) minmax(0, 1fr);
  min-height: 100dvh;
  overflow-x: clip;
  background: var(--page-bg);
  color: var(--text);
}

.skip-link {
  position: fixed;
  z-index: 60;
  top: 10px;
  left: 10px;
  padding: 9px 13px;
  border: 1px solid var(--divider);
  border-radius: 9px;
  background: var(--surface);
  color: var(--text);
  font-size: 13px;
  font-weight: 650;
  text-decoration: none;
  transform: translateY(-160%);
}

.skip-link:focus {
  transform: translateY(0);
}

.admin-sidebar {
  position: sticky;
  top: 0;
  z-index: 12;
  display: flex;
  flex-direction: column;
  width: var(--admin-sidebar-width);
  height: 100dvh;
  min-width: 0;
  border-right: 1px solid var(--admin-border);
  background: var(--admin-sidebar-bg);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  height: var(--admin-bar-height);
  flex: none;
  padding: 0 18px;
  border-bottom: 1px solid color-mix(in srgb, var(--admin-border) 72%, transparent);
  color: var(--text);
  text-decoration: none;
}

.logo {
  display: grid;
  flex: none;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: linear-gradient(150deg, #458be2, #1859bd);
  color: #fff;
  box-shadow: inset 0 1px 0 #ffffff4d, 0 3px 8px #102c5c3d;
}

.logo svg {
  width: 22px;
  height: 22px;
}

.brand-copy {
  display: grid;
  gap: 1px;
  min-width: 0;
  line-height: 1.2;
}

.brand-copy b {
  font-size: 18px;
  letter-spacing: .02em;
}

.brand-copy small {
  color: var(--admin-muted);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: .08em;
}

.sidebar-nav,
.drawer-nav {
  display: grid;
  align-content: start;
  gap: 19px;
  min-height: 0;
  padding: 19px 12px 22px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.sidebar-nav {
  flex: 1;
}

.nav-group {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.nav-group h2 {
  margin: 0 0 5px;
  padding: 0 10px;
  color: var(--admin-muted);
  font-size: 10.5px;
  font-weight: 650;
  letter-spacing: .09em;
}

.nav-link {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 38px;
  padding: 7px 10px;
  border: 1px solid transparent;
  border-radius: 10px;
  color: var(--text-muted);
  font-size: 13px;
  font-weight: 560;
  line-height: 1.35;
  text-decoration: none;
}

.nav-icon {
  flex: none;
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.nav-link.is-active {
  border-color: color-mix(in srgb, var(--link) 16%, var(--admin-border));
  background: var(--selection);
  color: var(--link);
  font-weight: 680;
}

.nav-link.is-active::before {
  content: '';
  position: absolute;
  top: 9px;
  bottom: 9px;
  left: -1px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: currentColor;
}

.sidebar-account,
.drawer-account {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.sidebar-account {
  flex: none;
  margin: 0 12px 14px;
  padding: 11px 10px;
  border: 1px solid color-mix(in srgb, var(--admin-border) 72%, transparent);
  border-radius: 13px;
  background: color-mix(in srgb, var(--surface) 62%, transparent);
}

.avatar {
  display: inline-grid;
  flex: none;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: linear-gradient(145deg, #395f8e, #284566);
  color: #edf5ff;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: -.02em;
  line-height: 1;
}

.sidebar-account-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.sidebar-account-copy strong {
  overflow: hidden;
  color: var(--text);
  font-size: 12.5px;
  font-weight: 650;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sidebar-account-copy small {
  color: var(--admin-muted);
  font-size: 10.5px;
  line-height: 1.35;
}

.admin-workspace {
  min-width: 0;
}

.admin-topbar {
  position: sticky;
  top: 0;
  z-index: 14;
  height: var(--admin-bar-height);
  border-bottom: 1px solid var(--admin-border);
  background: var(--admin-bar-bg);
  backdrop-filter: blur(18px) saturate(1.15);
}

.topbar-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  width: 100%;
  height: 100%;
  max-width: calc(1440px + 64px);
  margin: 0 auto;
  padding: 0 clamp(14px, 2.4vw, 32px);
}

.topbar-context {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.icon-button {
  display: inline-grid;
  flex: none;
  place-items: center;
  width: 38px;
  min-width: 38px;
  height: 38px;
  min-height: 38px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 10px;
  color: var(--text-muted);
}

.menu-button.icon-button {
  display: none;
}

.icon-button svg {
  width: 19px;
  height: 19px;
}

.breadcrumb {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.4;
}

.crumb-separator {
  flex: none;
  color: color-mix(in srgb, var(--text-muted) 58%, transparent);
  font-size: 11px;
}

.crumb-root,
.crumb-group {
  flex: none;
  white-space: nowrap;
}

.crumb-page {
  min-width: 0;
  overflow: hidden;
  color: var(--text);
  font-size: 13.5px;
  font-weight: 680;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.topbar-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.account-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 3px 8px 3px 4px;
  border-radius: 11px;
  color: var(--text);
}

.account-meta {
  display: grid;
  gap: 1px;
  min-width: 0;
  text-align: left;
  line-height: 1.25;
}

.account-meta strong {
  max-width: 110px;
  overflow: hidden;
  font-size: 12px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-meta small {
  color: var(--text-muted);
  font-size: 10px;
  font-weight: 550;
}

.account-chevron {
  width: 13px;
  height: 13px;
  flex: none;
  color: var(--text-muted);
}

.account-menu {
  display: grid;
  gap: 2px;
  min-width: 0;
  color: var(--text);
}

.account-summary {
  display: grid;
  gap: 2px;
  min-width: 0;
  padding: 8px 9px 9px;
}

.account-summary strong {
  overflow: hidden;
  font-size: 13.5px;
  font-weight: 680;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-summary span {
  color: var(--text-muted);
  font-size: 11px;
}

.menu-divider {
  height: 1px;
  margin: 4px 2px;
  background: color-mix(in srgb, var(--divider) 72%, transparent);
}

.menu-item {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  width: 100%;
  min-height: 36px;
  padding: 7px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  box-shadow: none;
  font-size: 12.5px;
  font-weight: 560;
  line-height: 1.35;
  text-align: left;
  text-decoration: none;
}

.menu-item svg {
  flex: none;
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
  color: var(--text-muted);
}

.menu-item--danger {
  color: var(--error);
}

.menu-item--danger svg {
  color: currentColor;
}

.menu-item[aria-busy="true"]::before {
  content: '';
  width: .85em;
  height: .85em;
  flex: none;
  border: 2px solid currentColor;
  border-inline-end-color: transparent;
  border-radius: 50%;
}

.menu-error {
  margin: 5px 8px 6px;
  color: var(--error);
  font-size: 11.5px;
  line-height: 1.5;
}

.admin-content {
  min-height: calc(100dvh - var(--admin-bar-height));
  padding: clamp(18px, 2.4vw, 34px) clamp(14px, 2.4vw, 32px) 48px;
  outline: none;
}

.admin-content-inner {
  width: 100%;
  max-width: 1440px;
  min-width: 0;
  margin: 0 auto;
}

.drawer-overlay {
  position: fixed;
  z-index: 30;
  inset: 0;
  background: #070b11a6;
  backdrop-filter: blur(4px);
}

.drawer-content {
  --admin-hover: color-mix(in srgb, var(--selection) 72%, transparent);
  --admin-border: var(--divider);
  --admin-muted: var(--text-muted);
  --admin-shadow: 0 10px 30px light-dark(rgb(20 35 50 / .1), rgb(0 0 0 / .28));
  position: fixed;
  z-index: 31;
  top: 0;
  bottom: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  width: min(304px, calc(100vw - 44px));
  max-width: none;
  margin: 0;
  padding: 0;
  border: 0;
  border-right: 1px solid var(--divider);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--admin-shadow);
  outline: none;
}

.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 64px;
  padding: 0 12px 0 16px;
  border-bottom: 1px solid var(--divider);
}

.drawer-title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  margin: 0;
  font-size: inherit;
  font-weight: inherit;
}

.drawer-title > span:last-child {
  display: grid;
  gap: 1px;
  line-height: 1.2;
}

.drawer-title b {
  font-size: 17px;
}

.drawer-title small {
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: .06em;
}

.drawer-nav {
  flex: 1;
  padding: 18px 12px 20px;
}

.drawer-account {
  flex: none;
  padding: 13px 16px;
  border-top: 1px solid var(--divider);
  background: color-mix(in srgb, var(--surface) 82%, var(--page-bg));
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.admin-page-enter-active {
  transition: opacity 340ms var(--ease), transform 340ms var(--ease);
}

.admin-page-leave-active {
  transition: opacity 180ms ease;
}

.admin-page-enter-from {
  opacity: 0;
  transform: translateY(5px);
}

.admin-page-leave-to {
  opacity: 0;
}

:global(.app-popover.admin-account-popover) {
  width: min(232px, calc(100vw - 24px));
  min-width: 0;
  padding: 6px;
  border-color: color-mix(in srgb, var(--divider) 88%, transparent);
  border-radius: 14px;
  background: color-mix(in srgb, var(--surface) 97%, transparent);
  box-shadow:
    0 24px 56px -22px light-dark(rgb(15 23 42 / .32), rgb(0 0 0 / .66)),
    0 10px 24px -16px light-dark(rgb(15 23 42 / .2), rgb(0 0 0 / .46)),
    inset 0 1px 0 var(--button-highlight);
}

@media (hover: hover) {
  .nav-link:hover {
    background: var(--admin-hover);
    color: var(--text);
  }

  .nav-link.is-active:hover {
    color: var(--link);
  }

  .icon-button:hover:enabled {
    background: var(--admin-hover);
    color: var(--text);
  }

  .account-trigger:hover:enabled {
    background: var(--admin-hover);
    color: var(--text);
  }

  .menu-item:hover:enabled,
  a.menu-item:hover {
    background: var(--admin-hover);
    color: var(--text);
    text-decoration: none;
  }

  .menu-item--danger:hover:enabled {
    color: var(--error);
  }
}

.nav-link:focus-visible,
.brand:focus-visible,
.icon-button:focus-visible,
.account-trigger:focus-visible,
.menu-item:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: -2px;
}

@media (prefers-reduced-motion: no-preference) {
  .nav-link,
  .icon-button,
  .account-trigger,
  .menu-item {
    transition: background-color 160ms ease, border-color 160ms ease, color 160ms ease, transform 160ms var(--ease);
  }

  .account-trigger:active,
  .icon-button:active:enabled,
  .menu-item:active:enabled {
    transform: scale(.975);
  }

  .menu-item[aria-busy="true"]::before {
    animation: menu-spin .7s linear infinite;
  }

  .drawer-overlay[data-state="open"] {
    animation: drawer-overlay-in 180ms ease;
  }

  .drawer-content[data-state="open"] {
    animation: drawer-content-in 260ms var(--ease);
  }

  @keyframes drawer-overlay-in {
    from { opacity: 0; }
  }

  @keyframes drawer-content-in {
    from { opacity: 0; transform: translateX(-18px); }
  }

  @keyframes menu-spin {
    to { transform: rotate(360deg); }
  }
}

@media (max-width: 1023px) {
  .admin-shell {
    grid-template-columns: minmax(0, 1fr);
  }

  .admin-sidebar {
    display: none;
  }

  .menu-button.icon-button {
    display: inline-grid;
  }
}

@media (max-width: 720px) {
  .admin-shell {
    --admin-bar-height: 58px;
  }

  .topbar-inner {
    gap: 8px;
    padding-inline: 10px;
  }

  .crumb-root,
  .crumb-root-separator {
    display: none;
  }

  .admin-content {
    padding: 16px 12px 40px;
  }
}

@media (max-width: 520px) {
  .crumb-group,
  .crumb-group-separator,
  .account-meta,
  .account-chevron {
    display: none;
  }

  .topbar-actions {
    gap: 2px;
  }

  .account-trigger {
    padding: 4px;
  }

  .drawer-head {
    min-height: 58px;
  }

  .nav-link {
    min-height: 44px;
  }
}

@media (max-width: 360px) {
  .admin-content {
    padding-inline: 10px;
  }

  .avatar {
    width: 30px;
    height: 30px;
  }
}

@media (pointer: coarse) {
  .icon-button {
    width: 44px;
    min-width: 44px;
    height: 44px;
    min-height: 44px;
  }

  .account-trigger,
  .menu-item {
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .admin-page-enter-active,
  .admin-page-leave-active {
    transition: none;
  }

  .admin-page-enter-from,
  .admin-page-leave-to {
    transform: none;
  }
}
</style>
