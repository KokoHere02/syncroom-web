<script setup lang="ts">
import { RouterView } from 'vue-router'
import SiteHeader from '../components/SiteHeader.vue'
import { useAccountStore } from '../features/auth/account'
import { settlePageTransition } from '../router/pageScroll'

const account = useAccountStore()
</script>

<template>
  <div class="client-layout">
    <SiteHeader />
    <RouterView v-slot="{ Component, route }">
      <Transition name="page" mode="out-in" appear @after-leave="settlePageTransition">
        <component
          :is="Component"
          :key="route.meta.workspace
            ? 'workspace:' + (account.user?.id || '')
            : route.meta.login
              ? (account.user?.id || '') + route.path
              : route.name === 'invite' || route.name === 'forgot-password' || route.name === 'reset-password'
                ? route.path
                : undefined"
        />
      </Transition>
    </RouterView>
  </div>
</template>

<style scoped>
.client-layout {
  min-height: 100dvh;
  background: var(--page-bg);
  color: var(--text);
}
</style>
