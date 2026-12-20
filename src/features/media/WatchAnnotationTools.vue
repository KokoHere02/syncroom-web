<script setup lang="ts">
import { computed, ref, watch, watchEffect } from 'vue'
import { Group, Layer, Stage } from 'vue-konva'
import AppButton from '../../components/ui/AppButton.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import AnnotationEditor from '../rooms/AnnotationEditor.vue'
import AnnotationLabel from '../rooms/AnnotationLabel.vue'
import AnnotationShape from '../rooms/AnnotationShape.vue'
import AnnotationToolIcon from '../rooms/AnnotationToolIcon.vue'
import { annotationTimecode as stamp, appendPenSegment, imagePoint, type Point } from '../rooms/annotationGeometry'
import { useAnnotationViewport } from '../rooms/useAnnotationViewport'
import { colors, visibleAt, type Drawing, type Kind, type Mark } from '../rooms/useRoomAnnotations'
import { usePreferences } from '../personal/preferences'
import { message } from './api'
import type { PersonalAnnotations } from './usePersonalAnnotations'

const props = defineProps<{
  session: PersonalAnnotations
  actor: string
  actorName?: string
  media?: HTMLVideoElement
  host?: HTMLElement
  durationMs?: number
  listOpen?: boolean
}>()
const emit = defineEmits<{ openList: [] }>()

const viewerHost = computed<HTMLElement | undefined>(() =>
  props.host?.closest<HTMLElement>('.viewer') ?? undefined,
)
const { box, time } = useAnnotationViewport(() => props.media, () => props.host)
const choices: { value: Tool; label: string }[] = [
  { value: 'view', label: '浏览' },
  { value: 'text', label: '文字' },
  { value: 'pen', label: '画笔' },
  { value: 'rect', label: '矩形' },
  { value: 'arrow', label: '箭头' },
  { value: 'line', label: '直线' },
  { value: 'select', label: '选择' },
]
type Tool = Exclude<Kind, 'pointer'> | 'view' | 'select'
const palette = colors.map((value, index) => ({ value, label: ['金黄', '珊瑚红', '天蓝', '白色'][index] }))
const kind = ref<Tool>('view')
const color = ref<string>(colors[0])
const preferences = usePreferences()
const shown = props.session.shown
watch(() => preferences.settings.show_annotations, value => {
  shown.value = value
}, { immediate: true })

const mediaReady = ref(false)
watchEffect(cleanup => {
  const media = props.media
  if (!media) {
    mediaReady.value = false
    return
  }
  const sync = () => {
    mediaReady.value = media.readyState >= 2
  }
  const events = [
    'loadedmetadata', 'loadeddata', 'canplay', 'canplaythrough',
    'seeking', 'seeked', 'waiting', 'stalled', 'error', 'abort', 'emptied',
  ]
  for (const name of events) media.addEventListener(name, sync)
  sync()
  cleanup(() => {
    for (const name of events) media.removeEventListener(name, sync)
  })
})

const reason = computed(() => {
  if (props.session.loading.value) return '正在读取本机批注'
  if (!box.value.width || !props.media || !mediaReady.value) return '等待视频就绪'
  return ''
})
const marks = computed(() => [...props.session.marks.value.values()]
  .filter(mark => mark.drawing)
  .sort((left, right) => (left.drawing?.at_ms ?? 0) - (right.drawing?.at_ms ?? 0) || left.annotation_id.localeCompare(right.annotation_id)))
const visible = computed(() => marks.value.filter(mark => mark.drawing && visibleAt(mark.drawing, time.value)))
const surface = ref<HTMLElement>()
const docked = ref(false)
const folded = ref(false)
const composing = ref(false)
const draft = ref<Drawing>()
const selected = ref<Mark>()
const deleting = ref<Mark>()
const busy = ref(false)
const feedback = ref('')
const showNotice = ref(false)
const moving = ref(false)
const directions = ['undo', 'redo'] as const
const directionsCopy = { undo: '撤销', redo: '重做' } as const
const shapeName: Record<Kind, string> = {
  pen: '画笔',
  line: '直线',
  arrow: '箭头',
  rect: '矩形',
  text: '文字',
  pointer: '指针',
}

const actorName = computed(() => props.actorName || '我')
const label = (drawing: Drawing) => choices.find(choice => choice.value === drawing.kind)?.label ?? shapeName[drawing.kind]
const authorName = () => actorName.value

watchEffect(cleanup => {
  const host = props.host
  const viewer = host?.closest('.viewer')
  if (!host || !viewer) return
  const compact = matchMedia('(max-width:800px), (pointer:coarse)')
  function measure() {
    if (!host || !viewer) return
    docked.value = compact.matches || viewer.classList.contains('theater') || document.fullscreenElement === viewer
  }
  const mode = new MutationObserver(measure)
  mode.observe(viewer, { attributes: true, attributeFilter: ['class'] })
  compact.addEventListener('change', measure)
  document.addEventListener('fullscreenchange', measure)
  measure()
  cleanup(() => {
    mode.disconnect()
    compact.removeEventListener('change', measure)
    document.removeEventListener('fullscreenchange', measure)
  })
})

watch(feedback, (value, _, cleanup) => {
  showNotice.value = !!value
  const timer = setTimeout(() => {
    showNotice.value = false
  }, 2200)
  cleanup(() => clearTimeout(timer))
})
watch([() => props.media, () => props.session.key.value], cancel)
watch(reason, why => {
  if (!why) return
  release()
  if (!busy.value) clear()
  kind.value = 'view'
})

let pointer: number | undefined
type LabelBounds = { origin: Point; size: Point }
let drag: {
  start: Point
  paths: number[][]
  caption?: Point
  label?: LabelBounds
  direct?: boolean
  moved: boolean
} | undefined
const isDraggingLabel = ref(false)
let previous: Point = [0, 0]

function release() {
  const captured = pointer
  pointer = undefined
  drag = undefined
  isDraggingLabel.value = false
  if (captured !== undefined && surface.value?.hasPointerCapture(captured)) surface.value.releasePointerCapture(captured)
}

function clear() {
  release()
  draft.value = undefined
  composing.value = false
  selected.value = undefined
  deleting.value = undefined
  moving.value = false
}

function cancel() {
  clear()
  feedback.value = ''
}

function choose(next: Tool) {
  if (busy.value) return
  cancel()
  kind.value = next
  shown.value = true
}

function toggleTools() {
  folded.value = !folded.value
  if (folded.value && !draft.value) kind.value = 'view'
}

function pickColor(value: string) {
  color.value = value
  if (draft.value) draft.value.color = value
}

function point(event: PointerEvent) {
  const rect = surface.value!.getBoundingClientRect()
  const u = (event.clientX - rect.left) / rect.width
  const v = (event.clientY - rect.top) / rect.height
  const raw: Point = [u, v]
  return { raw, xy: imagePoint(raw), inside: u >= 0 && u <= 1 && v >= 0 && v <= 1 }
}

function reposition(xy: Point, tap = false) {
  if (!draft.value || !drag) return
  const { paths, start } = drag
  if (drag.label) {
    const { origin, size } = drag.label
    const position = imagePoint([
      Math.min(1 - size[0], origin[0] + xy[0] - start[0]),
      Math.min(1 - size[1], origin[1] + xy[1] - start[1]),
    ])
    if (draft.value.kind === 'text') draft.value.paths = [position]
    else draft.value.caption_position = position
    return
  }
  const origin = tap ? (paths[0] ?? [0, 0]) : start
  const xs = paths.flatMap(path => path.filter((_, index) => index % 2 === 0))
  const ys = paths.flatMap(path => path.filter((_, index) => index % 2 === 1))
  if (!xs.length || !ys.length) return
  const dx = Math.min(1 - Math.max(...xs), Math.max(-Math.min(...xs), xy[0] - origin[0]))
  const dy = Math.min(1 - Math.max(...ys), Math.max(-Math.min(...ys), xy[1] - origin[1]))
  if (drag.caption) draft.value.caption_position = imagePoint([drag.caption[0] + dx, drag.caption[1] + dy])
  draft.value.paths = paths.map(path => path.map((value, index) => Math.round((value + (index % 2 ? dy : dx)) * 10000) / 10000))
}

function cancelPointer(event: PointerEvent) {
  if (event.pointerId !== pointer) return
  if (drag?.direct || !drag || !draft.value) {
    cancel()
    return
  }
  draft.value.caption_position = drag.caption
  draft.value.paths = drag.paths
  release()
  moving.value = false
}

function labelBounds(element: Element): LabelBounds {
  const rect = surface.value!.getBoundingClientRect()
  const labelRect = element.getBoundingClientRect()
  return {
    origin: [(labelRect.left - rect.left) / rect.width, (labelRect.top - rect.top) / rect.height],
    size: [labelRect.width / rect.width, labelRect.height / rect.height],
  }
}

function canGrab(mark: Mark) {
  return !draft.value && !busy.value && !!mark.drawing
}

function beginEdit(mark: Mark, drawing: Drawing) {
  cancel()
  selected.value = mark
  draft.value = { ...drawing, paths: drawing.paths.map(path => [...path]) }
  color.value = drawing.color
  shown.value = true
}

function edit(mark: Mark) {
  if (!mark.drawing || busy.value || reason.value) return
  beginEdit(mark, mark.drawing)
  kind.value = 'view'
  composing.value = true
}

function grabLabel(mark: Mark, event: PointerEvent) {
  if (!canGrab(mark) || !mark.drawing || !event.isPrimary || event.button !== 0 || pointer !== undefined || !surface.value
    || !(event.currentTarget instanceof Element)) return
  event.preventDefault()
  const labelRect = labelBounds(event.currentTarget)
  beginEdit(mark, mark.drawing)
  drag = {
    start: point(event).raw,
    paths: mark.drawing.paths,
    caption: mark.drawing.caption_position,
    label: labelRect,
    direct: true,
    moved: false,
  }
  pointer = event.pointerId
  surface.value.setPointerCapture(pointer)
}

function dragFromEditor(event: PointerEvent, clientX: number, clientY: number) {
  if (!surface.value || !draft.value || busy.value || reason.value || pointer !== undefined) return
  const rect = surface.value.getBoundingClientRect()
  const element = surface.value.querySelector('.draft-label')
  const current = draft.value
  drag = {
    start: [(clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height],
    paths: current.paths,
    caption: current.caption_position,
    label: element ? labelBounds(element) : undefined,
    moved: true,
  }
  pointer = event.pointerId
  surface.value.setPointerCapture(pointer)
  moving.value = true
  move(event)
}

function start(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || reason.value || busy.value || pointer !== undefined
    || !surface.value || props.media?.seeking || !props.media || props.media.readyState < 2) return
  const { xy, inside } = point(event)
  if (!inside) return
  if (moving.value && draft.value) {
    drag = { start: xy, paths: draft.value.paths, caption: draft.value.caption_position, moved: false }
    pointer = event.pointerId
    surface.value.setPointerCapture(pointer)
    return
  }
  if (kind.value === 'view' || kind.value === 'select' || draft.value) return
  feedback.value = ''
  previous = xy
  const active = kind.value
  draft.value = {
    kind: active,
    color: color.value,
    at_ms: Math.round(props.media.currentTime * 1000),
    paths: [['line', 'arrow', 'rect'].includes(active) ? [...xy, ...xy] : xy],
  }
  if (active === 'text') draft.value.text = ''
  pointer = event.pointerId
  surface.value.setPointerCapture(pointer)
}

function thinPath(path: number[]) {
  const keep = path.slice(0, 2)
  for (let index = 2; index < path.length - 2; index += 2) {
    const ax = keep[keep.length - 2] ?? 0
    const ay = keep[keep.length - 1] ?? 0
    const dx = (path[index + 2] ?? 0) - ax
    const dy = (path[index + 3] ?? 0) - ay
    const t = Math.max(0, Math.min(1, (((path[index] ?? 0) - ax) * dx + ((path[index + 1] ?? 0) - ay) * dy) / (dx * dx + dy * dy || 1)))
    if (Math.hypot((path[index] ?? 0) - ax - t * dx, (path[index + 1] ?? 0) - ay - t * dy) > 0.0005) keep.push(path[index] ?? 0, path[index + 1] ?? 0)
  }
  if (path.length > 2) keep.push(...path.slice(-2))
  return keep
}

function move(event: PointerEvent) {
  const current = draft.value
  if (pointer !== event.pointerId || !current) return
  const { xy, raw } = point(event)
  if (drag) {
    if (Math.hypot((xy[0] - drag.start[0]) * box.value.width, (xy[1] - drag.start[1]) * box.value.height) > (event.pointerType === 'touch' ? 6 : 3)) drag.moved = true
    if (drag.moved) {
      isDraggingLabel.value = !!drag.label
      reposition(drag.label ? raw : xy)
    }
    return
  }
  if (current.kind === 'text') return
  const path = current.paths[current.paths.length - 1]
  if (!path) return
  if (current.kind === 'pen') {
    appendPenSegment(current.paths, previous, raw)
    previous = raw
    if (current.paths.reduce((total, item) => total + item.length, 0) > 960) {
      current.paths = current.paths.map(thinPath)
      if (current.paths.reduce((total, item) => total + item.length, 0) > 960) {
        cancel()
        feedback.value = '这一笔过长，请分笔绘制'
        return
      }
    }
  } else {
    current.paths = [[...(path.slice(0, 2)), ...xy]]
  }
}

function finish(event: PointerEvent) {
  if (event.pointerId !== pointer) return
  move(event)
  if (drag?.direct) {
    const moved = drag.moved
    release()
    if (moved) void save()
    else composing.value = true
    return
  }
  if (drag) {
    if (!drag.moved) reposition(point(event).xy, true)
    release()
    moving.value = false
    return
  }
  release()
  if (!draft.value) return
  const { kind: tool, paths } = draft.value
  if (tool === 'rect' || tool === 'line' || tool === 'arrow') {
    const [x1, y1, x2, y2] = paths[0] ?? []
    if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined || (tool === 'rect' ? x1 === x2 || y1 === y2 : x1 === x2 && y1 === y2)) {
      cancel()
      feedback.value = '请在画面上拖动，确定图形的位置和大小'
      return
    }
    if (tool === 'rect') draft.value.paths = [[Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]]
  }
  if (tool === 'text' || docked.value) composing.value = true
  else void save()
}

async function save() {
  if (busy.value || reason.value) return
  if (deleting.value) {
    busy.value = true
    feedback.value = '正在删除…'
    try {
      await props.session.remove(deleting.value.annotation_id)
      clear()
      feedback.value = '已删除'
    } catch (cause) {
      feedback.value = message(cause)
    } finally {
      busy.value = false
    }
    return
  }
  const current = draft.value
  if (!current) return
  if ((current.kind === 'text' && !current.text?.trim()) || !Number.isSafeInteger(current.at_ms) || current.at_ms < 0
    || (current.end_ms !== undefined && (!Number.isSafeInteger(current.end_ms) || current.end_ms <= current.at_ms))) {
    feedback.value = '请检查文字和起止时间'
    return
  }
  busy.value = true
  feedback.value = '正在保存…'
  try {
    if (selected.value) await props.session.update(selected.value.annotation_id, current)
    else await props.session.create(current)
    clear()
    feedback.value = '已保存'
  } catch (cause) {
    feedback.value = message(cause)
    if (draft.value) composing.value = true
  } finally {
    busy.value = false
  }
}

async function history(direction: 'undo' | 'redo') {
  if (reason.value || busy.value || draft.value) return
  const allowed = direction === 'undo' ? props.session.canUndo.value : props.session.canRedo.value
  if (!allowed) return
  busy.value = true
  try {
    await props.session[direction]()
    feedback.value = direction === 'undo' ? '已撤销' : '已重做'
  } catch (cause) {
    feedback.value = message(cause)
  } finally {
    busy.value = false
  }
}

function historyKey(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z'
    || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
  event.preventDefault()
  if (!event.repeat) void history(event.shiftKey ? 'redo' : 'undo')
}

function requestDelete(mark: Mark) {
  if (!mark.drawing || busy.value) return
  cancel()
  deleting.value = mark
}

defineExpose({
  beginEdit: (mark: Mark) => {
    if (mark.drawing) edit(mark)
  },
  requestDelete,
  cancel,
})
</script>

<template>
  <div
    v-if="shown && box.width"
    ref="surface"
    class="annotation-surface"
    :class="{ 'dragging-label': isDraggingLabel, drawing: !reason && (kind !== 'view' || moving) }"
    :style="{ '--annotation-left': box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' }"
    @pointerdown="start"
    @pointermove="move"
    @pointerup="finish"
    @pointercancel="cancelPointer"
    @lostpointercapture="event => { if (event.target === surface) cancelPointer(event) }"
  >
    <Stage :config="{ width: box.width, height: box.height, listening: kind === 'select' }">
      <Layer>
        <Group
          v-for="mark in visible"
          :key="mark.annotation_id"
          :config="{ listening: kind === 'select' }"
          @click="edit(mark)"
          @tap="edit(mark)"
        >
          <AnnotationShape
            v-if="mark.drawing && selected?.annotation_id !== mark.annotation_id"
            :drawing="mark.drawing"
            :width="box.width"
            :height="box.height"
          />
        </Group>
        <AnnotationShape
          v-if="draft"
          :drawing="draft"
          :width="box.width"
          :height="box.height"
          :label="busy ? '待确认' : undefined"
        />
      </Layer>
    </Stage>
    <template v-for="mark in visible" :key="mark.annotation_id">
      <AnnotationLabel
        v-if="mark.drawing && selected?.annotation_id !== mark.annotation_id"
        :drawing="mark.drawing"
        :width="box.width"
        :height="box.height"
        :interactive="canGrab(mark)"
        @grab="grabLabel(mark, $event)"
        @edit="edit(mark)"
      />
    </template>
    <AnnotationLabel v-if="draft" class="draft-label" :drawing="draft" :width="box.width" :height="box.height" />
  </div>

  <Teleport v-if="host?.closest('.player-picture')" :to="host.closest('.player-picture')!">
    <div
      class="annotations annotation-chrome"
      role="region"
      aria-label="画面批注"
      :data-hold-controls="draft || deleting || busy || session.error.value ? '' : undefined"
    >
      <div class="annotation-tools" role="group" aria-label="批注工具" @keydown="historyKey">
        <div class="tool-strip" :class="{ folded }" :inert="folded" :aria-hidden="folded">
          <div class="tool-options" :style="{ '--active-index': choices.findIndex(item => item.value === kind) }">
            <AppButton
              v-for="item in choices"
              :key="item.value"
              variant="bare"
              :aria-label="item.label"
              :aria-pressed="kind === item.value"
              :title="reason || item.label"
              :disabled="!!reason || busy"
              @click="choose(item.value)"
            >
              <AnnotationToolIcon :name="item.value" /><span class="tool-name">{{ item.label }}</span>
            </AppButton>
          </div>
          <div class="palette" role="group" aria-label="批注颜色">
            <AppButton
              v-for="item in palette"
              :key="item.value"
              :aria-label="item.label"
              :title="item.label"
              :aria-pressed="color === item.value"
              variant="bare"
              :disabled="!!reason || busy"
              @click="pickColor(item.value)"
            >
              <i :style="{ backgroundColor: item.value }" />
            </AppButton>
          </div>
          <AppButton
            variant="bare"
            class="layer-toggle"
            :disabled="busy"
            :aria-pressed="shown"
            :aria-label="shown ? '隐藏批注' : '显示批注'"
            :title="shown ? '隐藏批注' : '显示批注'"
            @click="preferences.change({ show_annotations: !shown }); if (shown) { cancel(); kind = 'view' }"
          >
            <AnnotationToolIcon :name="shown ? 'layers' : 'hidden'" />
          </AppButton>
        </div>
        <AppButton
          variant="bare"
          class="fold"
          :aria-label="folded ? '展开批注工具' : '收起批注工具'"
          :title="folded ? '展开批注工具' : '收起批注工具'"
          :aria-expanded="!folded"
          @click="toggleTools"
        >
          <AnnotationToolIcon name="fold" />
        </AppButton>
      </div>

      <header class="workspace-head" @keydown="historyKey">
        <template v-for="direction in directions" :key="direction">
          <AppButton
            v-if="direction === 'undo' ? session.canUndo.value : session.canRedo.value"
            variant="bare"
            :aria-label="directionsCopy[direction]"
            :title="directionsCopy[direction]"
            :disabled="!!reason || busy || !!draft"
            @click="history(direction)"
          >
            {{ directionsCopy[direction] }}
          </AppButton>
        </template>
        <AppButton
          variant="bare"
          class="annotation-dock-trigger"
          :aria-expanded="listOpen"
          aria-label="打开批注列表"
          title="批注列表"
          @click="emit('openList')"
        >
          <AnnotationToolIcon name="list" />
        </AppButton>
      </header>
      <small v-if="reason" class="permission-note">{{ reason }}</small>
      <AnnotationEditor
        v-if="composing && draft && host && surface && !moving"
        v-model="draft"
        :area="surface"
        :host="host"
        :tool="label(draft)"
        :editing="!!selected"
        :position="time"
        :duration="durationMs && durationMs > 0 ? durationMs : undefined"
        :busy="busy"
        :reason="reason"
        :feedback="feedback"
        :conflict="false"
        :revision="selected?.revision"
        :latest="selected?.drawing"
        :palette="palette"
        @save="save"
        @cancel="cancel"
        @move="moving = true"
        @drag-position="dragFromEditor"
        @rebase="cancel"
      />
      <p v-if="moving" class="annotation-notice" role="status">
        拖动画面微调位置，或轻点重新定位
        <AppButton variant="bare" @click="moving = false">返回编辑</AppButton>
      </p>
      <p v-else-if="feedback && showNotice && !composing && !deleting" role="status" class="annotation-notice">{{ feedback }}</p>
      <p v-if="session.error.value" role="alert" class="annotation-notice">
        {{ session.error.value }}
        <AppButton variant="plain" @click="session.reload()">重新加载批注</AppButton>
      </p>
      <ConfirmDialog
        :open="!!deleting"
        :portal-target="viewerHost"
        title="删除批注"
        :description="deleting?.drawing ? authorName() + ' · ' + stamp(deleting.drawing.at_ms) + ' · ' + (deleting.drawing.text || label(deleting.drawing)) : ''"
        :busy="busy"
        :disabled="!!reason"
        variant="danger"
        @confirm="save"
        @update:open="open => { if (!open) cancel() }"
      >
        <p v-if="feedback">{{ feedback }}</p>
      </ConfirmDialog>
    </div>
  </Teleport>
</template>

<style scoped>
.annotation-surface {
  position: absolute;
  left: var(--annotation-left);
  max-width: calc(100% - var(--annotation-left));
  z-index: 1;
  overflow: hidden;
  pointer-events: none;
}
.annotation-surface.drawing { pointer-events: auto; touch-action: none; cursor: crosshair; }
.annotation-surface.dragging-label { pointer-events: auto; touch-action: none; cursor: grabbing; }
.annotations { position: absolute; inset: 0; pointer-events: none; font-size: 13px; }
.annotation-notice,
.permission-note {
  position: absolute;
  z-index: 6;
  pointer-events: auto;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--divider);
  box-shadow: 0 3px 12px #0003;
}
.workspace-head,
.annotation-tools {
  position: absolute;
  z-index: 5;
  color-scheme: dark;
  color: var(--text);
  transition: opacity 180ms var(--ease), visibility 180ms;
}
.workspace-head { right: 58px; top: 10px; display: flex; align-items: center; gap: 2px; }
.workspace-head button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 3px 10px;
  border-radius: 18px;
  font-size: 12px;
  background: var(--glass);
  backdrop-filter: var(--glass-filter);
  box-shadow: var(--glass-shadow);
  border: 1px solid var(--glass-edge);
  color: var(--text);
  pointer-events: auto;
}
.workspace-head button:is(:hover, :focus-visible, [aria-expanded=true]) { background: var(--glass-active); color: var(--link); }
.workspace-head .annotation-dock-trigger { display: grid; place-items: center; width: 34px; padding: 0; border-radius: 50%; }
.annotation-tools {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  bottom: 64px;
  left: 50%;
  transform: translateX(-50%);
  max-width: calc(100% - 16px);
  width: max-content;
}
.tool-strip,
.palette { display: flex; align-items: center; }
.tool-strip,
.fold {
  pointer-events: auto;
  background: var(--glass);
  border: 1px solid var(--glass-edge);
  backdrop-filter: var(--glass-filter);
  box-shadow: var(--glass-shadow);
}
.tool-strip {
  gap: 2px;
  max-width: 100%;
  min-width: 0;
  padding: 3px;
  border-radius: 14px;
  overflow-x: auto;
  scrollbar-width: thin;
  overscroll-behavior-x: contain;
  touch-action: pan-x;
  transform-origin: center bottom;
  transition: transform 380ms var(--panel-ease), opacity 380ms var(--panel-ease), visibility 380ms, background-color 180ms;
}
.tool-strip:is(:hover, :focus-within), .fold:hover { background: var(--glass-active); }
.tool-strip.folded { transform: translateY(14px) scale(.95); opacity: 0; visibility: hidden; pointer-events: none; }
.tool-options { position: relative; display: flex; flex: none; --tool-size: 34px; }
.tool-options::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: var(--tool-size);
  border-radius: 8px;
  background: var(--selection);
  transform: translateX(calc(var(--active-index) * 100%));
  transition: transform 360ms var(--panel-ease);
  pointer-events: none;
}
.tool-options button {
  position: relative;
  width: var(--tool-size);
  min-height: 34px;
  padding: 3px;
  transition: background-color 180ms cubic-bezier(.2, 0, 0, 1), color 180ms cubic-bezier(.2, 0, 0, 1), transform 200ms var(--ease);
}
.tool-options button:enabled:active { transform: translateY(1.5px) scale(.985); }
.annotation-tools .tool-options button[aria-pressed=true] { background: transparent; }
.tool-name { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
.layer-toggle { padding: 5px 7px; }
.annotation-tools button { display: inline-flex; align-items: center; justify-content: center; gap: 4px; border-radius: 8px; white-space: nowrap; }
.tool-strip > button { flex: none; min-height: 34px; padding: 4px 7px; }
.annotation-tools button[aria-pressed=true] { background: var(--selection); color: var(--link); }
.palette { border-inline-start: 1px solid var(--divider); padding-inline: 3px; }
.palette button { min-width: 24px; padding: 5px; }
.palette i { display: inline-block; width: 14px; height: 14px; border-radius: 50%; border: 1px solid var(--divider); }
.palette [aria-pressed=true] i { outline: 2px solid currentColor; outline-offset: 2px; }
.annotation-tools .fold { min-height: 23px; width: 36px; flex: none; padding: 2px; border-radius: 20px; }
.fold svg { transition: rotate 200ms var(--ease); }
.fold[aria-expanded=false] svg { rotate: 180deg; }
.annotation-notice {
  bottom: 126px;
  left: 50%;
  transform: translateX(-50%);
  width: max-content;
  max-width: 95%;
  margin: 0;
  padding: 4px 9px;
  border-radius: 8px;
}
.permission-note { top: 48px; left: 8px; padding: 2px 7px; border-radius: 6px; font-size: 11px; }
@media (hover: hover) {
  .workspace-head:hover, .workspace-head:focus-within, .workspace-head:has([aria-expanded=true]) { opacity: 1; }
}
@media (max-width: 800px), (pointer: coarse) {
  .tool-options { --tool-size: 40px; }
  .tool-options button { min-height: 44px; flex-direction: column; gap: 1px; }
  .tool-options .tool-name, .tool-options button[aria-pressed=true] .tool-name {
    position: static;
    width: auto;
    height: auto;
    clip-path: none;
    line-height: 1.1;
    font-size: 10px;
  }
  .palette button, .fold, .workspace-head button { min-height: 44px; }
  .workspace-head button { min-height: 36px; }
  .annotation-tools .fold { min-height: 30px; width: 44px; }
  .annotation-tools { bottom: 72px; }
  .annotation-notice { bottom: 134px; }
}
@media (prefers-reduced-motion: reduce) {
  .workspace-head, .annotation-tools, .fold svg, .tool-strip, .tool-options::before { transition: none; }
}
</style>
