<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppButton from '../../components/ui/AppButton.vue'
import AnnotationToolIcon from '../rooms/AnnotationToolIcon.vue'
import { annotationTimecode } from '../rooms/annotationGeometry'
import type { Drawing, Kind, Mark } from '../rooms/useRoomAnnotations'
import { message } from './api'
import type { PersonalAnnotations } from './usePersonalAnnotations'

const props = withDefaults(defineProps<{
  session: PersonalAnnotations
  canLocate?: boolean
}>(), { canLocate: false })

const emit = defineEmits<{
  locate: [mark: Mark]
  edit: [mark: Mark]
  remove: [mark: Mark]
}>()

const notice = ref('')
const kindLabels: Record<Kind, string> = {
  pen: '画笔',
  line: '直线',
  arrow: '箭头',
  rect: '矩形',
  text: '文字',
  pointer: '指针',
}

const marks = computed(() =>
  [...props.session.marks.value.values()]
    .filter((mark): mark is Mark & { drawing: Drawing } => Boolean(mark.drawing))
    .sort((left, right) =>
      (left.drawing.at_ms - right.drawing.at_ms) || left.annotation_id.localeCompare(right.annotation_id),
    ),
)

watch(() => props.session.key.value, () => {
  notice.value = ''
})

function kindLabel(kind: Kind) {
  return kindLabels[kind]
}

function summary(drawing: Drawing) {
  return drawing.text?.trim() || kindLabel(drawing.kind)
}

async function history(direction: 'undo' | 'redo') {
  if (props.session.saving.value) return
  notice.value = ''
  try {
    await props.session[direction]()
    notice.value = direction === 'undo' ? '已撤销上一步批注修改' : '已重做批注修改'
  } catch (cause) {
    notice.value = message(cause)
  }
}
</script>

<template>
  <section class="marks-panel" aria-label="我的画面批注">
    <header class="marks-head">
      <div>
        <strong>画面批注</strong>
        <small>仅保存在当前浏览器</small>
      </div>
      <div class="history-actions">
        <AppButton
          variant="bare"
          :disabled="!session.canUndo.value || session.saving.value"
          @click="history('undo')"
        >
          撤销
        </AppButton>
        <AppButton
          variant="bare"
          :disabled="!session.canRedo.value || session.saving.value"
          @click="history('redo')"
        >
          重做
        </AppButton>
      </div>
    </header>

    <p v-if="notice" class="marks-notice" role="status">{{ notice }}</p>
    <p v-if="session.error.value" class="marks-error" role="alert">
      {{ session.error.value }}
      <AppButton variant="plain" @click="session.reload()">重新加载</AppButton>
    </p>
    <p v-else-if="!session.key.value" class="marks-empty">选择剧集并开始播放后，可在此查看画面批注。</p>
    <p v-else-if="session.loading.value" class="marks-empty" role="status">正在读取本机批注…</p>
    <div v-else-if="!marks.length" class="marks-empty">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m4 16 11-11a2 2 0 0 1 4 4L8 20l-5 1Z" />
        <path d="M5 5h5M4 10h3" />
      </svg>
      <strong>还没有画面批注</strong>
      <small>使用播放器下方的画笔、文字或图形工具，在画面上直接标注。</small>
    </div>
    <ul v-else class="mark-list">
      <li v-for="mark in marks" :key="mark.annotation_id" class="mark-row">
        <div class="mark-meta">
          <span class="mark-time">
            <i :style="{ backgroundColor: mark.drawing.color }" aria-hidden="true" />
            <AnnotationToolIcon :name="mark.drawing.kind" />
            {{ annotationTimecode(mark.drawing.at_ms) }}
          </span>
          <small>{{ kindLabel(mark.drawing.kind) }} · v{{ mark.revision }}</small>
        </div>
        <p class="mark-text">{{ summary(mark.drawing) }}</p>
        <div class="mark-actions">
          <AppButton
            variant="bare"
            :disabled="!canLocate"
            :title="canLocate ? '跳转到该时间点' : '请等待播放器就绪'"
            @click="emit('locate', mark)"
          >
            定位
          </AppButton>
          <AppButton variant="bare" :disabled="!canLocate" @click="emit('edit', mark)">编辑</AppButton>
          <AppButton variant="bare" :disabled="!canLocate" @click="emit('remove', mark)">删除</AppButton>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.marks-panel {
  display: grid;
  align-content: start;
  gap: 10px;
  min-width: 0;
}

.marks-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  flex-wrap: wrap;
}

.marks-head > div:first-child {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.marks-head strong {
  color: var(--text);
  font-size: 14px;
}

.marks-head small,
.mark-meta small {
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.5;
}

.history-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.history-actions :deep(.bare-control),
.mark-actions :deep(.bare-control) {
  min-height: 28px;
  padding: 3px 4px;
  border-radius: 7px;
  color: var(--text-muted);
  font-size: 11.5px;
}

.history-actions :deep(.bare-control:enabled:hover),
.mark-actions :deep(.bare-control:enabled:hover) {
  color: var(--link);
  background: color-mix(in srgb, var(--selection) 60%, transparent);
}

.marks-notice,
.marks-error {
  margin: 0;
  padding: 6px 0 6px 9px;
  border-left: 2px solid var(--link);
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
}

.marks-error {
  border-left-color: var(--danger-text);
  color: var(--danger-text);
}

.marks-empty {
  display: grid;
  justify-items: center;
  gap: 5px;
  margin: 0;
  padding: 28px 12px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.65;
  text-align: center;
}

.marks-empty svg {
  width: 30px;
  height: 30px;
  padding: 6px;
  border-radius: 9px;
  background: color-mix(in srgb, var(--selection) 76%, transparent);
  fill: none;
  stroke: var(--link);
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.marks-empty strong {
  color: var(--text);
  font-size: 13px;
}

.mark-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.mark-row {
  padding: 11px 0;
  border-bottom: 1px solid var(--divider);
}

.mark-row:last-child {
  border-bottom: 0;
}

.mark-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.mark-time {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--selection);
  color: var(--link);
  font: 600 11px/1.5 Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

.mark-time i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1px solid color-mix(in srgb, var(--text) 20%, transparent);
}

.mark-time :deep(svg) {
  width: 13px;
  height: 13px;
}

.mark-text {
  margin: 6px 0 0;
  color: var(--text);
  font-size: 13px;
  line-height: 1.6;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.mark-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}

@media (pointer: coarse) {
  .history-actions :deep(.bare-control),
  .mark-actions :deep(.bare-control) {
    min-height: 40px;
    padding: 5px 8px;
  }
}
</style>
