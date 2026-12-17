<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import { useTheme } from '../../composables/useTheme'
import { useAccountStore } from '../../features/auth/account'
import { activeDrafts, clearDrafts, draftCount } from '../../features/notes/drafts'

const account = useAccountStore()
const router = useRouter()
const { isDark, toggleTheme } = useTheme()

const busy = ref(false)
const error = ref('')
const confirmDraftsOpen = ref(false)
const pendingActorId = ref('')

const canAccessAdmin = computed(() => account.user?.role === 'operator' || account.user?.role === 'admin')
const isOperator = computed(() => account.user?.role === 'operator')
const heading = computed(() => {
  if (isOperator.value) return '该页面仅限管理员访问'
  if (canAccessAdmin.value) return '这个页面无法打开'
  return '暂时无法进入管理后台'
})
const description = computed(() => {
  if (isOperator.value) return '当前运营账号无权访问该页面，可以返回管理后台继续处理其他工作。'
  if (canAccessAdmin.value) return '当前账号无法访问该页面，可以返回管理后台继续处理其他工作。'
  return '当前账号没有管理后台权限。请退出并切换运营或管理员账号。'
})
const nickname = computed(() => account.user?.nickname || '当前账号')
const roleLabel = computed(() => {
  if (account.user?.role === 'admin') return '平台管理员'
  if (account.user?.role === 'operator') return '运营人员'
  if (account.user?.role === 'user') return '普通用户'
  return '未授权账号'
})
const themeLabel = computed(() => isDark.value ? '切换为浅色' : '切换为深色')

async function switchAccount() {
  if (busy.value) return
  if (!account.user) {
    await router.replace({ name: 'admin-login' })
    return
  }
  const actorId = account.user.id
  busy.value = true
  error.value = ''
  let hasDrafts = false
  try {
    hasDrafts = [...activeDrafts].some(key => key.startsWith(actorId + '/'))
      || (await draftCount(actorId).catch(() => 0)) > 0
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '退出失败，请重试'
    busy.value = false
    return
  }
  if (hasDrafts) {
    busy.value = false
    pendingActorId.value = actorId
    confirmDraftsOpen.value = true
    return
  }
  await performSwitchAccount(actorId)
}

async function performSwitchAccount(actorId: string) {
  busy.value = true
  error.value = ''
  try {
    await account.logout()
    let didDraftCleanupFail = false
    try {
      await clearDrafts(actorId)
    } catch {
      didDraftCleanupFail = true
    }
    confirmDraftsOpen.value = false
    if (didDraftCleanupFail) {
      await router.replace({ name: 'admin-login', query: { signed_out: 'drafts' } })
    } else {
      await router.replace({ name: 'admin-login' })
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '退出失败，请重试'
  } finally {
    busy.value = false
  }
}

function handleDraftConfirm(open: boolean) {
  if (busy.value) return
  confirmDraftsOpen.value = open
  if (!open) {
    error.value = ''
    pendingActorId.value = ''
  }
}

async function confirmSwitchAccount() {
  if (busy.value) return
  await performSwitchAccount(pendingActorId.value)
}
</script>

<template>
  <div class="admin-auth-page">
    <header class="auth-topbar">
      <div class="auth-brand" aria-label="同幕管理后台">
        <span class="logo" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <rect x="2" y="4" width="20" height="16" rx="5" stroke="currentColor" stroke-width="1.8" />
            <path d="m10 8 5 4-5 4z" fill="currentColor" />
          </svg>
        </span>
        <b>同幕</b>
        <span class="brand-badge">管理后台</span>
      </div>
      <AppButton class="icon-button" variant="bare" :aria-label="themeLabel" :title="themeLabel" @click="toggleTheme">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
          <g v-if="isDark">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2" />
          </g>
          <path v-else d="M20.5 14a8.6 8.6 0 0 1-10.6-11A9 9 0 1 0 20.5 14Z" />
        </svg>
      </AppButton>
    </header>

    <main class="auth-main">
      <section class="forbidden-card" aria-labelledby="admin-forbidden-title">
        <div class="lock-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3 4.5 6v5.5c0 4.5 3.1 7.8 7.5 9.5 4.4-1.7 7.5-5 7.5-9.5V6L12 3Z" />
            <path d="m9 9 6 6m0-6-6 6" />
          </svg>
        </div>
        <h1 id="admin-forbidden-title">{{ heading }}</h1>
        <p>{{ description }}</p>

        <div class="account-chip">
          <span class="chip-dot" aria-hidden="true"></span>
          <span>当前账号：<strong>{{ nickname }}</strong></span>
          <span class="chip-role">{{ roleLabel }}</span>
        </div>

        <p v-if="error && !confirmDraftsOpen" class="forbidden-error" role="alert">{{ error }}</p>

        <div v-if="canAccessAdmin" class="actions">
          <RouterLink to="/admin/overview" class="app-button" data-variant="primary">返回管理后台</RouterLink>
          <AppButton variant="plain" :busy="busy" @click="switchAccount">切换账号</AppButton>
        </div>
        <div v-else class="actions">
          <AppButton variant="primary" :busy="busy" @click="switchAccount">退出并切换账号</AppButton>
          <RouterLink to="/library" class="app-button" data-variant="plain">返回用户端</RouterLink>
        </div>
      </section>
    </main>

    <ConfirmDialog
      :open="confirmDraftsOpen"
      title="切换账号"
      description="仍有未保存的私人笔记。退出将清除本机草稿，且无法恢复。"
      :busy="busy"
      confirm-label="退出并清除"
      variant="danger"
      @update:open="handleDraftConfirm"
      @confirm="confirmSwitchAccount"
    >
      <p v-if="error" class="forbidden-error" role="alert">{{ error }}</p>
    </ConfirmDialog>
  </div>
</template>

<style scoped>
.admin-auth-page {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  overflow-x: clip;
  background:
    radial-gradient(700px 420px at 12% -8%, color-mix(in srgb, var(--link) 8%, transparent), transparent 68%),
    radial-gradient(620px 360px at 96% 104%, color-mix(in srgb, var(--ink) 6%, transparent), transparent 70%),
    var(--page-bg);
  color: var(--text);
}

.auth-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  max-width: 1180px;
  min-height: 68px;
  margin: 0 auto;
  padding: 10px clamp(14px, 3vw, 34px);
}

.auth-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.auth-brand b {
  font-size: 19px;
  letter-spacing: .02em;
}

.brand-badge {
  padding: 2px 7px;
  border: 1px solid color-mix(in srgb, var(--divider) 82%, transparent);
  border-radius: 7px;
  background: color-mix(in srgb, var(--surface) 70%, transparent);
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1.5;
  white-space: nowrap;
}

.logo {
  display: grid;
  flex: none;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 9px;
  background: linear-gradient(150deg, #458be2, #1859bd);
  color: #fff;
  box-shadow: inset 0 1px 0 #ffffff4d, 0 3px 8px #102c5c3d;
}

.logo svg {
  width: 21px;
  height: 21px;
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

.icon-button svg {
  width: 19px;
  height: 19px;
}

.auth-main {
  flex: 1;
  display: grid;
  place-items: center;
  padding: clamp(24px, 6vh, 58px) 16px 42px;
}

.forbidden-card {
  width: min(100%, 476px);
  min-width: 0;
  padding: clamp(27px, 5vw, 40px);
  border: 1px solid color-mix(in srgb, var(--divider) 86%, transparent);
  border-radius: 22px;
  background: color-mix(in srgb, var(--surface) 95%, transparent);
  box-shadow:
    0 28px 68px -34px light-dark(rgb(20 35 50 / .32), rgb(0 0 0 / .62)),
    0 8px 22px -16px light-dark(rgb(20 35 50 / .2), rgb(0 0 0 / .42)),
    inset 0 1px 0 var(--button-highlight);
  text-align: center;
  backdrop-filter: blur(18px) saturate(1.05);
}

.lock-mark {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  margin: 0 auto 18px;
  border: 1px solid color-mix(in srgb, var(--divider) 86%, transparent);
  border-radius: 17px;
  background: var(--selection);
  color: var(--link);
}

.lock-mark svg {
  width: 28px;
  height: 28px;
}

.forbidden-card h1 {
  margin: 0;
  color: var(--text);
  font-size: clamp(23px, 3.2vw, 29px);
  font-weight: 720;
  line-height: 1.35;
  letter-spacing: -.025em;
}

.forbidden-card > p {
  max-width: 34em;
  margin: 10px auto 0;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.75;
}

.account-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 5px 8px;
  max-width: 100%;
  margin-top: 20px;
  padding: 8px 12px;
  border: 1px solid color-mix(in srgb, var(--divider) 78%, transparent);
  border-radius: 11px;
  background: color-mix(in srgb, var(--selection) 48%, var(--surface));
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.5;
}

.account-chip strong {
  color: var(--text);
  font-weight: 650;
  overflow-wrap: anywhere;
}

.chip-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-muted);
}

.chip-role {
  padding-left: 8px;
  border-left: 1px solid var(--divider);
  color: var(--text-muted);
}

.forbidden-error {
  color: var(--error) !important;
  font-size: 12px !important;
}

.actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 24px;
}

.actions > * {
  width: 100%;
  min-width: 0;
  text-decoration: none;
}

.forbidden-card > .actions + * {
  margin-top: 0;
}

@media (hover: hover) {
  .icon-button:hover:enabled {
    background: color-mix(in srgb, var(--selection) 72%, transparent);
    color: var(--text);
  }
}

.icon-button:focus-visible,
.actions a:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: no-preference) {
  .forbidden-card {
    animation: forbidden-in 340ms var(--ease) both;
  }

  .icon-button {
    transition: background-color 160ms ease, color 160ms ease, transform 160ms var(--ease);
  }

  .icon-button:active:enabled {
    transform: scale(.97);
  }

  @keyframes forbidden-in {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }
}

@media (max-width: 480px) {
  .auth-topbar {
    min-height: 60px;
    padding: 8px 12px;
  }

  .auth-main {
    align-items: start;
    padding: 24px 12px 32px;
  }

  .forbidden-card {
    padding: 27px 18px 22px;
    border-radius: 19px;
  }

  .actions {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 350px) {
  .brand-badge {
    display: none;
  }
}

@media (pointer: coarse) {
  .icon-button {
    width: 44px;
    min-width: 44px;
    height: 44px;
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .forbidden-card {
    animation: none;
  }
}
</style>
