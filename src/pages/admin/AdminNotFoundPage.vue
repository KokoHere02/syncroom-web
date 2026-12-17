<script setup lang="ts">
import { RouterLink } from 'vue-router'
</script>

<template>
  <main class="admin-not-found">
    <p class="not-found-code" aria-hidden="true">404</p>
    <h1>页面不存在</h1>
    <p>该地址可能已移动，或对应的后台页面不存在。</p>
    <div class="not-found-actions">
      <RouterLink to="/admin/overview" class="app-button" data-variant="primary">返回总览</RouterLink>
      <RouterLink to="/library" class="app-button" data-variant="plain">返回用户端</RouterLink>
    </div>
  </main>
</template>

<style scoped>
.admin-not-found {
  display: grid;
  justify-items: center;
  align-content: center;
  min-height: min(62dvh, 560px);
  padding: 34px 16px;
  text-align: center;
}

.not-found-code {
  margin: 0;
  color: color-mix(in srgb, var(--link) 72%, var(--text-muted));
  font-size: clamp(58px, 10vw, 96px);
  font-weight: 750;
  line-height: .95;
  letter-spacing: -.07em;
  font-variant-numeric: tabular-nums;
}

.admin-not-found h1 {
  margin: 18px 0 0;
  color: var(--text);
  font-size: clamp(22px, 3vw, 28px);
  line-height: 1.35;
  letter-spacing: -.025em;
}

.admin-not-found p:not(.not-found-code) {
  max-width: 34em;
  margin: 8px 0 0;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.65;
}

.not-found-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 9px;
  margin-top: 24px;
}

.not-found-actions a {
  min-width: 116px;
  text-decoration: none;
}

@media (max-width: 420px) {
  .admin-not-found {
    min-height: 54dvh;
    padding-inline: 4px;
  }

  .not-found-actions {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    width: 100%;
    max-width: 280px;
  }
}
</style>
