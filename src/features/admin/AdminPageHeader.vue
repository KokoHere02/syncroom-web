<script setup lang="ts">
defineProps<{
  title: string
}>()
</script>

<template>
  <header class="admin-page-header">
    <div class="admin-page-header__copy">
      <h1>{{ title }}</h1>
      <slot name="meta" />
    </div>
    <div v-if="$slots.actions" class="admin-page-header__actions">
      <slot name="actions" />
    </div>
  </header>
</template>
