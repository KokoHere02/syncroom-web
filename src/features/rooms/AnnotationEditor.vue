<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { DialogRoot, DialogContent, DialogDescription, DialogPortal, DialogTitle } from 'reka-ui'
import AppButton from '../../components/ui/AppButton.vue'
import type { Drawing } from './useRoomAnnotations'
import { annotationTimecode } from './annotationGeometry'

const props = defineProps<{
  host: HTMLElement
  area: HTMLElement
  tool: string
  editing: boolean
  position: number
  duration?: number
  busy: boolean
  reason: string
  feedback: string
  conflict: boolean
  revision?: number
  latest?: Drawing
  palette: readonly {value:string;label:string}[]
}>()
const drawing = defineModel<Drawing>({required:true})
const emit = defineEmits<{cancel:[];save:[];move:[];dragPosition:[event:PointerEvent,clientX:number,clientY:number];rebase:[]}>()
const optionsOpen = ref(props.editing)
const lastCaptionColor = ref(drawing.value.caption_color)
function setCaptionMode(custom:boolean) {
  if (drawing.value.caption_color) lastCaptionColor.value = drawing.value.caption_color
  drawing.value = {...drawing.value,caption_color:custom ? lastCaptionColor.value ?? drawing.value.color : undefined}
}
const row = ref<HTMLElement>()
const input = ref<HTMLTextAreaElement>()
const opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
const viewer = props.host.closest<HTMLElement>('.viewer') ?? props.host
const bounds = ref({left:0,top:0,width:0,height:0})
const clamp = (n:number,min:number,max:number) => Math.max(min,Math.min(n,max))
function measure() {
  const vp = window.visualViewport
  const left = vp?.offsetLeft ?? 0
  const top = vp?.offsetTop ?? 0
  const right = left + (vp?.width ?? innerWidth)
  const bottom = top + (vp?.height ?? innerHeight)
  const area = props.area.getBoundingClientRect()
  const host = (props.host.parentElement ?? props.host).getBoundingClientRect()
  const plane = area.width >= 244 ? area : host
  const start = Math.max(left,plane.left) + 4
  const end = Math.min(right,plane.right) - 4
  const width = Math.max(1,Math.min(314,end-start))
  const [u,v] = drawing.value.caption_position ?? drawing.value.paths[0]
  const x = area.left + u*area.width
  const y = area.top + v*area.height
  const dock = viewer.querySelector('.annotation-tools')?.getBoundingClientRect()
  let low = Math.max(top,host.top) + 4
  let high = Math.min(bottom,host.bottom,dock?.top || bottom) - 4
  // When the keyboard covers the video, keep the controls inside the visual viewport.
  if (high-low < (optionsOpen.value ? 270 : 76)) { low=top+4; high=bottom-4 }
  const height = Math.max(1,high-low)
  const panelHeight = Math.min(row.value?.parentElement?.offsetHeight || 40,height)
  const preferred = y+10+panelHeight<=high ? y+10 : y-8-panelHeight
  bounds.value = {left:clamp(x-12,start,end-width),top:clamp(preferred,low,high-panelHeight),width,height}
}
measure()
const observer = new ResizeObserver(measure)
watch(row, el => { if(el?.parentElement) observer.observe(el.parentElement) },{flush:'post'})
watch(optionsOpen,measure,{flush:'post'})
onMounted(() => {
  observer.observe(props.area)
  observer.observe(props.host)
  if (props.host.parentElement) observer.observe(props.host.parentElement)
  window.addEventListener('resize',measure)
  window.addEventListener('scroll',measure,true)
  window.visualViewport?.addEventListener('resize',measure)
  window.visualViewport?.addEventListener('scroll',measure)
})
onBeforeUnmount(() => {
  observer.disconnect()
  window.removeEventListener('resize',measure)
  window.removeEventListener('scroll',measure,true)
  window.visualViewport?.removeEventListener('resize',measure)
  window.visualViewport?.removeEventListener('scroll',measure)
})
function focusEditor(e:Event) {
  e.preventDefault()
  const el = drawing.value.kind === 'text' ? input.value : row.value
  el?.focus({preventScroll:true})
}
function restoreFocus(e:Event) {
  e.preventDefault()
  const trigger = opener?.isConnected && opener !== document.body ? opener : viewer.querySelector<HTMLElement>('.annotation-tools [aria-pressed=true]')
  trigger?.focus({preventScroll:true})
}
const note = computed({
  get: () => drawing.value.text ?? '',
  set: (text:string) => { drawing.value = {...drawing.value,text} },
})
const characterCount = computed(() => Array.from(note.value).length)
function resizeInput() {
  const el = input.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = el.scrollHeight + 'px'
}
watch([input,note,() => bounds.value.width],resizeInput,{flush:'post'})
const valid = computed(() => {
  const {at_ms:start,end_ms:end,kind} = drawing.value
  return characterCount.value <= 200 && (kind !== 'text' || note.value.trim().length > 0)
    && Number.isSafeInteger(start) && start>=0 && start <= (props.duration ?? Infinity)
    && (end===undefined || Number.isSafeInteger(end) && end>start && end <= (props.duration ?? Infinity))
})
function submitFromKeyboard(event:KeyboardEvent) {
  if (event.isComposing || event.keyCode===229 || event.shiftKey) return
  event.preventDefault()
  if (valid.value && !props.busy && !props.reason && !props.conflict) emit('save')
}
let grip: {id:number;x:number;y:number} | undefined
function grab(e:PointerEvent) {
  if (!e.isPrimary || e.button!==0 || !(e.currentTarget instanceof HTMLElement)) return
  grip={id:e.pointerId,x:e.clientX,y:e.clientY}
  e.currentTarget.setPointerCapture(e.pointerId)
}
function dragGrip(e:PointerEvent) {
  if (!grip || grip.id!==e.pointerId || Math.hypot(e.clientX-grip.x,e.clientY-grip.y)<4) return
  const {x,y}=grip
  grip=undefined
  emit('dragPosition',e,x,y)
}
function setTime(field:'at_ms'|'end_ms', value:number) {
  drawing.value = {...drawing.value,[field]:field==='end_ms' && Number.isNaN(value) ? undefined : value}
}
</script>
<template>
  <DialogRoot :open="true" :modal="false" @update:open="open=>{if(!open && !busy) emit('cancel')}">
    <DialogPortal :to="viewer">
      <DialogContent class="annotation-sheet" :style="{left:bounds.left+'px',top:bounds.top+'px',width:bounds.width+'px',maxHeight:bounds.height+'px'}"
        @open-auto-focus="focusEditor" @close-auto-focus="restoreFocus" @interact-outside.prevent
        @escape-key-down="e=>{if(e.isComposing || busy)e.preventDefault()}">
        <DialogTitle class="sr-only">{{ editing?'编辑批注':'新建批注' }}</DialogTitle>
        <DialogDescription class="sr-only">{{ tool }} · Enter 保存，Shift + Enter 换行，Esc 取消</DialogDescription>
        <div ref="row" class="entry-row" tabindex="-1">
          <textarea ref="input" v-model="note" rows="1" :aria-invalid="characterCount>200" :disabled="busy"
            :aria-label="drawing.kind==='text'?'批注文字':'批注说明（选填）'" :placeholder="drawing.kind==='text'?'输入画面标注文字…':'添加批注说明（选填）'"
            @keydown.enter="submitFromKeyboard"/>
          <AppButton variant="bare" class="confirm" title="保存批注（Enter）" aria-label="保存批注" :disabled="!valid || !!reason || conflict" :busy="busy" @click="emit('save')">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 10 4 4 8-8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </AppButton>
          <AppButton variant="bare" class="more" aria-label="时间与颜色" title="时间与颜色" :aria-expanded="optionsOpen" @click="optionsOpen=!optionsOpen">···</AppButton>
          <AppButton variant="bare" class="close" aria-label="取消" title="取消" :disabled="busy" @click="emit('cancel')">×</AppButton>
        </div>
        <div class="entry-meta">
          <span class="anchor-time" title="批注起点"><i :style="{'--ink-color':drawing.color}"/>{{ annotationTimecode(drawing.at_ms) }}</span>
          <span class="key-hint" title="Shift + Enter 换行">Enter 保存 · Esc 取消</span>
          <span class="count" :class="{over:characterCount>200}" :aria-label="'已输入'+characterCount+'个字符，上限200'">{{ characterCount }} / 200</span>
        </div>
        <div v-if="optionsOpen || reason || feedback || conflict" class="sheet-body">
          <template v-if="optionsOpen">
            <div class="time-fields">
              <div v-for="field in (['at_ms','end_ms'] as const)" :key="field" class="time-field">
                <label><span>{{ field==='at_ms'?'起点':'终点' }}</span>
                  <input :aria-label="field==='at_ms'?'起点（毫秒）':'终点（可空）'" :value="drawing[field]" :placeholder="field==='end_ms'?'单帧':'0'" type="number" inputmode="numeric"
                    :min="field==='at_ms'?0:drawing.at_ms+1" :max="duration" :disabled="busy" @input="setTime(field,($event.target as HTMLInputElement).valueAsNumber)"/>
                </label>
                <AppButton variant="bare" :disabled="busy" :aria-label="field==='at_ms'?'起点设为当前':'终点设为当前'" title="设为当前播放时间" @click="setTime(field,position)">
                  <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="4"/><path d="M10 2v3m0 10v3M2 10h3m10 0h3"/></svg>
                </AppButton>
              </div>
            </div>
            <div class="property-row">
              <span>{{ drawing.kind==='text'?'文字颜色':'图形颜色' }}</span>
              <div class="swatches"><AppButton v-for="c in palette" :key="c.value" variant="bare" :aria-label="c.label" :title="c.label"
                :aria-pressed="drawing.color===c.value" :disabled="busy" @click="drawing={...drawing,color:c.value}"><i :style="{'--ink-color':c.value}"/></AppButton></div>
            </div>
            <template v-if="drawing.kind!=='text'">
              <div class="property-row"><span>文字颜色</span><div class="segment" role="group" aria-label="说明文字颜色">
                <AppButton variant="bare" :disabled="busy" :aria-pressed="!drawing.caption_color" @click="setCaptionMode(false)">随图形</AppButton>
                <AppButton variant="bare" :disabled="busy" :aria-pressed="!!drawing.caption_color" @click="setCaptionMode(true)">自定义</AppButton>
              </div></div>
              <div v-if="drawing.caption_color" class="swatches caption-swatches"><AppButton v-for="c in palette" :key="c.value" variant="bare"
                :aria-label="'说明文字 · '+c.label" :title="c.label" :aria-pressed="drawing.caption_color===c.value" :disabled="busy"
                @click="drawing={...drawing,caption_color:c.value}"><i :style="{'--ink-color':c.value}"/></AppButton></div>
            </template>
            <AppButton class="move-action" variant="bare" aria-label="微调标注位置" :title="note.trim() ? '按住拖动文字，点击重新定位整条批注' : '按住拖动图形，点击重新定位'" :disabled="busy || !!reason" @pointerdown="grab" @pointermove="dragGrip" @lostpointercapture="grip=undefined" @click="emit('move')">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2v16M2 10h16M7 5l3-3 3 3M7 15l3 3 3-3M5 7l-3 3 3 3m10-6 3 3-3 3"/></svg>
              微调标注位置 <span>{{ note.trim()?'按住拖动文字':'按住拖动图形' }}</span>
            </AppButton>
          </template>
          <p v-if="reason || feedback" role="status">{{ reason || feedback }}</p>
          <p v-if="conflict && latest">当前 v{{ revision }} · {{ latest.at_ms }} ms · {{ latest.text || tool }}</p>
          <AppButton v-if="conflict" variant="plain" :disabled="busy" @click="emit('rebase')">{{ revision?'已核对当前 v'+revision:'查看删除结果' }}</AppButton>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
<style scoped>
.annotation-sheet {position:fixed;z-index:25;display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain;color-scheme:dark;
  background:linear-gradient(150deg,rgb(255 255 255 / .08),transparent 80%),rgba(15,19,28,.65);backdrop-filter:blur(24px);color:var(--text);border:1px solid rgba(255,255,255,.12);border-radius:14px;box-shadow:var(--glass-shadow);font-size:13px;
  animation:editor-in 360ms var(--panel-ease);transition:box-shadow 180ms,border-color 180ms;}
.annotation-sheet:focus-within {border-color:rgba(56,189,248,.55);box-shadow:0 0 0 3px rgba(56,189,248,.14),0 12px 32px rgba(0,0,0,.5);}
@keyframes editor-in {from {opacity:0;transform:translateY(4px) scale(.94);}to {opacity:1;transform:none;}}
.sr-only {position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}
.entry-row {display:flex;align-items:flex-start;gap:2px;flex:none;padding:10px 12px 0;}
.entry-row textarea {flex:1;min-width:0;min-height:30px;max-height:min(100px,20dvh);resize:none;margin:0;padding:5px 6px;font:inherit;line-height:20px;color:var(--text);background:transparent;border:0;outline:none;}
.entry-row textarea::placeholder {color:var(--text-muted);}
.entry-meta {display:flex;align-items:center;gap:9px;padding:6px 14px 10px;flex:none;color:var(--text-muted);font-size:10px;font-variant-numeric:tabular-nums;}
.anchor-time {border-radius:10px;padding:2px 7px;background:rgb(255 255 255 / .07);display:inline-flex;align-items:center;gap:5px;font-family:Consolas,monospace;}
.anchor-time i {width:6px;height:6px;border:0;}
.count {margin-left:auto;}.count.over {color:var(--error);}
.entry-row button {flex:none;min-height:30px;border-radius:8px;}
.confirm {color:var(--link);background:rgb(56 189 248 / .12);display:grid;place-items:center;width:32px;padding:0;}.confirm svg {width:16px;height:16px;}
.more,.close {width:26px;padding:0;font-size:17px;color:var(--text-muted);}
.sheet-body {min-height:0;overflow:auto;overscroll-behavior:contain;border-top:1px solid var(--divider);padding:12px 14px;}
.sheet-body p {margin:2px 0;}
.entry-row .confirm,.entry-row .more[aria-expanded=true] {border:1px solid rgb(255 255 255 / .17);background:rgb(255 255 255 / .08);}
.entry-row .confirm {border-color:rgb(56 189 248 / .45);color:#83d9ff;background:rgb(56 189 248 / .13);}
.time-fields {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:8px;}
.time-field,.move-action,.segment {border:1px solid var(--glass-edge);border-radius:9px;background:rgb(255 255 255 / .055);}
.time-field,.time-field label,.property-row,.segment,.swatches,.move-action {display:flex;align-items:center;}
.time-field {min-width:0;gap:2px;padding:3px;}
.time-field:focus-within {border-color:var(--link);}
.time-field label {flex:1;min-width:0;gap:4px;padding-left:5px;font-size:11px;color:var(--text-muted);white-space:nowrap;}
.time-field input {min-width:0;width:100%;padding:4px 0;color:var(--text);background:transparent;border:0;appearance:textfield;font:11px/1.4 Consolas,monospace;}
.time-field input:focus-visible {outline:0;box-shadow:none;}
.time-field input::-webkit-inner-spin-button {appearance:none;}
.time-field button,.segment button {border-radius:6px;min-height:24px;padding:3px 5px;}
.time-field button,.move-action span {background:rgb(255 255 255 / .07);}
.sheet-body svg {width:15px;height:15px;display:block;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;}
.property-row {justify-content:space-between;gap:8px;min-height:37px;font-size:12px;}
.swatches {gap:1px;}
.swatches button {display:grid;place-items:center;min-height:26px;width:26px;padding:0;}
i {display:inline-block;border-radius:50%;background:var(--ink-color);}
.swatches i {width:17px;height:17px;border:1px solid rgb(255 255 255 / .18);}
.swatches [aria-pressed=true] i {outline:2px solid var(--text);outline-offset:2px;}
.caption-swatches {justify-content:flex-end;}
.segment {padding:2px;gap:1px;}
.segment button {font-size:11px;color:var(--text-muted);}
.segment [aria-pressed=true] {background:rgb(255 255 255 / .16);color:var(--text);}
.move-action {cursor:grab;touch-action:none;user-select:none;width:100%;margin-top:8px;padding:5px 8px;gap:6px;min-height:33px;font-size:12px;}
.move-action span {margin-left:auto;border-radius:5px;padding:1px 6px;color:var(--text-muted);font-size:10px;}
@media(pointer:coarse){.swatches button,.time-field button,.segment button {min-height:34px;}.move-action {min-height:38px;}}
@media(pointer:coarse){.entry-row {padding-top:8px;}.entry-meta {padding-bottom:8px;}.entry-row button {min-height:40px;}.more,.close {width:32px;}.entry-row textarea {font-size:16px;height:38px;padding-block:9px;}}
@media(prefers-reduced-motion:reduce){.annotation-sheet {animation:none;transition:none;}}
</style>
