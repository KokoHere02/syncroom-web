<script setup lang="ts">
import { SelectRoot, SelectTrigger, SelectValue, SelectContent, SelectViewport, SelectItem, SelectItemText, SelectItemIndicator } from 'reka-ui'

defineProps<{ value:string; options:readonly {value:string; label:string}[]; label:string; title?:string; disabled?:boolean }>()
const emit = defineEmits<{ select:[value:string] }>()
</script>
<template>
  <SelectRoot :model-value="value" :disabled="disabled" @update:model-value="v => { if (typeof v === 'string') emit('select',v) }">
    <SelectTrigger class="trigger" :title="title" :aria-label="label"><SelectValue/> ▾</SelectTrigger>
    <SelectContent class="menu" position="popper" :side-offset="4">
      <SelectViewport><SelectItem v-for="option in options" :key="option.value" :value="option.value" class="option">
        <SelectItemText>{{ option.label }}</SelectItemText><SelectItemIndicator aria-hidden="true">✓</SelectItemIndicator>
      </SelectItem></SelectViewport>
    </SelectContent>
  </SelectRoot>
</template>
<style scoped>
.trigger,.menu { border:1px solid var(--divider); border-radius:8px; color:var(--text); background:var(--surface); font:inherit; }
.trigger { padding:2px 8px; }.trigger:disabled { opacity:.65; }
.menu { z-index:20; padding:4px; min-width:76px; font-size:13px; }
.option { display:flex; justify-content:space-between; gap:8px; padding:4px 7px; border-radius:4px; cursor:pointer; }
.option[data-highlighted] { background:var(--page-bg); color:var(--link); }
@media(pointer:coarse){ .trigger,.option {min-height:44px;} }
</style>
