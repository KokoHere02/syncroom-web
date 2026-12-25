<script setup lang="ts">
import { watch } from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import AppButton from './AppButton.vue'

const props = withDefaults(defineProps<{
  open: boolean
  title: string
  description?: string
  busy?: boolean
  canSubmit?: boolean
  submitLabel?: string
  cancelLabel?: string
  size?: 'default' | 'wide'
}>(), {
  description: '',
  busy: false,
  canSubmit: true,
  submitLabel: '保存',
  cancelLabel: '取消',
  size: 'default',
})

const emit = defineEmits<{
  'update:open': [value: boolean]
  submit: []
}>()

let returnTarget: HTMLElement | null = null

watch(() => props.open, open => {
  if (open) {
    returnTarget = document.activeElement instanceof HTMLElement ? document.activeElement : null
  }
}, { flush: 'sync' })

function updateOpen(next: boolean) {
  if (props.busy) return
  emit('update:open', next)
}

function restoreFocus(event: Event) {
  if (!returnTarget?.isConnected) return
  event.preventDefault()
  returnTarget.focus()
  returnTarget = null
}

function submit() {
  if (props.busy || !props.canSubmit) return
  emit('submit')
}
</script>

<template>
  <DialogRoot :open="open" @update:open="updateOpen">
    <DialogPortal>
      <DialogOverlay class="form-dialog-overlay" />
      <DialogContent
        class="form-dialog"
        :class="{ 'is-wide': size === 'wide' }"
        @close-auto-focus="restoreFocus"
      >
        <form class="form-dialog-form" novalidate @submit.prevent="submit">
          <header class="form-dialog-head">
            <DialogTitle class="form-dialog-title">{{ title }}</DialogTitle>
            <DialogDescription v-if="description" class="form-dialog-description">
              {{ description }}
            </DialogDescription>
          </header>
          <div class="form-dialog-body">
            <slot />
          </div>
          <footer class="form-dialog-actions">
            <DialogClose as-child>
              <AppButton variant="plain" :disabled="busy">{{ cancelLabel }}</AppButton>
            </DialogClose>
            <AppButton type="submit" :busy="busy" :disabled="!canSubmit">{{ submitLabel }}</AppButton>
          </footer>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.form-dialog-overlay {
  position: fixed;
  z-index: 18;
  inset: 0;
  background: #070b11b8;
  backdrop-filter: blur(5px);
}

.form-dialog {
  position: fixed;
  z-index: 19;
  top: 50%;
  left: 50%;
  width: min(460px, calc(100vw - 24px));
  max-height: min(calc(100dvh - 28px), 760px);
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--divider) 82%, var(--text-muted));
  border-radius: 19px;
  background: linear-gradient(
    155deg,
    color-mix(in srgb, var(--surface) 96%, var(--link) 4%),
    var(--surface) 42%
  );
  color: var(--text);
  box-shadow:
    0 26px 72px light-dark(rgb(15 23 42 / .28), rgb(0 0 0 / .58)),
    0 3px 12px light-dark(rgb(15 23 42 / .12), rgb(0 0 0 / .3)),
    inset 0 1px 0 var(--button-highlight);
  transform: translate(-50%, -50%);
}

.form-dialog.is-wide {
  width: min(540px, calc(100vw - 24px));
}

.form-dialog-form {
  display: flex;
  flex-direction: column;
  max-height: inherit;
  min-height: 0;
}

.form-dialog-head {
  flex: none;
  display: grid;
  gap: 4px;
  padding: 20px 22px 13px;
  border-bottom: 1px solid color-mix(in srgb, var(--divider) 76%, transparent);
}

.form-dialog-title {
  margin: 0;
  color: var(--text);
  font-size: 20px;
  font-weight: 700;
  line-height: 1.35;
  letter-spacing: -.02em;
  overflow-wrap: anywhere;
}

.form-dialog-description {
  margin: 0;
  color: var(--text-muted);
  font-size: 12.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.form-dialog-body {
  flex: 1;
  min-height: 0;
  padding: 16px 22px 18px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.form-dialog-actions {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  padding: 13px 22px 17px;
  border-top: 1px solid color-mix(in srgb, var(--divider) 76%, transparent);
}

.form-dialog-actions :deep(.app-button) {
  min-width: 88px;
}

@media (prefers-reduced-motion: no-preference) {
  .form-dialog-overlay {
    animation: form-dialog-overlay-in 160ms ease;
  }

  .form-dialog {
    animation: form-dialog-in 180ms var(--ease);
  }

  @keyframes form-dialog-overlay-in {
    from {
      opacity: 0;
    }
  }

  @keyframes form-dialog-in {
    from {
      opacity: 0;
      transform: translate(-50%, -48%) scale(.975);
    }
  }
}

@media (max-width: 520px) {
  .form-dialog-head {
    padding: 17px 16px 11px;
  }

  .form-dialog-title {
    font-size: 18px;
  }

  .form-dialog-body {
    padding: 14px 16px 16px;
  }

  .form-dialog-actions {
    padding: 11px 16px 14px;
  }

  .form-dialog-actions :deep(.app-button) {
    flex: 1 1 0;
    min-width: 0;
  }
}
</style>
