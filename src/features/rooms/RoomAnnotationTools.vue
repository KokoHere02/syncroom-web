<script setup lang="ts">
import { usePreferences } from '../personal/preferences'
import { computed, onScopeDispose, ref, watch, watchEffect } from 'vue'
import { annotationTimecode as stamp, appendPenSegment, imagePoint, type Point } from './annotationGeometry'
import { Stage, Layer, Group } from 'vue-konva'
import AppButton from '../../components/ui/AppButton.vue'
import SlidingSegmented from '../../components/ui/SlidingSegmented.vue'
import AnnotationEditor from './AnnotationEditor.vue'
import AnnotationToolIcon from './AnnotationToolIcon.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import AnnotationLabel from './AnnotationLabel.vue'
import AnnotationShape from './AnnotationShape.vue'
import { RoomError, commandAttempt, request, isAck, isSnapshot, type Ack, type Snapshot } from './api'
import { colors, visibleAt, type Drawing, type Kind, type Mark, type RoomAnnotations } from './useRoomAnnotations'
import { useAnnotationViewport } from './useAnnotationViewport'
import type { ChatAnchor } from './useRoomChat'
import { message } from '../media/api'

const props = defineProps<{ session:RoomAnnotations; noteCount?:number; room:Snapshot; actor:string; live:boolean; media?:HTMLVideoElement; host?:HTMLElement; actionHost?:HTMLElement; closeSignal?:number
  send:(type:string,payload:object,id?:string)=>Promise<Ack>; locate:(anchor:ChatAnchor)=>Promise<void> }>()
const emit = defineEmits<{reference:[mark:Mark]; notesHost:[host:HTMLElement | undefined]; notesVisible:[visible:boolean]; panelChange:[open:boolean]; panelWillOpen:[]}>()
const viewerHost = computed(() => props.host?.closest<HTMLElement>('.viewer'))
const drawerTab = ref<'marks' | 'notes'>('marks')
const notesMount = ref<HTMLElement>()
watch(notesMount, host => emit('notesHost',host), {flush:'post'})
onScopeDispose(() => {
  emit('notesHost',undefined)
  emit('notesVisible',false)
})
const {box,time} = useAnnotationViewport(() => props.media,() => props.host)
type Tool = Kind | 'view' | 'select'
const choices: {value:Tool; label:string}[] = [{value:'view',label:'浏览'},{value:'text',label:'文字'},{value:'pen',label:'画笔'},
  {value:'rect',label:'矩形'},{value:'arrow',label:'箭头'},{value:'line',label:'直线'},{value:'select',label:'选择'},{value:'pointer',label:'指针'}]
const palette = colors.map((value,i) => ({value,label:['金黄','珊瑚红','天蓝','白色'][i]}))
const kind = ref<Tool>('view')
const color = ref<string>(colors[0])
const preferences = usePreferences()
const shown = props.session.shown
watch(() => preferences.settings.show_annotations, value => { shown.value = value },{immediate:true})
const reason = computed(() => props.room.status==='ended' ? '已归档，只读' : !props.live ? '等待房间重连'
  : !props.room.self.capabilities.annotate ? '需房主授予批注权限' : !box.value.width || !props.room.playback?.duration_ms ? '等待视频就绪' : '')
const marks = computed(() => [...props.session.marks.value.values()].sort((a,b) => (a.drawing?.at_ms ?? 0)-(b.drawing?.at_ms ?? 0) || a.annotation_id.localeCompare(b.annotation_id)))
const drawerTabOptions = computed(() => [
  { value: 'marks', label: '共享批注', badge: marks.value.length },
  { value: 'notes', label: '私人笔记', badge: props.noteCount },
])
const visible = computed(() => marks.value.filter(m => m.drawing && visibleAt(m.drawing,time.value)))
const surface = ref<HTMLElement>()
const docked = ref(false)
const listOpen = ref(false)
watch([notesMount, viewerHost, listOpen, drawerTab], () => {
  emit('notesVisible', !!notesMount.value && !!viewerHost.value && listOpen.value && drawerTab.value === 'notes')
}, {immediate:true, flush:'post'})
const listPanel = ref<HTMLElement>()
const listTrigger = ref<InstanceType<typeof AppButton>>()
watch(listOpen, open => {
  emit('panelChange',open)
  if (open) listPanel.value?.focus({preventScroll:true})
}, {flush:'post'})
watch(() => props.closeSignal, () => {
  if (draft.value || composing.value) cancel()
  if (listOpen.value) {
    drawerTab.value = 'marks'
    closeList()
  }
})
function closeList() {
  listOpen.value = false
  listTrigger.value?.$el.focus({preventScroll:true})
}
function toggleList() {
  if (!listOpen.value) emit('panelWillOpen')
  listOpen.value = !listOpen.value
}
const folded = ref(false)
const composing = ref(false)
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
  mode.observe(viewer,{attributes:true,attributeFilter:['class']})
  compact.addEventListener('change',measure)
  document.addEventListener('fullscreenchange',measure)
  measure()
  cleanup(() => {
    mode.disconnect()
    compact.removeEventListener('change',measure)
    document.removeEventListener('fullscreenchange',measure)
  })
})
const draft = ref<Drawing>()
const selected = ref<Mark>()
const deleting = ref<Mark>()
const busy = ref(false)
const feedback = ref('')
const directions = ['undo','redo'] as const
function historyLabel(direction:'undo'|'redo'){
  const step=props.room[direction]
  const verb=direction==='undo'?'撤销':'重做'
  if(!step)return verb
  if(step.conflict)return '他人已修改，跳过冲突步骤'
  return verb+({'annotation.create':'创建','annotation.update':'编辑','annotation.delete':'删除'}[step.kind]??'批注')
}
async function history(direction:'undo'|'redo'){
  const step=props.room[direction]
  if(!step || reason.value || busy.value || draft.value)return
  busy.value=true
  try{
    const ack=await props.send('annotation.'+direction,{operation_seq:step.seq,expected_revision:step.revision,playback_resource_id:props.room.playback_resource_id,media_epoch:props.room.media_epoch})
    await props.session.sync(ack.seq)
    feedback.value=step.conflict?'已保留对方修改并跳过该步':direction==='undo'?'已撤销':'已重做'
  }catch(e){feedback.value=message(e)}finally{busy.value=false}
}
function historyKey(event:KeyboardEvent){
  if(!(event.ctrlKey || event.metaKey) || event.key.toLowerCase()!=='z' || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)return
  event.preventDefault()
  if(!event.repeat)void history(event.shiftKey?'redo':'undo')
}
const showNotice = ref(false)
watch(feedback, (value,_,cleanup) => {
  showNotice.value = !!value
  const timer = setTimeout(() => { showNotice.value=false },2200)
  cleanup(() => clearTimeout(timer))
})
const conflict = ref(false)
const failed = ref(false)
const moving = ref(false)
const currentRevision = computed(() => {
  const id = selected.value?.annotation_id ?? deleting.value?.annotation_id
  return id ? props.session.marks.value.get(id) : undefined
})
const name = (id:string) => props.room.members.find(m => m.user_id===id)?.nickname ?? id.slice(0,8)
const label = (d:Drawing) => choices.find(c => c.value===d.kind)?.label
const editable = (m:Mark) => !reason.value && (props.room.self.role==='owner' || m.author_id===props.actor)
const uuid = () => commandAttempt().prepare('annotation',{}).command_id
let pointer: number | undefined
type LabelBounds = {origin:Point; size:Point}
let drag: {start:Point; paths:number[][]; caption?:Point; label?:LabelBounds; direct?:boolean; moved:boolean} | undefined
const isDraggingLabel = ref(false)
let gesture = ''
let frame = 0
let lastSent = 0
let previous: Point = [0,0]
let command = commandAttempt()
let uncertainId = ''
const life = new AbortController()
onScopeDispose(() => life.abort())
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
  conflict.value = false
  failed.value = false
  moving.value = false
  command = commandAttempt()
  uncertainId = ''
}
function cancel() {
  if (draft.value && gesture && frame) props.session.transient({type:'annotation.cancel',gesture_id:gesture,frame:++frame,
    playback_resource_id:props.room.playback_resource_id,media_epoch:props.room.media_epoch})
  clear()
  feedback.value = ''
}
watch([() => props.room.media_epoch, () => props.room.self.membership_version], cancel)
watch(reason, why => {
  if (!why) return
  release()
  if (!busy.value && !failed.value) clear()
  kind.value = 'view'
})
watch(() => props.media, () => { if (pointer !== undefined) cancel() })
function choose(k:Tool) {
  if (busy.value) return
  if (k !== 'view') emit('panelWillOpen')
  cancel()
  listOpen.value = false
  kind.value = k
  shown.value = true
}
function toggleTools() {
  folded.value = !folded.value
  if (folded.value && !draft.value) kind.value = 'view'
}
function pickColor(v:string) {color.value=v; if(draft.value) draft.value.color=v}
function point(e:PointerEvent) {
  const r = surface.value!.getBoundingClientRect()
  const u=(e.clientX-r.left)/r.width, v=(e.clientY-r.top)/r.height
  const raw: Point = [u,v]
  return {raw, xy:imagePoint(raw), inside:u>=0 && u<=1 && v>=0 && v<=1}
}
function broadcast(d:Drawing) {
  const now = performance.now()
  if (frame && now-lastSent < 67) return
  lastSent=now
  props.session.transient({type:d.kind==='pointer'?'annotation.pointer':'annotation.preview',playback_resource_id:props.room.playback_resource_id,
    media_epoch:props.room.media_epoch,gesture_id:gesture,frame:++frame,drawing:{...d,at_ms:Math.round((props.media?.currentTime ?? 0)*1000)}})
}
function reposition(xy:Point, tap=false) {
  if (!draft.value || !drag) return
  const {paths,start} = drag
  if (drag.label) {
    const {origin,size} = drag.label
    const position = imagePoint([Math.min(1-size[0],origin[0]+xy[0]-start[0]),Math.min(1-size[1],origin[1]+xy[1]-start[1])])
    if (draft.value.kind === 'text') draft.value.paths = [position]
    else draft.value.caption_position = position
    return
  }
  const origin = tap ? paths[0] : start
  const xs=paths.flatMap(path=>path.filter((_,i)=>i%2===0)), ys=paths.flatMap(path=>path.filter((_,i)=>i%2===1))
  const dx=Math.min(1-Math.max(...xs),Math.max(-Math.min(...xs),xy[0]-origin[0]))
  const dy=Math.min(1-Math.max(...ys),Math.max(-Math.min(...ys),xy[1]-origin[1]))
  if (drag.caption) draft.value.caption_position = imagePoint([drag.caption[0]+dx,drag.caption[1]+dy])
  draft.value.paths=paths.map(path=>path.map((n,i)=>Math.round((n+(i%2?dy:dx))*10000)/10000))
}
function cancelPointer(e:PointerEvent) {
  if (e.pointerId!==pointer) return
  if (drag?.direct || !drag || !draft.value) { cancel(); return }
  draft.value.caption_position=drag.caption
  draft.value.paths=drag.paths
  release()
  moving.value=false
}
function labelBounds(el:Element):LabelBounds {
  const r = surface.value!.getBoundingClientRect(), label = el.getBoundingClientRect()
  return {origin:[(label.left-r.left)/r.width,(label.top-r.top)/r.height],size:[label.width/r.width,label.height/r.height]}
}
function canGrab(m:Mark) {
  return editable(m) && !draft.value && !busy.value && kind.value!=='pointer'
}
function grabLabel(m:Mark,e:PointerEvent) {
  if (!canGrab(m) || !m.drawing || !e.isPrimary || e.button!==0 || pointer!==undefined || !surface.value
    || !(e.currentTarget instanceof Element)) return
  e.preventDefault()
  const label = labelBounds(e.currentTarget)
  beginEdit(m,m.drawing)
  drag = {start:point(e).raw,paths:m.drawing.paths,caption:m.drawing.caption_position,label,direct:true,moved:false}
  pointer=e.pointerId
  surface.value.setPointerCapture(pointer)
}
function dragFromEditor(e:PointerEvent,clientX:number,clientY:number) {
  if (!surface.value || !draft.value || busy.value || reason.value || pointer!==undefined) return
  const r=surface.value.getBoundingClientRect()
  const el=surface.value.querySelector('.draft-label')
  const d=draft.value
  drag={start:[(clientX-r.left)/r.width,(clientY-r.top)/r.height],paths:d.paths,caption:d.caption_position,
    label:el ? labelBounds(el) : undefined,moved:true}
  pointer=e.pointerId
  surface.value.setPointerCapture(pointer)
  moving.value=true
  move(e)
}
function start(e:PointerEvent) {
  if (!e.isPrimary || e.button!==0 || reason.value || busy.value || pointer!==undefined || props.media?.seeking || !props.media || props.media.readyState<2) return
  const {xy,inside}=point(e)
  if (!inside) return
  emit('panelWillOpen')
  if (moving.value && draft.value) {
    drag={start:xy,paths:draft.value.paths,caption:draft.value.caption_position,moved:false}
    pointer=e.pointerId
    surface.value?.setPointerCapture(pointer)
    return
  }
  if (kind.value==='view' || kind.value==='select' || draft.value) return
  feedback.value=''
  gesture=uuid();frame=0;previous=xy
  const k=kind.value
  draft.value={kind:k,color:color.value,at_ms:Math.round(props.media.currentTime*1000),paths:[['line','arrow','rect'].includes(k)?[...xy,...xy]:xy]}
  if (k==='text') draft.value.text = ''
  pointer=e.pointerId
  surface.value?.setPointerCapture(pointer)
  if (k!=='text') broadcast(draft.value)
}
function move(e:PointerEvent) {
  const d=draft.value
  if (pointer!==e.pointerId || !d) return
  const {xy,raw}=point(e)
  if (drag) {
    if (Math.hypot((xy[0]-drag.start[0])*box.value.width,(xy[1]-drag.start[1])*box.value.height)>(e.pointerType==='touch'?6:3)) drag.moved=true
    if (drag.moved) {
      isDraggingLabel.value=!!drag.label
      reposition(drag.label ? raw : xy)
    }
    return
  }
  if (d.kind==='text') return
  const path=d.paths[d.paths.length-1]
  if(d.kind==='pen') {
    appendPenSegment(d.paths,previous,raw)
    previous=raw
    if(d.paths.reduce((n,p)=>n+p.length,0)>960) {
      // Thin nearly collinear samples while preserving subpath endpoints and corners.
      d.paths=d.paths.map(p=>thinPath(p))
      if(d.paths.reduce((n,p)=>n+p.length,0)>960) {cancel();feedback.value='这一笔过长，请分笔绘制';return}
    }
  } else if(d.kind==='pointer') {d.paths=[xy];d.at_ms=Math.round((props.media?.currentTime ?? 0)*1000)}
  else d.paths=[[...path.slice(0,2),...xy]]
  broadcast(d)
}
function thinPath(p:number[]) {
  const keep=p.slice(0,2)
  for(let i=2;i<p.length-2;i+=2){
    const ax=keep[keep.length-2],ay=keep[keep.length-1],dx=p[i+2]-ax,dy=p[i+3]-ay
    const t=Math.max(0,Math.min(1,((p[i]-ax)*dx+(p[i+1]-ay)*dy)/(dx*dx+dy*dy || 1)))
    if(Math.hypot(p[i]-ax-t*dx,p[i+1]-ay-t*dy)>.0005)keep.push(p[i],p[i+1])
  }
  if(p.length>2) keep.push(...p.slice(-2))
  return keep
}
function finish(e:PointerEvent) {
  if (e.pointerId!==pointer) return
  move(e)
  if (drag?.direct) {
    const moved = drag.moved
    release()
    if (moved) void save()
    else composing.value=true
    return
  }
  if (drag) {
    if (!drag.moved) reposition(point(e).xy,true)
    release()
    moving.value=false
    return
  }
  release()
  if(!draft.value) return
  const { kind: tool, paths } = draft.value
  if (tool === 'pointer') { clear(); return }
  if (tool === 'rect' || tool === 'line' || tool === 'arrow') {
    const [x1,y1,x2,y2] = paths[0]
    if (tool === 'rect' ? x1 === x2 || y1 === y2 : x1 === x2 && y1 === y2) {
      cancel()
      feedback.value = '请在画面上拖动，确定图形的位置和大小'
      return
    }
    if (tool === 'rect') draft.value.paths = [[Math.min(x1,x2),Math.min(y1,y2),Math.max(x1,x2),Math.max(y1,y2)]]
  }
  if (tool === 'text' || docked.value) composing.value = true
  else void save()
}
function beginEdit(m:Mark,d:Drawing) {
  emit('panelWillOpen')
  listOpen.value = false
  cancel();selected.value=m;gesture=m.annotation_id;frame=0
  draft.value={...d,paths:d.paths.map(path=>[...path])}
  color.value=d.color;shown.value=true
}
function edit(m:Mark) {
  if (!m.drawing || !editable(m) || busy.value) return
  beginEdit(m,m.drawing)
  kind.value='view'
  composing.value=true
}
function retryRevision() {
  const id=selected.value?.annotation_id ?? deleting.value?.annotation_id
  const fresh=id && props.session.marks.value.get(id)
  if (!fresh) {clear();feedback.value='这条批注已删除';return}
  if (deleting.value) deleting.value=fresh
  else selected.value=fresh
  conflict.value=false;feedback.value=''
}
async function save() {
  const d=draft.value, target=deleting.value ?? selected.value
  if (busy.value || reason.value || conflict.value || (!deleting.value && !d)) return
  if (!deleting.value && d && (d.kind==='text' && !d.text?.trim() || !Number.isSafeInteger(d.at_ms) || d.at_ms<0
    || (d.end_ms!==undefined && (!Number.isSafeInteger(d.end_ms) || d.end_ms<=d.at_ms)))) {feedback.value='请检查文字和起止时间';return}
  const type=deleting.value?'annotation.delete':target?'annotation.update':'annotation.create'
  const payload={annotation_id:target?.annotation_id ?? gesture,playback_resource_id:props.room.playback_resource_id,media_epoch:props.room.media_epoch,
    expected_revision:target?.revision ?? 0,drawing:deleting.value?undefined:d}
  busy.value=true
  feedback.value='等待保存确认…'
  const id=command.prepare(type,payload).command_id
  try {
    let ack: Ack | undefined
    if (id === uncertainId) {
      try {
        const receipt = await request('/rooms/'+props.room.id+'/commands/'+id,life.signal)
        if (!isAck(receipt) || receipt.room_id !== props.room.id || receipt.command_id !== id) throw new Error('批注回执格式有误')
        ack = receipt
      } catch (cause) { if (!(cause instanceof RoomError && cause.status === 404)) throw cause }
    }
    if (!ack) ack = await props.send(type,payload,id)
    await props.session.sync(ack.seq)
    clear();feedback.value='已保存'
  } catch(cause) {
    feedback.value=message(cause)
    failed.value=true
    if (draft.value) composing.value=true
    uncertainId = cause instanceof RoomError && cause.status < 500 ? '' : id
    if(cause instanceof RoomError && cause.code==='ANNOTATION_CONFLICT') {
      conflict.value=true
      const latest = await request('/rooms/'+props.room.id+'/snapshot',life.signal).catch(() => undefined)
      if (isSnapshot(latest) && latest.id === props.room.id && latest.media_epoch === props.room.media_epoch) await props.session.sync(latest.last_seq)
    }
  } finally {busy.value=false}
}
async function locate(m:Mark) {
  if(!m.drawing || !props.room.playback_resource_id)return
  try {
    await props.locate({playback_resource_id:props.room.playback_resource_id,media_epoch:props.room.media_epoch ?? 0,position_ms:m.drawing.at_ms})
    listOpen.value = false
  }
  catch(cause){feedback.value=message(cause)}
}
function changeDrawerTab(tab:'marks'|'notes') {
  if (tab === 'notes' && drawerTab.value !== 'notes') {
    cancel()
    kind.value = 'view'
  }
  drawerTab.value = tab
}
function selectDrawerTab(value:string) {
  if (value === 'marks' || value === 'notes') changeDrawerTab(value)
}
</script>
<template>
  <div v-if="shown && box.width" ref="surface" class="annotation-surface" :class="{'dragging-label':isDraggingLabel,drawing:!reason && (kind!=='view' || moving)}"
    :style="{'--annotation-left':box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px'}"
    @pointerdown="start" @pointermove="move" @pointerup="finish" @pointercancel="cancelPointer" @lostpointercapture="e=>{if(e.target===surface)cancelPointer(e)}">
    <Stage :config="{width:box.width,height:box.height,listening:kind==='select'}"><Layer>
      <Group v-for="m in visible" :key="m.annotation_id" :config="{listening:kind==='select' && editable(m)}" @click="edit(m)" @tap="edit(m)">
        <AnnotationShape v-if="m.drawing && selected?.annotation_id!==m.annotation_id" :drawing="m.drawing" :width="box.width" :height="box.height"/>
      </Group>
      <Group v-for="p in session.previews.value" :key="p.gesture" :config="{opacity:.8,listening:false}">
        <AnnotationShape v-if="Math.abs(p.drawing.at_ms-time)<2500" :drawing="p.drawing" :label="name(p.actor)+(p.drawing.kind==='pointer'?'':' · 绘制中')" :width="box.width" :height="box.height"/>
      </Group>
      <AnnotationShape v-if="draft" :drawing="draft" :width="box.width" :height="box.height" :label="draft.kind==='pointer'?name(actor):busy?'待确认':undefined"/>
    </Layer></Stage>
    <template v-for="m in visible" :key="m.annotation_id">
      <AnnotationLabel v-if="m.drawing && selected?.annotation_id!==m.annotation_id" :drawing="m.drawing" :width="box.width" :height="box.height"
        :interactive="canGrab(m)" @grab="grabLabel(m,$event)" @edit="edit(m)"/>
    </template>
    <template v-for="p in session.previews.value" :key="p.gesture">
      <AnnotationLabel v-if="Math.abs(p.drawing.at_ms-time)<2500" :drawing="p.drawing" :width="box.width" :height="box.height"/>
    </template>
    <AnnotationLabel v-if="draft" class="draft-label" :drawing="draft" :width="box.width" :height="box.height"/>
  </div>
  <Teleport v-if="host?.closest('.player-picture')" :to="host.closest('.player-picture')!">
  <div class="annotations annotation-chrome" role="region" aria-label="画面批注"
    :data-hold-controls="draft || listOpen || deleting || busy || session.error.value ? '' : undefined">
    <div class="annotation-tools" @keydown="historyKey" role="group" aria-label="批注工具">
      <div class="tool-strip" :class="{folded}" :inert="folded" :aria-hidden="folded">
        <div class="tool-options" :style="{'--active-index':choices.findIndex(item=>item.value===kind)}">
        <AppButton v-for="item in choices" :key="item.value" variant="bare" :aria-label="item.label" :aria-pressed="kind===item.value" :title="reason || item.label" :disabled="!!reason || busy" @click="choose(item.value)">
          <AnnotationToolIcon :name="item.value"/><span class="tool-name">{{ item.label }}</span>
        </AppButton>
        </div>
        <div class="palette" role="group" aria-label="批注颜色"><AppButton v-for="c in palette" :key="c.value" :aria-label="c.label" :title="c.label" :aria-pressed="color===c.value"
          variant="bare" :disabled="!!reason || busy" @click="pickColor(c.value)"><i :style="{backgroundColor:c.value}"/></AppButton></div>
        <AppButton variant="bare" class="layer-toggle" :disabled="busy" :aria-pressed="shown" :aria-label="shown?'隐藏批注':'显示批注'" :title="shown?'隐藏批注':'显示批注'" @click="preferences.change({show_annotations:!shown}); if(shown){ cancel(); kind='view' }"><AnnotationToolIcon :name="shown?'layers':'hidden'"/></AppButton>
      </div>
      <AppButton variant="bare" class="fold" :aria-label="folded?'展开批注工具':'收起批注工具'" :title="folded?'展开批注工具':'收起批注工具'" :aria-expanded="!folded" @click="toggleTools">
        <AnnotationToolIcon name="fold"/>
      </AppButton>
    </div>
    <header class="workspace-head" @keydown="historyKey">
      <template v-for="dir in directions" :key="dir">
        <AppButton v-if="room[dir]" variant="bare" :aria-label="historyLabel(dir)" :title="historyLabel(dir)" :disabled="!!reason || busy || !!draft" @click="history(dir)">{{ room[dir]?.conflict?'跳过冲突':dir==='undo'?'撤销':'重做' }}</AppButton>
      </template>
      <Teleport :to="actionHost || 'body'" :disabled="!actionHost">
        <AppButton v-if="actionHost" ref="listTrigger" variant="bare" class="annotation-dock-trigger" :aria-expanded="listOpen" aria-label="批注与私人笔记" title="批注与私人笔记" @click="toggleList"><AnnotationToolIcon name="list"/></AppButton>
      </Teleport>
    </header>
    <small v-if="reason" class="permission-note">{{ reason }}</small>
    <AnnotationEditor v-if="composing && draft && host && surface && !moving" v-model="draft" :area="surface" :host="host" :tool="label(draft) || ''"
      :editing="!!selected" :position="time" :duration="room.playback?.duration_ms" :busy="busy" :reason="reason"
      :feedback="feedback" :conflict="conflict" :revision="currentRevision?.revision" :latest="currentRevision?.drawing" :palette="palette"
      @save="save" @cancel="cancel" @move="moving=true" @drag-position="dragFromEditor" @rebase="retryRevision"/>
    <p v-if="moving" class="annotation-notice" role="status">拖动画面微调位置，或轻点重新定位 <AppButton variant="bare" @click="moving=false">返回编辑</AppButton></p>
    <p v-else-if="feedback && showNotice && !composing && !deleting" role="status" class="annotation-notice">{{ feedback }}</p>
    <p v-if="session.error.value" role="alert" class="annotation-notice">{{ session.error.value }} <AppButton variant="plain" @click="session.sync(room.last_seq)">重新加载批注</AppButton></p>
    <Teleport :to="viewerHost || 'body'" :disabled="!viewerHost">
      <div :class="{'is-open':listOpen}" :inert="!listOpen" :aria-hidden="!listOpen" ref="listPanel" tabindex="-1" role="region" class="mark-list" aria-label="审阅与私人空间" @keydown.esc.stop.prevent="closeList">
        <header class="drawer-head"><strong>审阅与私人空间</strong><AppButton class="list-close" variant="bare" aria-label="关闭面板" @click="closeList">×</AppButton></header>
        <SlidingSegmented
          class="drawer-tabs"
          :model-value="drawerTab"
          :options="drawerTabOptions"
          label="面板内容"
          variant="compact"
          mode="toggle"
          @update:model-value="selectDrawerTab"
        />
        <div v-show="drawerTab==='notes'" ref="notesMount" class="mark-scroll note-scroll" :inert="drawerTab!=='notes'"></div>
        <div v-show="drawerTab==='marks'" class="mark-scroll">
        <p v-if="session.loading.value">正在同步批注…</p>
        <p v-else-if="!marks.length">这段视频还没有批注。</p>
        <ul><li v-for="m in marks" :key="m.annotation_id"><template v-if="m.drawing">
          <div class="mark-copy"><AppButton variant="bare" class="mark-time" :disabled="room.status!=='ended' && (!live || !room.self.capabilities.seek)" @click="locate(m)">
            <i :style="{backgroundColor:m.drawing.color}"/><AnnotationToolIcon :name="m.drawing.kind"/>{{ stamp(m.drawing.at_ms) }}<template v-if="m.drawing.end_ms"> → {{ stamp(m.drawing.end_ms) }}</template>
          </AppButton><p>{{ m.drawing.text || label(m.drawing) }}</p><small>{{ name(m.author_id) }} · v{{ m.revision }}</small></div>
            <AppButton variant="bare" @click="emit('reference',m);changeDrawerTab('notes')">记笔记</AppButton>
            <AppButton v-if="editable(m)" variant="bare" :disabled="busy" @click="edit(m)">编辑</AppButton>
          <AppButton v-if="editable(m)" variant="bare" :disabled="busy" @click="cancel(); deleting=m">删除</AppButton>
        </template></li></ul>
        </div>
      </div>
    </Teleport>
    <ConfirmDialog :open="!!deleting" :portal-target="host?.closest<HTMLElement>('.viewer') ?? undefined" title="删除批注" :description="deleting?.drawing ? name(deleting.author_id)+' · '+stamp(deleting.drawing.at_ms)+' · '+(deleting.drawing.text || label(deleting.drawing)) : ''"
      :busy="busy" :disabled="!!reason || conflict" variant="danger" @confirm="save" @update:open="v=>{if(!v)cancel()}">
      <p v-if="feedback">{{ feedback }}</p><AppButton v-if="conflict" variant="plain" @click="retryRevision">已核对最新结果</AppButton>
    </ConfirmDialog>
  </div>
  </Teleport>
</template>
<style scoped>
.annotation-surface {position:absolute;left:var(--annotation-left);max-width:calc(100% - var(--annotation-left));z-index:1;overflow:hidden;pointer-events:none;}
.annotation-surface.drawing {pointer-events:auto;touch-action:none;cursor:crosshair;}
.annotation-surface.dragging-label {pointer-events:auto;touch-action:none;cursor:grabbing;}
.annotations {position:absolute;inset:0;pointer-events:none;font-size:13px;}
.annotation-notice,.permission-note,.mark-list {position:absolute;z-index:4;pointer-events:auto;color:var(--text);background:var(--surface);border:1px solid var(--divider);box-shadow:0 3px 12px #0003;}
.workspace-head,.annotation-tools {position:absolute;z-index:4;color-scheme:dark;color:var(--text);transition:opacity 180ms var(--ease),visibility 180ms;}
.workspace-head {right:max(8px,env(safe-area-inset-right));top:6px;}
.workspace-head span {padding:0 5px;min-width:18px;border-radius:9px;background:rgb(255 255 255 / .10);font:11px/18px Consolas,monospace;}
.workspace-head button {display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:3px 10px;border-radius:18px;font-size:12px;background:var(--glass);backdrop-filter:var(--glass-filter);box-shadow:var(--glass-shadow);border:1px solid var(--glass-edge);color:var(--text);pointer-events:auto;}
.workspace-head button:is(:hover,:focus-visible,[aria-expanded=true]) {background:var(--glass);color:var(--link);}
@media(hover:hover) {

  .workspace-head:hover,.workspace-head:focus-within,.workspace-head:has([aria-expanded=true]) {opacity:1;}
}
.annotation-tools {display:flex;flex-direction:column;align-items:center;gap:2px;bottom:3px;left:50%;transform:translateX(-50%);max-width:calc(100% - 16px);width:max-content;}
.tool-strip,.palette {display:flex;align-items:center;}
.tool-strip,.fold {pointer-events:auto;background:var(--glass);border:1px solid var(--glass-edge);backdrop-filter:var(--glass-filter);box-shadow:var(--glass-shadow);}
.tool-strip {gap:2px;max-width:100%;min-width:0;padding:3px;border-radius:14px;overflow-x:auto;scrollbar-width:thin;overscroll-behavior-x:contain;touch-action:pan-x;transform-origin:center bottom;}
.tool-strip {transition:transform 380ms var(--panel-ease),opacity 380ms var(--panel-ease),visibility 380ms,background-color 180ms;}
.tool-strip:is(:hover,:focus-within),.fold:hover {background:var(--glass-active);}
.tool-strip.folded {transform:translateY(14px) scale(.95);opacity:0;visibility:hidden;pointer-events:none;}
.tool-options {position:relative;display:flex;flex:none;--tool-size:34px;}
.tool-options::before {content:'';position:absolute;inset:0 auto 0 0;width:var(--tool-size);border-radius:8px;background:var(--selection);transform:translateX(calc(var(--active-index) * 100%));transition:transform 260ms var(--ease);pointer-events:none;}
.tool-options button {transition:background-color 180ms cubic-bezier(.2,0,0,1),color 180ms cubic-bezier(.2,0,0,1),transform 200ms var(--ease);position:relative;width:var(--tool-size);min-height:34px;padding:3px;}
.tool-options button:enabled:active {transform:translateY(1.5px) scale(.985);}
.annotation-tools .tool-options button[aria-pressed=true] {background:transparent;}
.tool-name,.tool-strip button[aria-pressed=true] .tool-name {position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;}
.layer-toggle {padding:5px 7px;}

.tool-strip button[aria-pressed=true] .tool-name {display:inline;font-size:12px;}
.annotation-tools button,.mark-time {display:inline-flex;align-items:center;justify-content:center;gap:4px;border-radius:8px;white-space:nowrap;}
.tool-strip > button {flex:none;min-height:34px;padding:4px 7px;}
.annotation-tools button[aria-pressed=true] {background:var(--selection);color:var(--link);}
.palette {border-inline-start:1px solid var(--divider);padding-inline:3px;}
.palette button {min-width:24px;padding:5px;}
.palette i,.mark-time i {display:inline-block;width:14px;height:14px;border-radius:50%;border:1px solid var(--divider);}
.palette [aria-pressed=true] i {outline:2px solid currentColor;outline-offset:2px;}
.annotation-tools .fold {min-height:23px;width:36px;flex:none;padding:2px;border-radius:20px;}
.fold svg {transition:rotate 200ms var(--ease);}
.fold[aria-expanded=false] svg {rotate:180deg;}
.annotation-notice {bottom:56px;left:50%;transform:translateX(-50%);width:max-content;max-width:95%;margin:0;padding:4px 9px;border-radius:8px;}
.permission-note {top:44px;left:8px;padding:2px 7px;border-radius:6px;font-size:11px;}
.mark-list {z-index:5;inset:0 0 0 auto;width:var(--side-panel-space,min(380px,calc(100vw - 36px)));height:100%;
  --surface:rgba(61,79,103,.42);--input-bg:var(--player-muted,rgba(8,16,25,.36));--divider:var(--player-border,rgba(214,230,249,.19));
  color-scheme:dark;background:radial-gradient(120% 44% at 18% 0%,rgba(172,204,239,.15),transparent 58%),linear-gradient(160deg,var(--player-panel-top,rgba(55,75,100,.58)),var(--player-panel-bottom,rgba(14,24,38,.46)));color:var(--text);border:0;border-left:1px solid var(--player-border,rgba(214,230,249,.19));
  box-shadow:-18px 0 44px rgba(0,0,0,.24),inset 1px 0 0 rgba(255,255,255,.08);backdrop-filter:blur(34px) saturate(142%);
  overflow:hidden;border-radius:0;visibility:hidden;opacity:0;pointer-events:none;transform:translateX(calc(100% + 24px));
  transition:none;}
.mark-list {display:flex; flex-direction:column;}
.mark-list .note-scroll {display:flex; overflow:hidden; padding:6px 10px;}
.mark-list .note-scroll :deep(.room-notes) {flex:1; min-height:0; height:auto;}
.drawer-head {display:flex;align-items:center;padding:10px 38px 10px 12px;border-bottom:1px solid var(--divider);min-height:40px;}
.mark-list .drawer-tabs {--segment-active-bg:var(--note-anchor-bg);--segment-active-text:var(--note-anchor-text);--segment-active-border:transparent;--segment-active-shadow:none;display:grid;padding:3px;margin:8px 8px 4px;border:1px solid var(--player-border,rgba(214,230,249,.16));border-radius:10px;background:var(--player-muted,rgba(12,20,30,.48));backdrop-filter:blur(16px);}
.mark-list .drawer-tabs :deep(.segment-button) {min-width:0;min-height:28px;padding:0 6px;border-radius:6px;font-size:12px;}
.mark-list .drawer-tabs :deep(.segment-badge) {margin-left:4px;padding:1px 5px;border-radius:8px;background:var(--surface);color:inherit;}
.mark-list .mark-scroll {scrollbar-gutter:stable;min-height:0;flex:1;height:auto;padding:6px 10px;}
.mark-list.is-open {visibility:visible;opacity:1;transform:translateX(0);pointer-events:auto;transition:transform 380ms var(--panel-ease),opacity 380ms var(--panel-ease);}
.mark-copy {flex-basis:100%;} .mark-list li {flex-wrap:wrap;}
.mark-list .mark-time {white-space:normal;justify-content:flex-start;flex-wrap:wrap;}
.mark-scroll {height:100%;overflow:auto;overscroll-behavior:contain;padding:6px 10px;}
.mark-scroll > p {padding-right:32px;}
.list-close {position:absolute;right:6px;top:5px;z-index:1;display:grid;place-items:center;width:28px;min-height:28px;padding:0;border-radius:8px;font-size:18px;background:var(--glass-active);color:var(--text);}
.mark-list li:first-child {border-top:0;padding-right:32px;}
li {display:flex;align-items:center;gap:7px;}
ul {list-style:none;margin:0;padding:0;}
li {border-top:1px solid var(--divider);padding:6px 0;}
.mark-copy {flex:1;min-width:0;}
.mark-copy p {overflow-wrap:anywhere;margin:2px 0;white-space:pre-line;}
.mark-time {font-variant-numeric:tabular-nums;color:var(--link);padding:0;}
.mark-time i {width:8px;height:8px;}.mark-time svg {width:13px;height:13px;}
small {color:var(--text-muted);}
@media(max-width:800px),(pointer:coarse){
  .tool-options {--tool-size:40px;}
  .tool-options button {min-height:44px;flex-direction:column;gap:1px;}
  .tool-options .tool-name,.tool-options button[aria-pressed=true] .tool-name {position:static;width:auto;height:auto;clip-path:none;line-height:1.1;font-size:10px;}
  .palette button,.fold,.mark-list button {min-height:44px;}
  .workspace-head button {min-height:36px;}
  .annotation-tools .fold {min-height:30px;width:44px;}
  .tool-name {display:inline;font-size:11px;}
  .annotation-notice {bottom:62px;}
}
@media(max-width:620px){
  .mark-list {inset:0;width:auto;border-left:0;}
}
@container (max-width:540px) {
  .annotations:has(.mark-list.is-open) .annotation-tools {opacity:0;visibility:hidden;}
  .mark-scroll {padding:3px 7px;}

  .mark-list li {gap:3px;}
  .mark-copy {flex-basis:100%;}
}
@media(prefers-reduced-motion:reduce){.workspace-head,.annotation-tools,.fold svg,.tool-strip,.tool-options::before,.mark-list {transition:none;}}
</style>
