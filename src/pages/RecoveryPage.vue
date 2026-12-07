<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import { spaceRequest } from '../features/personal/api'
import { message } from '../features/media/api'

const route = useRoute()
const router = useRouter()
const reset = computed(() => route.name === 'reset-password')
let token = reset.value ? location.hash.slice(1) : ''
const referrerPolicy = document.createElement('meta')
referrerPolicy.name = 'referrer'
referrerPolicy.content = 'no-referrer'
document.head.append(referrerPolicy)
if (token) void router.replace({ path: '/reset-password', hash: '' })
const recoveryContact = import.meta.env.VITE_RECOVERY_CONTACT || '平台管理员'
const email = ref('')
const password = ref('')
const confirmation = ref('')
const busy = ref(false)
const sent = ref(false)
const feedback = ref('')
const ctrl = new AbortController()
onUnmounted(() => { ctrl.abort(); token = ''; referrerPolicy.remove() })
async function submit() {
  if (busy.value) return
  feedback.value = ''
  if (reset.value && password.value !== confirmation.value) { feedback.value = '两次输入的密码不同'; return }
  busy.value = true
  try {
    if (reset.value) {
      await spaceRequest('/auth/password-reset/confirm','POST',{token,new_password:password.value},ctrl.signal)
      token = ''
      await router.replace({ name:'login', query:{ reset:'success' } })
    } else {
      await spaceRequest('/auth/password-reset/requests','POST',{ email:email.value },ctrl.signal)
      sent.value = true
    }
  } catch (e) { if (!ctrl.signal.aborted) feedback.value = message(e) }
  finally { password.value = ''; confirmation.value = ''; busy.value = false }
}
</script>
<template>
  <main class="personal narrow">
    <RouterLink to="/login">返回登录</RouterLink>
    <h1>{{ reset ? '设置新密码' : '找回密码' }}</h1>
    <p v-if="sent" role="status">如果此邮箱可用于找回，你将收到一封重置邮件。链接在 15 分钟内有效。</p>
    <p v-else-if="reset && !token">请打开邮件中的完整链接，或<RouterLink to="/forgot-password">重新申请</RouterLink>。</p>
    <form v-else class="personal-form" @submit.prevent="submit">
      <template v-if="reset">
        <label>新密码<input v-model="password" required minlength="8" type="password" autocomplete="new-password"></label>
        <label>确认新密码<input v-model="confirmation" required type="password" autocomplete="new-password"></label>
      </template>
      <label v-else>已验证邮箱<input v-model.trim="email" required type="email" autocomplete="email"></label>
      <AppButton type="submit" :busy="busy">{{ reset ? '重置密码' : '发送重置邮件' }}</AppButton>
    </form>
    <p v-if="!reset">没有已验证邮箱？请联系{{ recoveryContact }}核验身份，申请人工恢复。</p>
    <p v-if="feedback" role="alert">{{ feedback }} <RouterLink v-if="reset" to="/forgot-password">重新申请</RouterLink></p>
  </main>
</template>
