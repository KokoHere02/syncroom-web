<script setup lang="ts">
import { onUnmounted, reactive, ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import { mediaPost, message, type Video } from './api'

const props = defineProps<{ video: Video }>()
const emit = defineEmits<{ saved: []; cancel: [] }>()
const form = reactive({ title: props.video.title, description: props.video.description, tags: props.video.tags, expected_revision: props.video.revision, category: props.video.category })
const cover = ref<File>()
const busy = ref(false)
const error = ref('')
const controller = new AbortController()
onUnmounted(() => controller.abort())
function chooseCover(event: Event) {
  if (event.target instanceof HTMLInputElement) cover.value = event.target.files?.[0]
}
async function encodeCover(file: File) {
  const reader = new FileReader()
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => {
      if (typeof reader.result !== 'string') reject(new Error('无法读取封面'))
      else resolve(reader.result.slice(reader.result.indexOf(',') + 1))
    }
    reader.onerror = () => reject(new Error('无法读取封面'))
    reader.readAsDataURL(file)
  })
}
async function save() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (cover.value && cover.value.size > 2 * 1024 * 1024) throw new Error('封面最大 2 MiB')
    const image = cover.value ? await encodeCover(cover.value) : undefined
    await mediaPost(props.video.id + '/edit', { ...form, cover: image }, controller.signal)
    emit('saved')
  } catch (cause) { if (!controller.signal.aborted) error.value = message(cause) }
  finally { busy.value = false }
}
</script>
<template>
  <form @submit.prevent="save">
    <h2>编辑视频信息</h2>
    <label>标题<input v-model.trim="form.title" required maxlength="200" /></label>
    <label>分类<input v-model.trim="form.category" maxlength="64" /></label>
    <label>标签（空格分隔）<input v-model.trim="form.tags" maxlength="256" /></label>
    <label>简介<textarea v-model="form.description" maxlength="2000" rows="3" /></label>
    <label>更换封面（PNG 或 JPEG，最大 2 MiB）<input type="file" accept="image/png,image/jpeg" @change="chooseCover" /></label>
    <label v-if="video.publication_status === 'pending' || video.publication_status === 'published'"><span><input type="checkbox" required /> 确认撤回当前发布或投稿，保存后重新送审</span></label>
    <p v-if="error" role="alert">{{ error }}</p>
    <div><AppButton type="submit" :busy="busy">保存</AppButton><AppButton variant="plain" :disabled="busy" @click="$emit('cancel')">取消</AppButton></div>
  </form>
</template>
<style scoped>
form { padding: 16px 0 24px; display: grid; gap: 12px; max-width: 600px; }
h2 { margin: 0; }
label { display: grid; gap: 4px; font-size: 14px; }
input, textarea { border: 1px solid var(--divider); border-radius: 13px; padding: 9px 12px; background: var(--input-bg); color: var(--text); font: inherit; width: 100%; }
input[type="checkbox"] { width: auto; }
form div { display: flex; gap: 16px; }
</style>
