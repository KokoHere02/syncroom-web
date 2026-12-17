<script setup lang="ts">
import { computed, nextTick, onUnmounted, reactive, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import { useTheme } from '../../composables/useTheme'
import {
  ContactPasswordRequired,
  RegistrationRequired,
  useAccountStore,
  type LoginMethod,
} from '../../features/auth/account'
import { adminLoginDestination } from '../../router/guards'

type LoginMode = 'password' | 'code'

const methodOptions: readonly { value: LoginMethod; label: string }[] = [
  { value: 'username', label: '用户名' },
  { value: 'phone', label: '手机号' },
  { value: 'email', label: '邮箱' },
]

const methods = {
  phone: {
    label: '手机号',
    type: 'tel',
    placeholder: '输入 11 位手机号',
    autocomplete: 'tel-national',
  },
  email: {
    label: '邮箱',
    type: 'email',
    placeholder: '输入邮箱地址',
    autocomplete: 'email',
  },
  username: {
    label: '用户名',
    type: 'text',
    placeholder: '输入用户名',
    autocomplete: 'username',
  },
} as const

const route = useRoute()
const router = useRouter()
const account = useAccountStore()
const { isDark, toggleTheme } = useTheme()

const method = ref<LoginMethod>('username')
const loginMode = ref<LoginMode>('password')
const drafts = reactive<Record<LoginMethod, string>>({ phone: '', email: '', username: '' })
const password = ref('')
const code = ref('')
const isPasswordVisible = ref(false)
const busy = ref(false)
const sending = ref(false)
const errorMessage = ref('')
const statusMessage = ref('')
const invalidField = ref('')
const remaining = ref(0)
const cooldowns = new Map<string, number>()

let currentRequest: AbortController | undefined
let countdownTimer: number | undefined

const methodInfo = computed(() => methods[method.value])
const needsCode = computed(() => method.value !== 'username' && loginMode.value === 'code')
const canUseCode = computed(() => method.value !== 'username')
const cooldownKey = computed(() => method.value + ':' + drafts[method.value].trim().toLowerCase())
const themeLabel = computed(() => isDark.value ? '切换为浅色' : '切换为深色')
const signedOutNotice = computed(() => {
  const value = route.query.signed_out
  if (value === 'devices') return '设备已退出，请重新登录。'
  if (value === 'deleted') return '账号已注销，当前会话已退出。'
  if (value === 'drafts') return '已退出登录，但本机草稿未能清理。'
  return ''
})

function updateCountdown() {
  const until = cooldowns.get(cooldownKey.value) ?? 0
  remaining.value = Math.max(0, Math.ceil((until - Date.now()) / 1000))
  if (!remaining.value && countdownTimer !== undefined) {
    window.clearInterval(countdownTimer)
    countdownTimer = undefined
  }
}

function clearFeedback() {
  errorMessage.value = ''
  statusMessage.value = ''
  invalidField.value = ''
}

function changeMethod(value: string) {
  if (busy.value || sending.value) return
  if (value !== 'username' && value !== 'phone' && value !== 'email') return
  if (method.value === value) return
  method.value = value
  code.value = ''
  clearFeedback()
  updateCountdown()
  void nextTick(() => document.getElementById('admin-identifier')?.focus())
}

function toggleLoginMode() {
  if (busy.value || sending.value || !canUseCode.value) return
  loginMode.value = loginMode.value === 'code' ? 'password' : 'code'
  code.value = ''
  password.value = ''
  isPasswordVisible.value = false
  clearFeedback()
  void nextTick(() => document.getElementById(needsCode.value ? 'admin-code' : 'admin-password')?.focus())
}

function showError(message: string, fieldId = '') {
  statusMessage.value = ''
  errorMessage.value = message
  invalidField.value = fieldId
  if (fieldId) void nextTick(() => document.getElementById(fieldId)?.focus())
}

function validateIdentifier(identifier: string) {
  if (!identifier) {
    showError('请填写' + methodInfo.value.label, 'admin-identifier')
    return false
  }
  if (method.value === 'phone' && !/^(?:\+86)?1[3-9]\d{9}$/.test(identifier)) {
    showError('请输入 11 位中国大陆手机号', 'admin-identifier')
    return false
  }
  if (method.value === 'email' && !/^[^\s@]+@[^\s@]+$/.test(identifier)) {
    showError('请输入有效邮箱地址', 'admin-identifier')
    return false
  }
  if (method.value === 'username' && !/^[\p{L}\p{N}_-]{2,32}$/u.test(identifier.normalize('NFC'))) {
    showError('用户名需为 2–32 位字母、汉字、数字、下划线或短横线', 'admin-identifier')
    return false
  }
  return true
}

async function sendCode() {
  if (busy.value || sending.value || remaining.value) return
  const identifier = drafts[method.value].trim()
  clearFeedback()
  if (!validateIdentifier(identifier) || method.value === 'username') return

  const controller = new AbortController()
  currentRequest = controller
  sending.value = true
  try {
    await account.sendCode(method.value, identifier, 'login', controller.signal)
    if (controller.signal.aborted) return
    cooldowns.set(cooldownKey.value, Date.now() + 60_000)
    updateCountdown()
    if (countdownTimer === undefined) countdownTimer = window.setInterval(updateCountdown, 1000)
    statusMessage.value = '验证码已发送，5 分钟内有效。'
    void nextTick(() => document.getElementById('admin-code')?.focus())
  } catch (cause) {
    if (controller.signal.aborted) return
    if (cause instanceof RegistrationRequired) {
      showError('登录失败，请检查账号信息或稍后重试')
      return
    }
    showError(cause instanceof Error ? cause.message : '验证码发送失败，请重试')
  } finally {
    if (currentRequest === controller) {
      sending.value = false
      currentRequest = undefined
    }
  }
}

async function submit() {
  if (busy.value || sending.value) return
  clearFeedback()
  const identifier = drafts[method.value].trim()
  if (!validateIdentifier(identifier)) return
  if (needsCode.value && !/^\d{6}$/.test(code.value.trim())) {
    showError('请输入 6 位验证码', 'admin-code')
    return
  }
  if (!needsCode.value && !password.value) {
    showError('请输入密码', 'admin-password')
    return
  }

  const controller = new AbortController()
  currentRequest = controller
  busy.value = true
  try {
    await account.login({
      method: method.value,
      identifier,
      password: needsCode.value ? '' : password.value,
      code: needsCode.value ? code.value.trim() : undefined,
    }, controller.signal)
    password.value = ''
    code.value = ''
    await router.replace(adminLoginDestination(route.query.redirect, account.user?.role))
  } catch (cause) {
    if (controller.signal.aborted) return
    if (cause instanceof ContactPasswordRequired) {
      loginMode.value = 'password'
      password.value = ''
      showError(cause.message, 'admin-password')
      return
    }
    if (cause instanceof RegistrationRequired) {
      showError('登录失败，请检查账号信息或稍后重试')
      return
    }
    showError(cause instanceof Error ? cause.message : '登录失败，请重试')
  } finally {
    if (currentRequest === controller) {
      busy.value = false
      currentRequest = undefined
    }
  }
}

watch(() => drafts[method.value], () => {
  code.value = ''
  if (errorMessage.value) clearFeedback()
})

onUnmounted(() => {
  currentRequest?.abort()
  if (countdownTimer !== undefined) window.clearInterval(countdownTimer)
})
</script>

<template>
  <div class="admin-auth-page">
    <header class="auth-topbar">
      <div class="auth-brand" aria-label="同幕管理后台">
        <span class="logo" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <rect x="2" y="4" width="20" height="16" rx="5" stroke="currentColor" stroke-width="1.8" />
            <path d="m10 8 5 4-5 4z" fill="currentColor" />
          </svg>
        </span>
        <b>同幕</b>
        <span class="brand-badge">管理后台</span>
      </div>
      <div class="auth-actions">
        <AppButton class="icon-button" variant="bare" :aria-label="themeLabel" :title="themeLabel" @click="toggleTheme">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
            <g v-if="isDark">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2" />
            </g>
            <path v-else d="M20.5 14a8.6 8.6 0 0 1-10.6-11A9 9 0 1 0 20.5 14Z" />
          </svg>
        </AppButton>
        <RouterLink to="/library" class="site-link">返回用户端</RouterLink>
      </div>
    </header>

    <main class="auth-main">
      <section class="login-card" aria-labelledby="admin-login-title">
        <header class="card-heading">
          <h1 id="admin-login-title">同幕<span>管理后台</span></h1>
          <p>使用运营或管理员账号登录</p>
        </header>

        <p v-if="signedOutNotice" class="login-notice" role="status">{{ signedOutNotice }}</p>

        <form novalidate :aria-busy="busy" @submit.prevent="submit">
          <div class="method-field">
            <span class="field-label" aria-hidden="true">登录方式</span>
            <div class="method-segments">
              <SlidingSegmented
                :model-value="method"
                :options="methodOptions"
                label="登录方式"
                @update:model-value="changeMethod"
              />
            </div>
          </div>

          <div class="field">
            <label for="admin-identifier">{{ methodInfo.label }}</label>
            <div class="input-wrap">
              <span v-if="method === 'phone'" class="phone-prefix" aria-hidden="true">+86</span>
              <input
                id="admin-identifier"
                v-model="drafts[method]"
                :name="method"
                :type="methodInfo.type"
                :autocomplete="methodInfo.autocomplete"
                :placeholder="methodInfo.placeholder"
                :readonly="busy || sending"
                :aria-invalid="invalidField === 'admin-identifier'"
                :aria-describedby="invalidField === 'admin-identifier' ? 'admin-login-feedback' : undefined"
                required
                autocapitalize="none"
                spellcheck="false"
              >
            </div>
          </div>

          <div v-if="needsCode" class="field">
            <div class="field-heading">
              <label for="admin-code">{{ method === 'phone' ? '短信验证码' : '邮箱验证码' }}</label>
              <AppButton
                class="mode-switch"
                type="button"
                variant="bare"
                :disabled="busy || sending"
                @click="toggleLoginMode"
              >使用密码登录</AppButton>
            </div>
            <div class="input-wrap">
              <input
                id="admin-code"
                v-model.trim="code"
                name="code"
                type="text"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="6"
                placeholder="输入 6 位验证码"
                :readonly="busy"
                :aria-invalid="invalidField === 'admin-code'"
                :aria-describedby="invalidField === 'admin-code' ? 'admin-login-feedback' : undefined"
              >
              <AppButton
                class="send-code"
                type="button"
                variant="plain"
                :busy="sending"
                :disabled="busy || remaining > 0"
                @click="sendCode"
              >{{ sending ? '发送中…' : remaining ? remaining + ' 秒后重发' : '获取验证码' }}</AppButton>
            </div>
          </div>

          <div v-else class="field">
            <div class="field-heading">
              <label for="admin-password">密码</label>
              <AppButton
                v-if="canUseCode"
                class="mode-switch"
                type="button"
                variant="bare"
                :disabled="busy || sending"
                @click="toggleLoginMode"
              >使用验证码登录</AppButton>
            </div>
            <div class="input-wrap">
              <input
                id="admin-password"
                v-model="password"
                name="password"
                :type="isPasswordVisible ? 'text' : 'password'"
                autocomplete="current-password"
                placeholder="输入账号密码"
                :readonly="busy"
                :aria-invalid="invalidField === 'admin-password'"
                :aria-describedby="invalidField === 'admin-password' ? 'admin-login-feedback' : undefined"
                required
              >
              <AppButton
                class="visibility-toggle"
                type="button"
                variant="bare"
                :aria-label="isPasswordVisible ? '隐藏密码' : '显示密码'"
                :aria-pressed="isPasswordVisible"
                @click="isPasswordVisible = !isPasswordVisible"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
                  <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
                  <circle cx="12" cy="12" r="3" />
                  <path v-if="isPasswordVisible" d="m4 3 16 18" />
                </svg>
              </AppButton>
            </div>
          </div>

          <p v-if="errorMessage" id="admin-login-feedback" class="form-message is-error" role="alert">{{ errorMessage }}</p>
          <p v-else-if="statusMessage" class="form-message" role="status">{{ statusMessage }}</p>

          <AppButton class="submit-button" type="submit" :busy="busy" :disabled="sending">
            {{ busy ? '正在登录…' : '登录管理后台' }}
          </AppButton>
        </form>
      </section>
    </main>
  </div>
</template>

<style scoped>
.admin-auth-page {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  overflow-x: clip;
  background:
    radial-gradient(760px 440px at 10% -8%, color-mix(in srgb, var(--link) 9%, transparent), transparent 68%),
    radial-gradient(640px 360px at 96% 104%, color-mix(in srgb, var(--ink) 7%, transparent), transparent 70%),
    var(--page-bg);
  color: var(--text);
}

.auth-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  max-width: 1180px;
  min-height: 68px;
  margin: 0 auto;
  padding: 10px clamp(14px, 3vw, 34px);
}

.auth-brand,
.auth-actions {
  display: flex;
  align-items: center;
}

.auth-brand {
  gap: 8px;
  min-width: 0;
}

.auth-brand b {
  font-size: 19px;
  letter-spacing: .02em;
}

.brand-badge {
  padding: 2px 7px;
  border: 1px solid color-mix(in srgb, var(--divider) 82%, transparent);
  border-radius: 7px;
  background: color-mix(in srgb, var(--surface) 70%, transparent);
  color: var(--text-muted);
  font-size: 10.5px;
  font-weight: 650;
  line-height: 1.5;
  white-space: nowrap;
}

.logo {
  display: grid;
  flex: none;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 9px;
  background: linear-gradient(150deg, #458be2, #1859bd);
  color: #fff;
  box-shadow: inset 0 1px 0 #ffffff4d, 0 3px 8px #102c5c3d;
}

.logo svg {
  width: 21px;
  height: 21px;
}

.auth-actions {
  gap: 8px;
  flex: none;
}

.icon-button {
  display: inline-grid;
  place-items: center;
  width: 38px;
  min-width: 38px;
  height: 38px;
  min-height: 38px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 10px;
  color: var(--text-muted);
}

.icon-button svg {
  width: 19px;
  height: 19px;
}

.site-link {
  padding: 7px 9px;
  border-radius: 8px;
  color: var(--text-muted);
  font-size: 12.5px;
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
}

.auth-main {
  flex: 1;
  display: grid;
  place-items: center;
  padding: clamp(22px, 5vh, 48px) 16px 42px;
}

.login-card {
  width: min(100%, 416px);
  min-width: 0;
  padding: clamp(23px, 4vw, 34px);
  border: 1px solid color-mix(in srgb, var(--divider) 86%, transparent);
  border-radius: 22px;
  background: color-mix(in srgb, var(--surface) 94%, transparent);
  box-shadow:
    0 28px 68px -34px light-dark(rgb(20 35 50 / .34), rgb(0 0 0 / .64)),
    0 8px 22px -16px light-dark(rgb(20 35 50 / .22), rgb(0 0 0 / .44)),
    inset 0 1px 0 var(--button-highlight);
  backdrop-filter: blur(18px) saturate(1.06);
}

.card-heading {
  margin-bottom: 21px;
}

.card-heading h1 {
  width: fit-content;
  margin: 0;
  color: var(--text-accent);
  font: 400 clamp(30px, 4vw, 40px)/1.35 "Syncroom Title", KaiTi, cursive;
  transform: rotate(-1deg);
}

.card-heading h1 span {
  display: inline-block;
  margin-left: .08em;
  color: var(--ink);
}

.card-heading p {
  margin: 8px 0 0;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.6;
}

.login-notice {
  margin: 0 0 15px;
  padding: 9px 11px;
  border: 1px solid color-mix(in srgb, var(--link) 22%, var(--divider));
  border-radius: 11px;
  background: var(--selection);
  color: var(--link);
  font-size: 12px;
  line-height: 1.55;
}

form {
  display: grid;
  gap: 15px;
}

.method-field,
.field {
  display: grid;
  gap: 6px;
  min-width: 0;
}

.field-label,
label {
  color: var(--text);
  font-size: 12.5px;
  font-weight: 600;
}

.method-segments :deep(.sliding-segments) {
  display: grid;
  width: 100%;
}

.field-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.mode-switch {
  flex: none;
  min-height: 26px;
  padding: 0;
  color: var(--link);
  font-size: 11.5px;
  font-weight: 600;
}

.input-wrap {
  display: flex;
  align-items: center;
  min-height: 46px;
  min-width: 0;
  border: 1px solid var(--divider);
  border-radius: 13px;
  background: var(--input-bg);
}

.input-wrap:focus-within {
  border-color: var(--link);
  outline: 2px solid color-mix(in srgb, var(--link) 22%, transparent);
  outline-offset: 1px;
}

.input-wrap:has([aria-invalid="true"]) {
  border-color: var(--error);
}

.input-wrap input {
  flex: 1;
  align-self: stretch;
  min-width: 0;
  padding: 11px 13px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 14px;
}

.input-wrap input::placeholder {
  color: color-mix(in srgb, var(--text-muted) 84%, transparent);
}

.phone-prefix {
  flex: none;
  margin-left: 13px;
  padding-right: 11px;
  border-right: 1px solid var(--divider);
  color: var(--text-muted);
  font: 600 12.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.visibility-toggle {
  display: grid;
  flex: none;
  place-items: center;
  width: 40px;
  min-width: 40px;
  height: 40px;
  min-height: 40px;
  margin-right: 2px;
  padding: 0;
  border-radius: 9px;
  color: var(--text-muted);
}

.visibility-toggle svg {
  width: 18px;
  height: 18px;
}

.send-code {
  flex: none;
  min-height: 40px;
  margin-right: 3px;
  padding: 4px 10px;
  border-radius: 9px;
  font-size: 11.5px;
  white-space: nowrap;
}

.form-message {
  margin: -2px 0 0;
  color: var(--ink);
  font-size: 12px;
  line-height: 1.55;
}

.form-message.is-error {
  color: var(--error);
}

.submit-button {
  width: 100%;
  margin-top: 2px;
}

@media (hover: hover) {
  .icon-button:hover:enabled {
    background: color-mix(in srgb, var(--selection) 72%, transparent);
    color: var(--text);
  }

  .site-link:hover {
    background: color-mix(in srgb, var(--selection) 72%, transparent);
    color: var(--text);
  }

  .visibility-toggle:hover:enabled {
    color: var(--text);
  }
}

.icon-button:focus-visible,
.site-link:focus-visible,
.mode-switch:focus-visible,
.visibility-toggle:focus-visible {
  outline: 2px solid var(--link);
  outline-offset: -2px;
}

@media (prefers-reduced-motion: no-preference) {
  .login-card {
    animation: auth-card-in 340ms var(--ease) both;
  }

  .icon-button,
  .site-link {
    transition: background-color 160ms ease, color 160ms ease, transform 160ms var(--ease);
  }

  .icon-button:active:enabled,
  .site-link:active {
    transform: scale(.97);
  }

  @keyframes auth-card-in {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }
}

@media (max-width: 480px) {
  .auth-topbar {
    min-height: 60px;
    padding: 8px 12px;
  }

  .auth-actions {
    gap: 2px;
  }

  .auth-main {
    align-items: start;
    padding: 24px 12px 32px;
  }

  .login-card {
    padding: 23px 19px 24px;
    border-radius: 19px;
  }

  .input-wrap input {
    font-size: 16px;
  }

  .send-code {
    padding-inline: 8px;
  }
}

@media (max-width: 350px) {
  .brand-badge {
    display: none;
  }

  .mode-switch {
    font-size: 11px;
  }
}

@media (pointer: coarse) {
  .icon-button {
    width: 44px;
    min-width: 44px;
    height: 44px;
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .login-card {
    animation: none;
  }
}
</style>
