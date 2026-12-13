<script setup lang="ts">
import { SelectPortal, SelectRoot, SelectTrigger, SelectValue, SelectContent, SelectViewport, SelectItem, SelectItemText, SelectItemIndicator } from 'reka-ui'

withDefaults(defineProps<{
  value:string
  options:readonly {value:string; label:string}[]
  label:string
  title?:string
  disabled?:boolean
  menuHost?:HTMLElement
  compact?:boolean
  dense?:boolean
  side?:'top'|'bottom'
  align?:'start'|'center'|'end'
}>(), { side:'bottom', align:'start' })
const emit = defineEmits<{ select:[value:string] }>()
</script>
<template>
  <SelectRoot :model-value="value" :disabled="disabled" @update:model-value="v => { if (typeof v === 'string') emit('select',v) }">
    <SelectTrigger class="select-control trigger" :class="{compact,dense}" :title="title" :aria-label="label"><SelectValue/><i aria-hidden="true" class="chevron"/></SelectTrigger>
    <SelectPortal :to="menuHost || 'body'" :disabled="!menuHost">
    <SelectContent class="app-select-menu" :class="{'review-menu':menuHost,compact}" position="popper" :side="side" :align="align" :collision-padding="8" :side-offset="6">
      <SelectViewport><SelectItem v-for="option in options" :key="option.value" :value="option.value" class="option">
        <SelectItemText>{{ option.label }}</SelectItemText><SelectItemIndicator aria-hidden="true">✓</SelectItemIndicator>
      </SelectItem></SelectViewport>
    </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
<style scoped>
.trigger { justify-content:space-between; gap:10px; min-width:104px; min-height:34px; padding:0 11px; background:var(--input-bg); font-size:13px; }
.trigger.compact { min-width:96px; min-height:32px; padding-inline:10px; border-color:transparent; background:var(--selection); color:var(--text); }
.trigger.dense { min-width:58px; min-height:30px; gap:6px; padding-inline:8px; }
.chevron { width:7px; height:7px; border:solid var(--text-muted); border-width:0 1.5px 1.5px 0; transform:translateY(-2px) rotate(45deg); }
.chevron {transition:transform 180ms var(--ease);}
.trigger[data-state=open] .chevron { transform:translateY(2px) rotate(225deg); }
:global(.app-select-menu) { z-index:20; min-width:var(--reka-select-trigger-width); max-width:min(260px,calc(100vw - 16px)); max-height:var(--reka-select-content-available-height); overflow:auto; padding:6px; border:1px solid var(--divider); border-radius:12px; background:color-mix(in srgb,var(--surface) 94%,transparent); color:var(--text); box-shadow:0 16px 38px #00000038,inset 0 1px 0 var(--button-highlight); backdrop-filter:blur(16px); font-size:13px; }
.option { display:flex; justify-content:space-between; align-items:center; gap:16px; min-height:36px; padding:7px 10px; border-radius:8px; cursor:pointer; }
.option[data-highlighted] { background:var(--selection); }
.option[data-state=checked] { color:var(--link); font-weight:650; }
.option [aria-hidden] {color:var(--link);}
.trigger[data-state=open] { border-color:var(--link); }
@media(prefers-reduced-motion:no-preference){:global(.app-select-menu){animation:select-in 140ms var(--ease);}@keyframes select-in{from{opacity:0;transform:translateY(4px) scale(.98)}}}
@media(pointer:coarse){ .trigger,.option { min-height:44px; } }
</style>
