<script setup lang="ts">
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import AppButton, { type ButtonVariant } from './AppButton.vue'
import { watch } from 'vue'
const props = defineProps<{ open: boolean; title: string; description: string; busy: boolean; confirmLabel?: string; disabled?: boolean; variant?: ButtonVariant; portalTarget?: HTMLElement; returnFocus?: HTMLElement | null; size?: 'default' | 'wide' }>()
let trigger: HTMLElement | null = null
watch(() => props.open, open => {
  if (open) trigger = props.returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
}, { flush: 'sync' })
function restoreFocus(event: Event) {
  if (trigger?.isConnected) { event.preventDefault(); trigger.focus() }
}
defineEmits<{ 'update:open': [value: boolean]; confirm: [] }>()
</script>
<template>
  <DialogRoot :open="open" @update:open="!busy && $emit('update:open', $event)">
    <DialogPortal :to="portalTarget">
      <DialogOverlay class="overlay" />
      <DialogContent class="dialog" :class="{ wide: size === 'wide' }" @close-auto-focus="restoreFocus">
        <div class="dialog-heading"><DialogTitle class="title">{{ title }}</DialogTitle><DialogDescription v-if="description" class="description">{{ description }}</DialogDescription></div>
        <div class="dialog-body"><slot /></div>
        <footer><DialogClose as-child><AppButton variant="plain" :disabled="busy">取消</AppButton></DialogClose><AppButton :variant="variant ?? 'primary'" :busy="busy" :disabled="disabled" @click="$emit('confirm')">{{ confirmLabel || title }}</AppButton></footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
<style scoped>
.overlay { position:fixed; inset:0; z-index:10; background:#070b11b8; backdrop-filter:blur(5px); }
.dialog { position:fixed; top:50%; left:50%; z-index:11; transform:translate(-50%,-50%); width:min(460px,calc(100vw - 28px)); max-height:min(88dvh,760px); overflow:auto; background:linear-gradient(155deg,color-mix(in srgb,var(--surface) 96%,var(--link) 4%),var(--surface) 42%); color:var(--text); padding:0; border:1px solid color-mix(in srgb,var(--divider) 80%,var(--text-muted)); border-radius:19px; box-shadow:0 28px 80px #00000063,0 3px 12px #00000024,inset 0 1px 0 var(--button-highlight); }
.dialog-heading { display:grid; gap:5px; padding:21px 24px 7px; }
.title { font-size:22px; line-height:1.3; letter-spacing:-.015em; margin:0; }
.description { color:var(--text-muted); font-size:13px; line-height:1.7; overflow-wrap:anywhere; }
.dialog.wide { display:flex; flex-direction:column; width:min(640px,calc(100vw - 28px)); max-height:min(90dvh,820px); overflow:hidden; }
.dialog.wide .dialog-body { flex:1; min-height:0; overflow:auto; padding-bottom:8px; scrollbar-gutter:stable; }
.dialog.wide .dialog-heading,.dialog.wide footer { flex:none; }
.dialog-body:empty { display:none; }
.dialog-body { padding:8px 24px 0; }
.dialog-body :deep(p:last-child) { margin-bottom:0; }
footer { display:flex; justify-content:flex-end; align-items:center; gap:10px; margin:0; padding:12px 24px 19px; }
footer :deep(.app-button) { min-width:96px; }
:global(:root[data-theme="light"]) .dialog { color-scheme:light; }
:global(:root[data-theme="dark"]) .dialog { color-scheme:dark; }
@media (prefers-color-scheme:light) { :global(:root:not([data-theme])) .dialog { color-scheme:light; } }
@media (prefers-color-scheme:dark) { :global(:root:not([data-theme])) .dialog { color-scheme:dark; } }
@media(prefers-reduced-motion:no-preference){.dialog{animation:dialog-in 180ms var(--ease);}@keyframes dialog-in{from{opacity:0;transform:translate(-50%,-48%) scale(.975)}}}
@media(max-width:520px){.dialog-heading{padding:19px 18px 6px}.dialog-body{padding:7px 18px 0}.title{font-size:20px}footer{display:grid;grid-template-columns:1fr 1fr;padding:11px 18px 16px}footer :deep(.app-button){width:100%;min-width:0}}
</style>
