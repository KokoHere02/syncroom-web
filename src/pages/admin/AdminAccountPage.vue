<script setup lang="ts">
import { onBeforeRouteLeave } from 'vue-router'
import AccountSecurity from '../../features/personal/AccountSecurity.vue'
import { useAccountStore } from '../../features/auth/account'

const account = useAccountStore()

onBeforeRouteLeave((targetRoute) => {
  if (targetRoute.name === 'login' && !account.user) {
    return { name: 'admin-login', query: targetRoute.query }
  }
})
</script>

<template>
  <main class="admin-account-page">
    <header class="account-head">
      <h1>账号安全</h1>
      <p>管理当前账号的登录设备与安全设置。</p>
    </header>
    <section class="account-surface" aria-label="账号安全设置">
      <AccountSecurity />
    </section>
  </main>
</template>

<style scoped>
.admin-account-page {
  display: grid;
  gap: 19px;
  width: 100%;
  max-width: 1040px;
  min-width: 0;
  margin: 0 auto;
}

.account-head {
  display: grid;
  gap: 5px;
  min-width: 0;
}

.account-head h1 {
  margin: 0;
  color: var(--text);
  font-size: clamp(25px, 2.45vw, 33px);
  line-height: 1.2;
  letter-spacing: -.04em;
}

.account-head p {
  margin: 0;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.55;
}

.account-surface {
  --ws-border: var(--divider);
  --ws-card: var(--surface);
  --ws-shadow: none;
  min-width: 0;
}
</style>
