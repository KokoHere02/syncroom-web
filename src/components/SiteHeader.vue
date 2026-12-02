<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { useAccountStore } from '../features/auth/account'
import AppButton from './ui/AppButton.vue'
import AccountIdentity from '../features/auth/AccountIdentity.vue'

const router = useRouter()
const account = useAccountStore()
const media = window.matchMedia('(prefers-color-scheme: dark)')
const isDark = ref(media.matches)
const busy = ref(false)
const error = ref('')

function applyTheme() {
  const preference = localStorage.getItem('syncroom-theme')
  isDark.value = preference ? preference === 'dark' : media.matches
  document.documentElement.dataset.theme = isDark.value ? 'dark' : 'light'
}
function switchTheme() {
  localStorage.setItem('syncroom-theme', isDark.value ? 'light' : 'dark')
  applyTheme()
}
onMounted(() => {
  applyTheme()
  media.addEventListener('change', applyTheme)
})
onUnmounted(() => media.removeEventListener('change', applyTheme))

async function signOut() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await account.logout()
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
      <RouterLink to="/" class="brand" aria-label="同幕共学首页">
        <span class="logo"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="5" stroke="currentColor" stroke-width="1.8"/><path d="m10 8 5 4-5 4z" fill="currentColor"/></svg></span>
        <b>同幕</b><span class="wordmark">Syncroom</span>
      </RouterLink>
      <nav aria-label="主导航"><RouterLink to="/library">片库</RouterLink></nav>
      <div class="actions">
        <AppButton class="theme" variant="plain" :aria-label="isDark ? '切换为浅色' : '切换为深色'" @click="switchTheme">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
            <g v-if="isDark"><circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></g>
            <path v-else d="M20.5 14a8.6 8.6 0 0 1-10.6-11A9 9 0 1 0 20.5 14Z"/>
          </svg>
        </AppButton>
        <template v-if="account.user">
          <RouterLink v-if="account.user.role !== 'user'" to="/admin/media">内容审核</RouterLink>
          <RouterLink to="/me/videos">我的视频</RouterLink>
          <RouterLink to="/me/rooms">我的房间</RouterLink>
          <AccountIdentity :key="account.user.id" :id="account.user.id" :nickname="account.user.nickname" />
          <AppButton variant="plain" :busy="busy" @click="signOut">退出</AppButton>
        </template>
        <template v-else><RouterLink to="/login">登录</RouterLink><RouterLink class="register" to="/register">注册</RouterLink></template>
      </div>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
  </header>
</template>

<style scoped>
.masthead { border-bottom: 1px solid var(--divider); }
.bar { min-height: 64px; max-width: 1640px; margin: auto; padding: 0 clamp(16px, 3vw, 48px); display: flex; justify-content: space-between; align-items: center; gap: 12px; }
nav { margin-right: auto; margin-left: 18px; }
nav a { font-size: 14px; text-decoration: none; }
.brand, .actions { display: flex; align-items: center; gap: 9px; }
.brand, .actions a { color: var(--text); text-decoration: none; }
.brand b { font-size: 21px; }
.wordmark { color: var(--link); font-weight: 600; font-size: 13px; }
.logo { display: grid; place-items: center; width: 33px; height: 33px; border-radius: 9px; color: white; background: linear-gradient(150deg, #458be2, #1859bd); }
.logo svg { width: 22px; }
.actions { gap: 14px; font-size: 14px; }
.theme { width: 36px; height: 36px; color: var(--text-muted); }
.theme svg { width: 20px; vertical-align: middle; }
.register { padding: 4px 11px; border-radius: 8px; border: 1px solid var(--divider); }
p { color: var(--error); text-align: right; margin: 0 3vw 8px; }
@media (max-width: 480px) {
  .bar { min-height: 54px; }
  .bar,.actions { flex-wrap:wrap; }
  .actions { min-width:0; padding:4px 0; }
  nav { display: none; }
  .actions, .brand { gap: 6px; }
  .wordmark { display: none; }
  .actions { font-size: 12px; }
}
</style>
