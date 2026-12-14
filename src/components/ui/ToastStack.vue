<script setup lang="ts">
import { useToastStore } from './toast'

const toast = useToastStore()
</script>

<template>
  <Teleport to="body">
    <div class="toast-stack" aria-label="操作通知">
      <TransitionGroup name="toast" tag="div" class="toast-list">
        <article
          v-for="item in toast.items"
          :key="item.id"
          class="toast"
          :class="'toast--' + item.tone"
          :role="item.tone === 'error' ? 'alert' : 'status'"
        >
          <span class="toast-mark" aria-hidden="true">
            <svg v-if="item.tone === 'error'" viewBox="0 0 24 24">
              <path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 9v5m0 3h.01"/>
            </svg>
            <svg v-else-if="item.tone === 'success'" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="9"/><path d="m8 12 2.7 2.7L16.5 9"/>
            </svg>
            <svg v-else viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>
            </svg>
          </span>
          <div class="toast-copy">
            <strong>{{ item.title }}</strong>
            <p v-if="item.message">{{ item.message }}</p>
          </div>
          <button type="button" class="toast-close" aria-label="关闭通知" @click="toast.dismiss(item.id)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>
          </button>
        </article>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.toast-stack {
  position: fixed;
  z-index: 100;
  inset-inline-end: clamp(14px, 2vw, 26px);
  bottom: clamp(14px, 2.4vw, 28px);
  width: min(380px, calc(100vw - 28px));
  pointer-events: none;
}
.toast-list { display: grid; gap: 10px; }
.toast {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: 11px;
  padding: 14px;
  border: 1px solid var(--divider);
  border-radius: 16px;
  background: color-mix(in srgb, var(--surface) 90%, transparent);
  box-shadow: 0 18px 38px -20px #0008, inset 0 1px 0 var(--button-highlight);
  backdrop-filter: blur(18px) saturate(140%);
  pointer-events: auto;
}
.toast-mark {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--divider);
  border-radius: 10px;
  color: var(--link);
  background: var(--selection);
}
.toast-mark svg, .toast-close svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.toast--error .toast-mark {
  border-color: var(--danger-edge);
  color: var(--danger-text);
  background: var(--danger-bottom);
}
.toast--success .toast-mark {
  border-color: var(--allow-edge);
  color: var(--allow-text);
  background: var(--allow-bottom);
}
.toast-copy { min-width: 0; padding-top: 1px; }
.toast-copy strong { display: block; font-size: 13px; line-height: 1.45; }
.toast-copy p { margin: 3px 0 0; color: var(--text-muted); font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.toast-close {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  margin: -4px -5px 0 0;
  border-radius: 8px;
  color: var(--text-muted);
}
.toast-close:hover { color: var(--text); background: var(--selection); }
.toast-enter-active, .toast-leave-active { transition: opacity 220ms var(--ease), transform 260ms var(--ease); }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateY(10px) scale(.98); }
.toast-move { transition: transform 220ms var(--ease); }
@media (max-width: 520px) {
  .toast-stack { inset-inline: 12px; bottom: 12px; width: auto; }
}
@media (prefers-reduced-motion: reduce) {
  .toast-enter-active, .toast-leave-active, .toast-move { transition: none; }
}
</style>
