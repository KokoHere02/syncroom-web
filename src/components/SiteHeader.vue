<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useAccountStore } from '../features/auth/account'
import AppButton from './ui/AppButton.vue'
import AccountIdentity from '../features/auth/AccountIdentity.vue'
import { useTheme } from '../composables/useTheme'

import { activeDrafts, clearDrafts, draftCount } from '../features/notes/drafts'
const route = useRoute()
const router = useRouter()
const account = useAccountStore()
const { isDark, toggleTheme } = useTheme()
const busy = ref(false)
const error = ref('')
const navRef = ref<HTMLElement | null>(null)
const navReady = ref(false)
const navIndicator = ref<Record<string, string>>({ opacity: '0' })
let navObserver: ResizeObserver | undefined

function positionNavIndicator() {
  const nav = navRef.value
  if (!nav) return
  const activeLink = nav.querySelector<HTMLElement>('a.router-link-exact-active, a.current')
  if (!activeLink) {
    navIndicator.value = { ...navIndicator.value, opacity: '0' }
    return
  }
  navIndicator.value = {
    width: `${activeLink.offsetWidth}px`,
    transform: `translate3d(${activeLink.offsetLeft}px, 0, 0)`,
    opacity: '1',
  }
}

function scheduleNavIndicator() {
  void nextTick(() => {
    requestAnimationFrame(positionNavIndicator)
  })
}

watch([() => route.fullPath, () => account.user?.id], scheduleNavIndicator)

onMounted(() => {
  requestAnimationFrame(() => {
    positionNavIndicator()
    requestAnimationFrame(() => {
      navReady.value = true
    })
  })
  void document.fonts?.ready.then(positionNavIndicator)
  navObserver = new ResizeObserver(scheduleNavIndicator)
  if (navRef.value) navObserver.observe(navRef.value)
  window.addEventListener('resize', scheduleNavIndicator)
})

onUnmounted(() => {
  navObserver?.disconnect()
  window.removeEventListener('resize', scheduleNavIndicator)
})

async function signOut() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const actor = account.user?.id
    const hasDrafts = actor && ([...activeDrafts].some(key => key.startsWith(actor + '/')) || await draftCount(actor).catch(() => 0))
    if (hasDrafts && !window.confirm('仍有未保存的私人笔记。退出将清除本机草稿，确定退出？')) return
    await account.logout()
    if (actor) await clearDrafts(actor).catch(() => { error.value = '本机草稿未能清理' })
    await router.replace('/login')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '退出失败，请重试'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <header class="masthead">
    <div class="bar">
      <RouterLink to="/" class="brand" aria-label="同幕首页">
        <span class="logo"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="5" stroke="currentColor" stroke-width="1.8"/><path d="m10 8 5 4-5 4z" fill="currentColor"/></svg></span>
        <b>同幕</b><span class="wordmark">Syncroom</span>
      </RouterLink>
      <nav ref="navRef" aria-label="主导航">
        <span class="nav-indicator" :class="{ 'is-ready': navReady }" :style="navIndicator" aria-hidden="true"></span>
        <RouterLink to="/">首页</RouterLink>
        <RouterLink to="/library">片库</RouterLink>
        <RouterLink to="/learning">学习资源</RouterLink>
        <template v-if="account.user">
          <RouterLink to="/me/rooms" :class="{ current: route.path.startsWith('/me') }">我的空间</RouterLink>
        </template>
      </nav>
      <div class="actions">
        <AppButton class="theme" variant="bare" :aria-label="isDark ? '切换为浅色' : '切换为深色'" @click="toggleTheme">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
            <g v-if="isDark"><circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></g>
            <path v-else d="M20.5 14a8.6 8.6 0 0 1-10.6-11A9 9 0 1 0 20.5 14Z"/>
          </svg>
        </AppButton>
        <template v-if="account.user">
          <RouterLink v-if="account.user.role !== 'user'" to="/admin/overview">管理后台</RouterLink>
          <AccountIdentity
            :key="account.user.id"
            :id="account.user.id"
            :nickname="account.user.nickname"
            :logout-busy="busy"
            @logout="signOut"
          />
        </template>
        <template v-else><RouterLink to="/login">登录</RouterLink><RouterLink class="app-button register" to="/register">注册</RouterLink></template>
      </div>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
  </header>
</template>

<style scoped>
.masthead { border-bottom: 1px solid var(--divider); }
.bar { min-height: 64px; max-width: 1480px; margin: auto; padding: 0 clamp(16px, 3vw, 48px); display: flex; justify-content: space-between; align-items: center; gap: 12px; }
nav { display:flex; align-items:center; gap:18px; margin-right: auto; margin-left: 18px; }
nav { position: relative; }
nav a { position:relative; z-index:1; padding:9px 0; color:var(--text-muted); font-size:14px; text-decoration:none; }
nav a.router-link-exact-active, nav a.current { color:var(--text); font-weight:650; }
.nav-indicator { position:absolute; left:0; bottom:0; z-index:0; height:2px; border-radius:2px; background:var(--link); opacity:0; pointer-events:none; }
.nav-indicator.is-ready { transition: transform 260ms var(--ease), width 260ms var(--ease), opacity 160ms ease; }
.brand, .actions { display: flex; align-items: center; gap: 9px; }
.brand, .actions a { color: var(--text); text-decoration: none; }
.brand b { font-size: 21px; }
.wordmark { color: var(--link); font-weight: 600; font-size: 13px; }
.logo { display: grid; place-items: center; width: 33px; height: 33px; border-radius: 9px; color: white; background: linear-gradient(150deg, #458be2, #1859bd); }
.logo svg { width: 22px; }
.actions { gap: 14px; font-size: 14px; }
.theme { display:grid; place-items:center; padding:0; width:36px; }
.theme svg { width: 20px; vertical-align: middle; }
.register { padding-inline:11px; }
p { color: var(--error); text-align: right; margin: 0 3vw 8px; }
@media (max-width: 780px) {
  .bar { display:grid; grid-template-columns:auto minmax(0,1fr); padding:6px 15px 0; gap:0 8px; }
  .brand { grid-area:1 / 1; }
  .actions { grid-area:1 / 2; justify-content:flex-end; flex-wrap:wrap; gap:7px; font-size:12px; }
  nav { grid-area:2 / 1 / 3 / -1; margin:0; gap:16px; }
  nav a { font-size:13px; padding:4px 0 6px; }
  .wordmark { font-size:12px; }
}
@media(max-width:360px) { .wordmark { display:none; } }
@media (prefers-reduced-motion: reduce) {
  .nav-indicator.is-ready { transition: none; }
}
</style>
