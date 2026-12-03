<script setup lang="ts">
import { ref, watch, onUnmounted } from 'vue'
import { useRoute,useRouter } from 'vue-router'
import { DialogRoot,DialogTitle,DialogDescription,DialogContent,DialogPortal,DialogOverlay,DialogTrigger,DialogClose } from 'reka-ui'
import AppButton from '../../components/ui/AppButton.vue'
import MediaPicker from './MediaPicker.vue'
import { useAccountStore } from '../auth/account'
import { type CatalogItem } from '../media/library'
import { message } from '../media/api'
import { roomWriter } from './api'
import './rooms.css'
const props = defineProps<{ preselected?: CatalogItem }>()
const account = useAccountStore()
const route = useRoute()
const router = useRouter()
const selected = ref<CatalogItem>()
const name = ref('')
const open = ref(false)
const busy = ref(false)
const error = ref('')
const ctrl = new AbortController()
onUnmounted(() => ctrl.abort())
const post = roomWriter()
watch(selected,(v,old) => { if (!name.value || name.value === old?.title + ' · 共学') name.value = v ? (v.title.slice(0,94) + ' · 共学') : '' })
watch(() => route.query.create,v => { if (v === '1' && account.user) change(true) },{immediate:true})
function change(value: boolean) {
  if (busy.value) return
  if (value && !account.user) {
    const target = router.resolve({path:route.path,query:{...route.query,create:'1'}}).fullPath
    void router.push({name:'login',query:{redirect:target}})
    return
  }
  if (value) { selected.value = props.preselected; error.value = '' }
  open.value = value
  if (!value && route.query.create) void router.replace({path:route.path,query:{...route.query,create:undefined}})
}
async function create() {
  if (busy.value || !selected.value || !name.value.trim()) return
  busy.value = true
  try {
    const ack = await post('/rooms',{name:name.value.trim(),description:'',capacity:10,join_policy:'invite_only',media_version_id:selected.value.version_id},ctrl.signal)
    if (!ctrl.signal.aborted) await router.push('/rooms/' + ack.room_id)
  } catch(e) { error.value = message(e) }
  finally { busy.value = false }
}
</script>
<template>
  <DialogRoot :open="open" @update:open="change">
    <DialogTrigger as-child><AppButton>建房共学</AppButton></DialogTrigger>
    <DialogPortal><DialogOverlay class="room-overlay"/><DialogContent class="room-dialog room-form">
      <div class="dialog-heading"><DialogTitle>建房共学</DialogTitle><DialogClose as-child><AppButton variant="plain" aria-label="关闭建房窗口" :disabled="busy">×</AppButton></DialogClose></div>
      <DialogDescription>选择片源，为这次共学起个名字。</DialogDescription>
      <form @submit.prevent="create">
        <MediaPicker v-model="selected"/>
        <label>房间名称<input v-model="name" required maxlength="100" /></label>
        <p v-if="error" role="alert">{{ error }} <RouterLink to="/me/rooms">我的房间</RouterLink></p>
        <footer><DialogClose as-child><AppButton variant="plain" :disabled="busy">取消</AppButton></DialogClose><AppButton type="submit" :busy="busy" :disabled="!selected || !name.trim()">创建并进入房间</AppButton></footer>
      </form>
    </DialogContent></DialogPortal>
  </DialogRoot>
</template>
<style scoped>
.dialog-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.dialog-heading h2 { margin:0; font-size:20px; }
.dialog-heading button { width:32px; height:32px; font-size:20px; line-height:1; border-radius:8px; border:1px solid var(--divider); }
</style>
