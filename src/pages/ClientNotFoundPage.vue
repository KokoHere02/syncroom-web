<script setup lang="ts">
import { RouterLink } from 'vue-router'
</script>

<template>
  <main class="client-not-found">
    <p class="not-found-code" aria-hidden="true">404</p>
    <h1>页面不存在</h1>
    <p>你访问的地址可能已移动或暂不可用。</p>
    <RouterLink to="/library" class="app-button" data-variant="primary">返回片库</RouterLink>
  </main>
</template>

<style scoped>
.client-not-found {
  display: grid;
  justify-items: center;
  align-content: center;
  min-height: min(62dvh, 560px);
  padding: 40px 16px;
  text-align: center;
}

.not-found-code {
  margin: 0;
  color: var(--text-accent);
  font-size: clamp(58px, 10vw, 92px);
  font-weight: 750;
  line-height: .95;
  letter-spacing: -.07em;
  font-variant-numeric: tabular-nums;
}

.client-not-found h1 {
  margin: 18px 0 0;
  font-size: clamp(22px, 3vw, 28px);
  line-height: 1.35;
}

.client-not-found p:not(.not-found-code) {
  margin: 8px 0 22px;
  color: var(--text-muted);
  font-size: 13px;
}

.client-not-found a {
  text-decoration: none;
}
</style>
