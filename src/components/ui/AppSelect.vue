<script setup lang="ts">
import { SelectPortal, SelectRoot, SelectTrigger, SelectValue, SelectContent, SelectViewport, SelectItem, SelectItemText, SelectItemIndicator } from 'reka-ui'

defineProps<{ value:string; options:readonly {value:string; label:string}[]; label:string; title?:string; disabled?:boolean; menuHost?:HTMLElement }>()
const emit = defineEmits<{ select:[value:string] }>()
</script>
<template>
  <SelectRoot :model-value="value" :disabled="disabled" @update:model-value="v => { if (typeof v === 'string') emit('select',v) }">
    <SelectTrigger class="select-control trigger" :title="title" :aria-label="label"><SelectValue/><i aria-hidden="true" class="chevron"/></SelectTrigger>
    <SelectPortal :to="menuHost || 'body'" :disabled="!menuHost">
    <SelectContent class="app-select-menu" :class="{'review-menu':menuHost}" position="popper" side="top" align="end" :collision-padding="8" :side-offset="4">
      <SelectViewport><SelectItem v-for="option in options" :key="option.value" :value="option.value" class="option">
        <SelectItemText>{{ option.label }}</SelectItemText><SelectItemIndicator aria-hidden="true">✓</SelectItemIndicator>
      </SelectItem></SelectViewport>
    </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
<style scoped>
.trigger { justify-content:space-between; gap:9px; min-height:32px; padding:0 10px; font-size:13px; }
.chevron { width:7px; height:7px; border:solid var(--text-muted); border-width:0 1.5px 1.5px 0; transform:translateY(-2px) rotate(45deg); }
.chevron {transition:transform 180ms var(--ease);}
.trigger[data-state=open] .chevron { transform:translateY(2px) rotate(225deg); }
:global(.app-select-menu) { z-index:20; min-width:92px; max-height:var(--reka-select-content-available-height); overflow:auto; padding:5px; border:1px solid var(--divider); border-radius:10px; background:var(--surface); color:var(--text); box-shadow:0 8px 24px #0003; font-size:13px; }
.option { display:flex; justify-content:space-between; align-items:center; gap:14px; min-height:34px; padding:5px 9px; border-radius:6px; cursor:pointer; }
.option[data-highlighted],.option[data-state=checked] { background:var(--selection); }.option [aria-hidden] {color:var(--link);}
@media(pointer:coarse){ .trigger,.option { min-height:44px; } }
</style>
