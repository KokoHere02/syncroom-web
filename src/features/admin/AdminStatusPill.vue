<script setup lang="ts">
import type { AdminTone } from './format'

withDefaults(defineProps<{
  label: string
  tone?: AdminTone
}>(), {
  tone: 'muted',
})
</script>

<template>
  <span class="admin-pill" :class="'admin-pill--' + tone">
    <span aria-hidden="true" class="admin-pill__dot" />
    {{ label }}
  </span>
</template>
