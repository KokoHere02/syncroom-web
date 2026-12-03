<script setup lang="ts">
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import AppButton from './AppButton.vue'
import { watch } from 'vue'
const props = defineProps<{ open: boolean; title: string; description: string; busy: boolean; confirmLabel?: string; disabled?: boolean; danger?: boolean }>()
let trigger: HTMLElement | null = null
watch(() => props.open, open => {
  if (open) trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
}, { flush: 'sync' })
function restoreFocus(event: Event) {
  if (trigger?.isConnected) { event.preventDefault(); trigger.focus() }
}
defineEmits<{ 'update:open': [value: boolean]; confirm: [] }>()
</script>
<template>
  <DialogRoot :open="open" @update:open="!busy && $emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay class="overlay" />
      <DialogContent class="dialog" @close-auto-focus="restoreFocus">
        <DialogTitle class="title">{{ title }}</DialogTitle>
        <DialogDescription class="description">{{ description }}</DialogDescription>
        <slot />
        <footer><DialogClose as-child><AppButton variant="plain" :disabled="busy">取消</AppButton></DialogClose><AppButton :class="{ danger }" :variant="danger ? 'plain' : 'primary'" :busy="busy" :disabled="disabled" @click="$emit('confirm')">{{ confirmLabel || title }}</AppButton></footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
<style scoped>
.overlay { position: fixed; inset: 0; z-index: 10; background: #070b11a8; }
.dialog { position: fixed; top: 50%; left: 50%; z-index: 11; transform: translate(-50%, -50%); width: min(400px, 90vw); max-height: 88dvh; overflow: auto; background: var(--surface); color: var(--text); padding: 22px; border: 1px solid var(--divider); border-radius: 15px; }
.title { font-size: 20px; margin: 0; }
.description { color: var(--text-muted); font-size: 14px; overflow-wrap: anywhere; }
.danger { border:1px solid color-mix(in srgb,var(--error) 50%,transparent); color:var(--error); min-height:40px; padding:6px 12px; border-radius:8px; }
footer { display: flex; justify-content: flex-end; align-items: center; gap: 18px; margin-top: 18px; }
</style>
