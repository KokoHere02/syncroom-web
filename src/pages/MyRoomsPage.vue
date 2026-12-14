<script setup lang="ts">
import WorkspaceRooms from '../features/personal/WorkspaceRooms.vue'
</script>

<template>
  <main class="rooms-page"><WorkspaceRooms /></main>
</template>

<style scoped>
.rooms-page {
  width: min(calc(100% - 40px), 1080px);
  margin: 0 auto;
  padding: 28px 0 56px;
}
</style>
