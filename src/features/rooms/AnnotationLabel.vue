<script setup lang="ts">
import { computed } from 'vue'
import type { Drawing } from './useRoomAnnotations'

const props = defineProps<{ drawing:Drawing; width:number; height:number; interactive?:boolean }>()
const emit = defineEmits<{ grab:[event:PointerEvent]; edit:[] }>()
const isText = computed(() => props.drawing.kind === 'text')
const style = computed(() => {
  const { drawing, width, height } = props
  const unit = Math.min(width,height)
  const size = isText.value ? unit*.047 : Math.min(17,Math.max(12,unit*.027))
  const [u,v,tipX=u,tipY=v] = drawing.paths[0]
  let x = u*width + 'px'
  let y = v*height + 'px'
  if (!isText.value) {
    if (drawing.caption_position) {
      x = drawing.caption_position[0]*width + 'px'
      y = drawing.caption_position[1]*height + 'px'
    } else {
      const gap = size*.6
      const leftward = u>.5 || (tipX>u && u*width>Math.min(240,width*.54))
      const above = v*height>size+gap && (tipY>=v || (1-v)*height<size+gap)
      x = leftward ? `calc(${u*width-gap}px - 100%)` : u*width+gap+'px'
      y = above ? `calc(${v*height-gap}px - 100%)` : v*height+gap+'px'
    }
  }
  return { '--x':x, '--y':y, '--w':width+'px', '--h':height+'px', fontSize:size+'px',
    color:isText.value ? drawing.color : drawing.caption_color ?? drawing.color }
})
</script>
<template>
  <span v-if="drawing.text?.trim()" class="annotation-label" :class="{caption:!isText,interactive}" :style="style"
    :role="interactive?'button':undefined" :tabindex="interactive?0:undefined" :title="interactive?'拖动调整文字位置，轻点编辑':undefined"
    @pointerdown="e=>{if(interactive){e.stopPropagation();emit('grab',e)}}" @click.stop="e=>{if(interactive && e.detail===0)emit('edit')}"
    @keydown.enter.stop.prevent="interactive && emit('edit')" @keydown.space.stop.prevent="interactive && emit('edit')"><span class="label-copy">{{ drawing.text }}</span></span>
</template>
<style scoped>
.annotation-label {position:absolute;left:0;top:0;width:max-content;max-width:48%;max-height:100%;line-height:1.14;
  transform:translate(clamp(0px,var(--x),calc(var(--w) - 100%)),clamp(0px,var(--y),calc(var(--h) - 100%)));
  white-space:pre-wrap;overflow-wrap:anywhere;text-shadow:0 1px 3px #080a0f;pointer-events:none;user-select:none;-webkit-user-select:none;}
.label-copy {display:block;max-height:var(--h);overflow:hidden;}
.caption {max-width:min(54%,240px);white-space:nowrap;}
.caption .label-copy {text-overflow:ellipsis;}
.interactive {pointer-events:auto;touch-action:none;cursor:grab;}
@media(pointer:coarse) {
  .interactive::before {content:'';position:absolute;inset:-6px -4px;min-height:28px;min-width:28px;}
}
.interactive:focus-visible,.interactive:hover {outline:1px dashed currentColor;outline-offset:2px;border-radius:2px;}
</style>
