<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import ToastStack from './components/ui/ToastStack.vue'
import { useTheme } from './composables/useTheme'
import { useAccountStore } from './features/auth/account'

const account = useAccountStore()
const route = useRoute()
const router = useRouter()
let expiryTimer: ReturnType<typeof setTimeout> | undefined

useTheme()

function redirectExpiredSession() {
  if (!route.meta.requiresAuth || account.user) return
  if (route.meta.realm === 'admin') {
    if (route.name === 'admin-login') return
    if (route.name === 'admin-forbidden') {
      void router.replace({ name: 'admin-login' })
      return
    }
    void router.replace({ name: 'admin-login', query: { redirect: route.fullPath } })
    return
  }
  if (route.name === 'login' || route.name === 'register') return
  void router.replace({ name: 'login', query: { redirect: route.fullPath } })
}

function scheduleExpiredRedirect() {
  if (expiryTimer !== undefined) clearTimeout(expiryTimer)
  expiryTimer = setTimeout(() => {
    expiryTimer = undefined
    redirectExpiredSession()
  }, 0)
}

async function checkSession() {
  if (document.hidden || !account.user) return
  try {
    await account.restore()
  } catch {
    return
  }
  if (!account.user) scheduleExpiredRedirect()
}

function requireLogin() {
  scheduleExpiredRedirect()
}

onMounted(() => {
  document.addEventListener('visibilitychange', checkSession)
  window.addEventListener('syncroom-session-expired', requireLogin)
})

onUnmounted(() => {
  if (expiryTimer !== undefined) clearTimeout(expiryTimer)
  document.removeEventListener('visibilitychange', checkSession)
  window.removeEventListener('syncroom-session-expired', requireLogin)
})
</script>

<template>
  <RouterView />
  <ToastStack />
</template>
