<script lang="ts">
export type ButtonVariant = 'primary' | 'plain' | 'allow' | 'caution' | 'danger' | 'bare'
</script>

<script setup lang="ts">
withDefaults(defineProps<{ type?: 'button' | 'submit'; variant?: ButtonVariant; busy?: boolean; disabled?: boolean }>(), {
  type: 'button', variant: 'primary',
})
</script>

<template>
  <button :type="type" :class="variant === 'bare' ? 'bare-control' : 'app-button'" :data-variant="variant" :disabled="disabled || busy" :aria-busy="busy">
    <slot />
  </button>
</template>
