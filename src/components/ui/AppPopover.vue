<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'

const open = defineModel<boolean>('open', { default: false })
withDefaults(defineProps<{
  label: string
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
  modal?: boolean
  menuHost?: HTMLElement
  contentClass?: string
}>(), { side: 'bottom', align: 'start', modal: false })

function keepSelectOpen(event: Event) {
  const target = event.target
  if (target instanceof Element && target.closest('.app-select-menu')) event.preventDefault()
}
</script>

<template>
  <PopoverRoot v-model:open="open" :modal="modal">
    <PopoverTrigger as-child><slot name="trigger" /></PopoverTrigger>
    <PopoverPortal :to="menuHost || 'body'">
      <PopoverContent :class="['app-popover', contentClass]" :aria-label="label" :side="side" :align="align" :side-offset="7"
        :collision-padding="10" @interact-outside="keepSelectOpen">
        <slot />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style scoped>
:global(.app-popover) {
  z-index: 19;
  width: max-content;
  min-width: 218px;
  max-width: min(320px, calc(100vw - 24px));
  max-height: calc(100dvh - 24px);
  overflow: auto;
  overscroll-behavior: contain;
  padding: 14px;
  border: 1px solid var(--divider);
  border-radius: 13px;
  background: color-mix(in srgb, var(--surface) 96%, transparent);
  color: var(--text);
  box-shadow: 0 18px 42px #0000003d, inset 0 1px 0 var(--button-highlight);
  backdrop-filter: blur(16px);
  outline: none;
}
:global(.app-popover:focus-visible) { border-color: var(--link); box-shadow: 0 0 0 2px color-mix(in srgb, var(--link) 32%, transparent); }
@media (prefers-reduced-motion: no-preference) {
  :global(.app-popover) { animation: popover-in 150ms var(--ease); }
  @keyframes popover-in { from { opacity: 0; transform: translateY(4px) scale(.985); } }
}
</style>
