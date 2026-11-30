<script setup lang="ts">
withDefaults(defineProps<{ type?: 'button' | 'submit'; variant?: 'primary' | 'plain'; busy?: boolean; disabled?: boolean }>(), {
  type: 'button', variant: 'primary',
})
</script>

<template>
  <button :type="type" :class="{ 'app-button': variant === 'primary' }" :disabled="disabled || busy" :aria-busy="busy">
    <slot />
  </button>
</template>

<style scoped>
.app-button {
  min-height: 44px;
  padding: 10px 16px;
  border: 0;
  border-radius: 14px;
  background: linear-gradient(180deg, var(--button-top), var(--button-mid) 45%, var(--button-base));
  color: var(--button-text);
  font-size: 14px;
  font-weight: 650;
  box-shadow: inset 0 1px 1px #ffffffa6, inset 0 -2px 2px #0003, 0 2px 4px #0003;
}
.app-button:disabled { opacity: .62; cursor: default; }
.app-button[aria-busy="true"] { cursor: progress; }
</style>
