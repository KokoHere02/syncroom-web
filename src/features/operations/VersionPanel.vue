<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import StorageUsage from './StorageUsage.vue'
import { uploadVideo } from '../media/upload'
import type { CatalogItem } from '../media/library'
import { bytes, date, num, rows, spaceRequest, str, useData, useMutation } from './api'

const Player = defineAsyncComponent(() => import('../media/RoomPlayer.vue'))
const props = defineProps<{ item: CatalogItem; review: boolean }>()
const emit = defineEmits<{ changed: [notice?: string] }>()
const { data, error, loading, refresh } = useData(
  () => '/media/' + props.item.id + '/versions',
  value => rows(value).map(row => ({
    version_id: str(row, 'version_id'),
    playback_resource_id: str(row, 'playback_resource_id'),
    number: num(row, 'version_no'),
    stage: str(row, 'lifecycle'),
    status: str(row, 'status'),
    blocked: row.blocked === true,
    expected_size_bytes: num(row, 'expected_size_bytes'),
    file_sha256: str(row, 'file_sha256'),
    duration: num(row, 'duration_ms'),
    created: num(row, 'created_at_ms'),
    note: str(row, 'review_note'),
  })),
)
const open = computed(() => data.value?.find(version =>
  ['pending', 'candidate', 'rejected'].includes(version.stage) && version.status !== 'failed',
))
const { busy, feedback, run } = useMutation()
const progress = ref('')
const preview = ref('')
const note = ref('')
const action = ref('')
const target = ref('')
const file = ref<File>()
const previewItem = computed(() => data.value?.find(version => version.version_id === preview.value))
const targetItem = computed(() => data.value?.find(version => version.version_id === target.value))
const controller = new AbortController()
onBeforeUnmount(() => controller.abort())

const labels: Record<string, string> = {
  active: '当前版',
  history: '历史版',
  candidate: '候选版',
  pending: '等待新版审核',
  rejected: '已退回',
  cancelled: '已取消',
  activate: '启用新版',
  submit: '提交新版审核',
  reject: '退回新版',
  publish: '发布新版',
  cancel: '取消候选版',
  block: '禁播此版本',
  ready: '可播放',
  uploading: '待完成上传',
  processing: '校验中',
  failed: '上传失败',
}

const requiresNote = computed(() =>
  ['submit', 'reject'].includes(action.value) || (props.review && action.value === 'cancel'),
)
const dialogTitle = computed(() =>
  action.value === 'cancel' && targetItem.value?.status === 'failed' ? '清理失败版本' : labels[action.value] ?? '版本操作',
)
const dialogDescription = computed(() => {
  if (action.value === 'cancel' && targetItem.value?.status === 'failed') {
    return '清理后该失败版本会从列表隐藏，已上传的临时文件将在后台删除；后台清理完成前仍会占用存储额度。'
  }
  if (action.value === 'cancel') return '取消后该候选版本不会启用，已上传的临时文件将在后台清理。'
  if (action.value === 'submit') return '提交后由运营审核该版本，审核期间原版本继续提供服务。'
  return '对《' + props.item.title + '》的选定版本执行此操作。'
})

function pick(event: Event) {
  if (event.target instanceof HTMLInputElement) file.value = event.target.files?.[0]
}
function upload() {
  const selected = file.value
  if (!selected) return
  const success = '新版已上传'
  void run(async () => {
    try {
      await uploadVideo(
        selected,
        open.value?.status === 'uploading' ? open.value : null,
        controller.signal,
        progressValue => { progress.value = progressValue.step + ' ' + progressValue.percent + '%' },
        async () => {},
        { id: props.item.id, expected_revision: props.item.revision, operation_id: crypto.randomUUID() },
      )
    } finally {
      if (!controller.signal.aborted) refresh()
    }
    file.value = undefined
    emit('changed', success)
  }, success)
}
function ask(id: string, kind: string) {
  target.value = id
  feedback.value = ''
  action.value = kind
  note.value = props.review && kind === 'cancel' ? '清理上传失败版本' : ''
}
function apply() {
  if (!action.value || !target.value || busy.value) return
  if (requiresNote.value && !note.value.trim()) {
    feedback.value = '请填写处理说明'
    return
  }
  const currentAction = action.value
  const success = dialogTitle.value + '成功'
  void run(async () => {
    await spaceRequest(
      '/media/' + props.item.id + '/versions/' + target.value + '/' + currentAction,
      'POST',
      { revision: props.item.revision, note: note.value.trim() },
    )
    action.value = ''
    refresh()
    emit('changed', success)
  }, success)
}
</script>
<template>
  <section class="ops-panel">
    <h2>片源版本</h2>
    <StorageUsage v-if="!review" :revision="item.revision" />
    <p v-if="loading" role="status">正在读取版本…</p>
    <p v-if="error" role="alert">
      {{ error }}
      <AppButton variant="plain" @click="refresh">重试</AppButton>
    </p>
    <template
      v-if="!review && item.status === 'ready' && !item.playback_blocked && item.publication_status !== 'pending' && (!open || open.status === 'uploading')"
    >
      <p class="muted">原房间和笔记继续使用原版本。新版启用后，新打开的收藏会播放新版。</p>
      <label>
        {{ open ? '选择原文件续传' : '替换片源' }}
        <input type="file" accept=".mp4,video/mp4" :disabled="busy" @change="pick" />
      </label>
      <AppButton :busy="busy && !action" :disabled="!file" @click="upload">
        {{ open ? '继续上传' : '上传新版' }}
      </AppButton>
      <span role="status">{{ progress }}</span>
    </template>
    <ul class="ops-list">
      <li v-for="version in data" :key="version.version_id">
        <strong>
          V{{ version.number }} · {{ labels[version.stage] }} ·
          {{ version.blocked ? '已禁播' : labels[version.status] }}
        </strong>
        <p class="muted">
          {{ bytes(version.expected_size_bytes) }} · {{ Math.round(version.duration / 1000) }} 秒 ·
          {{ date(version.created) }}
          <span v-if="version.note"> · {{ version.note }}</span>
        </p>
        <div class="ops-row">
          <AppButton
            v-if="!version.blocked && version.status === 'ready' && version.stage !== 'cancelled'"
            variant="plain"
            @click="preview = version.version_id"
          >
            预览 V{{ version.number }}
          </AppButton>
          <template v-if="!review && ['candidate', 'rejected', 'pending'].includes(version.stage)">
            <AppButton
              v-if="version.status === 'ready' && version.stage !== 'pending'"
              variant="plain"
              @click="ask(version.version_id, item.publication_status === 'published' ? 'submit' : 'activate')"
            >
              {{ item.publication_status === 'published' ? '提交新版审核' : '启用新版' }}
            </AppButton>
            <AppButton
              :variant="version.status === 'failed' ? 'danger' : 'plain'"
              @click="ask(version.version_id, 'cancel')"
            >
              {{ version.status === 'failed' ? '删除失败版本' : '取消候选版' }}
            </AppButton>
          </template>
          <template v-if="review && version.stage === 'pending' && version.status === 'ready'">
            <AppButton @click="ask(version.version_id, 'publish')">发布新版</AppButton>
            <AppButton variant="plain" @click="ask(version.version_id, 'reject')">退回新版</AppButton>
          </template>
          <AppButton
            v-if="review && version.status === 'failed' && ['candidate', 'pending', 'rejected'].includes(version.stage)"
            variant="danger"
            @click="ask(version.version_id, 'cancel')"
          >
            清理失败版本
          </AppButton>
        </div>
      </li>
    </ul>
    <Player
      v-if="previewItem?.playback_resource_id"
      :key="previewItem.playback_resource_id"
      :video="{ title: item.title, playback_resource_id: previewItem.playback_resource_id }"
      :review="review"
      @close="preview = ''"
    />
    <p v-if="feedback && !action" role="status">{{ feedback }}</p>
    <ConfirmDialog
      :open="!!action"
      :title="dialogTitle"
      :description="dialogDescription"
      :busy="busy"
      :disabled="busy || (requiresNote && !note.trim())"
      @update:open="value => { if (!value && !busy) action = '' }"
      @confirm="apply"
    >
      <label>
        授权来源或处理说明
        <textarea v-model="note" maxlength="500" :disabled="busy" />
      </label>
      <p v-if="feedback" role="alert">{{ feedback }}</p>
    </ConfirmDialog>
  </section>
</template>
