<script setup lang="ts">
import WorkspaceNotes from '../features/personal/WorkspaceNotes.vue'
</script>

<template>
  <main class="notes-page">
    <WorkspaceNotes />
  </main>
</template>

<style scoped>
.notes-page {
  padding: clamp(16px, 3vw, 32px);
}
</style>
