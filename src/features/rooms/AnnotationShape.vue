<script setup lang="ts">
import { computed } from 'vue'
import { Arrow, Circle, Line, Rect, Text as CanvasText } from 'vue-konva'
import type { Drawing } from './useRoomAnnotations'

const props = defineProps<{ drawing: Drawing; width: number; height: number; label?: string }>()
const paths = computed(() => props.drawing.paths.map(path => path.map((v,i) => v * (i % 2 ? props.height : props.width))))
const first = computed(() => paths.value[0])
const unit = computed(() => Math.min(props.width,props.height))
const stroke = computed(() => ({stroke:props.drawing.color, strokeWidth:unit.value*.006, lineJoin:'round', lineCap:'round',hitStrokeWidth:18}))
</script>
<template>
  <template v-if="drawing.kind==='pen'">
    <template v-for="(path,index) in paths" :key="index">
      <Circle v-if="path.length===2" :config="{x:path[0],y:path[1],radius:stroke.strokeWidth/2,fill:drawing.color}" />
      <Line v-else :config="{...stroke,points:path}" />
    </template>
  </template>
  <Line v-else-if="drawing.kind==='line'" :config="{...stroke,points:first}" />
  <Arrow v-else-if="drawing.kind==='arrow'" :config="{...stroke,fill:drawing.color,points:first,pointerLength:unit*.028,pointerWidth:unit*.023}" />
  <Rect v-else-if="drawing.kind==='rect'" :config="{...stroke,x:Math.min(first[0],first[2]),y:Math.min(first[1],first[3]),width:Math.abs(first[2]-first[0]),height:Math.abs(first[3]-first[1])}" />
  <template v-else-if="drawing.kind==='pointer'">
    <Circle :config="{x:first[0],y:first[1],radius:unit*.015,fill:drawing.color,stroke:'#222',strokeWidth:1}" />
  </template>
  <CanvasText v-if="label" :config="{x:Math.min(first[0]+6,width*.72),y:Math.max(0,first[1]-unit*.047),width:width*.28,text:label,fontSize:unit*.038,fill:'white',shadowColor:'black',shadowBlur:3}" />
</template>
