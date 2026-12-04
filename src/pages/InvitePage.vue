<script setup lang="ts">
import { onMounted,onUnmounted,ref } from 'vue'
import { useRoute,useRouter } from 'vue-router'
import AppButton from '../components/ui/AppButton.vue'
import { message,record } from '../features/media/api'
import { useAccountStore } from '../features/auth/account'
import { request,roomWriter } from '../features/rooms/api'
import '../features/rooms/rooms.css'
const account = useAccountStore()
const route = useRoute()
const router = useRouter()
const path = '/invites/' + encodeURIComponent(String(route.params.token))
const ctrl = new AbortController()
const error = ref('')
const ready = ref(false)
const busy = ref(false)
const existing = ref('')
const post = roomWriter()
async function preview() {
  busy.value = true; error.value = ''
  try {
    const data = await request(path,ctrl.signal)
    if (!record(data) || (data.status !== 'available' && typeof data.room_id !== 'string')) throw new Error('邀请信息无效')
    if (typeof data.room_id === 'string') existing.value = data.room_id
    ready.value = true
  } catch(e) { error.value = message(e) }
  finally { busy.value = false }
}
async function accept() {
  if (busy.value) return
  busy.value = true; error.value = ''
  try {
    const ack = await post(path + '/accept',{},ctrl.signal)
    if (!ctrl.signal.aborted) await router.replace('/rooms/' + ack.room_id)
  } catch(e) { error.value = message(e) }
  finally { busy.value = false }
}
onMounted(preview)
onUnmounted(() => ctrl.abort())
</script>
<template>
  <main class="room-page"><h1>共学邀请</h1>
    <p v-if="busy" role="status">正在处理邀请…</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="ready">
      <RouterLink class="app-button" data-variant="primary" v-if="existing" :to="'/rooms/' + existing">回到我的房间</RouterLink>
      <template v-else-if="!account.user"><p>登录后即可确认是否加入。</p><RouterLink class="app-button" data-variant="primary" :to="{name:'login',query:{redirect:route.fullPath}}">登录后接受邀请</RouterLink></template>
      <template v-else><p>将以 {{ account.user.nickname }} 的身份加入本次共学。</p><AppButton :busy="busy" @click="accept">加入房间</AppButton></template>
    </template>
    <AppButton v-else-if="error" variant="plain" @click="preview">重新检查邀请</AppButton>
  </main>
</template>
