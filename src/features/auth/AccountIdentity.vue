<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import AppPopover from '../../components/ui/AppPopover.vue'

type AccountAction = 'primary' | 'secondary' | 'logout'

interface AccountMenuLink {
  key: Exclude<AccountAction, 'logout'>
  label: string
  to: string
  paths: readonly string[]
  circles?: readonly { cx: number; cy: number; r: number }[]
}

const props = withDefaults(defineProps<{
  nickname: string
  id: string
  logoutBusy?: boolean
  realm?: 'client' | 'admin'
  roleLabel?: string
  errorMessage?: string
}>(), {
  realm: 'client',
})
const emit = defineEmits<{
  logout: []
}>()

const open = defineModel<boolean>('open', { default: false })
const copied = ref(false)
const copyMessage = ref('')
const hoveredAction = ref<AccountAction | null>(null)
const highlightTop = ref(0)
const highlightHeight = ref(0)
const actionRegion = ref<HTMLElement | null>(null)
let copyResetTimer: ReturnType<typeof setTimeout> | undefined

const compactId = computed(() => {
  if (props.id.length <= 15) return props.id
  return `${props.id.slice(0, 4)}...${props.id.slice(-5)}`
})
const menuLinks = computed<readonly AccountMenuLink[]>(() => {
  if (props.realm === 'admin') {
    return [
      {
        key: 'primary',
        label: '账号安全',
        to: '/admin/account',
        paths: [
          'M12 3 4.5 6v5.5c0 4.5 3.1 7.8 7.5 9.5 4.4-1.7 7.5-5 7.5-9.5V6L12 3Z',
          'M9 12l2 2 4-4',
        ],
      },
      {
        key: 'secondary',
        label: '返回用户端',
        to: '/library',
        paths: ['M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5Z'],
      },
    ]
  }
  return [
    {
      key: 'primary',
      label: '我的空间',
      to: '/me/rooms',
      paths: ['M4 7.5A2.5 2.5 0 0 1 6.5 5h4l2 2h5A2.5 2.5 0 0 1 20 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-9Z'],
    },
    {
      key: 'secondary',
      label: '播放与提示',
      to: '/me/preferences',
      paths: ['M8 6v12M16 6v12M4 9h8M12 15h8'],
      circles: [
        { cx: 8, cy: 9, r: 2 },
        { cx: 16, cy: 15, r: 2 },
      ],
    },
  ]
})
const highlightStyle = computed(() => ({
  transform: `translate3d(0, ${highlightTop.value}px, 0)`,
  height: `${highlightHeight.value}px`,
}))

watch(open, (isOpen) => {
  hoveredAction.value = null
  if (!isOpen) {
    copyMessage.value = ''
  } else {
    highlightTop.value = 0
    highlightHeight.value = 0
  }
})
onUnmounted(() => {
  if (copyResetTimer !== undefined) clearTimeout(copyResetTimer)
})

async function writeClipboard(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return
    }
  } catch {
    // Fall through to the selection fallback for browsers that deny clipboard access.
  }
  const input = document.createElement('textarea')
  input.value = text
  input.setAttribute('readonly', '')
  input.style.cssText = 'position:fixed;left:-9999px;opacity:0'
  document.body.append(input)
  input.select()
  input.setSelectionRange(0, text.length)
  const succeeded = document.execCommand('copy')
  input.remove()
  if (!succeeded) throw new Error('复制失败')
}

async function copyId() {
  copyMessage.value = ''
  try {
    await writeClipboard(props.id)
    copied.value = true
    if (copyResetTimer !== undefined) clearTimeout(copyResetTimer)
    copyResetTimer = setTimeout(() => {
      copied.value = false
      copyMessage.value = ''
      copyResetTimer = undefined
    }, 1500)
  } catch {
    copied.value = false
    copyMessage.value = '复制失败，请手动选择 ID'
  }
}

function setHighlight(action: AccountAction, event: Event) {
  const element = event.currentTarget
  const region = actionRegion.value
  if (!(element instanceof HTMLElement) || !region) return
  let top = 0
  let current: HTMLElement | null = element
  while (current && current !== region) {
    top += current.offsetTop
    current = current.offsetParent instanceof HTMLElement ? current.offsetParent : null
  }
  hoveredAction.value = action
  highlightTop.value = top
  highlightHeight.value = element.offsetHeight
}

function handlePointerEnter(action: AccountAction, event: PointerEvent) {
  setHighlight(action, event)
}

function handleFocus(action: AccountAction, event: FocusEvent) {
  const element = event.currentTarget
  if (element instanceof HTMLElement && element.matches(':focus-visible')) {
    setHighlight(action, event)
  }
}

function clearHighlight() {
  hoveredAction.value = null
}

function handleRegionFocusOut(event: FocusEvent) {
  const nextTarget = event.relatedTarget
  if (!(nextTarget instanceof Node) || !actionRegion.value?.contains(nextTarget)) {
    clearHighlight()
  }
}

function closeMenu() {
  hoveredAction.value = null
  open.value = false
}
</script>
<template>
  <AppPopover v-model:open="open" label="账号菜单" side="bottom" align="end" content-class="account-popover">
    <template #trigger>
      <AppButton class="identity" variant="bare" :aria-label="nickname + '的账号菜单'">
        <svg class="identity-user" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="8" r="3.4"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/></svg>
        <span class="identity-name">{{ nickname }}</span>
        <svg class="identity-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 9.5 5 5 5-5"/></svg>
      </AppButton>
    </template>
    <div class="account-menu">
      <div class="account-head account-stagger" :style="{ '--stagger-index': 0 }">
        <div class="account-title-row">
          <strong class="account-name" :title="nickname">{{ nickname }}</strong>
          <span v-if="roleLabel" class="account-role">{{ roleLabel }}</span>
        </div>
        <div v-if="id" class="account-id-row">
          <code class="account-id" :title="id" :aria-label="'用户 ID：' + id">ID: {{ compactId }}</code>
          <AppButton
            variant="plain"
            class="account-copy"
            :class="{ 'is-copied': copied }"
            :aria-label="copyMessage || (copied ? '已复制用户 ID' : '复制用户 ID')"
            :title="copyMessage || (copied ? '已复制' : '复制 ID')"
            @click.stop="copyId"
          >
            <span class="copy-icons" aria-hidden="true">
              <svg class="copy-icon" viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              <svg class="check-icon" viewBox="0 0 24 24"><path d="m5 12.5 4.2 4.2L19 7"/></svg>
            </span>
          </AppButton>
        </div>
        <span class="account-status" role="status" aria-live="polite">{{ copyMessage || (copied ? '用户 ID 已复制' : '') }}</span>
      </div>
      <div class="account-divider account-stagger" :style="{ '--stagger-index': 1 }" aria-hidden="true"></div>
      <div ref="actionRegion" class="account-action-region" @pointerleave="clearHighlight" @focusout="handleRegionFocusOut">
        <span
          class="account-highlight"
          :class="{ 'is-visible': hoveredAction !== null, 'is-danger': hoveredAction === 'logout' }"
          :style="highlightStyle"
          aria-hidden="true"
        ></span>
        <nav class="account-actions" aria-label="账号入口">
          <RouterLink
            v-for="(link, index) in menuLinks"
            :key="link.key"
            :to="link.to"
            class="account-action account-stagger"
            :class="{ 'is-highlighted': hoveredAction === link.key }"
            :style="{ '--stagger-index': index + 2 }"
            @pointerenter="handlePointerEnter(link.key, $event)"
            @focus="handleFocus(link.key, $event)"
            @click="closeMenu"
          >
            <svg class="account-action-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path v-for="pathData in link.paths" :key="pathData" :d="pathData" />
              <circle
                v-for="circle in link.circles ?? []"
                :key="`${circle.cx}-${circle.cy}`"
                :cx="circle.cx"
                :cy="circle.cy"
                :r="circle.r"
              />
            </svg>
            <span>{{ link.label }}</span>
          </RouterLink>
        </nav>
        <div class="account-divider account-stagger" :style="{ '--stagger-index': 4 }" aria-hidden="true"></div>
        <AppButton
          variant="plain"
          class="account-action account-action-danger account-stagger"
          :class="{ 'is-highlighted': hoveredAction === 'logout' }"
          :style="{ '--stagger-index': 5 }"
          :busy="logoutBusy"
          @pointerenter="handlePointerEnter('logout', $event)"
          @focus="handleFocus('logout', $event)"
          @click="emit('logout')"
        >
          <svg class="account-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4M14.5 8.5 18 12l-3.5 3.5M18 12H9"/></svg>
          <span>{{ logoutBusy ? '正在退出…' : '退出登录' }}</span>
        </AppButton>
      </div>
      <p v-if="errorMessage" class="account-error account-stagger" :style="{ '--stagger-index': 6 }" role="alert">
        {{ errorMessage }}
      </p>
    </div>
  </AppPopover>
</template>
<style scoped>
:global(.app-popover.account-popover) {
  width: min(208px, calc(100vw - 24px));
  min-width: 0;
  max-width: calc(100vw - 24px);
  max-height: calc(100dvh - 24px);
  overflow: hidden;
  padding: 6px;
  border: 1px solid color-mix(in srgb, var(--divider) 88%, transparent);
  border-radius: 14px;
  background: color-mix(in srgb, var(--surface) 97%, transparent);
  color: var(--text);
  box-shadow:
    0 24px 56px -22px light-dark(rgb(15 23 42 / .32), rgb(0 0 0 / .66)),
    0 10px 24px -16px light-dark(rgb(15 23 42 / .2), rgb(0 0 0 / .46)),
    inset 0 1px 0 var(--button-highlight);
  backdrop-filter: blur(18px) saturate(1.08);
  transform-origin: top right;
  animation: none;
}
:global(.app-popover.account-popover[data-state="closed"]) {
  pointer-events: none;
}
.identity {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 7px;
  border-radius: 9px;
  color: var(--text);
  font-size: 14px;
  transition: background-color 180ms ease, color 180ms ease, transform 140ms var(--ease);
}
.identity-user { width: 18px; height: 18px; flex: none; }
.identity-name { max-width: 7em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.identity-chevron {
  width: 13px;
  height: 13px;
  flex: none;
  color: var(--text-muted);
  transform-origin: center;
  transition: transform 280ms cubic-bezier(.34, 1.56, .64, 1), color 180ms ease;
}
.identity[data-state="open"] .identity-chevron { transform: rotate(180deg); color: var(--text); }
.identity.identity:hover:enabled {
  color: var(--text);
  background: color-mix(in srgb, var(--selection) 72%, transparent);
}
.identity.identity:active { transform: scale(.97); }
.identity:focus-visible,
.account-copy:focus-visible,
.account-action:focus-visible { outline: 2px solid var(--link); outline-offset: -2px; }

.account-menu { position: relative; min-width: 0; color: var(--text); }
.account-head { display: grid; gap: 3px; min-width: 0; padding: 8px 8px 9px; }
.account-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.account-name {
  min-width: 0;
  overflow: hidden;
  color: var(--text);
  font-size: 14px;
  font-weight: 680;
  line-height: 1.35;
  letter-spacing: -.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.account-role {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--selection) 78%, transparent);
  color: var(--text-muted);
  font-size: 10px;
  font-weight: 600;
  line-height: 1.55;
  white-space: nowrap;
}
.account-id-row { display: flex; align-items: center; gap: 5px; min-width: 0; }
.account-id {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--text-muted);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.5;
  letter-spacing: .005em;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.account-head .account-copy {
  position: relative;
  display: inline-grid;
  flex: none;
  place-items: center;
  width: 26px;
  min-width: 26px;
  height: 26px;
  min-height: 26px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--text-muted);
  box-shadow: none;
  transition: background-color 180ms ease, border-color 180ms ease, color 180ms ease, transform 140ms var(--ease);
}
.account-copy::after { content: ''; position: absolute; inset: -6px; }
.account-head .account-copy:hover:enabled {
  border-color: color-mix(in srgb, var(--divider) 72%, transparent);
  background: color-mix(in srgb, var(--selection) 78%, transparent);
  color: var(--text);
  box-shadow: none;
  transform: none;
}
.account-copy.is-copied,
.account-head .account-copy.is-copied:hover:enabled {
  border-color: color-mix(in srgb, var(--ink) 22%, transparent);
  background: color-mix(in srgb, var(--ink) 11%, transparent);
  color: var(--ink);
}
.account-copy.account-copy:active { transform: scale(.97); }
.copy-icons { position: relative; display: block; width: 15px; height: 15px; }
.copy-icon,
.check-icon {
  position: absolute;
  inset: 0;
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: opacity 160ms ease, transform 240ms cubic-bezier(.34, 1.56, .64, 1);
}
.copy-icon { opacity: 1; transform: scale(1); }
.check-icon { opacity: 0; transform: scale(.45) rotate(-18deg); }
.account-copy.is-copied .copy-icon { opacity: 0; transform: scale(.45) rotate(14deg); }
.account-copy.is-copied .check-icon { opacity: 1; transform: scale(1) rotate(0); }
.account-status {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  border: 0;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}
.account-divider { height: 1px; margin: 0 3px; background: color-mix(in srgb, var(--divider) 82%, transparent); }
.account-action-region { position: relative; padding: 4px 0 2px; }
.account-action-region > :not(.account-highlight) { position: relative; z-index: 1; }
.account-highlight {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  z-index: 0;
  height: 0;
  border-radius: 8px;
  background: color-mix(in srgb, var(--selection) 84%, transparent);
  opacity: 0;
  pointer-events: none;
  will-change: transform, height;
  transition:
    transform 220ms cubic-bezier(.22, 1, .36, 1),
    height 220ms cubic-bezier(.22, 1, .36, 1),
    background-color 180ms ease,
    opacity 150ms ease;
}
.account-highlight.is-visible { opacity: 1; }
.account-highlight.is-danger { background: color-mix(in srgb, var(--error) 12%, transparent); }
.account-actions { display: flex; flex-direction: column; gap: 2px; }
.account-action-region .account-action {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  width: 100%;
  height: 36px;
  min-height: 36px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  box-shadow: none;
  font: inherit;
  font-size: 13px;
  font-weight: 520;
  line-height: 1;
  text-decoration: none;
  white-space: nowrap;
  transition: color 160ms ease, transform 140ms var(--ease);
}
.account-action-region .account-action:hover,
.account-action-region .account-action:hover:enabled {
  border-color: transparent;
  background: transparent;
  color: var(--text);
  box-shadow: none;
  transform: none;
  text-decoration: none;
}
.account-action-region .account-action:active {
  box-shadow: none;
  transform: scale(.97);
}
.account-action-region .account-action.account-action-danger { color: var(--text-muted); }
.account-action-region .account-action.account-action-danger:hover,
.account-action-region .account-action.account-action-danger.is-highlighted { color: var(--error); }
.account-action-icon {
  width: 15px;
  height: 15px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: .72;
  transition: opacity 160ms ease;
}
.account-action.is-highlighted .account-action-icon { opacity: 1; }
.account-action[aria-busy="true"] .account-action-icon { display: none; }
.account-error {
  margin: 5px 8px 5px;
  color: var(--error);
  font-size: 11.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

@media (prefers-reduced-motion: no-preference) {
  :global(.app-popover.account-popover[data-state="open"]) {
    animation: account-menu-in 240ms cubic-bezier(.16, 1, .3, 1) backwards;
  }
  :global(.app-popover.account-popover[data-state="closed"]) {
    animation: account-menu-out 160ms cubic-bezier(.4, 0, 1, 1) both;
  }
  @keyframes account-menu-in {
    from { opacity: 0; transform: translateY(-6px) scale(.94); filter: blur(4px); }
    to { opacity: 1; transform: translateY(0) scale(1); filter: blur(0); }
  }
  @keyframes account-menu-out {
    from { opacity: 1; transform: translateY(0) scale(1); filter: blur(0); }
    to { opacity: 0; transform: translateY(-3px) scale(.96); filter: blur(3px); }
  }
  .account-stagger {
    animation: account-item-in 220ms cubic-bezier(.16, 1, .3, 1) backwards;
    animation-delay: calc(var(--stagger-index, 0) * 25ms);
  }
  @keyframes account-item-in {
    from { opacity: 0; transform: translateY(4px); }
    to { opacity: 1; transform: translateY(0); }
  }
}
@media (prefers-reduced-motion: reduce) {
  .identity,
  .identity-chevron,
  .account-copy,
  .copy-icon,
  .check-icon,
  .account-highlight,
  .account-action,
  .account-action-icon { transition: none; }
}
@media (pointer: coarse) {
  .identity { min-height: 44px; }
  .account-action-region .account-action { height: auto; min-height: 44px; }
  .account-head .account-copy { width: 34px; min-width: 34px; height: 34px; min-height: 34px; }
}
@media (max-width: 480px) {
  .identity { justify-content: center; min-width: 42px; padding-inline: 6px; }
  .identity-name { display: none; }
}
</style>
