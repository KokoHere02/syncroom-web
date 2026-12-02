<script setup lang="ts">
import { computed, nextTick, onUnmounted, reactive, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import LessonPreview from '../features/auth/LessonPreview.vue'
import { ContactPasswordRequired, RegistrationRequired, useAccountStore, type LoginMethod } from '../features/auth/account'
import { loginDestination } from '../router'

const methods = {
  phone: { label: '手机号', type: 'tel', hint: '输入 11 位手机号', autocomplete: 'tel-national' },
  email: { label: '邮箱', type: 'email', hint: '输入邮箱地址', autocomplete: 'email' },
  username: { label: '用户名', type: 'text', hint: '输入用户名', autocomplete: 'username' },
} as const
const route = useRoute()
const router = useRouter()
const account = useAccountStore()
const isRegistration = computed(() => route.name === 'register')
const method = ref<LoginMethod>('phone')
const drafts = reactive({ phone: '', email: '', username: '' })
const info = computed(() => methods[method.value])
const nickname = ref('')
const password = ref('')
const visible = ref(false)
const busy = ref(false)
const feedback = ref('')
const hasError = ref(false)
const invalid = ref('')
const recovery = ref(false)
const loginMode = ref<'code' | 'password'>('code')
const canSwitchLogin = computed(() => !isRegistration.value && method.value !== 'username')
const needsCode = computed(() => method.value !== 'username' && (isRegistration.value || loginMode.value === 'code'))
const needsOriginalPassword = ref(false)
const needsPassword = computed(() => isRegistration.value || !needsCode.value || needsOriginalPassword.value)
const code = ref('')
const sending = ref(false)
const remaining = ref(0)
const cooldowns = new Map<string, number>()
let timer: number | undefined
function updateCountdown() {
  const until = cooldowns.get(drafts[method.value].trim().toLowerCase()) ?? 0
  remaining.value = Math.max(0, Math.ceil((until - Date.now()) / 1000))
}
let current: AbortController | undefined

async function switchLoginMode() {
  loginMode.value = loginMode.value === 'code' ? 'password' : 'code'
  await nextTick()
  document.getElementById(needsCode.value ? 'verification-code' : 'password')?.focus()
}

function resetFormState() {
  current?.abort()
  current = undefined
  busy.value = false
  visible.value = false
  password.value = ''
  feedback.value = ''
  hasError.value = false
  invalid.value = ''
  recovery.value = false
  needsOriginalPassword.value = false
  code.value = ''
  sending.value = false
  updateCountdown()
}
watch([method, isRegistration, loginMode], resetFormState, { flush: 'sync' })
watch(() => drafts[method.value], () => {
  code.value = ''
  needsOriginalPassword.value = false
  updateCountdown()
})
onUnmounted(() => { current?.abort(); window.clearInterval(timer) })

function showError(message: string, field = '') {
  hasError.value = true
  feedback.value = message
  invalid.value = field
  if (field) void nextTick(() => document.getElementById(field)?.focus())
}

function validateIdentifier(identifier: string) {
  if (!identifier) { showError('请填写' + info.value.label, 'identifier'); return false }
  if (method.value === 'phone' && !/^(?:\+86)?1[3-9]\d{9}$/.test(identifier)) {
    showError('请输入 11 位中国大陆手机号', 'identifier'); return false
  }
  if (method.value === 'email' && !/^[^\s@]+@[^\s@]+$/.test(identifier)) {
    showError('请输入有效邮箱地址', 'identifier'); return false
  }
  if (method.value === 'username' && !/^[\p{L}\p{N}_-]{2,32}$/u.test(identifier.normalize('NFC'))) {
    showError('用户名需为 2–32 位字母、汉字、数字、下划线或短横线', 'identifier'); return false
  }
  return true
}

async function sendCode() {
  const identifier = drafts[method.value].trim()
  if (busy.value || sending.value || remaining.value || !validateIdentifier(identifier)) return
  const controller = new AbortController()
  current = controller
  sending.value = true
  feedback.value = ''
  invalid.value = ''
  try {
    await account.sendCode(method.value, identifier, isRegistration.value ? 'register' : 'login', controller.signal)
    if (controller.signal.aborted) return
    cooldowns.set(identifier.toLowerCase(), Date.now() + 60000)
    updateCountdown()
    if (timer === undefined) timer = window.setInterval(updateCountdown, 1000)
    hasError.value = false
    feedback.value = '验证码已发送，5 分钟内有效。'
    document.getElementById('verification-code')?.focus()
  } catch (error) {
    if (!controller.signal.aborted) showError(error instanceof Error ? error.message : '发送失败，请重试')
  } finally {
    if (current === controller) { sending.value = false; current = undefined }
  }
}

function validate(identifier: string) {
  if (!validateIdentifier(identifier)) return false
  if (needsCode.value && !/^\d{6}$/.test(code.value)) {
    showError('请输入 6 位验证码', 'verification-code'); return false
  }
  if (isRegistration.value && (!nickname.value.trim() || [...nickname.value.trim()].length > 24)) {
    showError('昵称需为 1–24 个字符', 'nickname'); return false
  }
  if (needsPassword.value && (!password.value || (isRegistration.value && [...password.value].length < 8))) {
    showError(isRegistration.value ? '密码至少需要 8 个字符' : '请输入密码', 'password'); return false
  }
  return true
}

async function submit() {
  if (busy.value || sending.value) return
  feedback.value = ''
  invalid.value = ''
  hasError.value = false
  const identifier = drafts[method.value].trim()
  if (!validate(identifier)) return
  const controller = new AbortController()
  current = controller
  busy.value = true
  const input = { method: method.value, identifier, password: needsPassword.value ? password.value : '', code: needsCode.value ? code.value : undefined }
  try {
    if (isRegistration.value) {
      await account.register(input, nickname.value.trim(), controller.signal)
      await router.replace({ name: 'login', query: route.query })
      loginMode.value = 'password'
      feedback.value = '注册成功，请使用刚设置的密码登录。'
      await nextTick()
      document.getElementById('password')?.focus()
    } else {
      await account.login(input, controller.signal)
      password.value = ''
      await router.replace(loginDestination(route.query.redirect))
    }
  } catch (error) {
    if (!controller.signal.aborted && error instanceof RegistrationRequired) {
      const verifiedCode = code.value
      await router.push({ name: 'register', query: route.query })
      code.value = verifiedCode
      feedback.value = error.message
      await nextTick()
      document.getElementById('nickname')?.focus()
      return
    }
    if (!controller.signal.aborted && error instanceof ContactPasswordRequired) {
      needsOriginalPassword.value = true
      showError(error.message, 'password')
      return
    }
    if (!controller.signal.aborted) showError(error instanceof Error ? error.message : '请求失败，请重试')
  } finally {
    if (current === controller) { busy.value = false; current = undefined }
  }
}
</script>

<template>
  <main class="account-spread">
    <section class="account-panel" aria-labelledby="account-title">
      <nav class="modes" :class="{ registering: isRegistration }" aria-label="账号操作">
        <RouterLink :to="{ name: 'login', query: route.query }">登录</RouterLink>
        <RouterLink :to="{ name: 'register', query: route.query }">注册</RouterLink>
      </nav>
      <div :key="route.name" class="form-content">
        <h1 id="account-title">{{ isRegistration ? '新朋友，' : '老朋友，' }}<span>{{ isRegistration ? '来报到' : '请入座' }}<svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><path d="M2 6Q48 0 98 3" pathLength="1"/></svg></span></h1>
        <div class="methods" role="group" aria-label="账号类型">
          <AppButton v-for="(item, key) in methods" :key="key" variant="plain" :disabled="busy"
            :aria-pressed="method === key" @click="method = key">{{ item.label }}</AppButton>
        </div>
        <form novalidate :aria-busy="busy" @submit.prevent="submit">
          <div class="field">
            <label for="identifier">{{ info.label }}</label>
            <div class="input-wrap">
              <span v-if="method === 'phone'" class="prefix">+86</span>
              <input id="identifier" v-model="drafts[method]" :type="info.type" :autocomplete="info.autocomplete"
                :placeholder="info.hint" :readonly="busy || sending" :aria-invalid="invalid === 'identifier'"
                :aria-describedby="invalid === 'identifier' ? 'feedback' : undefined" required autocapitalize="none" spellcheck="false">
            </div>
          </div>
          <div v-if="isRegistration" class="field">
            <label for="nickname">昵称</label>
            <div class="input-wrap"><input id="nickname" v-model="nickname" autocomplete="nickname" placeholder="输入账号昵称"
              :readonly="busy" :aria-invalid="invalid === 'nickname'" :aria-describedby="invalid === 'nickname' ? 'feedback' : undefined" required></div>
          </div>
          <div v-if="needsCode" class="field">
            <div class="field-heading">
              <label for="verification-code">{{ method === 'phone' ? '短信验证码' : '邮箱验证码' }}</label>
              <AppButton v-if="canSwitchLogin" class="login-switch" variant="plain" :disabled="busy || sending" @click="switchLoginMode">切换密码登录</AppButton>
            </div>
            <div class="input-wrap">
              <input id="verification-code" v-model.trim="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="输入 6 位验证码"
                :readonly="busy" :aria-invalid="invalid === 'verification-code'" :aria-describedby="invalid === 'verification-code' ? 'feedback' : undefined">
              <AppButton variant="plain" class="send-code" :busy="sending" :disabled="busy || remaining > 0" @click="sendCode">
                {{ sending ? '发送中…' : remaining ? remaining + ' 秒后重发' : '获取验证码' }}
              </AppButton>
            </div>
          </div>
          <div v-if="needsPassword" class="field">
            <div class="field-heading"><label for="password">密码</label>
              <AppButton v-if="canSwitchLogin && !needsCode" class="login-switch" variant="plain" :disabled="busy || sending" @click="switchLoginMode">切换验证码登录</AppButton>
              <AppButton v-else-if="!isRegistration" variant="plain" class="recovery-link" :aria-expanded="recovery" @click="recovery = !recovery">忘记密码？</AppButton>
            </div>
            <div class="input-wrap">
              <input id="password" v-model="password" :type="visible ? 'text' : 'password'" :readonly="busy"
                :autocomplete="isRegistration ? 'new-password' : 'current-password'" :placeholder="isRegistration ? '至少 8 个字符' : '输入密码'"
                :aria-invalid="invalid === 'password'" :aria-describedby="invalid === 'password' ? 'feedback' : undefined" required>
              <AppButton class="eye" variant="plain" :aria-label="visible ? '隐藏密码' : '显示密码'" :aria-pressed="visible" @click="visible = !visible">
                <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/><path v-if="visible" d="m4 3 16 18"/></svg>
              </AppButton>
              <AppButton v-if="canSwitchLogin && !needsCode" variant="plain" class="recovery-link inline-recovery" :aria-expanded="recovery" @click="recovery = !recovery">忘记密码？</AppButton>
            </div>
            <p v-if="recovery" class="hint" role="status">请联系平台管理员核验身份，协助恢复账号。</p>
          </div>
          <p v-if="feedback" id="feedback" role="status" :class="{ error: hasError }">{{ feedback }} <RouterLink v-if="hasError && !isRegistration" :to="{ name: 'register', query: route.query }">注册新账号</RouterLink></p>
          <AppButton type="submit" :busy="busy" :disabled="sending">{{ busy ? '正在提交…' : isRegistration ? '注册账号' : '登录' }}</AppButton>
        </form>
      </div>
    </section>
    <LessonPreview class="lesson-preview" />
  </main>
</template>

<style scoped>
.account-spread {
  width: min(calc(100% - 48px), 1044px); margin: clamp(36px, 7vh, 88px) auto;
  display: grid; grid-template-columns: minmax(0, 1.18fr) minmax(0, 1fr);
  column-gap: clamp(36px, 7vw, 100px); align-items: start;
}
.lesson-preview { grid-area: 1 / 1; }
.account-panel { grid-area: 1 / 2; min-width: 0; padding: 4px 0 16px clamp(26px, 4vw, 58px); border-left: 1px solid var(--divider); }
.modes { display: grid; grid-template-columns: 1fr 1fr; isolation: isolate; position: relative; border: 1px solid var(--divider); border-radius: 16px; padding: 4px; background: var(--input-bg); }
.modes::before { content: ''; position: absolute; z-index: -1; inset: 4px auto 4px 4px; width: calc((100% - 8px)/2); border: 1px solid var(--divider); border-radius: 12px; background: var(--surface); transition: transform 260ms var(--ease); }
.modes.registering::before { transform: translateX(100%); }
.modes a { text-align: center; padding: 6px 0; color: var(--text-muted); font-size: 14px; text-decoration: none; }
.modes a.router-link-active { color: var(--text); font-weight: 650; }
.form-content { animation: form-in 240ms var(--ease); }
h1 { width: fit-content; margin: 27px 0 14px; color: var(--text-accent); font: 400 clamp(31px, 2.9vw, 44px)/1.45 "Syncroom Title", KaiTi, cursive; transform: rotate(-1deg); }
h1 span { display: inline-block; position: relative; color: var(--ink); }
h1 svg { position: absolute; bottom: -.04em; left: 0; width: 100%; height: .23em; overflow: visible; }
h1 path { fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-dasharray: 1; animation: underline 380ms var(--ease); }
.methods { display: flex; gap: 20px; margin-bottom: 16px; border-bottom: 1px solid var(--divider); }
.methods button { min-height: 40px; color: var(--text-muted); font-size: 13px; border-bottom: 2px solid transparent; }
.methods button[aria-pressed="true"] { color: var(--link); font-weight: 650; border-color: var(--link); }
form { display: grid; gap: 15px; }
.field { display: grid; gap: 6px; }
.field-heading { display: flex; align-items: center; justify-content: space-between; }
label { font-size: 13px; font-weight: 600; }
.input-wrap { min-height: 45px; display: flex; align-items: center; background: var(--input-bg); border: 1px solid var(--divider); border-radius: 13px; }
.input-wrap:focus-within { outline: 2px solid var(--link); outline-offset: 1px; }
.input-wrap:has([aria-invalid="true"]) { border-color: var(--error); }
input { flex: 1; min-width: 0; padding: 11px 13px; color: var(--text); border: 0; background: transparent; font-size: 14px; outline: none; }
input::placeholder { color: var(--text-muted); }
.prefix { margin-left: 13px; padding-right: 12px; border-right: 1px solid var(--divider); color: var(--text-muted); font: 600 13px monospace; }
.eye { display: grid; place-items: center; width: 40px; height: 40px; color: var(--text-muted); }
.eye svg { width: 18px; }
.recovery-link { color: var(--link); font-size: 12px; }
.inline-recovery { margin-right: 12px; white-space: nowrap; }
.login-switch, .send-code { color: var(--text-muted); font-size: 13px; }
.login-switch:enabled, .send-code:enabled { color: var(--link); font-weight: 650; }
.send-code { min-height: 42px; padding: 0 12px; white-space: nowrap; }
.hint, #feedback { margin: 0; color: var(--text-muted); font-size: 13px; }
#feedback.error { color: var(--error); }
@keyframes form-in { from { opacity: 0; transform: translateY(3px); } }
@keyframes underline { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@media (max-width: 760px) {
  .account-spread { display: flex; flex-direction: column; gap: 26px; width: min(calc(100% - 32px), 540px); margin: 22px auto; }
  .account-panel, .lesson-preview { width: 100%; }
  .account-panel { padding: 0 0 24px; border: 0; border-bottom: 1px solid var(--divider); }
  h1 { margin-top: 18px; }
  input { font-size: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .modes::before { transition: none; }
  .form-content, h1 path { animation: none; }
}
</style>
