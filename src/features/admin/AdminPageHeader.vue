<script setup lang="ts">
withDefaults(defineProps<{
  title: string
  lead?: string
  eyebrow?: string
}>(), {
  lead: '',
  eyebrow: '',
})
</script>

<template>
  <header class="admin-page-header">
    <div class="admin-page-header__copy">
      <p v-if="eyebrow" class="admin-page-header__eyebrow">{{ eyebrow }}</p>
      <h1>{{ title }}</h1>
      <p v-if="lead" class="admin-page-header__lead">{{ lead }}</p>
      <slot name="meta" />
    </div>
    <div v-if="$slots.actions" class="admin-page-header__actions">
      <slot name="actions" />
    </div>
  </header>
</template>
