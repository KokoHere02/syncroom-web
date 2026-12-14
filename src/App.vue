<script setup lang="ts">
import { RouterView, useRoute, useRouter } from 'vue-router'
import { onMounted, onUnmounted } from 'vue'
import { useAccountStore } from './features/auth/account'
import SiteHeader from './components/SiteHeader.vue'
import ToastStack from './components/ui/ToastStack.vue'
const account = useAccountStore()
const route = useRoute()
const router = useRouter()
async function checkSession() {
  if (document.hidden || !account.user) return
  try {
    await account.restore()
    if (!account.user && route.meta.login) await router.replace({name:'login',query:{redirect:route.fullPath}})
  } catch { /* A temporary connection failure leaves the current view available. */ }
}
function requireLogin() {
  if (route.meta.login) void router.replace({name:'login',query:{redirect:route.fullPath}})
}
onMounted(() => {
  document.addEventListener('visibilitychange',checkSession)
  window.addEventListener('syncroom-session-expired',requireLogin)
})
onUnmounted(() => {
  document.removeEventListener('visibilitychange',checkSession)
  window.removeEventListener('syncroom-session-expired',requireLogin)
})
</script>

<template>
  <SiteHeader />
  <RouterView v-slot="{ Component, route }">
    <Transition name="page" mode="out-in" appear>
      <component :is="Component" :key="route.meta.workspace ? 'workspace:' + (account.user?.id || '') : route.meta.login ? (account.user?.id || '') + route.path : route.name === 'invite' || route.name === 'forgot-password' || route.name === 'reset-password' ? route.path : undefined" />
    </Transition>
  </RouterView>
  <ToastStack />
</template>
