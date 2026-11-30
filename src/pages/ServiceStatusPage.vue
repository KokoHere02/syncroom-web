<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { checkHealth } from '../features/status/health'

const backendState = ref<'checking' | 'online' | 'offline'>('checking')
const statusLabels = {
  checking: '正在连接…',
  online: '已连接',
  offline: '连接失败',
}

const controller = new AbortController()
onMounted(async () => {
  const timeout = window.setTimeout(() => controller.abort(), 5000)
  try {
    const isOnline = await checkHealth(controller.signal)
    backendState.value = isOnline ? 'online' : 'offline'
  } catch {
    backendState.value = 'offline'
  } finally {
    window.clearTimeout(timeout)
  }
})
onUnmounted(() => controller.abort())
</script>

<template>
  <main class="status-page">
    <header class="site-name">同幕共学</header>
    <h1>服务状态</h1>
    <dl class="services">
      <div class="service">
        <dt>Vue 前端</dt>
        <dd>已启动</dd>
      </div>
      <div class="service">
        <dt>Go 后端</dt>
        <dd role="status">{{ statusLabels[backendState] }}</dd>
      </div>
    </dl>
    <p v-if="backendState === 'offline'" class="hint">请确认后端服务已启动，然后刷新页面重试。</p>
  </main>
</template>

<style scoped>
.status-page {
  width: min(100% - 2.5rem, 40rem);
  margin: clamp(2rem, 9vh, 6rem) auto;
}

.site-name {
  color: var(--text-accent);
  font-weight: 700;
}

h1 {
  margin: 2.5rem 0 1.5rem;
  font-size: clamp(2rem, 5vw, 3rem);
  line-height: 1.15;
}

.services {
  margin: 0;
  border-top: 1px solid var(--divider);
}

.service {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
  padding: 1rem 0;
  border-bottom: 1px solid var(--divider);
}

dd {
  margin: 0;
}

dd,
.hint {
  color: var(--text-muted);
}
</style>
