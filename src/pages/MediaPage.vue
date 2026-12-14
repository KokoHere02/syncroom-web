<script setup lang="ts">
import WorkspaceVideos from '../features/personal/WorkspaceVideos.vue'
</script>

<template>
  <main class="media-page">
    <WorkspaceVideos />
  </main>
</template>

<style scoped>
.media-page {
  padding: 32px clamp(16px, 3vw, 40px) 64px;
}

@media (max-width: 620px) {
  .media-page {
    padding: 22px 12px 40px;
  }
}
</style>
