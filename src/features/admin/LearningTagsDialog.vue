<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import FormDialog from '../../components/ui/FormDialog.vue'
import { adminErrorMessage, isRequestAborted } from './api'
import LearningTagSelector from './LearningTagSelector.vue'
import { updateLearningResourceTags, type LearningResource } from './learning'

const props = defineProps<{
  open: boolean
  resource: LearningResource | null
  options: readonly string[]
}>()
const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: [payload: { message: string }]
}>()

const draft = ref<string[]>([])
const busy = ref(false)
const error = ref('')
let controller: AbortController | undefined

function reset() {
  controller?.abort()
  controller = undefined
  busy.value = false
  error.value = ''
  draft.value = props.resource ? [...props.resource.tags] : []
}

function updateOpen(value: boolean) {
  if (!busy.value) emit('update:open', value)
}

watch(() => [props.open, props.resource?.id, props.resource?.revision], ([open]) => {
  if (open) reset()
})

onUnmounted(() => controller?.abort())

async function submit() {
  const resource = props.resource
  if (!resource || busy.value) return
  controller?.abort()
  const request = new AbortController()
  controller = request
  busy.value = true
  error.value = ''
  try {
    await updateLearningResourceTags(resource.id, {
      tags: draft.value,
      revision: resource.revision,
    }, request.signal)
    if (request.signal.aborted) return
    emit('update:open', false)
    emit('saved', { message: `已更新「${resource.title}」的标签。` })
  } catch (cause) {
    if (!request.signal.aborted && !isRequestAborted(cause)) error.value = adminErrorMessage(cause)
  } finally {
    if (controller === request) {
      controller = undefined
      busy.value = false
    }
  }
}
</script>

<template>
  <FormDialog
    :open="open"
    title="编辑学习资源标签"
    :busy="busy"
    submit-label="保存标签"
    @update:open="updateOpen"
    @submit="submit"
  >
    <div class="tags-dialog">
      <div v-if="resource" class="tags-target">
        <strong>{{ resource.title }}</strong>
        <span>标签用于用户端筛选，可同时选择多个；不会改变来源、许可或复核状态。</span>
      </div>
      <LearningTagSelector
        v-model="draft"
        :options="options"
        :disabled="busy"
      />
      <p v-if="error" class="tags-error" role="alert">{{ error }}。如果标签刚被其他人修改，请关闭后刷新再试。</p>
    </div>
  </FormDialog>
</template>

<style scoped>
.tags-dialog {
  display: grid;
  gap: 14px;
  min-width: 0;
}

.tags-target {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--divider);
  border-radius: 11px;
  background: var(--surface-2);
}

.tags-target strong {
  color: var(--text);
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.tags-target span {
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.tags-error {
  margin: 0;
  color: var(--danger);
  font-size: 12px;
  line-height: 1.55;
}
</style>
